import { getPublicAppUrl } from './appUrl';

export interface InvoicePdfInput {
  invoiceNumber: string;
  invoiceDate: Date;
  orderNumber: string;
  orderKind: 'ORDER' | 'DIRECT_ORDER';
  buyerName?: string | null;
  buyerPhone: string;
  mediatorName?: string | null;
  productName: string;
  productCode?: string | null;
  amazonAsin?: string | null;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  fees?: number;
  feesIncluded?: boolean;
  status: string;
  supportContact?: string | null;
  invoiceUrl?: string | null;
}

// Approximate Helvetica character advance widths (1000-unit em) for exact wrapping & alignment.
const HELVETICA_NARROW = new Set('ijlI.,:;\'!|()[]{} ');
const HELVETICA_MEDIUM_NARROW = new Set('ftJr-"/\\1');
const HELVETICA_WIDE = new Set('mwMWGOQ@%#');

function estimateTextWidthPt(text: string, fontSize: number, bold = false): number {
  const safe = escapeRawAscii(text);
  let units = 0;
  for (let i = 0; i < safe.length; i++) {
    const ch = safe[i];
    if (HELVETICA_NARROW.has(ch)) units += bold ? 310 : 275;
    else if (HELVETICA_MEDIUM_NARROW.has(ch)) units += bold ? 390 : 350;
    else if (HELVETICA_WIDE.has(ch)) units += bold ? 860 : 810;
    else if (ch >= 'A' && ch <= 'Z') units += bold ? 700 : 660;
    else if (ch >= '0' && ch <= '9') units += 556;
    else units += bold ? 560 : 520;
  }
  return (units / 1000) * fontSize;
}

