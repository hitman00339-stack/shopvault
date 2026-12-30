import crypto from 'crypto';
import { prisma } from '../../prisma';
import { getPublicAppUrl } from '../../utils/appUrl';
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
import { uploadPdfToSupabase } from '../../utils/supabaseStorage';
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

function isOrderConfirmEnabled(): boolean {
  const raw = String(process.env.WHATSAPP_ORDER_CONFIRM_ENABLED ?? 'true')
    .trim()
    .toLowerCase();
  return raw !== 'false' && raw !== '0';
}

function isInvoiceAutoSendEnabled(): boolean {
  const raw = String(process.env.WHATSAPP_INVOICE_AUTO_SEND ?? 'false')
    .trim()
    .toLowerCase();
  return raw === 'true' || raw === '1';
}

function isSellerNotifyAllOrdersEnabled(): boolean {
  const raw = String(process.env.WHATSAPP_NOTIFY_SELLER_ALL_ORDERS ?? 'true')
    .trim()
    .toLowerCase();
  return raw !== 'false' && raw !== '0';
}

const NO_ID_ORDER_QUERY_REGEX =
  /^(?:mera\s+order(?:\s+kaha\s+hai)?|order\s+status(?:\s+batao)?|track\s+(?:my\s+order|karo)|my\s+orders?|orders?|check\s+(?:my\s+)?orders?|order\s+list)[.!?]*$/i;

export function isNoIdOrderListQuery(text: string): boolean {
  return NO_ID_ORDER_QUERY_REGEX.test(String(text ?? '').trim());
}

