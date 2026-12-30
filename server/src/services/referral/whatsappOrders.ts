import crypto from 'crypto';
import { prisma } from '../../prisma';
import { normalizeAmazonAsin } from '../../utils/amazonLinkResolver';
import {
  buildTextInvoiceSummary,
  generateInvoicePdfBuffer,
  maskBuyerName,
  maskPhoneForPrivacy,
  type InvoicePdfInput,
} from '../../utils/invoicePdf';
import {
  resolveAbsoluteAssetUrl,
  resolveProductImageUrl,
} from '../../utils/productImage';
import {
  getLast10Digits,
  phonesMatchStrictOrIndianLast10,
} from '../../utils/referral/phone';
import {
  isRecipientTimelocked,
  sendWhatsAppDocument,
  sendWhatsAppImage,
  sendWhatsAppText,
  setWhatsappTimelockAlertHandler,
} from './whatsappSender';

const DEFAULT_PUBLIC_APP_URL = 'https://shopvault-two.vercel.app';
const PRODUCT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ONE_HOUR_MS = 60 * 60 * 1000;

export type IssueIntentKind =
  | 'exchange'
  | 'return'
  | 'empty_box'
  | 'missing_item'
  | 'wrong_product'
  | 'damaged'
  | 'refund'
  | 'complaint'
  | 'human_support';

