import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { API_BASE_URL } from './apiClient';
import { drawPdfDiagonalWatermark } from './pdfWatermark';
import type { VineExpectedItem } from './vineHubApi';

const ACCENT: [number, number, number] = [26, 127, 75];
const NAVY: [number, number, number] = [14, 24, 36];
const INK: [number, number, number] = [29, 29, 31];
const MUTED: [number, number, number] = [104, 104, 112];
const LINE: [number, number, number] = [224, 224, 230];
const STRIPE: [number, number, number] = [247, 247, 250];

function formatPdfDate(iso: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function statusLabel(status: string): string {
  switch (status) {
    case 'EXPECTED':
      return 'In Delivery';
    case 'RECEIVED':
      return 'Received';
    case 'SENT':
      return 'Sent (Pending)';
    case 'COMPLETED':
    case 'HANDED_OVER':
      return 'Completed';
    default:
      return status;
  }
}

function handoverLabel(item: VineExpectedItem): string {
  const parts: string[] = [];
  if (item.sentToName) parts.push(item.sentToName);
  else if (item.sentToMemberCode) parts.push(`Member ${item.sentToMemberCode}`);
  if (item.sentToPhone) parts.push(item.sentToPhone);
  return parts.length > 0 ? parts.join('\n') : '—';
}

function publishedLabel(item: VineExpectedItem): string {
  if (!item.publishedProductId) return 'No';
  if (
    item.status === 'SENT' ||
    item.status === 'COMPLETED' ||
    item.status === 'HANDED_OVER'
  ) {
    return 'Hidden';
  }
  return 'Published';
}

async function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () =>
      resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

async function fetchImageDataUrl(url: string): Promise<string | null> {
  const candidates = [
    url,
    `${API_BASE_URL}/api/fixed-catalog/image-proxy?url=${encodeURIComponent(url)}`,
  ];
  for (const candidate of candidates) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(candidate, { signal: controller.signal });
      if (!res.ok) continue;
      const blob = await res.blob();
      if (!blob.type.startsWith('image/')) continue;
      const dataUrl = await blobToDataUrl(blob);
      if (dataUrl) return dataUrl;
    } catch {
      // Try next fallback silently
    } finally {
      window.clearTimeout(timer);
    }
  }
  return null;
}

export async function exportVineHubPdf(
  items: VineExpectedItem[],
  options?: { filterLabel?: string },
): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const generatedLabel = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  // Preload up to 60 unique product thumbnails in small parallel batches
  const uniqueUrls = Array.from(
    new Set(
      items
        .map((i) => i.productImageUrl?.trim())
        .filter((u): u is string => Boolean(u && /^https?:\/\//i.test(u))),
    ),
  ).slice(0, 60);

  const imageMap = new Map<string, string | null>();
  const batchSize = 6;
  for (let i = 0; i < uniqueUrls.length; i += batchSize) {
    const batch = uniqueUrls.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async (u) => [u, await fetchImageDataUrl(u)] as const),
    );
    for (const [u, dataUrl] of results) imageMap.set(u, dataUrl);
  }

  // Header strip on page 1
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 62, 'F');
  doc.setFillColor(...ACCENT);
  doc.rect(0, 62, pageWidth, 4, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('ShopVault — Vine Hub Ledger', 36, 30);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `View: ${options?.filterLabel || 'All'}  |  Items: ${items.length}  |  Generated: ${generatedLabel}`,
    36,
    48,
  );

  const tableRows = items.map((item) => [
    item.productTitle,
    `Member ${item.memberCode}`,
    item.orderNumber,
    item.amwb || '—',
    statusLabel(item.status),
    item.receivedAt
      ? `${formatPdfDate(item.receivedAt)}${item.receivedByReceiverName ? `\nBy: ${item.receivedByReceiverName}` : ''}`
      : '—',
    item.sentAt
      ? `${formatPdfDate(item.sentAt)}${item.sentByReceiverName || item.sentBy ? `\nBy: ${item.sentByReceiverName || item.sentBy}` : ''}`
      : '—',
    handoverLabel(item),
    item.approvedAt
      ? `${formatPdfDate(item.approvedAt)}${item.approvedBy ? `\nBy: ${item.approvedBy}` : ''}`
      : '—',
    publishedLabel(item),
  ]);

  const drawFooterAndWatermark = (pageNum: number, totalPages: number) => {
    drawPdfDiagonalWatermark(doc, {
      text: 'ShopVault',
      subtitle: 'Vine Hub Admin Ledger',
      opacity: 0.06,
      angle: -35,
    });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(`Generated ${generatedLabel}`, 36, pageHeight - 16);
    doc.text(
      `Page ${pageNum} of ${totalPages}`,
      pageWidth - 36,
      pageHeight - 16,
      { align: 'right' },
    );
  };

  autoTable(doc, {
    startY: 82,
    head: [
      [
        'Product',
        'Member',
        'Order No',
        'AMWB',
        'Status',
        'Received At',
        'Sent/Gone At',
        'Handed Over To',
        'Approved At',
        'Published',
      ],
    ],
    body: tableRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      textColor: INK,
      lineColor: LINE,
      lineWidth: 0.5,
      cellPadding: { top: 6, right: 5, bottom: 6, left: 5 },
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: ACCENT,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
      halign: 'left',
    },
    alternateRowStyles: {
      fillColor: STRIPE,
    },
    columnStyles: {
      0: { cellWidth: 185, cellPadding: { top: 6, right: 5, bottom: 6, left: 32 } },
      1: { cellWidth: 52 },
      2: { cellWidth: 88 },
      3: { cellWidth: 72 },
      4: { cellWidth: 66 },
      5: { cellWidth: 68 },
      6: { cellWidth: 68 },
      7: { cellWidth: 72 },
      8: { cellWidth: 68 },
      9: { cellWidth: 46 },
    },
    didDrawCell: (data) => {
      if (data.section !== 'body' || data.column.index !== 0) return;
      const item = items[data.row.index];
      if (!item?.productImageUrl) return;
      const dataUrl = imageMap.get(item.productImageUrl);
      if (!dataUrl) return;
      try {
        const format = dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        doc.addImage(
          dataUrl,
          format,
          data.cell.x + 5,
          data.cell.y + Math.max(4, (data.cell.height - 22) / 2),
          22,
          22,
          undefined,
          'FAST',
        );
      } catch {
        // Skip corrupt/unsupported image formats silently
      }
    },
    margin: { top: 36, right: 28, bottom: 32, left: 28 },
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawFooterAndWatermark(p, totalPages);
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`shopvault-vine-hub-${stamp}.pdf`);
}
