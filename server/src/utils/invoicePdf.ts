import { getPublicAppUrl } from './appUrl';

export interface InvoicePdfInput {
  invoiceNumber: string;
  invoiceDate: Date;
  orderNumber: string;
  orderKind: 'ORDER' | 'DIRECT_ORDER';
  buyerName?: string | null;
  buyerPhone: string;
  productName: string;
  productCode?: string | null;
  amazonAsin?: string | null;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  fees?: number;
  status: string;
  supportContact?: string | null;
  invoiceUrl?: string | null;
}

function escapePdfText(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatInrPlain(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return `Rs. ${safe.toFixed(2)}`;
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
 * Dependency-free single-page PDF 1.4 invoice generator (Helvetica / Helvetica-Bold).
 * Returns a valid PDF Buffer ready for base64 upload via OpenWA send-document.
 */
export function generateInvoicePdfBuffer(input: InvoicePdfInput): Buffer {
  const qty = Math.max(1, Math.floor(Number(input.quantity) || 1));
  const unitPrice = Number.isFinite(input.unitPrice) ? Math.max(0, input.unitPrice) : 0;
  const fees = Number.isFinite(input.fees) ? Math.max(0, Number(input.fees)) : 0;
  const totalAmount =
    Number.isFinite(input.totalAmount) && input.totalAmount > 0
      ? input.totalAmount
      : unitPrice * qty + fees;

  const dateStr = input.invoiceDate.toISOString().slice(0, 10);
  const uniqueRef = input.productCode?.trim() || input.amazonAsin?.trim() || 'N/A';
  const supportLine =
    input.supportContact?.trim() ||
    process.env.SUPPORT_WHATSAPP_CONTACT?.trim() ||
    `${getPublicAppUrl()}/user/support`;
  const maskedBuyer = maskBuyerName(input.buyerName);
  const maskedPhone = maskPhoneForPrivacy(input.buyerPhone);

  const productTitle = escapePdfText(input.productName).slice(0, 58) || 'ShopVault Product';

  const drawText = (x: number, y: number, text: string, size = 10, bold = false): string =>
    `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td (${escapePdfText(text)}) Tj ET`;

  const lines: string[] = [
    // Header accent bar
    '0.102 0.498 0.294 rg 0 742 595 100 re f',
    '1 1 1 rg',
    drawText(40, 796, 'SHOPVAULT', 24, true),
    drawText(40, 774, 'Order Confirmation & Invoice Summary', 11, false),
    drawText(415, 796, 'INVOICE', 18, true),
    drawText(415, 774, input.invoiceNumber, 10, false),

    // Dark ink body
    '0.114 0.114 0.122 rg',
    drawText(40, 706, 'INVOICE DETAILS', 9, true),
    drawText(40, 688, `Invoice No: ${input.invoiceNumber}`, 10, false),
    drawText(40, 672, `Date: ${dateStr}`, 10, false),
    drawText(40, 656, `Order No: ${input.orderNumber}`, 10, false),
    drawText(40, 640, `Order Type: ${input.orderKind === 'DIRECT_ORDER' ? 'Direct Order (Fixed Store)' : 'Deal Order'}`, 10, false),
    drawText(40, 624, `Status: ${input.status}`, 10, true),

    drawText(330, 706, 'BUYER DETAILS', 9, true),
    drawText(330, 688, `Name: ${maskedBuyer}`, 10, false),
    drawText(330, 672, `Phone: ${maskedPhone}`, 10, false),

    // Table header
    '0.95 0.95 0.96 rg 40 572 515 26 re f',
    '0.114 0.114 0.122 rg',
    drawText(48, 581, 'ITEM / PRODUCT', 9, true),
    drawText(300, 581, 'UNIQUE ID', 9, true),
    drawText(385, 581, 'QTY', 9, true),
    drawText(425, 581, 'UNIT', 9, true),
    drawText(495, 581, 'TOTAL', 9, true),

    // Row divider
    '0.88 0.88 0.90 RG 0.5 w 40 536 m 555 536 l S',
    '0.114 0.114 0.122 rg',
    drawText(48, 550, productTitle, 9, false),
    drawText(300, 550, uniqueRef, 9, false),
    drawText(390, 550, String(qty), 9, false),
    drawText(425, 550, formatInrPlain(unitPrice), 9, false),
    drawText(495, 550, formatInrPlain(unitPrice * qty), 9, false),

    // Totals block
    ...(fees > 0 ? [drawText(370, 504, `Fees / Taxes: ${formatInrPlain(fees)}`, 10, false)] : []),
    '0.102 0.498 0.294 rg 360 462 195 30 re f',
    '1 1 1 rg',
    drawText(372, 473, `TOTAL: ${formatInrPlain(totalAmount)}`, 12, true),

    // Footer
    '0.88 0.88 0.90 RG 0.5 w 40 120 m 555 120 l S',
    '0.431 0.431 0.451 rg',
    drawText(40, 100, 'Thank you for shopping with ShopVault.', 10, true),
    drawText(40, 82, `Support: ${supportLine}`, 9, false),
    drawText(40, 66, 'This is a computer-generated order confirmation invoice summary.', 8, false),
  ];

  const streamContent = lines.join('\n') + '\n';
  const streamLength = Buffer.byteLength(streamContent, 'utf8');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamLength} >>\nstream\n${streamContent}endstream\nendobj\n`,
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
  const fees = Number.isFinite(input.fees) ? Math.max(0, Number(input.fees)) : 0;
  const totalAmount = Number.isFinite(input.totalAmount) ? Math.max(0, input.totalAmount) : 0;
  return [
    '🧾 *ShopVault Order Invoice Summary*',
    '',
    `• *Invoice:* ${input.invoiceNumber}`,
    `• *Date:* ${dateStr}`,
    `• *Order No:* ${input.orderNumber}`,
    `• *Product:* ${input.productName}`,
    `• *Unique No:* ${uniqueRef}`,
    `• *Qty:* ${Math.max(1, Math.floor(Number(input.quantity) || 1))}`,
    ...(fees > 0 ? [`• *Deal / Platform Fee:* ₹${fees.toFixed(2)}`] : []),
    `• *Total:* ₹${totalAmount.toFixed(2)}`,
    `• *Status:* ${input.status}`,
    ...(input.invoiceUrl ? ['', '📄 *Invoice PDF:*', input.invoiceUrl] : []),
    '',
    '💬 *Support:*',
    supportUrl,
  ].join('\n');
}