function getPublicAppUrl(): string {
  const raw = String(process.env.PUBLIC_APP_URL ?? '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(raw) ? raw : DEFAULT_PUBLIC_APP_URL;
}

function isOrderConfirmEnabled(): boolean {
  const raw = String(process.env.WHATSAPP_ORDER_CONFIRM_ENABLED ?? 'true')
    .trim()
    .toLowerCase();
  return raw !== 'false' && raw !== '0';
}

function getOrderConfirmReminderHours(): number {
  const raw = Number(process.env.WHATSAPP_ORDER_CONFIRM_REMINDER_HOURS ?? 2);
  return Number.isFinite(raw) && raw > 0 ? raw : 2;
}

function sanitizeWaText(raw: string | null | undefined, maxLen = 80): string {
  return String(raw ?? '')
    .replace(/[*_~`\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Generates a collision-safe human-readable public product code (SV-XXXXXX).
 */
export async function generateUniqueProductCode(): Promise<string> {
  for (let attempt = 0; attempt < 15; attempt++) {
    const bytes = crypto.randomBytes(6);
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += PRODUCT_CODE_ALPHABET[bytes[i] % PRODUCT_CODE_ALPHABET.length];
    }
    const candidate = `SV-${suffix}`;
    const existing = await prisma.product.findUnique({
      where: { productCode: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
  }
  return `SV-${crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6)}`;
}

export async function notifyAdminsForWhatsappAlert(params: {
  title: string;
  message: string;
  type:
    | 'WHATSAPP_SUPPORT_ESCALATION'
    | 'WHATSAPP_SELLER_ISSUE_ALERT'
    | 'WHATSAPP_SELLER_ALERT_MISSING';
}): Promise<number> {
  try {
    const admins = await prisma.user.findMany({
      where: { role: { in: ['admin', 'ADMIN'] } },
      select: { id: true },
    });
    if (admins.length === 0) return 0;
    await prisma.notification.createMany({
      data: admins.map((a) => ({
        userId: a.id,
        title: params.title.slice(0, 140),
        message: params.message.slice(0, 900),
        type: params.type,
      })),
    });
    return admins.length;
  } catch (err) {
    console.warn('[whatsapp-admin-alert-failed]', {
      type: params.type,
      reason: err instanceof Error ? err.message.slice(0, 80) : 'unknown',
    });
    return 0;
  }
}

setWhatsappTimelockAlertHandler(({ provider, cooldownHours, reason }) => {
  void notifyAdminsForWhatsappAlert({
    title: 'WhatsApp Temporarily Limited (Timelock)',
    message: `Outbound ${provider} messaging hit a new-chat timelock (${reason}). New-chat sends are paused per recipient for ${cooldownHours}h; pending confirmations, reminders, and digests remain queued for retry.`,
    type: 'WHATSAPP_SUPPORT_ESCALATION',
  });
});

export function extractOrderNumberFromText(text: string): string | null {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const cmdMatch = raw.match(/^(?:ORDER|STATUS|TRACK)\b[\s:#,-]+([A-Z0-9-]{6,32})/i);
  if (cmdMatch?.[1]) return cmdMatch[1].trim().toUpperCase();
  const amazonMatch = raw.match(/\b(\d{3}-\d{7}-\d{7})\b/);
  if (amazonMatch?.[1]) return amazonMatch[1];
  const directMatch = raw.match(/\b(SV-DIR-[A-Z0-9-]+)\b/i);
  if (directMatch?.[1]) return directMatch[1].toUpperCase();
  const medMatch = raw.match(/\b(MED-\d{5,10})\b/i);
  if (medMatch?.[1]) return medMatch[1].toUpperCase();
  return null;
}

export function extractProductCodeFromText(text: string): string | null {
  const match = String(text ?? '').match(/\b(SV-[A-HJ-NP-Z2-9]{6})\b/i);
  if (!match?.[1]) return null;
  const candidate = match[1].toUpperCase();
  if (candidate.startsWith('SV-DIR')) return null;
  return candidate;
}

export function detectIssueOrSupportIntent(text: string): {
  isIssue: boolean;
  kind: IssueIntentKind;
  label: string;
} | null {
  const lower = String(text ?? '').toLowerCase().trim();
  if (!lower) return null;
  if (/\bempty\s*box\b/.test(lower)) return { isIssue: true, kind: 'empty_box', label: 'Empty Box' };
  if (/\bmissing\s*(?:item|product|part)\b|\bitem\s*missing\b/.test(lower))
    return { isIssue: true, kind: 'missing_item', label: 'Missing Item' };
  if (/\bwrong\s*(?:item|product|order|size|color)\b/.test(lower))
    return { isIssue: true, kind: 'wrong_product', label: 'Wrong Product' };
  if (/\bdamaged|broken|defective\b/.test(lower))
    return { isIssue: true, kind: 'damaged', label: 'Damaged / Defective' };
  if (/\bexchange|replace(?:ment)?\b/.test(lower))
    return { isIssue: true, kind: 'exchange', label: 'Exchange Request' };
  if (/\breturn\s*(?:order|item|product|request)?\b/.test(lower))
    return { isIssue: true, kind: 'return', label: 'Return Request' };
  if (/\brefund\b/.test(lower))
    return { isIssue: true, kind: 'refund', label: 'Refund Request' };
  if (/\bcomplaint|fraud|scam|issue\s+with\s+(?:my\s+)?order\b/.test(lower))
    return { isIssue: true, kind: 'complaint', label: 'Complaint' };
  if (
    /\b(?:human|agent|representative|executive|customer\s*care|support\s*team|talk\s+to\s+(?:someone|admin|human|agent)|help\s*desk|escalate)\b/.test(
      lower,
    )
  ) {
    return { isIssue: false, kind: 'human_support', label: 'Support Request' };
  }
  return null;
}

export function buildSupportEscalationReply(dashboardUrl: string): string {
  const supportUrl = `${getPublicAppUrl()}/user/support`;
  return [
    '🛟 *Support Request Received*',
    '',
    'An agent will respond to you soon.',
    '',
    '• *Track / raise ticket:*',
    supportUrl,
    '',
    '📊 *Dashboard:*',
    dashboardUrl,
  ].join('\n');
}

export async function handleCriticalSupportEscalation(params: {
  senderPhone: string;
  replyTo: string;
  messageText: string;
  reasonLabel: string;
  dashboardUrl: string;
}): Promise<{ repliesSent: number; adminsNotified: number }> {
  const maskedPhone = maskPhoneForPrivacy(params.senderPhone);
  const summary = sanitizeWaText(params.messageText, 180) || '(empty message)';
  const timestamp = new Date().toISOString();

  const adminsNotified = await notifyAdminsForWhatsappAlert({
    title: `WhatsApp ${params.reasonLabel}`,
    message: `Sender: ${maskedPhone} | Time: ${timestamp} | Summary: "${summary}"`,
    type: 'WHATSAPP_SUPPORT_ESCALATION',
  });

  const sendRes = await sendWhatsAppText(
    params.replyTo,
    buildSupportEscalationReply(params.dashboardUrl),
  );
  return { repliesSent: sendRes.ok ? 1 : 0, adminsNotified };
}

/**
 * Privacy-checked order lookup supporting both Order (orderId) and DirectOrder (orderNumber).
 * Only returns details if senderPhone matches the order's registered phone (last 10 digits).
 */
export async function lookupOrderStatusForWhatsapp(params: {
  orderNumber: string;
  senderPhone: string;
  replyTo: string;
}): Promise<{ found: boolean; authorized: boolean; repliesSent: number }> {
  const publicAppUrl = getPublicAppUrl();
  const supportUrl = `${publicAppUrl}/user/support`;
  const cleanOrderNo = params.orderNumber.trim();

  const mismatchMsg = [
    '🔒 *Order Verification Required*',
    '',
    'Unable to verify this order from this WhatsApp number.',
    '',
    'Please message from your registered order phone number or contact support:',
    supportUrl,
    '',
    'Format: *ORDER <order number>*',
  ].join('\n');

  // 1) Check DirectOrder (unique orderNumber)
  const directOrder = await prisma.directOrder.findUnique({
    where: { orderNumber: cleanOrderNo.toUpperCase() },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          productCode: true,
          amazonAsin: true,
        },
      },
      user: { select: { phone: true } },
    },
  });

  if (directOrder) {
    const allowed =
      phonesMatchStrictOrIndianLast10(params.senderPhone, directOrder.phone) ||
      Boolean(directOrder.user?.phone && phonesMatchStrictOrIndianLast10(params.senderPhone, directOrder.user.phone));
    if (!allowed) {
      const r = await sendWhatsAppText(params.replyTo, mismatchMsg);
      return { found: true, authorized: false, repliesSent: r.ok ? 1 : 0 };
    }
    const uniqueRef =
      directOrder.product?.productCode ||
      directOrder.product?.amazonAsin ||
      directOrder.productId;
    const msg = [
      '📦 *ShopVault Order Status*',
      '',
      `• *Order No:* ${directOrder.orderNumber}`,
      `• *Product:* ${sanitizeWaText(directOrder.product?.name, 60)}`,
      `• *Unique No:* ${uniqueRef}`,
      `• *Qty:* ${directOrder.quantity} | *Total:* ₹${directOrder.totalAmount.toFixed(2)}`,
      `• *Status:* ${directOrder.status}`,
      `• *Ordered:* ${directOrder.createdAt.toISOString().slice(0, 10)}`,
      '',
      '📊 *My Orders:*',
      `${publicAppUrl}/user/orders`,
    ].join('\n');
    const r = await sendWhatsAppText(params.replyTo, msg);
    return { found: true, authorized: true, repliesSent: r.ok ? 1 : 0 };
  }

  // 2) Check normal Order (orderId)
  const order = await prisma.order.findFirst({
    where: { orderId: { equals: cleanOrderNo, mode: 'insensitive' } },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          productCode: true,
          amazonAsin: true,
        },
      },
      user: { select: { phone: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!order) {
    const notFoundMsg = [
      '🔎 *Order Not Found*',
      '',
      `No order matched *${sanitizeWaText(cleanOrderNo, 32)}*.`,
      '',
      'Please check the exact order number and retry:',
      '• *ORDER 407-1234567-1234567*',
      '• *ORDER SV-DIR-XXXXXX*',
      '',
      '💬 *Support:*',
      supportUrl,
    ].join('\n');
    const r = await sendWhatsAppText(params.replyTo, notFoundMsg);
    return { found: false, authorized: false, repliesSent: r.ok ? 1 : 0 };
  }

  const allowed =
    phonesMatchStrictOrIndianLast10(params.senderPhone, order.whatsappNumber) ||
    Boolean(order.forUserPhone && phonesMatchStrictOrIndianLast10(params.senderPhone, order.forUserPhone)) ||
    Boolean(order.user?.phone && phonesMatchStrictOrIndianLast10(params.senderPhone, order.user.phone));

  if (!allowed) {
    const r = await sendWhatsAppText(params.replyTo, mismatchMsg);
    return { found: true, authorized: false, repliesSent: r.ok ? 1 : 0 };
  }

  const uniqueRef =
    order.product?.productCode ||
    order.product?.amazonAsin ||
    order.productId;
  const msg = [
    '📦 *ShopVault Order Status*',
    '',
    `• *Order No:* ${order.orderId || order.id.slice(-6)}`,
    `• *Product:* ${sanitizeWaText(order.product?.name, 60)}`,
    `• *Unique No:* ${uniqueRef}`,
    `• *Amount:* ₹${Number(order.orderAmount || 0).toFixed(2)}`,
    `• *Order Status:* ${order.status}`,
    `• *Verification:* ${order.adminVerificationStatus}`,
    `• *Ordered:* ${order.orderDate || order.createdAt.toISOString().slice(0, 10)}`,
    '',
    '📊 *My Orders:*',
    `${publicAppUrl}/user/orders`,
  ].join('\n');
  const r = await sendWhatsAppText(params.replyTo, msg);
  return { found: true, authorized: true, repliesSent: r.ok ? 1 : 0 };
}

function resolveProductThumbnailUrl(
  product: { id: string; imageUrl: string; updatedAt: Date },
  reqBaseUrl?: string,
): string | null {
  const raw = typeof product.imageUrl === 'string' ? product.imageUrl.trim() : '';
  if (!raw || raw.toLowerCase().startsWith('data:')) return null;
  const resolved = resolveProductImageUrl(product.id, raw, product.updatedAt);
  if (!resolved || resolved.toLowerCase().startsWith('data:')) return null;
  const cleanBase = reqBaseUrl ? reqBaseUrl.replace(/\/+$/, '') : '';
  const abs = resolved.startsWith('http')
    ? resolved
    : resolved.startsWith('/') && cleanBase
      ? `${cleanBase}${resolved}`
      : resolveAbsoluteAssetUrl(resolved);
  return /^https?:\/\//i.test(abs) ? abs : null;
}

/**
 * Handles buyer issue reports: acknowledges buyer, alerts admins, and automatically
 * notifies the brand's sellerWhatsAppNumber with thumbnail + product code/ASIN if available.
 */
export async function handleIssueReportAndSellerAlert(params: {
  senderPhone: string;
  replyTo: string;
  messageText: string;
  issueLabel: string;
  reqBaseUrl?: string;
}): Promise<{ buyerRepliesSent: number; sellerNotified: boolean; adminsNotified: number }> {
  const publicAppUrl = getPublicAppUrl();
  const supportUrl = `${publicAppUrl}/user/support`;
  const orderNumber = extractOrderNumberFromText(params.messageText);
  const productCodeHint = extractProductCodeFromText(params.messageText);
  const maskedBuyer = maskPhoneForPrivacy(params.senderPhone);
  const summary = sanitizeWaText(params.messageText, 180);

  let matchedProduct: {
    id: string;
    name: string;
    imageUrl: string;
    productCode: string | null;
    amazonAsin: string | null;
    updatedAt: Date;
    brand: { name: string; sellerWhatsappNumber: string | null } | null;
  } | null = null;
  let resolvedOrderLabel = orderNumber || 'Not specified';

  if (orderNumber) {
    const directOrder = await prisma.directOrder.findUnique({
      where: { orderNumber: orderNumber.toUpperCase() },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            imageUrl: true,
            productCode: true,
            amazonAsin: true,
            updatedAt: true,
            brand: { select: { name: true, sellerWhatsappNumber: true } },
          },
        },
      },
    });
    if (directOrder && phonesMatchStrictOrIndianLast10(params.senderPhone, directOrder.phone)) {
      matchedProduct = directOrder.product;
      resolvedOrderLabel = directOrder.orderNumber;
    } else {
      const order = await prisma.order.findFirst({
        where: { orderId: { equals: orderNumber, mode: 'insensitive' } },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              productCode: true,
              amazonAsin: true,
              updatedAt: true,
              brand: { select: { name: true, sellerWhatsappNumber: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (order && phonesMatchStrictOrIndianLast10(params.senderPhone, order.whatsappNumber)) {
        matchedProduct = order.product;
        resolvedOrderLabel = order.orderId || order.id.slice(-6);
      }
    }
  }

  if (!matchedProduct && productCodeHint) {
    matchedProduct = await prisma.product.findUnique({
      where: { productCode: productCodeHint },
      select: {
        id: true,
        name: true,
        imageUrl: true,
        productCode: true,
        amazonAsin: true,
        updatedAt: true,
        brand: { select: { name: true, sellerWhatsappNumber: true } },
      },
    });
  }

  const sellerPhone = matchedProduct?.brand?.sellerWhatsappNumber?.trim() || '';
  let sellerNotified = false;

  if (matchedProduct && sellerPhone) {
    const uniqueRef =
      matchedProduct.productCode ||
      normalizeAmazonAsin(matchedProduct.amazonAsin) ||
      matchedProduct.id;
    const sellerMsg = [
      '⚠️ *ShopVault Seller Issue Alert*',
      '',
      `• *Issue:* ${params.issueLabel}`,
      `• *Order No:* ${resolvedOrderLabel}`,
      `• *Product:* ${sanitizeWaText(matchedProduct.name, 70)}`,
      `• *Unique No:* ${uniqueRef}`,
      `• *Buyer Contact:* ${maskedBuyer}`,
      `• *Details:* ${summary}`,
      '',
      'Please review and respond promptly to support resolution.',
    ].join('\n');

    const thumbUrl = resolveProductThumbnailUrl(matchedProduct, params.reqBaseUrl);
    if (thumbUrl) {
      const imgRes = await sendWhatsAppImage(sellerPhone, thumbUrl, sellerMsg);
      sellerNotified = imgRes.ok;
    }
    if (!sellerNotified) {
      const txtRes = await sendWhatsAppText(sellerPhone, sellerMsg);
      sellerNotified = txtRes.ok;
    }
  }

  const alertType = sellerNotified
    ? 'WHATSAPP_SELLER_ISSUE_ALERT'
    : 'WHATSAPP_SELLER_ALERT_MISSING';
  const adminsNotified = await notifyAdminsForWhatsappAlert({
    title: sellerNotified
      ? `Seller Alerted: ${params.issueLabel}`
      : `Issue Needs Admin Action: ${params.issueLabel}`,
    message: `Order: ${resolvedOrderLabel} | Buyer: ${maskedBuyer} | Product: ${matchedProduct?.productCode || matchedProduct?.name || 'Unknown'} | Seller WA: ${sellerNotified ? 'SENT' : 'MISSING/FAILED'} | Summary: "${summary}"`,
    type: alertType,
  });

  const buyerMsg = [
    `🛠️ *${params.issueLabel} Received*`,
    '',
    'An agent will respond to you soon.',
    ...(resolvedOrderLabel !== 'Not specified' ? [`• *Order No:* ${resolvedOrderLabel}`] : []),
    '',
    'If you have not shared it yet, please reply with:',
    '• *ORDER <order number>*',
    '',
    '💬 *Support Desk:*',
    supportUrl,
  ].join('\n');
  const buyerRes = await sendWhatsAppText(params.replyTo, buyerMsg);

  return {
    buyerRepliesSent: buyerRes.ok ? 1 : 0,
    sellerNotified,
    adminsNotified,
  };
}

export function isSpecialDealCategory(
  dealCategory?: string | null,
): 'EMPTY_BOX' | 'EXCHANGE' | null {
  const norm = String(dealCategory ?? '').trim().toUpperCase();
  if (norm === 'EMPTY_BOX') return 'EMPTY_BOX';
  if (norm === 'EXCHANGE') return 'EXCHANGE';
  return null;
}

export function isExcludedConfirmationOrder(params: {
  dealCategory?: string | null;
  dealType?: string | null;
  dealModel?: string | null;
  status?: string | null;
}): boolean {
  if (isSpecialDealCategory(params.dealCategory)) return true;
  const combined = [
    params.dealCategory,
    params.dealType,
    params.dealModel,
    params.status,
  ]
    .filter(Boolean)
    .join(' ')
    .toUpperCase();
  return /(?:^|[\s_-])(?:EMPTY[\s_-]*BOX|EXCHANGE|RETURN|REFUND|CANCEL|DECLINE|ISSUE|COMPLAINT)/.test(
    combined,
  );
}

export function isOrderPlacementIntent(text: string): boolean {
  const lower = String(text ?? '').toLowerCase().trim();
  if (!lower) return false;
  return /\b(?:place\s+(?:an?\s+)?order|book\s+(?:an?\s+)?order|create\s+(?:an?\s+)?order|order\s+for\s+me|take\s+my\s+order|checkout\s+on\s+whatsapp|buy\s+on\s+whatsapp|confirm\s+my\s+order\s+here)\b/.test(
    lower,
  );
}

export function buildWebsiteOrderOnlyReply(browseUrl: string): string {
  return [
    '🌐 *Place Orders on ShopVault Website*',
    '',
    'Orders are placed only on the ShopVault website — not on WhatsApp.',
    '',
    '• *Browse & order directly:*',
    browseUrl,
    '',
    '• *Check a product first:* send *BUY <product name or Product Code>*',
    '• *Track an order:* send *ORDER <order number>*',
  ].join('\n');
}

/**
 * Fires immediately (24/7, non-blocking) when a website order is placed for an
 * EMPTY_BOX or EXCHANGE deal:
 * - Sends a clean WhatsApp alert (with product thumbnail if available) to Brand.sellerWhatsappNumber.
 * - Creates a short Admin Notification ("Seller notified" or "SELLER WHATSAPP MISSING for order <no>").
 * - Sends ZERO WhatsApp messages to the buyer.
 */
export async function notifySellerForSpecialDealOrder(params: {
  orderKind: 'ORDER' | 'DIRECT_ORDER';
  orderRecordId: string;
  orderNumber: string;
  productId: string;
  dealCategory: 'EMPTY_BOX' | 'EXCHANGE';
  buyerName?: string | null;
  buyerPhone?: string | null;
  quantity: number;
  orderAmount: number;
  reqBaseUrl?: string;
}): Promise<{ sellerNotified: boolean; adminsNotified: number; reason?: string }> {
  const product = await prisma.product.findUnique({
    where: { id: params.productId },
    select: {
      id: true,
      name: true,
      imageUrl: true,
      productCode: true,
      amazonAsin: true,
      updatedAt: true,
      brand: { select: { name: true, sellerWhatsappNumber: true } },
    },
  });

  const dealLabel = params.dealCategory === 'EMPTY_BOX' ? 'EMPTY BOX' : 'EXCHANGE';
  const dealTitle = params.dealCategory === 'EMPTY_BOX' ? 'Empty Box' : 'Exchange';
  const headerIcon = params.dealCategory === 'EMPTY_BOX' ? '📦' : '🔄';
  const productName = sanitizeWaText(product?.name, 70) || 'ShopVault Deal';
  const uniqueRef =
    product?.productCode?.trim() ||
    normalizeAmazonAsin(product?.amazonAsin) ||
    params.productId;
  const maskedBuyerName = maskBuyerName(params.buyerName);
  const maskedBuyerPhone = maskPhoneForPrivacy(params.buyerPhone);
  const qty = Math.max(1, Math.floor(params.quantity || 1));
  const amountStr = `₹${Number(params.orderAmount || 0).toFixed(2)}`;
  const adminLink = `${getPublicAppUrl()}/admin/dashboard`;
  const sellerPhone = product?.brand?.sellerWhatsappNumber?.trim() || '';

  let sellerNotified = false;
  let reason: string | undefined;

  if (!sellerPhone) {
    reason = 'seller-whatsapp-missing';
  } else {
    const sellerMsg = [
      `${headerIcon} *New ${dealTitle} Order on ShopVault*`,
      '',
      `New ${dealTitle} order on ShopVault.`,
      '',
      `• *Order No:* ${params.orderNumber}`,
      `• *Deal Type:* ${dealLabel}`,
      `• *Product:* ${productName}`,
      `• *Unique No:* ${uniqueRef}`,
      `• *Qty / Amount:* ${qty} | ${amountStr}`,
      `• *Buyer:* ${maskedBuyerName} (${maskedBuyerPhone})`,
      '',
      '🔗 *Admin Portal:*',
      adminLink,
    ].join('\n');

    const thumbUrl = product ? resolveProductThumbnailUrl(product, params.reqBaseUrl) : null;
    if (thumbUrl) {
      const imgRes = await sendWhatsAppImage(sellerPhone, thumbUrl, sellerMsg);
      sellerNotified = imgRes.ok;
    }
    if (!sellerNotified) {
      const txtRes = await sendWhatsAppText(sellerPhone, sellerMsg);
      sellerNotified = txtRes.ok;
      if (!txtRes.ok) reason = 'seller-whatsapp-send-failed';
    }
  }

  const adminsNotified = await notifyAdminsForWhatsappAlert({
    title: sellerNotified
      ? `New ${dealTitle} Order (#${params.orderNumber})`
      : `SELLER WHATSAPP MISSING for order ${params.orderNumber}`,
    message: sellerNotified
      ? `${dealTitle} · ${productName} · #${params.orderNumber} · Seller notified.`
      : `${dealTitle} · ${productName} · SELLER WHATSAPP MISSING for order ${params.orderNumber}.`,
    type: sellerNotified
      ? 'WHATSAPP_SELLER_ISSUE_ALERT'
      : 'WHATSAPP_SELLER_ALERT_MISSING',
  });

  return { sellerNotified, adminsNotified, ...(reason ? { reason } : {}) };
}

/**
 * Records a pending WhatsApp order confirmation and sends the buyer a request
 * asking to reply *OK* or *ACCEPTED*. Strictly skips EMPTY_BOX / EXCHANGE / return /
 * refund / cancelled / issue orders.
 */
export async function createAndSendOrderConfirmation(params: {
  orderKind: 'ORDER' | 'DIRECT_ORDER';
  orderRecordId: string;
  orderNumber: string;
  buyerPhone: string;
  buyerName?: string | null;
  productName: string;
  productCode?: string | null;
  amazonAsin?: string | null;
  dealCategory?: string | null;
  dealType?: string | null;
  dealModel?: string | null;
  status?: string | null;
  unitPrice: number;
  quantity: number;
  totalAmount: number;
}): Promise<{ created: boolean; sent: boolean; skippedReason?: string }> {
  if (!isOrderConfirmEnabled()) {
    return { created: false, sent: false, skippedReason: 'disabled' };
  }
  if (
    isExcludedConfirmationOrder({
      dealCategory: params.dealCategory,
      dealType: params.dealType,
      dealModel: params.dealModel,
      status: params.status,
    })
  ) {
    return { created: false, sent: false, skippedReason: 'excluded-order-type' };
  }
  const last10 = getLast10Digits(params.buyerPhone);
  if (last10.length !== 10) {
    return { created: false, sent: false, skippedReason: 'invalid-phone' };
  }

  const record = await prisma.whatsappOrderConfirmation.upsert({
    where: {
      orderKind_orderRecordId: {
        orderKind: params.orderKind,
        orderRecordId: params.orderRecordId,
      },
    },
    create: {
      orderKind: params.orderKind,
      orderRecordId: params.orderRecordId,
      orderNumber: params.orderNumber,
      buyerPhone: params.buyerPhone.trim(),
      buyerName: params.buyerName?.trim() || null,
      productName: params.productName.slice(0, 120),
      productCode: params.productCode?.trim() || null,
      amazonAsin: params.amazonAsin?.trim() || null,
      unitPrice: Number.isFinite(params.unitPrice) ? params.unitPrice : 0,
      quantity: Math.max(1, Math.floor(params.quantity || 1)),
      totalAmount: Number.isFinite(params.totalAmount) ? params.totalAmount : 0,
      status: 'PENDING',
      requestSentAt: new Date(),
    },
    update: {},
  });

  const displayName = sanitizeWaText(params.buyerName, 40) || 'there';
  const uniqueRef = params.productCode?.trim() || params.amazonAsin?.trim() || 'N/A';
  const msg = [
    '✅ *Confirm Your ShopVault Order*',
    '',
    `Hi *${displayName}*,`,
    'Please confirm your order details below:',
    '',
    `• *Order No:* ${params.orderNumber}`,
    `• *Product:* ${sanitizeWaText(params.productName, 60)}`,
    `• *Unique No:* ${uniqueRef}`,
    `• *Qty:* ${Math.max(1, Math.floor(params.quantity || 1))}`,
    `• *Total:* ₹${Number(params.totalAmount || 0).toFixed(2)}`,
    '',
    'Reply *OK* or *ACCEPTED* to confirm and receive your invoice PDF.',
  ].join('\n');

  const sendRes = await sendWhatsAppText(params.buyerPhone, msg);
  if (sendRes.timelocked) {
    return { created: Boolean(record?.id), sent: false, skippedReason: 'timelocked' };
  }
  return { created: Boolean(record?.id), sent: sendRes.ok };
}

export function parseOrderConfirmationDecision(text: string): 'CONFIRM' | 'DECLINE' | null {
  const clean = String(text ?? '')
    .trim()
    .replace(/[.!👍✅]+$/g, '')
    .trim()
    .toUpperCase();
  if (['OK', 'OKAY', 'ACCEPTED', 'ACCEPT', 'CONFIRM', 'CONFIRMED', 'YES'].includes(clean)) {
    return 'CONFIRM';
  }
  if (['CANCEL', 'DECLINE', 'REJECT', 'NO'].includes(clean)) {
    return 'DECLINE';
  }
  return null;
}

async function sendOrderInvoiceAsync(record: {
  id: string;
  orderKind: string;
  orderNumber: string;
  buyerPhone: string;
  buyerName: string | null;
  productName: string;
  productCode: string | null;
  amazonAsin: string | null;
  unitPrice: number;
  quantity: number;
  totalAmount: number;
}, replyTo: string): Promise<'SENT_PDF' | 'SENT_TEXT_FALLBACK' | 'FAILED'> {
  const invoiceInput: InvoicePdfInput = {
    invoiceNumber: `INV-${record.orderNumber.slice(-10).replace(/[^A-Z0-9-]/gi, '').toUpperCase() || record.id.slice(-6).toUpperCase()}`,
    invoiceDate: new Date(),
    orderNumber: record.orderNumber,
    orderKind: record.orderKind === 'DIRECT_ORDER' ? 'DIRECT_ORDER' : 'ORDER',
    buyerName: record.buyerName,
    buyerPhone: record.buyerPhone,
    productName: record.productName,
    productCode: record.productCode,
    amazonAsin: record.amazonAsin,
    quantity: record.quantity,
    unitPrice: record.unitPrice,
    totalAmount: record.totalAmount,
    status: 'CONFIRMED',
  };

  let status: 'SENT_PDF' | 'SENT_TEXT_FALLBACK' | 'FAILED' = 'FAILED';
  try {
    const pdfBuf = generateInvoicePdfBuffer(invoiceInput);
    const filename = `ShopVault-Invoice-${record.orderNumber.replace(/[^A-Za-z0-9_-]/g, '')}.pdf`;
    const docRes = await sendWhatsAppDocument(replyTo, {
      base64: pdfBuf.toString('base64'),
      mimetype: 'application/pdf',
      filename,
      caption: `Invoice for Order #${record.orderNumber}`,
    });
    if (docRes.ok) {
      status = 'SENT_PDF';
    } else {
      const txtRes = await sendWhatsAppText(replyTo, buildTextInvoiceSummary(invoiceInput));
      status = txtRes.ok ? 'SENT_TEXT_FALLBACK' : 'FAILED';
    }
  } catch (err) {
    console.warn('[whatsapp-invoice-failed]', {
      orderNumber: record.orderNumber,
      reason: err instanceof Error ? err.message.slice(0, 80) : 'unknown',
    });
    const txtRes = await sendWhatsAppText(replyTo, buildTextInvoiceSummary(invoiceInput));
    status = txtRes.ok ? 'SENT_TEXT_FALLBACK' : 'FAILED';
  }

  await prisma.whatsappOrderConfirmation
    .update({
      where: { id: record.id },
      data: {
        invoiceSentAt: new Date(),
        invoiceStatus: status,
      },
    })
    .catch(() => {});

  return status;
}

/**
 * Checks if sender has a PENDING order confirmation. If not, returns null so casual
 * "ok"/"yes" messages continue down the normal pipeline.
 */
export async function handleOrderConfirmationReply(params: {
  senderPhone: string;
  replyTo: string;
  decision: 'CONFIRM' | 'DECLINE';
}): Promise<{ handled: boolean; status?: string; repliesSent: number }> {
  const last10 = getLast10Digits(params.senderPhone);
  if (last10.length !== 10) return { handled: false, repliesSent: 0 };

  const pending = await prisma.whatsappOrderConfirmation.findFirst({
    where: {
      status: 'PENDING',
      buyerPhone: { endsWith: last10 },
    },
    orderBy: { requestSentAt: 'desc' },
  });

  if (!pending) return { handled: false, repliesSent: 0 };

  if (params.decision === 'CONFIRM') {
    await prisma.whatsappOrderConfirmation.update({
      where: { id: pending.id },
      data: {
        status: 'CONFIRMED',
        confirmedAt: new Date(),
      },
    });
    const confirmMsg = [
      '🎉 *Order Confirmed!*',
      '',
      `Thank you! Order *#${pending.orderNumber}* is now confirmed.`,
      'Sending your invoice PDF shortly...',
      '',
      '📊 *Track Orders:*',
      `${getPublicAppUrl()}/user/orders`,
    ].join('\n');
    const r = await sendWhatsAppText(params.replyTo, confirmMsg);

    // Send invoice PDF asynchronously so webhook responds quickly
    void sendOrderInvoiceAsync(pending, params.replyTo).catch((err) => {
      console.warn('[whatsapp-invoice-async-failed]', {
        reason: err instanceof Error ? err.message.slice(0, 80) : 'unknown',
      });
    });

    return { handled: true, status: 'CONFIRMED', repliesSent: r.ok ? 1 : 0 };
  }

  await prisma.whatsappOrderConfirmation.update({
    where: { id: pending.id },
    data: { status: 'DECLINED' },
  });
  await notifyAdminsForWhatsappAlert({
    title: `Order Confirmation Declined (#${pending.orderNumber})`,
    message: `Buyer ${maskPhoneForPrivacy(pending.buyerPhone)} replied cancel/decline on WhatsApp for Order #${pending.orderNumber}.`,
    type: 'WHATSAPP_SUPPORT_ESCALATION',
  });
  const declineMsg = [
    'ℹ️ *Confirmation Not Completed*',
    '',
    `We noted your response for Order *#${pending.orderNumber}*.`,
    'An agent will respond to you soon to help with any changes or cancellation.',
    '',
    '💬 *Support:*',
    `${getPublicAppUrl()}/user/support`,
  ].join('\n');
  const r = await sendWhatsAppText(params.replyTo, declineMsg);
  return { handled: true, status: 'DECLINED', repliesSent: r.ok ? 1 : 0 };
}

export async function processPendingOrderConfirmationReminders(): Promise<{
  remindedCount: number;
  confirmationIds: string[];
}> {
  if (!isOrderConfirmEnabled()) return { remindedCount: 0, confirmationIds: [] };
  const reminderCutoff = new Date(
    Date.now() - getOrderConfirmReminderHours() * ONE_HOUR_MS,
  );
  const dueRows = await prisma.whatsappOrderConfirmation.findMany({
    where: {
      status: 'PENDING',
      reminderSentAt: null,
      requestSentAt: { lte: reminderCutoff },
    },
    orderBy: { requestSentAt: 'asc' },
    take: 50,
  });

  const remindedIds: string[] = [];
  for (const row of dueRows) {
    const msg = [
      '⏰ *Reminder: Confirm Your ShopVault Order*',
      '',
      `Hi *${sanitizeWaText(row.buyerName, 40) || 'there'}*,`,
      `We are awaiting your confirmation for Order *#${row.orderNumber}* (${sanitizeWaText(row.productName, 50)}).`,
      '',
      'Please reply *OK* or *ACCEPTED* to confirm and receive your invoice PDF.',
    ].join('\n');

    const wasCooling = isRecipientTimelocked(row.buyerPhone);
    const res = await sendWhatsAppText(row.buyerPhone, msg);
    if (res.ok) {
      await prisma.whatsappOrderConfirmation.update({
        where: { id: row.id },
        data: { reminderSentAt: new Date() },
      });
      remindedIds.push(row.id);
    } else if (res.timelocked && !wasCooling) {
      // Stop hammering OpenWA for the rest of this tick on a fresh timelock;
      // keep reminderSentAt null so pending rows retry after cooldown.
      break;
    }
  }

  return { remindedCount: remindedIds.length, confirmationIds: remindedIds };
}

export { sendOrderInvoiceAsync as __sendOrderInvoiceForTests };
