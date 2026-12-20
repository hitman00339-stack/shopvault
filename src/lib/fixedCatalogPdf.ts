import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { PublicFixedCatalogItem } from './api';

// Aesthetic PDF palette: monochrome + single ShapVault emerald accent
const PDF_ACCENT: [number, number, number] = [26, 127, 75];
const PDF_INK: [number, number, number] = [29, 29, 31];
const PDF_MUTED: [number, number, number] = [110, 110, 115];
const PDF_LINE: [number, number, number] = [229, 229, 234];
const PDF_CANVAS: [number, number, number] = [245, 245, 247];

function formatPdfINR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return `Rs. ${new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
  }).format(safe)}`;
}

/**
 * Fetches an external/relative image URL and converts it into a compact JPEG data URL
 * for clean jsPDF embedding. Returns null cleanly if CORS or timeout occurs.
 */
async function loadPdfImageDataUrl(
  rawUrl: string,
  maxPx = 180,
): Promise<string | null> {
  if (!rawUrl || typeof window === 'undefined') return null;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(rawUrl, {
      mode: 'cors',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    const ratio = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height, 1));
    const width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = Math.max(1, Math.round(bitmap.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function resolveThumbnailsInBatches(
  items: PublicFixedCatalogItem[],
  concurrency = 6,
): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  for (let i = 0; i < items.length; i += concurrency) {
    const slice = items.slice(i, i + concurrency);
    const settled = await Promise.all(
      slice.map(async (item) => ({
        id: item.id,
        dataUrl: await loadPdfImageDataUrl(item.imageUrl),
      })),
    );
    for (const entry of settled) {
      result.set(entry.id, entry.dataUrl);
    }
  }
  return result;
}

/**
 * Generates and downloads an aesthetic read-only Fixed Catalog PDF.
 * Strict data privacy: never prints brand, admin profit, seller commission, or mediator commission.
 */
export async function downloadFixedCatalogPdf(options: {
  title?: string;
  generatedAt?: string;
  products: PublicFixedCatalogItem[];
}): Promise<string> {
  const { products } = options;
  const title = (options.title ?? 'ShopVault Fixed Catalog').trim() || 'ShopVault Fixed Catalog';
  const dateObj = options.generatedAt ? new Date(options.generatedAt) : new Date();
  const safeDate = Number.isNaN(dateObj.getTime()) ? new Date() : dateObj;
  const dateStr = safeDate.toISOString().slice(0, 10);
  const formattedDate = safeDate.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const [logoDataUrl, thumbMap] = await Promise.all([
    loadPdfImageDataUrl('/logo.png', 220),
    resolveThumbnailsInBatches(products, 6),
  ]);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 48;

  // Cover Page (Page 1)
  doc.setFillColor(...PDF_CANVAS);
  doc.rect(0, 0, pageWidth, pageHeight, 'F');

  // Top accent bar
  doc.setFillColor(...PDF_ACCENT);
  doc.rect(0, 0, pageWidth, 8, 'F');

  // White elevated cover card
  const cardTop = 96;
  const cardHeight = 420;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...PDF_LINE);
  doc.roundedRect(marginX, cardTop, pageWidth - marginX * 2, cardHeight, 16, 16, 'FD');

  let cursorY = cardTop + 52;
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'JPEG', marginX + 36, cursorY - 22, 42, 42);
    } catch {
      // Fallback gracefully below
    }
  } else {
    doc.setFillColor(...PDF_ACCENT);
    doc.circle(marginX + 54, cursorY, 18, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text('SV', marginX + 44, cursorY + 5);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...PDF_INK);
  doc.text('ShopVault', marginX + 90, cursorY + 4);

  cursorY += 56;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...PDF_ACCENT);
  doc.text('CURATED FIXED CATALOG', marginX + 36, cursorY);

  cursorY += 32;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.setTextColor(...PDF_INK);
  const titleLines = doc.splitTextToSize(title, pageWidth - marginX * 2 - 72);
  doc.text(titleLines, marginX + 36, cursorY);

  cursorY += titleLines.length * 32 + 12;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(...PDF_MUTED);
  doc.text(
    'Verified deals ready for review & rating submissions on ShopVault.',
    marginX + 36,
    cursorY,
  );

  cursorY += 48;
  doc.setDrawColor(...PDF_LINE);
  doc.line(marginX + 36, cursorY, pageWidth - marginX - 36, cursorY);

  cursorY += 32;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...PDF_MUTED);
  doc.text('GENERATED', marginX + 36, cursorY);
  doc.text('TOTAL PRODUCTS', marginX + 200, cursorY);

  cursorY += 18;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...PDF_INK);
  doc.text(formattedDate, marginX + 36, cursorY);
  doc.text(`${products.length} items`, marginX + 200, cursorY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...PDF_MUTED);
  doc.text(
    'This is a read-only catalog generated by ShopVault. Internal vendor/financial fields omitted.',
    marginX,
    pageHeight - 48,
  );

  // Product Pages
  doc.addPage();
  doc.setFillColor(...PDF_ACCENT);
  doc.rect(0, 0, pageWidth, 4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...PDF_INK);
  doc.text(title, marginX, 42);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...PDF_MUTED);
  doc.text(`${formattedDate}  |  ${products.length} Fixed Products`, marginX, 58);

  const tableRows = products.map((p) => {
    const isCommission = p.dealModel === 'COMMISSION';
    const priceDisplay = isCommission
      ? p.dealFee > 0
        ? `Full Refund\nDeal Fee: ${formatPdfINR(p.dealFee)}`
        : 'Full Refund'
      : `Offer: ${formatPdfINR(p.offerPrice)}\nCashback`;
    const platformLabel = p.sourcePlatform === 'flipkart' ? 'Flipkart' : 'Amazon';
    const stockNote = p.available <= 0 ? 'Sold out' : `${p.available} slots`;

    return [
      '', // Painted cleanly in didDrawCell
      `${p.name}\n${platformLabel} · ${p.dealCategory} · ${stockNote}`,
      p.category || 'Electronics',
      formatPdfINR(p.actualPrice),
      priceDisplay,
    ];
  });

  autoTable(doc, {
    startY: 74,
    margin: { left: marginX, right: marginX, bottom: 48 },
    head: [['Preview', 'Product Details', 'Category', 'MRP', 'Offer / Deal Fee']],
    body: tableRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      textColor: PDF_INK,
      lineColor: PDF_LINE,
      lineWidth: 0.5,
      valign: 'middle',
      cellPadding: 8,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: PDF_ACCENT,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 9,
      cellPadding: 8,
    },
    alternateRowStyles: {
      fillColor: [250, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 56, minCellHeight: 54 },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 88 },
      3: { cellWidth: 64, halign: 'right' },
      4: { cellWidth: 102, halign: 'right' },
    },
    didDrawCell: (data) => {
      if (data.section !== 'body' || data.column.index !== 0) return;
      const product = products[data.row.index];
      if (!product) return;
      const imgData = thumbMap.get(product.id);
      const boxSize = 40;
      const x = data.cell.x + (data.cell.width - boxSize) / 2;
      const y = data.cell.y + (data.cell.height - boxSize) / 2;
      if (imgData) {
        try {
          doc.addImage(imgData, 'JPEG', x, y, boxSize, boxSize);
        } catch {
          doc.setDrawColor(...PDF_LINE);
          doc.rect(x, y, boxSize, boxSize);
        }
      } else {
        doc.setFillColor(...PDF_CANVAS);
        doc.setDrawColor(...PDF_LINE);
        doc.roundedRect(x, y, boxSize, boxSize, 4, 4, 'FD');
      }
    },
  });

  // Footer with Page Numbers across pages (skipping cover page 1)
  const totalPages = doc.getNumberOfPages();
  for (let p = 2; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...PDF_LINE);
    doc.line(marginX, pageHeight - 36, pageWidth - marginX, pageHeight - 36);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_MUTED);
    doc.text(
      'ShopVault — Read-Only Fixed Catalog',
      marginX,
      pageHeight - 22,
    );
    doc.text(
      `Page ${p - 1} of ${totalPages - 1}`,
      pageWidth - marginX,
      pageHeight - 22,
      { align: 'right' },
    );
  }

  const filename = `shopvault-fixed-catalog-${dateStr}.pdf`;
  doc.save(filename);
  return filename;
}
