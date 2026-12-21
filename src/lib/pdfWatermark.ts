import type { jsPDF } from 'jspdf';

const WATERMARK_GRAY: [number, number, number] = [90, 90, 96];
const WATERMARK_FALLBACK_GRAY: [number, number, number] = [232, 232, 236];

/**
 * Stamps a low-opacity (-35 deg) centered diagonal watermark on the current jsPDF page.
 */
export function drawPdfDiagonalWatermark(
  doc: jsPDF,
  options?: {
    text?: string;
    subtitle?: string;
    opacity?: number;
    angle?: number;
  },
): void {
  const text = options?.text ?? 'ShopVault';
  const subtitle = options?.subtitle;
  const opacity = options?.opacity ?? 0.06;
  const angle = options?.angle ?? -35;

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const cx = pageWidth / 2;
  const cy = pageHeight / 2;

  let usedGState = false;
  try {
    doc.saveGraphicsState();
    const GStateCtor = (
      doc as unknown as {
        GState?: new (opts: { opacity: number }) => unknown;
      }
    ).GState;
    if (typeof GStateCtor === 'function') {
      doc.setGState(new GStateCtor({ opacity }) as never);
      doc.setTextColor(...WATERMARK_GRAY);
      usedGState = true;
    } else {
      doc.setTextColor(...WATERMARK_FALLBACK_GRAY);
    }
  } catch {
    doc.setTextColor(...WATERMARK_FALLBACK_GRAY);
  }

  const fontSize = Math.round(Math.min(pageWidth, pageHeight) * 0.11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fontSize);

  // Convert jsPDF CCW angle to screen-space (Y-down) CW radians for exact centering
  const rad = (-angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const mainW = doc.getTextWidth(text);
  // Shift main text center slightly up-left perpendicular to baseline when subtitle exists
  const mainShift = subtitle ? -6 : 12;
  const mainCx = cx - sin * mainShift;
  const mainCy = cy + cos * mainShift;
  doc.text(text, mainCx - (mainW / 2) * cos, mainCy - (mainW / 2) * sin, {
    angle,
  });

  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(14);
    const subW = doc.getTextWidth(subtitle);
    const subShift = 22;
    const subCx = cx - sin * subShift;
    const subCy = cy + cos * subShift;
    doc.text(subtitle, subCx - (subW / 2) * cos, subCy - (subW / 2) * sin, {
      angle,
    });
  }

  try {
    if (usedGState) {
      doc.restoreGraphicsState();
    }
  } catch {
    // No-op if graphics state stack is unsupported
  }
}

export function formatPdfCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rs. ${safe.toLocaleString('en-IN')}`;
}
