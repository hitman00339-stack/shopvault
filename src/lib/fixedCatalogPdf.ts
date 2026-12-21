import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { PublicFixedCatalogItem } from './api';
import { drawPdfDiagonalWatermark, formatPdfCurrency } from './pdfWatermark';

// Aesthetic PDF palette: monochrome + single ShapVault emerald accent
const PDF_ACCENT: [number, number, number] = [26, 127, 75];
const PDF_INK: [number, number, number] = [29, 29, 31];
const PDF_MUTED: [number, number, number] = [110, 110, 115];
const PDF_LINE: [number, number, number] = [229, 229, 234];
const PDF_CANVAS: [number, number, number] = [245, 245, 247];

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

function formatPdfINR(amount: number): string {
  return formatPdfCurrency(amount);
}

/**
 * Generates and downloads an aesthetic Fixed Catalog PDF with diagonal ShopVault
 * watermark, header/footer pagination, and embedded CORS-safe thumbnails.
 * Strict privacy: never prints brand names, source URLs/platforms, review/rating terms,
 * seller commission, mediator commission, or admin profit.
 */
export async function buildFixedCatalogPdfDocument(options: {
  title?: string;
  generatedAt?: string;
  products: PublicFixedCatalogItem[];
  isShared?: boolean;
}): Promise<{ doc: jsPDF; filename: string }> {
  const { products, isShared = false } = options;
  const title =
    (options.title ?? 'ShopVault Fixed Catalog').trim() ||
    'ShopVault Fixed Catalog';
  const dateObj = options.generatedAt
    ? new Date(options.generatedAt)
    : new Date();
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

  doc.setFillColor(...PDF_ACCENT);
  doc.rect(0, 0, pageWidth, 8, 'F');

  const cardTop = 96;
  const cardHeight = 420;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...PDF_LINE);
  doc.roundedRect(
    marginX,
    cardTop,
    pageWidth - marginX * 2,
    cardHeight,
    16,
    16,
    'FD',
  );

  let cursorY = cardTop + 52;
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'JPEG', marginX + 36, cursorY - 22, 42, 42);
    } catch {
      // Fallback gracefully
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
    'Direct-order ShopVault catalog items. Order directly on our website with clear pricing & stock.',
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
    'Generated by ShopVault. Direct website catalog with live prices & availability.',
    marginX,
    pageHeight - 54,
  );

  // Product Pages
  doc.addPage();

  const tableRows = products.map((p) => {
    const cleanDesc = (p.description ?? '').trim();
    const shortDesc =
      cleanDesc.length > 140 ? `${cleanDesc.slice(0, 137)}...` : cleanDesc;
    const detailText = shortDesc ? `${p.name}\n${shortDesc}` : p.name;
    const stockNote = p.available <= 0 ? 'Out of stock' : `${p.available} in stock`;
    const priceText =
      p.pricingMode === 'REQUEST' || p.offerPrice === null
        ? 'Price on Request'
        : p.actualPrice && p.actualPrice > p.offerPrice
          ? `${formatPdfINR(p.offerPrice)}\nMRP ${formatPdfINR(p.actualPrice)}`
          : formatPdfINR(p.offerPrice);

    return [
      '', // Thumbnail rendered cleanly in didDrawCell
      detailText,
      p.category || 'Electronics',
      stockNote,
      priceText,
    ];
  });

  autoTable(doc, {
    startY: 72,
    margin: { top: 68, left: marginX, right: marginX, bottom: 52 },
    head: [['Preview', 'Product & Details', 'Category', 'Stock', 'Price']],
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
      3: { cellWidth: 68, halign: 'right' },
      4: { cellWidth: 96, halign: 'right', fontStyle: 'bold', textColor: PDF_ACCENT },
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
          doc.setFillColor(...PDF_CANVAS);
          doc.setDrawColor(...PDF_LINE);
          doc.roundedRect(x, y, boxSize, boxSize, 4, 4, 'FD');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(...PDF_MUTED);
          doc.text('SV', x + boxSize / 2, y + boxSize / 2 + 3, {
            align: 'center',
          });
        }
      } else {
        doc.setFillColor(...PDF_CANVAS);
        doc.setDrawColor(...PDF_LINE);
        doc.roundedRect(x, y, boxSize, boxSize, 4, 4, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...PDF_MUTED);
        doc.text('SV', x + boxSize / 2, y + boxSize / 2 + 3, {
          align: 'center',
        });
      }
    },
  });

  // Apply diagonal watermark + consistent headers/footers on EVERY page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);

    if (p >= 2) {
      doc.setFillColor(...PDF_ACCENT);
      doc.rect(0, 0, pageWidth, 4, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...PDF_INK);
      doc.text(`ShopVault  ·  ${title}`, marginX, 34);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...PDF_MUTED);
      doc.text(`${products.length} Fixed Products`, pageWidth - marginX, 34, {
        align: 'right',
      });
      doc.setDrawColor(...PDF_LINE);
      doc.line(marginX, 44, pageWidth - marginX, 44);
    }

    drawPdfDiagonalWatermark(doc, {
      text: 'ShopVault',
      subtitle: isShared ? 'Read-Only Catalog' : undefined,
      opacity: 0.075,
      angle: -35,
    });

    doc.setDrawColor(...PDF_LINE);
    doc.line(marginX, pageHeight - 36, pageWidth - marginX, pageHeight - 36);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_MUTED);
    doc.text(
      `ShopVault — Fixed Catalog  ·  Generated ${formattedDate}`,
      marginX,
      pageHeight - 22,
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 22, {
      align: 'right',
    });
  }

  return { doc, filename: `shopvault-fixed-catalog-${dateStr}.pdf` };
}

export async function downloadFixedCatalogPdf(options: {
  title?: string;
  generatedAt?: string;
  products: PublicFixedCatalogItem[];
  isShared?: boolean;
}): Promise<string> {
  const { doc, filename } = await buildFixedCatalogPdfDocument(options);
  doc.save(filename);
  return filename;
}