function escapeRawAscii(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfText(raw: string | null | undefined): string {
  return escapeRawAscii(raw)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function truncateToWidth(text: string, maxWidthPt: number, fontSize: number, bold = false): string {
  const clean = escapeRawAscii(text);
  if (!clean) return '';
  if (estimateTextWidthPt(clean, fontSize, bold) <= maxWidthPt) return clean;
  const ellipsis = '...';
  let out = clean;
  while (out.length > 1 && estimateTextWidthPt(out + ellipsis, fontSize, bold) > maxWidthPt) {
    out = out.slice(0, -1).trimEnd();
  }
  return `${out}${ellipsis}`;
}

function wrapToMaxLines(
  text: string,
  maxWidthPt: number,
  fontSize: number,
  maxLines: number,
  bold = false,
): string[] {
  const clean = escapeRawAscii(text);
  if (!clean) return ['ShopVault Product'];
  if (maxLines <= 1) return [truncateToWidth(clean, maxWidthPt, fontSize, bold)];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (estimateTextWidthPt(candidate, fontSize, bold) <= maxWidthPt) {
      current = candidate;
    } else if (lines.length === maxLines - 1) {
      const remainder = [current, ...words.slice(i)].filter(Boolean).join(' ');
      lines.push(truncateToWidth(remainder, maxWidthPt, fontSize, bold));
      return lines;
    } else if (!current) {
      lines.push(truncateToWidth(word, maxWidthPt, fontSize, bold));
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) {
    lines.push(
      lines.length === maxLines - 1
        ? truncateToWidth(current, maxWidthPt, fontSize, bold)
        : current,
    );
  }
  return lines.slice(0, maxLines);
}

function formatInrPlain(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return `Rs. ${safe.toFixed(2)}`;
}

function formatSignedInr(amount: number): string {
  if (!Number.isFinite(amount) || Math.abs(amount) < 0.005) return 'Rs. 0.00';
  return amount < 0 ? `-Rs. ${Math.abs(amount).toFixed(2)}` : `+Rs. ${amount.toFixed(2)}`;
}

function buildRoundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  const k = 0.55228475 * radius;
  return [
    `${(x + radius).toFixed(2)} ${y.toFixed(2)} m`,
    `${(x + w - radius).toFixed(2)} ${y.toFixed(2)} l`,
    `${(x + w - radius + k).toFixed(2)} ${y.toFixed(2)} ${(x + w).toFixed(2)} ${(y + radius - k).toFixed(2)} ${(x + w).toFixed(2)} ${(y + radius).toFixed(2)} c`,
    `${(x + w).toFixed(2)} ${(y + h - radius).toFixed(2)} l`,
    `${(x + w).toFixed(2)} ${(y + h - radius + k).toFixed(2)} ${(x + w - radius + k).toFixed(2)} ${(y + h).toFixed(2)} ${(x + w - radius).toFixed(2)} ${(y + h).toFixed(2)} c`,
    `${(x + radius).toFixed(2)} ${(y + h).toFixed(2)} l`,
    `${(x + radius - k).toFixed(2)} ${(y + h).toFixed(2)} ${x.toFixed(2)} ${(y + h - radius + k).toFixed(2)} ${x.toFixed(2)} ${(y + h - radius).toFixed(2)} c`,
    `${x.toFixed(2)} ${(y + radius).toFixed(2)} l`,
    `${x.toFixed(2)} ${(y + radius - k).toFixed(2)} ${(x + radius - k).toFixed(2)} ${y.toFixed(2)} ${(x + radius).toFixed(2)} ${y.toFixed(2)} c`,
    'h',
  ].join(' ');
}

function resolveStatusBadgeColors(status: string): {
  bg: string;
  fg: string;
  border: string;
} {
  const s = String(status ?? '').toUpperCase();
  if (/CONFIRMED|APPROVED|COMPLETED|VERIFIED|PAID|DELIVERED/.test(s)) {
    return {
      bg: '0.902 0.957 0.925',
      fg: '0.075 0.424 0.247',
      border: '0.675 0.855 0.749',
    };
  }
  if (/REJECT|CANCEL|FAIL|DISPUTE/.test(s)) {
    return {
      bg: '0.992 0.902 0.902',
      fg: '0.678 0.145 0.145',
      border: '0.945 0.725 0.725',
    };
  }
  if (/PENDING|WAIT|PROCESS|REVIEW|PLACED/.test(s)) {
    return {
      bg: '0.996 0.953 0.851',
      fg: '0.608 0.341 0.012',
      border: '0.949 0.816 0.514',
    };
  }
  return {
    bg: '0.945 0.949 0.961',
    fg: '0.278 0.302 0.349',
    border: '0.847 0.859 0.882',
  };
}

export function maskPhoneForPrivacy(rawPhone: string | null | undefined): string {
  const digits = String(rawPhone ?? '').replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `******${digits.slice(-4)}`;
}

export function maskBuyerName(rawName: string | null | undefined): string {
  const clean = String(rawName ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Valued Customer';
  const parts = clean.split(' ');
  return parts
    .map((p) => (p.length <= 2 ? `${p[0] ?? '*'}*` : `${p.slice(0, 2)}${'*'.repeat(Math.min(4, p.length - 2))}`))
    .join(' ')
    .slice(0, 40);
}

/**
 * Dependency-free single-page A4 PDF 1.4 invoice generator (Helvetica / Helvetica-Bold).
 * Features slim emerald header, subtle diagonal watermark, 2-column metadata cards,
 * status pill, non-overlapping wrapped item table, reconciled totals box, and footer.
 */
export function generateInvoicePdfBuffer(input: InvoicePdfInput): Buffer {
  const pageW = 595;
  const pageH = 842;
  const margin = 40;
  const contentW = pageW - margin * 2; // 515pt

  const qty = Math.max(1, Math.floor(Number(input.quantity) || 1));
  const unitPrice = Number.isFinite(input.unitPrice) ? Math.max(0, input.unitPrice) : 0;
  const subtotal = unitPrice * qty;
  const fees = Number.isFinite(input.fees) ? Math.max(0, Number(input.fees)) : 0;
  const rawTotal =
    Number.isFinite(input.totalAmount) && input.totalAmount > 0
      ? input.totalAmount
      : subtotal + (input.feesIncluded ? 0 : fees);

  // Reconcile Fees/Taxes math honestly: never display "subtotal + fees = subtotal".
  let feesAdded = false;
  if (fees > 0) {
    if (input.feesIncluded === true) {
      feesAdded = false;
    } else if (input.feesIncluded === false) {
      feesAdded = true;
    } else if (Math.abs(rawTotal - (subtotal + fees)) <= 0.05) {
      feesAdded = true;
    } else {
      feesAdded = false;
    }
  }
  const expectedBeforeAdj = subtotal + (feesAdded ? fees : 0);
  const adjustment = rawTotal - expectedBeforeAdj;
  const hasAdjustment = Math.abs(adjustment) > 0.05;
  const totalAmount = rawTotal;

  const publicAppUrl = getPublicAppUrl();
  const dateStr = input.invoiceDate.toISOString().slice(0, 10);
  const generatedStr = `${input.invoiceDate.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  const uniqueRefRaw = input.productCode?.trim() || input.amazonAsin?.trim() || 'N/A';
  const supportLine =
    input.supportContact?.trim() ||
    process.env.SUPPORT_WHATSAPP_CONTACT?.trim() ||
    `${publicAppUrl}/user/support`;
  const maskedBuyer = maskBuyerName(input.buyerName);
  const maskedPhone = maskPhoneForPrivacy(input.buyerPhone);
  const mediatorLabel = input.mediatorName ? escapeRawAscii(input.mediatorName).slice(0, 28) : '';
  const orderTypeLabel =
    input.orderKind === 'DIRECT_ORDER' ? 'Direct Order (Fixed Store)' : 'Deal Order';
  const statusLabel = escapeRawAscii(input.status || 'CONFIRMED').toUpperCase().slice(0, 20);
  const statusColors = resolveStatusBadgeColors(statusLabel);

  const drawText = (x: number, y: number, text: string, size = 10, bold = false): string =>
    `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${escapePdfText(text)}) Tj ET`;

  const drawRightText = (
    rightX: number,
    y: number,
    text: string,
    size = 10,
    bold = false,
  ): string => {
    const clean = escapeRawAscii(text);
    const w = estimateTextWidthPt(clean, size, bold);
    return drawText(rightX - w, y, clean, size, bold);
  };

  const drawCenterText = (
    centerX: number,
    y: number,
    text: string,
    size = 10,
    bold = false,
  ): string => {
    const clean = escapeRawAscii(text);
    const w = estimateTextWidthPt(clean, size, bold);
    return drawText(centerX - w / 2, y, clean, size, bold);
  };

  // Watermark geometry (+35 deg diagonal centered in body below metadata/table)
  const wmText = 'ShopVault';
  const wmSize = 72;
  const wmWidth = estimateTextWidthPt(wmText, wmSize, true);
  const wmRad = (35 * Math.PI) / 180;
  const wmCos = Math.cos(wmRad);
  const wmSin = Math.sin(wmRad);
  const wmTx = pageW / 2 - (wmWidth / 2) * wmCos + (wmSize * 0.35) * wmSin;
  const wmTy = 395 - (wmWidth / 2) * wmSin - (wmSize * 0.35) * wmCos;

  // Header dimensions (slim 80pt banner)
  const headerH = 80;
  const headerY = pageH - headerH; // 762

  // Metadata 2-column cards (generous clearance above Status pill badge)
  const metaGap = 16;
  const metaW = (contentW - metaGap) / 2; // 249.5pt
  const metaH = 128;
  const metaY = headerY - 26 - metaH; // 608
  const leftMetaX = margin;
  const rightMetaX = margin + metaW + metaGap;

  // Status pill geometry inside left card (top = metaY + 27, 11pt below Order Type)
  const badgeFontSize = 7.5;
  const badgeTextW = estimateTextWidthPt(statusLabel, badgeFontSize, true);
  const badgeW = Math.max(60, badgeTextW + 18);
  const badgeH = 16;
  const badgeX = leftMetaX + 80;
  const badgeY = metaY + 11;

  // Table column geometry (sum = 515pt, strictly disjoint!)
  const colProductX = margin; // 40
  const colProductW = 232; // 45.0% -> ends 272
  const colUniqueX = colProductX + colProductW; // 272
  const colUniqueW = 78; // 15.1% -> ends 350
  const colQtyX = colUniqueX + colUniqueW; // 350
  const colQtyW = 41; // 8.0% -> ends 391
  const colUnitX = colQtyX + colQtyW; // 391
  const colUnitW = 82; // 15.9% -> ends 473
  const colTotalX = colUnitX + colUnitW; // 473
  const colTotalW = 82; // 15.9% -> ends 555

  const tableHeaderH = 26;
  const tableHeaderY = metaY - 24 - tableHeaderH;
  const productLines = wrapToMaxLines(input.productName || 'ShopVault Product', colProductW - 20, 9, 2, false);
  const uniqueDisplay = truncateToWidth(uniqueRefRaw, colUniqueW - 10, 8.5, false);
  const itemRowH = productLines.length > 1 ? 48 : 34;
  const itemRowY = tableHeaderY - itemRowH;
  const itemCenterY = itemRowY + itemRowH / 2 - 3;

  // Totals box geometry (right-aligned)
  const totalsW = 246;
  const totalsX = margin + contentW - totalsW; // 309
  const totalsStartY = itemRowY - 26;

  const summaryRows: Array<{ label: string; value: string; muted?: boolean }> = [
    { label: 'Subtotal', value: formatInrPlain(subtotal) },
  ];
  if (fees > 0) {
    summaryRows.push({
      label: feesAdded ? 'Fees / Taxes' : 'Platform Fee (Included)',
      value: feesAdded ? formatSignedInr(fees) : formatInrPlain(fees),
      muted: !feesAdded,
    });
  }
  if (hasAdjustment) {
    summaryRows.push({
      label: adjustment < 0 ? 'Discount / Adjustment' : 'Other Adjustment',
      value: formatSignedInr(adjustment),
      muted: true,
    });
  }

  const grandTotalH = 34;
  const summaryRowsBlockH = summaryRows.length * 18 + 8;
  const grandTotalY = totalsStartY - summaryRowsBlockH - grandTotalH;

  const ops: string[] = [
    // Subtle diagonal watermark behind all content
    'q',
    '/GS1 gs',
    '0.051 0.290 0.184 rg',
    `BT /F2 ${wmSize} Tf ${wmCos.toFixed(4)} ${wmSin.toFixed(4)} ${(-wmSin).toFixed(4)} ${wmCos.toFixed(4)} ${wmTx.toFixed(2)} ${wmTy.toFixed(2)} Tm (${escapePdfText(wmText)}) Tj ET`,
    'Q',

    // Slim deep-emerald header banner + bright emerald bottom rule
    `0.051 0.290 0.184 rg 0 ${headerY} ${pageW} ${headerH} re f`,
    `0.102 0.498 0.294 rg 0 ${headerY - 3} ${pageW} 3 re f`,
    '1 1 1 rg',
    drawText(margin, headerY + 41, 'SHOPVAULT', 21, true),
    '0.816 0.914 0.859 rg',
    drawText(margin, headerY + 22, 'Order Confirmation & Invoice Summary', 9.5, false),
    '1 1 1 rg',
    drawRightText(pageW - margin, headerY + 43, 'INVOICE', 16, true),
    '0.816 0.914 0.859 rg',
    drawRightText(
      pageW - margin,
      headerY + 24,
      truncateToWidth(input.invoiceNumber, 180, 9.5, false),
      9.5,
      false,
    ),

    // Metadata left card (INVOICE DETAILS)
    `0.980 0.984 0.988 rg ${buildRoundedRectPath(leftMetaX, metaY, metaW, metaH, 6)} f`,
    `0.898 0.906 0.922 RG 0.7 w ${buildRoundedRectPath(leftMetaX, metaY, metaW, metaH, 6)} S`,
    '0.431 0.431 0.451 rg',
    drawText(leftMetaX + 14, metaY + metaH - 18, 'INVOICE DETAILS', 7.5, true),
    `0.898 0.906 0.922 RG 0.5 w ${(leftMetaX + 14).toFixed(2)} ${(metaY + metaH - 25).toFixed(2)} m ${(leftMetaX + metaW - 14).toFixed(2)} ${(metaY + metaH - 25).toFixed(2)} l S`,
    '0.431 0.431 0.451 rg',
    drawText(leftMetaX + 14, metaY + metaH - 42, 'Invoice No:', 8.5, false),
    drawText(leftMetaX + 14, metaY + metaH - 58, 'Date:', 8.5, false),
    drawText(leftMetaX + 14, metaY + metaH - 74, 'Order No:', 8.5, false),
    drawText(leftMetaX + 14, metaY + metaH - 90, 'Order Type:', 8.5, false),
    drawText(leftMetaX + 14, metaY + 15.5, 'Status:', 8.5, false),
    '0.114 0.114 0.122 rg',
    drawText(leftMetaX + 80, metaY + metaH - 42, truncateToWidth(input.invoiceNumber, metaW - 92, 8.5, true), 8.5, true),
    drawText(leftMetaX + 80, metaY + metaH - 58, dateStr, 8.5, false),
    drawText(leftMetaX + 80, metaY + metaH - 74, truncateToWidth(input.orderNumber, metaW - 92, 8.5, true), 8.5, true),
    drawText(leftMetaX + 80, metaY + metaH - 90, truncateToWidth(orderTypeLabel, metaW - 92, 8.5, false), 8.5, false),

    // Status pill badge
    `${statusColors.bg} rg ${buildRoundedRectPath(badgeX, badgeY, badgeW, badgeH, 8)} f`,
    `${statusColors.border} RG 0.6 w ${buildRoundedRectPath(badgeX, badgeY, badgeW, badgeH, 8)} S`,
    `${statusColors.fg} rg`,
    drawCenterText(badgeX + badgeW / 2, badgeY + 5.2, statusLabel, badgeFontSize, true),

    // Metadata right card (BUYER DETAILS)
    `0.980 0.984 0.988 rg ${buildRoundedRectPath(rightMetaX, metaY, metaW, metaH, 6)} f`,
    `0.898 0.906 0.922 RG 0.7 w ${buildRoundedRectPath(rightMetaX, metaY, metaW, metaH, 6)} S`,
    '0.431 0.431 0.451 rg',
    drawText(rightMetaX + 14, metaY + metaH - 18, 'BUYER DETAILS', 7.5, true),
    `0.898 0.906 0.922 RG 0.5 w ${(rightMetaX + 14).toFixed(2)} ${(metaY + metaH - 25).toFixed(2)} m ${(rightMetaX + metaW - 14).toFixed(2)} ${(metaY + metaH - 25).toFixed(2)} l S`,
    '0.431 0.431 0.451 rg',
    drawText(rightMetaX + 14, metaY + metaH - 42, 'Name:', 8.5, false),
    drawText(rightMetaX + 14, metaY + metaH - 58, 'Phone:', 8.5, false),
    ...(mediatorLabel ? [drawText(rightMetaX + 14, metaY + metaH - 74, 'Mediator:', 8.5, false)] : []),
    '0.114 0.114 0.122 rg',
    drawText(rightMetaX + 74, metaY + metaH - 42, truncateToWidth(maskedBuyer, metaW - 86, 8.5, true), 8.5, true),
    drawText(rightMetaX + 74, metaY + metaH - 58, maskedPhone, 8.5, false),
    ...(mediatorLabel
      ? [drawText(rightMetaX + 74, metaY + metaH - 74, mediatorLabel, 8.5, false)]
      : []),
    '0.525 0.525 0.545 rg',
    drawText(rightMetaX + 14, metaY + 15.5, 'Buyer details masked for privacy.', 7.5, false),

    // Item Table Header (#F3F4F6)
    `0.953 0.957 0.965 rg ${colProductX} ${tableHeaderY} ${contentW} ${tableHeaderH} re f`,
    `0.820 0.835 0.859 RG 0.7 w ${colProductX} ${tableHeaderY + tableHeaderH} m ${colProductX + contentW} ${tableHeaderY + tableHeaderH} l ${colProductX} ${tableHeaderY} m ${colProductX + contentW} ${tableHeaderY} l S`,
    '0.216 0.255 0.318 rg',
    drawText(colProductX + 10, tableHeaderY + 9, 'ITEM / PRODUCT', 8, true),
    drawCenterText(colUniqueX + colUniqueW / 2, tableHeaderY + 9, 'UNIQUE ID', 8, true),
    drawCenterText(colQtyX + colQtyW / 2, tableHeaderY + 9, 'QTY', 8, true),
    drawRightText(colUnitX + colUnitW - 8, tableHeaderY + 9, 'UNIT', 8, true),
    drawRightText(colTotalX + colTotalW - 10, tableHeaderY + 9, 'TOTAL', 8, true),

    // Item Row Border & Content (dynamic height for 1 or 2 product lines)
    `0.898 0.906 0.922 RG 0.6 w ${colProductX} ${itemRowY} m ${colProductX + contentW} ${itemRowY} l S`,
    `0.898 0.906 0.922 RG 0.5 w ${colProductX} ${itemRowY} m ${colProductX} ${tableHeaderY + tableHeaderH} l ${colProductX + contentW} ${itemRowY} m ${colProductX + contentW} ${tableHeaderY + tableHeaderH} l S`,
    '0.114 0.114 0.122 rg',
    ...(productLines.length > 1
      ? [
          drawText(colProductX + 10, itemRowY + 27, productLines[0], 9, true),
          drawText(colProductX + 10, itemRowY + 14, productLines[1], 9, false),
        ]
      : [drawText(colProductX + 10, itemCenterY, productLines[0], 9, true)]),
    '0.278 0.302 0.349 rg',
    drawCenterText(colUniqueX + colUniqueW / 2, itemCenterY, uniqueDisplay, 8.2, false),
    '0.114 0.114 0.122 rg',
    drawCenterText(colQtyX + colQtyW / 2, itemCenterY, String(qty), 9, false),
    drawRightText(colUnitX + colUnitW - 8, itemCenterY, formatInrPlain(unitPrice), 8.8, false),
    drawRightText(colTotalX + colTotalW - 10, itemCenterY, formatInrPlain(subtotal), 8.8, true),
  ];

  // Totals Breakdown Rows
  summaryRows.forEach((row, idx) => {
    const ry = totalsStartY - idx * 18;
    ops.push(row.muted ? '0.431 0.431 0.451 rg' : '0.278 0.302 0.349 rg');
    ops.push(drawText(totalsX + 12, ry, row.label, 9, false));
    ops.push(row.muted ? '0.431 0.431 0.451 rg' : '0.114 0.114 0.122 rg');
    ops.push(drawRightText(totalsX + totalsW - 12, ry, row.value, 9, !row.muted));
  });

  // Grand Total Highlight Box (emerald)
  ops.push(
    `0.051 0.290 0.184 rg ${buildRoundedRectPath(totalsX, grandTotalY, totalsW, grandTotalH, 6)} f`,
    '1 1 1 rg',
    drawText(totalsX + 14, grandTotalY + 12.5, 'GRAND TOTAL', 9.5, true),
    drawRightText(totalsX + totalsW - 14, grandTotalY + 12, formatInrPlain(totalAmount), 12, true),
  );

  // Subtle transparency note under totals when fees are marked Included
  if (fees > 0 && !feesAdded) {
    ops.push(
      '0.525 0.525 0.545 rg',
      drawRightText(
        totalsX + totalsW - 4,
        grandTotalY - 14,
        'Platform fee is already included in the grand total.',
        7.2,
        false,
      ),
    );
  }

  // Footer
  ops.push(
    `0.898 0.906 0.922 RG 0.7 w ${margin} 98 m ${pageW - margin} 98 l S`,
    '0.114 0.114 0.122 rg',
    drawText(margin, 80, 'Thank you for shopping with ShopVault.', 9, true),
    '0.431 0.431 0.451 rg',
    drawText(margin, 65, `Support: ${truncateToWidth(supportLine, 300, 8, false)}`, 8, false),
    drawText(margin, 51, `Website: ${truncateToWidth(publicAppUrl, 300, 8, false)}`, 8, false),
    drawRightText(pageW - margin, 65, `Generated: ${generatedStr}`, 7.5, false),
    drawRightText(pageW - margin, 51, 'Page 1 of 1', 7.5, false),
    '0.525 0.525 0.545 rg',
    drawCenterText(
      pageW / 2,
      26,
      'This is a computer-generated order confirmation invoice summary.',
      7.5,
      false,
    ),
    // Bottom slim emerald trim bar
    `0.102 0.498 0.294 rg 0 0 ${pageW} 6 re f`,
  );

  const streamContent = ops.join('\n') + '\n';
  const streamLength = Buffer.byteLength(streamContent, 'utf8');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> /ExtGState << /GS1 7 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamLength} >>\nstream\n${streamContent}endstream\nendobj\n`,
    '7 0 obj\n<< /Type /ExtGState /ca 0.045 /CA 0.045 >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

export function buildTextInvoiceSummary(input: InvoicePdfInput): string {
  const uniqueRef = input.productCode?.trim() || input.amazonAsin?.trim() || 'N/A';
  const dateStr = input.invoiceDate.toISOString().slice(0, 10);
  const supportUrl =
    process.env.SUPPORT_WHATSAPP_CONTACT?.trim() ||
    `${getPublicAppUrl()}/user/support`;
  const qty = Math.max(1, Math.floor(Number(input.quantity) || 1));
  const unitPrice = Number.isFinite(input.unitPrice) ? Math.max(0, input.unitPrice) : 0;
  const subtotal = unitPrice * qty;
  const fees = Number.isFinite(input.fees) ? Math.max(0, Number(input.fees)) : 0;
  const totalAmount =
    Number.isFinite(input.totalAmount) && input.totalAmount > 0
      ? input.totalAmount
      : subtotal + (input.feesIncluded ? 0 : fees);
  const feesAdded =
    fees > 0 &&
    input.feesIncluded !== true &&
    (input.feesIncluded === false || Math.abs(totalAmount - (subtotal + fees)) <= 0.05);
  return [
    '🧾 *ShopVault Order Invoice Summary*',
    '',
    `• *Invoice:* ${input.invoiceNumber}`,
    `• *Date:* ${dateStr}`,
    `• *Order No:* ${input.orderNumber}`,
    `• *Product:* ${input.productName}`,
    `• *Unique No:* ${uniqueRef}`,
    `• *Qty:* ${qty}`,
    ...(fees > 0
      ? [
          feesAdded
            ? `• *Fees / Taxes:* ₹${fees.toFixed(2)}`
            : `• *Platform Fee (Included):* ₹${fees.toFixed(2)}`,
        ]
      : []),
    `• *Total:* ₹${totalAmount.toFixed(2)}`,
    `• *Status:* ${input.status}`,
    ...(input.invoiceUrl ? ['', '📄 *Invoice PDF:*', input.invoiceUrl] : []),
    '',
    '💬 *Support:*',
    supportUrl,
  ].join('\n');
}