export function parseInvoiceResendCommand(text: string): string | null {
  const cleaned = String(text ?? '')
    .trim()
    .replace(/[.,!?]+$/, '')
    .trim();
  const match =
    cleaned.match(/^INVOICE[\s:#,-]+([A-Z0-9][A-Z0-9\s-]{5,34})$/i) ||
    cleaned.match(/^INVOICE((?:\d[\d\s-]{5,24}|SV-DIR-[A-Z0-9-]+|MED-[A-Z0-9-]{4,16}))$/i);
  return match?.[1] ? match[1].replace(/\s+/g, '').trim().toUpperCase() : null;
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

const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;

function formatFriendlyOrderStatus(order: {
  status?: string | null;
  adminVerificationStatus?: string | null;
  reviewApprovalStatus?: string | null;
  reviewSubmittedAt?: Date | null;
  refundStatus?: string | null;
  createdAt?: Date | null;
}): string {
  const adminSt = String(order.adminVerificationStatus ?? '').toUpperCase();
  const reviewSt = String(order.reviewApprovalStatus ?? '').toUpperCase();
  const refundSt = String(order.refundStatus ?? '').toUpperCase();
  const st = String(order.status ?? '').toLowerCase();

  if (refundSt === 'APPROVED') return 'Completed (Refunded)';
  if (adminSt === 'REJECTED' || st === 'rejected') return 'Rejected';
  if (reviewSt === 'APPROVED') return 'Approved';
  if (reviewSt === 'REJECTED') return 'Review Rejected';
  if (reviewSt === 'PENDING' || order.reviewSubmittedAt) {
    return 'Review Submitted - Awaiting Admin Approval';
  }
  if (adminSt === 'VERIFIED') {
    const anchorMs = order.createdAt ? order.createdAt.getTime() : 0;
    if (anchorMs > 0 && Date.now() - anchorMs < TEN_DAYS_MS) {
      return 'Verified - 10 Day Wait';
    }
    return 'Pending Review/Rating';
  }
  return order.status || 'Pending';
}

export function extractOrderNumberFromText(text: string): string | null {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const cleaned = raw.replace(/[.,!?]+$/, '').trim();
  const spacedMatch = cleaned.match(
    /^(?:ORDER\s*DETAILS?|ORDER|STATUS|TRACK)[\s:#,-]+([A-Z0-9][A-Z0-9\s-]{5,34})$/i,
  );
  if (spacedMatch?.[1]) {
    return spacedMatch[1].replace(/\s+/g, '').trim().toUpperCase();
  }
  const tightMatch = cleaned.match(
    /^(?:ORDER\s*DETAILS?|ORDER|STATUS|TRACK)((?:\d[\d\s-]{5,24}|SV-DIR-[A-Z0-9-]+|MED-[A-Z0-9-]{4,16}))$/i,
  );
  if (tightMatch?.[1]) {
    return tightMatch[1].replace(/\s+/g, '').trim().toUpperCase();
  }
  const amazonMatch = raw.match(/(?:^|[^0-9])(\d{2,3}-\d{7}-\d{7})(?:$|[^0-9])/);
  if (amazonMatch?.[1]) return amazonMatch[1];
  const directMatch = raw.match(/\b(SV-DIR-[A-Z0-9-]+)\b/i);
  if (directMatch?.[1]) return directMatch[1].toUpperCase();
  const medMatch = raw.match(/\b(MED-[A-Z0-9-]{4,16})\b/i);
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
interface MatchedMediator {
  id: string;
  name: string;
  phone: string | null;
}

/**
 * Robust phone digit normalizer for buyer & mediator WhatsApp order matching:
 * strips all non-digits, removes leading 0s, strips leading 91 when 12 digits (Indian),
 * and returns the last 10 digits.
 */
export function normalizePhoneDigits(raw: string | null | undefined): string {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  digits = digits.replace(/^0+/, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function phoneDigitsMatch(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const na = normalizePhoneDigits(a);
  const nb = normalizePhoneDigits(b);
  return na.length === 10 && na === nb;
}

/**
 * Finds Mediator accounts whose profile phone matches the incoming WhatsApp number
 * using normalizePhoneDigits (handles 919580133593, +91 95801 33593, 09580133593, 9580133593).
 * Falls back to Orders whose whatsappNumber/forUserPhone matches the sender AND whose
 * mediatorName matches a Mediator user (in case Order.userId is the buyer's ID).
 */
async function findMediatorsByPhone(senderPhone: string): Promise<{
  mediators: MatchedMediator[];
  matchSource: 'profile-phone' | 'order-mediator-name-fallback' | 'none';
}> {
  const last10 = normalizePhoneDigits(senderPhone);
  if (last10.length !== 10) {
    console.info('[wa-order-lookup-debug]', {
      kind: 'find-mediator',
      phoneLast4: last10.slice(-4) || '????',
      mediatorMatched: null,
      matchSource: 'none',
      reason: 'invalid-phone-length',
    });
    return { mediators: [], matchSource: 'none' };
  }

  const allMediators = await prisma.user.findMany({
    where: {
      role: { in: ['mediator', 'MEDIATOR'] },
    },
    select: { id: true, name: true, phone: true },
  });

  const byPhone = allMediators
    .filter((r) => Boolean(r.phone && phoneDigitsMatch(senderPhone, r.phone)))
    .map((r) => ({ id: r.id, name: r.name.trim(), phone: r.phone }));

  if (byPhone.length > 0) {
    return { mediators: byPhone, matchSource: 'profile-phone' };
  }

  // Fallback: match mediatorName from orders placed with sender's whatsappNumber/forUserPhone
  const last4 = last10.slice(-4);
  const phoneOrders = await prisma.order.findMany({
    where: {
      OR: [
        { whatsappNumber: { endsWith: last10 } },
        { whatsappNumber: { endsWith: last4 } },
        { forUserPhone: { endsWith: last10 } },
        { forUserPhone: { endsWith: last4 } },
      ],
    },
    select: { mediatorName: true, whatsappNumber: true, forUserPhone: true },
    take: 40,
  });
  const candidateNames = new Set(
    phoneOrders
      .filter(
        (o) =>
          phoneDigitsMatch(senderPhone, o.whatsappNumber) ||
          phoneDigitsMatch(senderPhone, o.forUserPhone),
      )
      .map((o) => String(o.mediatorName ?? '').trim().toLowerCase())
      .filter(Boolean),
  );
  if (candidateNames.size > 0) {
    const fallbackMatches = allMediators
      .filter((r) => candidateNames.has(r.name.trim().toLowerCase()))
      .map((r) => ({ id: r.id, name: r.name.trim(), phone: r.phone }));
    if (fallbackMatches.length > 0) {
      return { mediators: fallbackMatches, matchSource: 'order-mediator-name-fallback' };
    }
  }

  console.info('[wa-order-lookup-debug]', {
    kind: 'find-mediator',
    phoneLast4: last4,
    mediatorMatched: null,
    matchSource: 'none',
    totalMediatorsChecked: allMediators.length,
  });
  return { mediators: [], matchSource: 'none' };
}

export async function lookupOrderStatusForWhatsapp(params: {
  orderNumber: string;
  senderPhone: string;
  replyTo: string;
  includeHindiHint?: boolean;
}): Promise<{ found: boolean; authorized: boolean; repliesSent: number }> {
  const publicAppUrl = getPublicAppUrl();
  const supportUrl = `${publicAppUrl}/user/support`;
  const cleanOrderNo = params.orderNumber.trim();
  const normalizedOrderNo = cleanOrderNo.replace(/\s+/g, '');
  const phoneLast4 = normalizePhoneDigits(params.senderPhone).slice(-4) || '????';
  const hindiIntro = params.includeHindiHint
    ? ['आपका ऑर्डर स्टेटस नीचे है:', '']
    : [];
  const { mediators: matchedMediators, matchSource } = await findMediatorsByPhone(
    params.senderPhone,
  );
  const matchedMediatorIds = new Set(matchedMediators.map((m) => m.id));
  const matchedMediatorNames = new Set(
    matchedMediators.map((m) => m.name.toLowerCase()).filter(Boolean),
  );
  const firstMedLog = matchedMediators[0]
    ? { id: matchedMediators[0].id, name: matchedMediators[0].name }
    : null;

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
    where: { orderNumber: normalizedOrderNo.toUpperCase() },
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
    const isBuyerPhone =
      phoneDigitsMatch(params.senderPhone, directOrder.phone) ||
      Boolean(
        directOrder.user?.phone &&
          phoneDigitsMatch(params.senderPhone, directOrder.user.phone),
      );
    const isMediatorOwner = Boolean(
      directOrder.userId && matchedMediatorIds.has(directOrder.userId),
    );
    const phoneMatch =
      isBuyerPhone && isMediatorOwner
        ? 'both'
        : isMediatorOwner
          ? 'mediator'
          : isBuyerPhone
            ? 'buyer'
            : 'none';
    console.info('[wa-order-lookup-debug]', {
      kind: 'single-direct',
      phoneLast4,
      orderNo: normalizedOrderNo,
      orderFound: true,
      mediatorMatched: firstMedLog,
      matchSource,
      phoneMatch,
      userIdMatches: isMediatorOwner ? 1 : 0,
      mediatorNameMatches: 0,
      buyerPhoneMatches: isBuyerPhone ? 1 : 0,
      authorized: isBuyerPhone || isMediatorOwner,
    });
    if (!isBuyerPhone && !isMediatorOwner) {
      const r = await sendWhatsAppText(params.replyTo, mismatchMsg);
      return { found: true, authorized: false, repliesSent: r.ok ? 1 : 0 };
    }
    const isMediatorPlaced =
      isMediatorOwner ||
      String(directOrder.orderedByRole ?? '').toLowerCase() === 'mediator';
    const mediatorDisplay = matchedMediators.find((m) => m.id === directOrder.userId)?.name;
    const ordersUrl = isMediatorOwner
      ? `${publicAppUrl}/mediator/orders`
      : `${publicAppUrl}/user/orders`;
    const conf = await prisma.whatsappOrderConfirmation.findFirst({
      where: { orderKind: 'DIRECT_ORDER', orderRecordId: directOrder.id },
      select: { invoiceSentAt: true, invoiceUrl: true },
    });
    const uniqueRef =
      directOrder.product?.productCode ||
      directOrder.product?.amazonAsin ||
      directOrder.productId;
    const productUrl = `${publicAppUrl}/fixed-product/${encodeURIComponent(directOrder.productId)}`;
    const maskedBuyer = maskBuyerName(directOrder.customerName || directOrder.phone);
    const msg = [
      ...hindiIntro,
      isMediatorPlaced
        ? '📦 *ShopVault Order Details (Placed by Mediator)*'
        : '📦 *ShopVault Order Details*',
      '',
      `• *Order No:* ${directOrder.orderNumber}`,
      ...(isMediatorPlaced
        ? [
            `• *Placed by Mediator:* ${sanitizeWaText(mediatorDisplay || 'Mediator', 40)}`,
          ]
        : []),
      `• *Product:* ${sanitizeWaText(directOrder.product?.name, 60)}`,
      `• *Unique Code:* ${uniqueRef}`,
      `• *Qty:* ${directOrder.quantity}`,
      `• *Amount:* ₹${directOrder.totalAmount.toFixed(2)}`,
      `• *Status:* ${directOrder.status}`,
      `• *Buyer:* ${maskedBuyer}`,
      `• *Ordered:* ${directOrder.createdAt.toISOString().slice(0, 10)}`,
      `• *Invoice:* ${conf?.invoiceSentAt ? 'Sent on WhatsApp' : 'Pending / Available on request'}`,
      ...(conf?.invoiceUrl ? ['', '📄 *Invoice PDF:*', conf.invoiceUrl] : []),
      ...(conf?.invoiceSentAt
        ? ['', `Reply *INVOICE ${directOrder.orderNumber}* to resend invoice PDF.`]
        : []),
      '',
      '🔗 *Product Page:*',
      productUrl,
      '',
      isMediatorOwner ? '📊 *Mediator Orders:*' : '📊 *My Orders:*',
      ordersUrl,
      '',
      '🛟 *Support:*',
      supportUrl,
    ].join('\n');
    const r = await sendWhatsAppText(params.replyTo, msg);
    return { found: true, authorized: true, repliesSent: r.ok ? 1 : 0 };
  }

  // 2) Check normal Order (orderId exact, digits-only 17-digit exact, plus unique 16-digit suffix fallback)
  let matchMode:
    | 'exact'
    | 'digits-17-exact'
    | 'digits-16-suffix'
    | 'ambiguous-suffix'
    | 'not-found' = 'exact';
  let order = await prisma.order.findFirst({
    where: { orderId: { equals: normalizedOrderNo, mode: 'insensitive' } },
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
    const inputDigits = normalizedOrderNo.replace(/\D/g, '');
    if (inputDigits.length === 16 || inputDigits.length === 17) {
      const candidates = await prisma.order.findMany({
        where: { orderId: { endsWith: inputDigits.slice(-7) } },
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
        take: 25,
      });
      if (inputDigits.length === 17) {
        const exactDigitsMatches = candidates.filter(
          (cand) => String(cand.orderId ?? '').replace(/\D/g, '') === inputDigits,
        );
        if (exactDigitsMatches.length === 1) {
          order = exactDigitsMatches[0];
          matchMode = 'digits-17-exact';
        } else if (exactDigitsMatches.length > 1) {
          matchMode = 'ambiguous-suffix';
        } else {
          matchMode = 'not-found';
        }
      } else {
        const suffixMatches = candidates.filter((cand) => {
          const storedDigits = String(cand.orderId ?? '').replace(/\D/g, '');
          return storedDigits.length === 17 && storedDigits.endsWith(inputDigits);
        });
        if (suffixMatches.length === 1) {
          order = suffixMatches[0];
          matchMode = 'digits-16-suffix';
        } else if (suffixMatches.length > 1) {
          matchMode = 'ambiguous-suffix';
        } else {
          matchMode = 'not-found';
        }
      }
    } else {
      matchMode = 'not-found';
    }
  }

  if (!order) {
    console.info('[wa-order-lookup-debug]', {
      kind: 'single',
      phoneLast4,
      orderNo: normalizedOrderNo,
      orderFound: false,
      mediatorMatched: firstMedLog,
      matchSource,
      matchMode,
      phoneMatch: 'none',
      matchResult: matchMode,
      userIdMatches: 0,
      mediatorNameMatches: 0,
      buyerPhoneMatches: 0,
      authorized: false,
    });
    const notFoundMsg = [
      '🔎 *Order Not Found*',
      '',
      `No order matched *${sanitizeWaText(normalizedOrderNo, 32)}*.`,
      '',
      'Please check the exact order number and retry:',
      '• *ORDER 408-1234567-1234567*',
      '• *ORDER MED-123456*',
      '• *ORDER SV-DIR-XXXXXX*',
      '',
      '💬 *Support:*',
      supportUrl,
    ].join('\n');
    const r = await sendWhatsAppText(params.replyTo, notFoundMsg);
    return { found: false, authorized: false, repliesSent: r.ok ? 1 : 0 };
  }

  const orderMedName = String(order.mediatorName ?? '').trim();
  const userIdMatched = matchedMediatorIds.has(order.userId);
  const medNameMatched = Boolean(
    orderMedName && matchedMediatorNames.has(orderMedName.toLowerCase()),
  );
  const isMediatorOwner = userIdMatched || medNameMatched;
  const isBuyerPhone =
    phoneDigitsMatch(params.senderPhone, order.whatsappNumber) ||
    Boolean(
      order.forUserPhone &&
        phoneDigitsMatch(params.senderPhone, order.forUserPhone),
    ) ||
    Boolean(
      order.user?.phone &&
        phoneDigitsMatch(params.senderPhone, order.user.phone),
    );
  const phoneMatch =
    isBuyerPhone && isMediatorOwner
      ? 'both'
      : isMediatorOwner
        ? 'mediator'
        : isBuyerPhone
          ? 'buyer'
          : 'none';

  console.info('[wa-order-lookup-debug]', {
    kind: 'single',
    phoneLast4,
    orderNo: normalizedOrderNo,
    orderFound: true,
    matchedOrderNo: order.orderId,
    mediatorMatched: firstMedLog,
    matchSource,
    matchMode,
    phoneMatch,
    matchResult: isBuyerPhone || isMediatorOwner ? 'matched' : 'phone-mismatch',
    userIdMatches: userIdMatched ? 1 : 0,
    mediatorNameMatches: medNameMatched ? 1 : 0,
    buyerPhoneMatches: isBuyerPhone ? 1 : 0,
    authorized: isBuyerPhone || isMediatorOwner,
  });

  if (!isBuyerPhone && !isMediatorOwner) {
    const r = await sendWhatsAppText(params.replyTo, mismatchMsg);
    return { found: true, authorized: false, repliesSent: r.ok ? 1 : 0 };
  }

  const isMediatorPlaced =
    String(order.createdByRole ?? '').toLowerCase() === 'mediator' ||
    isMediatorOwner;
  const matchedMed = matchedMediators.find(
    (m) =>
      m.id === order.userId ||
      (orderMedName && m.name.toLowerCase() === orderMedName.toLowerCase()),
  );
  const ordersUrl = isMediatorOwner
    ? `${publicAppUrl}/mediator/orders`
    : `${publicAppUrl}/user/orders`;

  const conf = await prisma.whatsappOrderConfirmation.findFirst({
    where: { orderKind: 'ORDER', orderRecordId: order.id },
    select: { invoiceSentAt: true, invoiceUrl: true },
  });
  const displayOrderNo = order.orderId || order.id.slice(-6);
  const uniqueRef =
    order.product?.productCode ||
    order.product?.amazonAsin ||
    order.productId;
  const productUrl = `${publicAppUrl}/product/${encodeURIComponent(order.productId)}`;
  const maskedBuyer = maskBuyerName(
    order.forUserName || order.reviewerProfileName || order.whatsappNumber,
  );
  const reviewLabel =
    order.reviewApprovalStatus && order.reviewApprovalStatus !== 'NONE'
      ? order.reviewApprovalStatus
      : order.reviewSubmittedAt
        ? 'SUBMITTED'
        : 'Pending';
  const payoutLabel = order.userPayoutStatus || order.payoutStatus || 'PENDING';
  const friendlyStatus = formatFriendlyOrderStatus(order);
  const msg = [
    ...hindiIntro,
    isMediatorPlaced
      ? '📦 *ShopVault Order Details (Placed by Mediator)*'
      : '📦 *ShopVault Order Details*',
    '',
    `• *Order No:* ${displayOrderNo}`,
    `• *Product:* ${sanitizeWaText(order.product?.name, 60)}`,
    `• *Unique Code:* ${uniqueRef}`,
    '• *Qty:* 1',
    `• *Amount:* ₹${Number(order.orderAmount || 0).toFixed(2)}`,
    `• *Status:* ${friendlyStatus}`,
    `• *Verification:* ${order.adminVerificationStatus}`,
    ...(!isMediatorOwner ? [`• *Payout Status:* ${payoutLabel}`] : []),
    `• *Review / Rating:* ${reviewLabel}`,
    ...(isMediatorPlaced
      ? [
          `• *Placed by Mediator:* ${sanitizeWaText(orderMedName || matchedMed?.name || 'Mediator', 40)}`,
        ]
      : orderMedName
        ? [`• *Mediator:* ${sanitizeWaText(orderMedName, 40)}`]
        : []),
    `• *Buyer:* ${maskedBuyer}`,
    `• *Ordered:* ${order.orderDate || order.createdAt.toISOString().slice(0, 10)}`,
    `• *Invoice:* ${conf?.invoiceSentAt ? 'Sent on WhatsApp' : 'Pending / Available on request'}`,
    ...(conf?.invoiceUrl ? ['', '📄 *Invoice PDF:*', conf.invoiceUrl] : []),
    ...(conf?.invoiceSentAt
      ? ['', `Reply *INVOICE ${displayOrderNo}* to resend invoice PDF.`]
      : []),
    '',
    '🔗 *Product Page:*',
    productUrl,
    '',
    isMediatorOwner ? '📊 *Mediator Orders:*' : '📊 *My Orders:*',
    ordersUrl,
    '',
    '🛟 *Support:*',
    supportUrl,
  ].join('\n');
  const r = await sendWhatsAppText(params.replyTo, msg);
  return { found: true, authorized: true, repliesSent: r.ok ? 1 : 0 };
}

/**
 * Looks up up to 5 latest orders belonging to the sender's WhatsApp phone
 * across DirectOrder.phone, Order.whatsappNumber, Order.forUserPhone, User.phone,
 * AND Mediator user phone (Order.userId / Order.mediatorName / DirectOrder.userId).
 */
export async function lookupLatestOrdersByPhoneForWhatsapp(params: {
  senderPhone: string;
  replyTo: string;
  includeHindiHint?: boolean;
}): Promise<{ count: number; repliesSent: number }> {
  const publicAppUrl = getPublicAppUrl();
  const last10 = normalizePhoneDigits(params.senderPhone);
  if (last10.length !== 10) {
    console.info('[wa-order-lookup-debug]', {
      kind: 'list',
      phoneLast4: last10.slice(-4) || '????',
      mediatorMatched: null,
      matchSource: 'none',
      orderFound: false,
      phoneMatch: 'none',
      matchResult: 'invalid-phone',
    });
    const r = await sendWhatsAppText(
      params.replyTo,
      [
        '🔎 *No Orders Found*',
        '',
        'No orders found for this WhatsApp number.',
        '',
        '📊 *View All Orders:*',
        `${publicAppUrl}/user/orders`,
      ].join('\n'),
    );
    return { count: 0, repliesSent: r.ok ? 1 : 0 };
  }

  const last4 = last10.slice(-4) || '????';
  const phoneLast4 = last4;
  const { mediators: matchedMediators, matchSource } = await findMediatorsByPhone(
    params.senderPhone,
  );
  const isMediatorSender = matchedMediators.length > 0;
  const matchedMediatorIds = matchedMediators.map((m) => m.id);
  const matchedMediatorNames = Array.from(
    new Set(matchedMediators.map((m) => m.name).filter(Boolean)),
  );
  const matchedMediatorPhones = matchedMediators
    .map((m) => m.phone)
    .filter((p): p is string => Boolean(p));
  const firstMedLog = matchedMediators[0]
    ? { id: matchedMediators[0].id, name: matchedMediators[0].name }
    : null;

  const [directRowsRaw, orderRowsRaw] = await Promise.all([
    prisma.directOrder.findMany({
      where: {
        OR: [
          { phone: { endsWith: last10 } },
          { phone: { endsWith: last4 } },
          { user: { phone: { endsWith: last10 } } },
          { user: { phone: { endsWith: last4 } } },
          ...(matchedMediatorIds.length > 0
            ? [{ userId: { in: matchedMediatorIds } }]
            : []),
        ],
      },
      include: { product: { select: { name: true } }, user: { select: { phone: true } } },
      orderBy: { createdAt: 'desc' },
      take: 25,
    }),
    prisma.order.findMany({
      where: {
        OR: [
          { whatsappNumber: { endsWith: last10 } },
          { whatsappNumber: { endsWith: last4 } },
          { forUserPhone: { endsWith: last10 } },
          { forUserPhone: { endsWith: last4 } },
          { user: { phone: { endsWith: last10 } } },
          { user: { phone: { endsWith: last4 } } },
          ...(matchedMediatorIds.length > 0
            ? [{ userId: { in: matchedMediatorIds } }]
            : []),
          ...matchedMediatorNames.map((medName) => ({
            mediatorName: { contains: medName.trim(), mode: 'insensitive' as const },
          })),
        ],
      },
      include: { product: { select: { name: true } }, user: { select: { phone: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
  ]);

  const medNameLowerSet = new Set(
    matchedMediatorNames.map((n) => n.trim().toLowerCase()).filter(Boolean),
  );
  const matchesAnyMedPhone = (rawPhone: string | null | undefined): boolean =>
    matchedMediatorPhones.some((mp) => phoneDigitsMatch(mp, rawPhone));
  // Enforce normalized last-10 phone equality and exact trimmed case-insensitive mediatorName equality (excludes partial hits like POLLUX2)
  const orderRows = orderRowsRaw.filter((o) => {
    const byPhone =
      phoneDigitsMatch(params.senderPhone, o.whatsappNumber) ||
      phoneDigitsMatch(params.senderPhone, o.forUserPhone) ||
      phoneDigitsMatch(params.senderPhone, o.user?.phone) ||
      matchesAnyMedPhone(o.whatsappNumber) ||
      matchesAnyMedPhone(o.forUserPhone);
    const byUserId = matchedMediatorIds.includes(o.userId);
    const byExactMedName = Boolean(
      o.mediatorName && medNameLowerSet.has(String(o.mediatorName).trim().toLowerCase()),
    );
    return byPhone || byUserId || byExactMedName;
  });
  const directRows = directRowsRaw.filter((d) => {
    const byPhone =
      phoneDigitsMatch(params.senderPhone, d.phone) ||
      phoneDigitsMatch(params.senderPhone, d.user?.phone);
    const byUserId = Boolean(d.userId && matchedMediatorIds.includes(d.userId));
    return byPhone || byUserId;
  });

  const userIdMatchCount =
    orderRows.filter((o) => matchedMediatorIds.includes(o.userId)).length +
    directRows.filter((d) => Boolean(d.userId && matchedMediatorIds.includes(d.userId))).length;
  const mediatorNameMatchCount = orderRows.filter(
    (o) =>
      o.mediatorName && medNameLowerSet.has(String(o.mediatorName).trim().toLowerCase()),
  ).length;
  const buyerPhoneMatchCount =
    orderRows.filter(
      (o) =>
        phoneDigitsMatch(params.senderPhone, o.whatsappNumber) ||
        phoneDigitsMatch(params.senderPhone, o.forUserPhone) ||
        phoneDigitsMatch(params.senderPhone, o.user?.phone),
    ).length +
    directRows.filter(
      (d) =>
        phoneDigitsMatch(params.senderPhone, d.phone) ||
        phoneDigitsMatch(params.senderPhone, d.user?.phone),
    ).length;

  const combined = [
    ...directRows.map((d) => ({
      orderNo: d.orderNumber,
      productName: sanitizeWaText(d.product?.name, 48) || 'ShopVault Product',
      status: d.status,
      amount: Number(d.totalAmount || 0).toFixed(2),
      date: d.createdAt.toISOString().slice(0, 10),
      sortMs: d.createdAt.getTime(),
      byMediator:
        String(d.orderedByRole ?? '').toLowerCase() === 'mediator' ||
        Boolean(d.userId && matchedMediatorIds.includes(d.userId)),
    })),
    ...orderRows.map((o) => ({
      orderNo: o.orderId || o.id.slice(-6),
      productName: sanitizeWaText(o.product?.name, 48) || 'ShopVault Deal',
      status: formatFriendlyOrderStatus(o),
      amount: Number(o.orderAmount || 0).toFixed(2),
      date: o.orderDate || o.createdAt.toISOString().slice(0, 10),
      sortMs: o.createdAt.getTime(),
      byMediator:
        String(o.createdByRole ?? '').toLowerCase() === 'mediator' ||
        matchedMediatorIds.includes(o.userId) ||
        Boolean(
          o.mediatorName && medNameLowerSet.has(String(o.mediatorName).trim().toLowerCase()),
        ),
    })),
  ]
    .sort((a, b) => b.sortMs - a.sortMs)
    .slice(0, 5);

  const anyMedHit = userIdMatchCount > 0 || mediatorNameMatchCount > 0;
  const anyBuyerHit = buyerPhoneMatchCount > 0;
  const phoneMatch =
    anyMedHit && anyBuyerHit
      ? 'both'
      : anyMedHit
        ? 'mediator'
        : anyBuyerHit
          ? 'buyer'
          : 'none';

  console.info('[wa-order-lookup-debug]', {
    kind: 'list',
    phoneLast4,
    mediatorMatched: firstMedLog,
    matchSource,
    orderFound: combined.length > 0,
    phoneMatch,
    userIdMatchCount,
    mediatorNameMatchCount,
    buyerPhoneMatchCount,
    directOrderCount: directRows.length,
    orderCount: orderRows.length,
    matchResult: combined.length > 0 ? `matched:${combined.length}` : 'no-orders',
  });

  const ordersUrl = isMediatorSender
    ? `${publicAppUrl}/mediator/orders`
    : `${publicAppUrl}/user/orders`;

  if (combined.length === 0) {
    const r = await sendWhatsAppText(
      params.replyTo,
      [
        '🔎 *No Orders Found*',
        '',
        'No orders found for this WhatsApp number.',
        ...(isMediatorSender
          ? [
              '',
              'If you placed orders as a Mediator, ensure your WhatsApp number matches your ShopVault Mediator profile phone.',
            ]
          : [
              '',
              'If you ordered with another number, send *ORDER <order number>* from that number.',
            ]),
        '',
        '📊 *View All Orders:*',
        ordersUrl,
      ].join('\n'),
    );
    return { count: 0, repliesSent: r.ok ? 1 : 0 };
  }

  const lines = combined.map(
    (item, idx) =>
      `${idx + 1}. *#${item.orderNo}* — ${item.productName}${item.byMediator ? ' _(Placed by Mediator)_' : ''}\n   • *Status:* ${item.status} · *Amount:* ₹${item.amount} · *Date:* ${item.date}`,
  );
  const header = isMediatorSender
    ? '📦 *Your Mediator Orders (latest 5)*'
    : `📦 *Your Latest ShopVault Orders (${combined.length})*`;
  const msg = [
    ...(params.includeHindiHint ? ['आपका ऑर्डर स्टेटस नीचे है:', ''] : []),
    header,
    '',
    lines.join('\n\n'),
    '',
    'Reply *ORDERDETAIL <order no>* for full details or *INVOICE <order no>* for PDF invoice.',
    '',
    '📊 *View all:*',
    ordersUrl,
  ].join('\n');
  const r = await sendWhatsAppText(params.replyTo, msg);
  return { count: combined.length, repliesSent: r.ok ? 1 : 0 };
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
        user: { select: { phone: true } },
      },
    });
    const directAllowed =
      directOrder &&
      (phonesMatchStrictOrIndianLast10(params.senderPhone, directOrder.phone) ||
        Boolean(directOrder.user?.phone && phonesMatchStrictOrIndianLast10(params.senderPhone, directOrder.user.phone)));
    if (directOrder && directAllowed) {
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
          user: { select: { phone: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      const orderAllowed =
        order &&
        (phonesMatchStrictOrIndianLast10(params.senderPhone, order.whatsappNumber) ||
          Boolean(order.forUserPhone && phonesMatchStrictOrIndianLast10(params.senderPhone, order.forUserPhone)) ||
          Boolean(order.user?.phone && phonesMatchStrictOrIndianLast10(params.senderPhone, order.user.phone)));
      if (order && orderAllowed) {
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
  dealCategory: 'EMPTY_BOX' | 'EXCHANGE' | 'STANDARD' | 'FIXED';
  buyerName?: string | null;
  buyerPhone?: string | null;
  quantity: number;
  orderAmount: number;
  reqBaseUrl?: string;
}): Promise<{ sellerNotified: boolean; adminsNotified: number; reason?: string }> {
  const isSpecial =
    params.dealCategory === 'EMPTY_BOX' || params.dealCategory === 'EXCHANGE';
  if (!isSpecial && !isSellerNotifyAllOrdersEnabled()) {
    return { sellerNotified: false, adminsNotified: 0, reason: 'disabled-for-standard' };
  }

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

  const dealLabel =
    params.dealCategory === 'EMPTY_BOX'
      ? 'EMPTY BOX'
      : params.dealCategory === 'EXCHANGE'
        ? 'EXCHANGE'
        : params.dealCategory === 'FIXED'
          ? 'FIXED STORE'
          : 'STANDARD';
  const dealTitle =
    params.dealCategory === 'EMPTY_BOX'
      ? 'Empty Box'
      : params.dealCategory === 'EXCHANGE'
        ? 'Exchange'
        : '';
  const headerIcon =
    params.dealCategory === 'EMPTY_BOX'
      ? '📦'
      : params.dealCategory === 'EXCHANGE'
        ? '🔄'
        : '🛒';
  const heading = isSpecial
    ? `${headerIcon} *New ${dealTitle} Order on ShopVault*`
    : `${headerIcon} *New Order on ShopVault*`;
  const productName = sanitizeWaText(product?.name, 70) || 'ShopVault Deal';
  const uniqueRef =
    product?.productCode?.trim() ||
    normalizeAmazonAsin(product?.amazonAsin) ||
    params.productId;
  const maskedBuyerName = maskBuyerName(params.buyerName);
  const maskedBuyerPhone = maskPhoneForPrivacy(params.buyerPhone);
  const qty = Math.max(1, Math.floor(params.quantity || 1));
  const amountStr = `₹${Number(params.orderAmount || 0).toFixed(2)}`;
  const productDetailsLink = `${getPublicAppUrl()}/product/${encodeURIComponent(params.productId)}`;
  const sellerSupportLink = `${getPublicAppUrl()}/user/support`;
  const sellerPhone = product?.brand?.sellerWhatsappNumber?.trim() || '';

  let sellerNotified = false;
  let failureDetail = '';
  let reason: string | undefined;

  if (!sellerPhone) {
    reason = 'seller-whatsapp-missing';
  } else {
    const sellerMsg = [
      heading,
      '',
      `• *Order No:* ${params.orderNumber}`,
      `• *Deal Type:* ${dealLabel}`,
      `• *Product:* ${productName}`,
      `• *Unique No:* ${uniqueRef}`,
      `• *Qty / Amount:* ${qty} | ${amountStr}`,
      `• *Buyer:* ${maskedBuyerName} (${maskedBuyerPhone})`,
      '',
      '🔗 *Product Details:*',
      productDetailsLink,
      '💬 *Support:*',
      sellerSupportLink,
    ].join('\n');

    const thumbUrl = product ? resolveProductThumbnailUrl(product, params.reqBaseUrl) : null;
    if (thumbUrl) {
      const imgRes = await sendWhatsAppImage(sellerPhone, thumbUrl, sellerMsg);
      sellerNotified = imgRes.ok;
      if (!imgRes.ok) failureDetail = imgRes.timelocked ? 'timelocked' : (imgRes.error || 'image-send-failed');
    }
    if (!sellerNotified) {
      const txtRes = await sendWhatsAppText(sellerPhone, sellerMsg);
      sellerNotified = txtRes.ok;
      if (!txtRes.ok) {
        failureDetail = txtRes.timelocked ? 'timelocked' : (txtRes.error || 'text-send-failed');
        reason = 'seller-whatsapp-send-failed';
      }
    }
  }

  const shortDealLabel = isSpecial ? dealTitle : dealLabel;
  const adminTitle = sellerNotified
    ? `New ${shortDealLabel} Order (#${params.orderNumber})`
    : !sellerPhone
      ? `SELLER WHATSAPP MISSING for order ${params.orderNumber}`
      : `SELLER WHATSAPP NOT DELIVERED (${failureDetail.slice(0, 40) || 'send failed'})`;
  const adminMessage = sellerNotified
    ? `${shortDealLabel} · ${productName} · #${params.orderNumber} · Seller notified.`
    : !sellerPhone
      ? `${shortDealLabel} · ${productName} · SELLER WHATSAPP MISSING for order ${params.orderNumber}.`
      : `${shortDealLabel} · ${productName} · #${params.orderNumber} · Seller WA exists but delivery failed (${failureDetail.slice(0, 80)}).`;

  const adminsNotified = await notifyAdminsForWhatsappAlert({
    title: adminTitle,
    message: adminMessage,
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
  fees?: number;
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

  const autoSend = isInvoiceAutoSendEnabled();
  const displayName = sanitizeWaText(params.buyerName, 40) || 'there';
  const uniqueRef = params.productCode?.trim() || params.amazonAsin?.trim() || 'N/A';
  const fees = Number.isFinite(params.fees) ? Math.max(0, Number(params.fees)) : 0;

  if (autoSend) {
    const invStatus = await sendOrderInvoiceAsync(
      {
        ...record,
        fees,
      },
      params.buyerPhone,
    );
    return {
      created: Boolean(record?.id),
      sent: invStatus !== 'FAILED',
      ...(invStatus === 'FAILED' ? { skippedReason: 'invoice-send-failed' } : {}),
    };
  }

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
    ...(fees > 0 ? [`• *Deal / Platform Fee:* ₹${fees.toFixed(2)}`] : []),
    `• *Total:* ₹${Number(params.totalAmount || 0).toFixed(2)}`,
    '',
    'Reply *OK* or *ACCEPTED* to confirm and receive your invoice PDF.',
  ].join('\n');

  const sendRes = await sendWhatsAppText(params.buyerPhone, msg);
  if (sendRes.timelocked) {
    console.warn('[whatsapp-order-confirmation] timelocked; kept pending for retry');
    await notifyAdminsForWhatsappAlert({
      title: `Order Confirmation Timelocked (#${params.orderNumber})`,
      message: `Buyer confirmation WhatsApp for Order #${params.orderNumber} hit OpenWA timelock. Kept PENDING for retry (not a missing seller issue).`,
      type: 'WHATSAPP_SUPPORT_ESCALATION',
    });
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
  fees?: number;
}, replyTo: string): Promise<'SENT_PDF' | 'SENT_TEXT_FALLBACK' | 'FAILED'> {
  const fees = Number.isFinite(record.fees) ? Math.max(0, Number(record.fees)) : 0;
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
    ...(fees > 0 ? { fees } : {}),
    status: 'CONFIRMED',
  };

  let status: 'SENT_PDF' | 'SENT_TEXT_FALLBACK' | 'FAILED' = 'FAILED';
  let invoiceUrl: string | null = null;
  try {
    const pdfBuf = generateInvoicePdfBuffer(invoiceInput);
    const filename = `ShopVault-Invoice-${record.orderNumber.replace(/[^A-Za-z0-9_-]/g, '')}.pdf`;

    // Persist invoice PDF to Supabase Storage bucket shopvault-invoices (non-fatal fallback)
    try {
      invoiceUrl = await uploadPdfToSupabase(pdfBuf, filename);
      invoiceInput.invoiceUrl = invoiceUrl;
    } catch (uploadErr) {
      console.warn('[whatsapp-invoice-upload-failed]', {
        orderNumber: record.orderNumber,
        reason: uploadErr instanceof Error ? uploadErr.message.slice(0, 80) : 'unknown',
      });
    }

    const provider = String(process.env.WHATSAPP_PROVIDER ?? '').trim().toLowerCase();
    const docRes = await sendWhatsAppDocument(replyTo, {
      ...(provider === 'meta' && invoiceUrl
        ? { url: invoiceUrl }
        : invoiceUrl
          ? { url: invoiceUrl, base64: pdfBuf.toString('base64') }
          : { base64: pdfBuf.toString('base64') }),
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
        ...(invoiceUrl ? { invoiceUrl } : {}),
      },
    })
    .catch(() => {});

  return status;
}

/**
 * Allows a verified buyer to resend their own invoice PDF via `INVOICE <ORDER_NO>`.
 */
export async function resendInvoiceByOrderNumberForWhatsapp(params: {
  orderNumber: string;
  senderPhone: string;
  replyTo: string;
}): Promise<{ found: boolean; authorized: boolean; repliesSent: number; reason: string }> {
  const cleanOrderNo = params.orderNumber.trim();
  const publicAppUrl = getPublicAppUrl();
  const supportUrl = `${publicAppUrl}/user/support`;

  const direct = await prisma.directOrder.findUnique({
    where: { orderNumber: cleanOrderNo.toUpperCase() },
    include: {
      product: { select: { name: true, productCode: true, amazonAsin: true } },
      user: { select: { phone: true } },
    },
  });

  if (direct) {
    const allowed =
      phonesMatchStrictOrIndianLast10(params.senderPhone, direct.phone) ||
      Boolean(direct.user?.phone && phonesMatchStrictOrIndianLast10(params.senderPhone, direct.user.phone));
    if (!allowed) {
      const r = await sendWhatsAppText(
        params.replyTo,
        `🔒 *Order Verification Required*\n\nUnable to verify this invoice request from this WhatsApp number.\n\n💬 *Support:*\n${supportUrl}`,
      );
      return { found: true, authorized: false, repliesSent: r.ok ? 1 : 0, reason: 'invoice-phone-mismatch' };
    }
    const conf = await prisma.whatsappOrderConfirmation.upsert({
      where: { orderKind_orderRecordId: { orderKind: 'DIRECT_ORDER', orderRecordId: direct.id } },
      create: {
        orderKind: 'DIRECT_ORDER',
        orderRecordId: direct.id,
        orderNumber: direct.orderNumber,
        buyerPhone: direct.phone,
        buyerName: direct.customerName,
        productName: direct.product?.name?.slice(0, 120) || 'ShopVault Product',
        productCode: direct.product?.productCode ?? null,
        amazonAsin: direct.product?.amazonAsin ?? null,
        unitPrice: direct.unitPrice,
        quantity: direct.quantity,
        totalAmount: direct.totalAmount,
        status: 'CONFIRMED',
      },
      update: {},
    });
    const st = await sendOrderInvoiceAsync(conf, params.replyTo);
    return { found: true, authorized: true, repliesSent: st === 'FAILED' ? 0 : 1, reason: `invoice-${st.toLowerCase()}` };
  }

  const order = await prisma.order.findFirst({
    where: { orderId: { equals: cleanOrderNo, mode: 'insensitive' } },
    include: {
      product: { select: { name: true, productCode: true, amazonAsin: true, dealFee: true } },
      user: { select: { phone: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!order) {
    const r = await sendWhatsAppText(
      params.replyTo,
      `🔎 *Order Not Found*\n\nNo order matched *${sanitizeWaText(cleanOrderNo, 32)}* for invoice resend.\n\n💬 *Support:*\n${supportUrl}`,
    );
    return { found: false, authorized: false, repliesSent: r.ok ? 1 : 0, reason: 'invoice-order-not-found' };
  }

  const allowed =
    phonesMatchStrictOrIndianLast10(params.senderPhone, order.whatsappNumber) ||
    Boolean(order.forUserPhone && phonesMatchStrictOrIndianLast10(params.senderPhone, order.forUserPhone)) ||
    Boolean(order.user?.phone && phonesMatchStrictOrIndianLast10(params.senderPhone, order.user.phone));
  if (!allowed) {
    const r = await sendWhatsAppText(
      params.replyTo,
      `🔒 *Order Verification Required*\n\nUnable to verify this invoice request from this WhatsApp number.\n\n💬 *Support:*\n${supportUrl}`,
    );
    return { found: true, authorized: false, repliesSent: r.ok ? 1 : 0, reason: 'invoice-phone-mismatch' };
  }

  const orderNo = order.orderId || order.id.slice(-6);
  const conf = await prisma.whatsappOrderConfirmation.upsert({
    where: { orderKind_orderRecordId: { orderKind: 'ORDER', orderRecordId: order.id } },
    create: {
      orderKind: 'ORDER',
      orderRecordId: order.id,
      orderNumber: orderNo,
      buyerPhone: order.whatsappNumber,
      buyerName: order.forUserName || order.reviewerProfileName,
      productName: order.product?.name?.slice(0, 120) || 'ShopVault Deal',
      productCode: order.product?.productCode ?? null,
      amazonAsin: order.product?.amazonAsin ?? null,
      unitPrice: order.orderAmount,
      quantity: 1,
      totalAmount: order.orderAmount,
      status: 'CONFIRMED',
    },
    update: {},
  });
  const st = await sendOrderInvoiceAsync({ ...conf, fees: order.dealFee || order.product?.dealFee || 0 }, params.replyTo);
  return { found: true, authorized: true, repliesSent: st === 'FAILED' ? 0 : 1, reason: `invoice-${st.toLowerCase()}` };
}

/**
 * Admin-initiated invoice resend endpoint helper (`POST /api/admin/orders/:id/resend-invoice`).
 */
export async function resendInvoiceForAdminOrderId(orderRecordId: string): Promise<{
  ok: boolean;
  statusCode: number;
  invoiceStatus?: string;
  error?: string;
}> {
  const order = await prisma.order.findUnique({
    where: { id: orderRecordId },
    include: { product: { select: { name: true, productCode: true, amazonAsin: true, dealFee: true } } },
  });
  if (order) {
    const orderNo = order.orderId || order.id.slice(-6);
    const conf = await prisma.whatsappOrderConfirmation.upsert({
      where: { orderKind_orderRecordId: { orderKind: 'ORDER', orderRecordId: order.id } },
      create: {
        orderKind: 'ORDER',
        orderRecordId: order.id,
        orderNumber: orderNo,
        buyerPhone: order.whatsappNumber,
        buyerName: order.forUserName || order.reviewerProfileName,
        productName: order.product?.name?.slice(0, 120) || 'ShopVault Deal',
        productCode: order.product?.productCode ?? null,
        amazonAsin: order.product?.amazonAsin ?? null,
        unitPrice: order.orderAmount,
        quantity: 1,
        totalAmount: order.orderAmount,
        status: 'CONFIRMED',
      },
      update: {},
    });
    const st = await sendOrderInvoiceAsync({ ...conf, fees: order.dealFee || order.product?.dealFee || 0 }, conf.buyerPhone);
    return { ok: st !== 'FAILED', statusCode: st === 'FAILED' ? 502 : 200, invoiceStatus: st };
  }

  const direct = await prisma.directOrder.findUnique({
    where: { id: orderRecordId },
    include: { product: { select: { name: true, productCode: true, amazonAsin: true } } },
  });
  if (direct) {
    const conf = await prisma.whatsappOrderConfirmation.upsert({
      where: { orderKind_orderRecordId: { orderKind: 'DIRECT_ORDER', orderRecordId: direct.id } },
      create: {
        orderKind: 'DIRECT_ORDER',
        orderRecordId: direct.id,
        orderNumber: direct.orderNumber,
        buyerPhone: direct.phone,
        buyerName: direct.customerName,
        productName: direct.product?.name?.slice(0, 120) || 'ShopVault Product',
        productCode: direct.product?.productCode ?? null,
        amazonAsin: direct.product?.amazonAsin ?? null,
        unitPrice: direct.unitPrice,
        quantity: direct.quantity,
        totalAmount: direct.totalAmount,
        status: 'CONFIRMED',
      },
      update: {},
    });
    const st = await sendOrderInvoiceAsync(conf, conf.buyerPhone);
    return { ok: st !== 'FAILED', statusCode: st === 'FAILED' ? 502 : 200, invoiceStatus: st };
  }

  return { ok: false, statusCode: 404, error: 'Order not found.' };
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
