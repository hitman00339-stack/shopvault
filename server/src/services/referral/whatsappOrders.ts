import crypto from 'crypto';
import { prisma } from '../../prisma';
import { getPublicAppUrl } from '../../utils/appUrl';
import { normalizeAmazonAsin } from '../../utils/amazonLinkResolver';
import {
  buildTextInvoiceSummary,
  fetchProductThumbnailForPdf,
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
  normalizePhone,
  phonesMatchStrictOrIndianLast10,
} from '../../utils/referral/phone';
import {
  isRecipientTimelocked,
  sendWhatsAppDocument,
  sendWhatsAppImage,
  sendWhatsAppImageOrText,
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
const MAX_SELLER_ALERT_DEDUPE_KEYS = 2000;
const sentSellerOrderAlertKeys = new Set<string>();

function rememberSellerOrderAlertKey(key: string): void {
  if (sentSellerOrderAlertKeys.size >= MAX_SELLER_ALERT_DEDUPE_KEYS) {
    const oldest = sentSellerOrderAlertKeys.values().next().value;
    if (oldest) sentSellerOrderAlertKeys.delete(oldest);
  }
  sentSellerOrderAlertKeys.add(key);
}

async function isSellerHumanTakeoverActive(phone: string): Promise<boolean> {
  const last10 = getLast10Digits(phone);
  if (!last10) return false;
  try {
    const chatState = await prisma.whatsappChatState.findUnique({
      where: { phone: last10 },
      select: { humanActiveUntil: true, botPaused: true },
    });
    if (!chatState) return false;
    return Boolean(
      chatState.botPaused ||
        (chatState.humanActiveUntil &&
          chatState.humanActiveUntil.getTime() > Date.now()),
    );
  } catch {
    return false;
  }
}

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
      brand: { select: { id: true, name: true, sellerWhatsappNumber: true } },
    },
  });

  const brandKey = product?.brand?.id || 'no-brand';
  const dedupeKey = `${params.orderKind}:${params.orderRecordId}:${brandKey}`;
  if (sentSellerOrderAlertKeys.has(dedupeKey)) {
    return { sellerNotified: true, adminsNotified: 0, reason: 'already-sent' };
  }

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
  } else if (await isSellerHumanTakeoverActive(sellerPhone)) {
    reason = 'human-active-cooldown';
    failureDetail = 'human-takeover-cooldown';
  } else {
    const sellerMsg = [
      heading,
      '',
      `• *Order No:* ${params.orderNumber}`,
      `• *Deal Type:* ${dealLabel}`,
      `• *Status:* Order Placed`,
      `• *Product:* ${productName}`,
      `• *Unique No:* ${uniqueRef}`,
      `• *Qty / Amount:* ${qty} | ${amountStr}`,
      `• *Buyer:* ${maskedBuyerName} (${maskedBuyerPhone})`,
      ...(product?.brand?.name ? [`• *Brand:* ${sanitizeWaText(product.brand.name, 40)}`] : []),
      '',
      '🔗 *Product Details:*',
      productDetailsLink,
      '💬 *Support:*',
      sellerSupportLink,
    ].join('\n');

    const thumbUrl = product ? resolveProductThumbnailUrl(product, params.reqBaseUrl) : null;
    const sendRes = thumbUrl
      ? await sendWhatsAppImageOrText(sellerPhone, thumbUrl, sellerMsg)
      : await sendWhatsAppText(sellerPhone, sellerMsg);
    sellerNotified = sendRes.ok;
    if (sendRes.ok) {
      rememberSellerOrderAlertKey(dedupeKey);
    } else {
      failureDetail = sendRes.timelocked
        ? 'timelocked'
        : sendRes.error || 'send-failed';
      reason = 'seller-whatsapp-send-failed';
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

const sentSellerVerifiedKeys = new Set<string>();

function rememberSellerVerifiedKey(key: string): void {
  if (sentSellerVerifiedKeys.size >= MAX_SELLER_ALERT_DEDUPE_KEYS) {
    const oldest = sentSellerVerifiedKeys.values().next().value;
    if (oldest) sentSellerVerifiedKeys.delete(oldest);
  }
  sentSellerVerifiedKeys.add(key);
}

/**
 * Automatically sends verified order details (with product thumbnail) to the Brand's
 * sellerWhatsappNumber strictly AFTER Admin verification.
 * DB-backed idempotency via Order/DirectOrder.sellerVerifiedNotifiedAt ensures re-verifying
 * never double-sends. Non-blocking; never leaks adminProfit or Amazon links.
 */
export async function notifySellerOrderVerified(params: {
  orderKind: 'ORDER' | 'DIRECT_ORDER';
  orderRecordId: string;
  reqBaseUrl?: string;
}): Promise<{ sellerNotified: boolean; reason?: string }> {
  const dedupeKey = `${params.orderKind}:${params.orderRecordId}`;
  if (sentSellerVerifiedKeys.has(dedupeKey)) {
    return { sellerNotified: false, reason: 'already-sent' };
  }

  let orderNumber = '';
  let quantity = 1;
  let amount = 0;
  let buyerName: string | null | undefined = null;
  let buyerPhone: string | null | undefined = null;
  let product: {
    id: string;
    name: string;
    imageUrl: string;
    productCode: string | null;
    amazonAsin: string | null;
    updatedAt: Date;
    brand: { id: string; name: string; sellerWhatsappNumber: string | null } | null;
  } | null = null;

  if (params.orderKind === 'ORDER') {
    const order = await prisma.order.findUnique({
      where: { id: params.orderRecordId },
      select: {
        id: true,
        orderId: true,
        orderAmount: true,
        forUserName: true,
        reviewerProfileName: true,
        whatsappNumber: true,
        sellerVerifiedNotifiedAt: true,
        product: {
          select: {
            id: true,
            name: true,
            imageUrl: true,
            productCode: true,
            amazonAsin: true,
            updatedAt: true,
            brand: { select: { id: true, name: true, sellerWhatsappNumber: true } },
          },
        },
      },
    });
    if (!order) return { sellerNotified: false, reason: 'order-not-found' };
    if (order.sellerVerifiedNotifiedAt) {
      rememberSellerVerifiedKey(dedupeKey);
      return { sellerNotified: false, reason: 'already-sent' };
    }
    orderNumber = order.orderId || order.id.slice(-6);
    quantity = 1;
    amount = order.orderAmount;
    buyerName = order.forUserName || order.reviewerProfileName;
    buyerPhone = order.whatsappNumber;
    product = order.product;
  } else {
    const dOrder = await prisma.directOrder.findUnique({
      where: { id: params.orderRecordId },
      select: {
        id: true,
        orderNumber: true,
        quantity: true,
        totalAmount: true,
        customerName: true,
        phone: true,
        sellerVerifiedNotifiedAt: true,
        product: {
          select: {
            id: true,
            name: true,
            imageUrl: true,
            productCode: true,
            amazonAsin: true,
            updatedAt: true,
            brand: { select: { id: true, name: true, sellerWhatsappNumber: true } },
          },
        },
      },
    });
    if (!dOrder) return { sellerNotified: false, reason: 'order-not-found' };
    if (dOrder.sellerVerifiedNotifiedAt) {
      rememberSellerVerifiedKey(dedupeKey);
      return { sellerNotified: false, reason: 'already-sent' };
    }
    orderNumber = dOrder.orderNumber;
    quantity = dOrder.quantity;
    amount = dOrder.totalAmount;
    buyerName = dOrder.customerName;
    buyerPhone = dOrder.phone;
    product = dOrder.product;
  }

  const sellerPhone = product?.brand?.sellerWhatsappNumber?.trim() || '';
  if (!sellerPhone) {
    console.info('[wa-seller-verify-missing]', {
      orderKind: params.orderKind,
      orderNumber,
      brandName: product?.brand?.name ?? null,
    });
    return { sellerNotified: false, reason: 'seller-whatsapp-missing' };
  }

  const brandName = sanitizeWaText(product?.brand?.name, 50) || 'ShopVault';
  const productName = sanitizeWaText(product?.name, 70) || 'ShopVault Product';
  const uniqueCode =
    product?.productCode?.trim() ||
    normalizeAmazonAsin(product?.amazonAsin) ||
    product?.id ||
    '—';
  const maskedBuyer = `${maskBuyerName(buyerName)} (${maskPhoneForPrivacy(buyerPhone)})`;
  const amountStr = formatLedgerMoney(amount);
  const adminPortalUrl = `${getPublicAppUrl()}/admin/dashboard`;

  const caption = [
    `✅ *Order Verified — ${brandName}*`,
    '',
    `• *Order No:* ${orderNumber}`,
    `• *Product:* ${productName}`,
    `• *Code:* ${uniqueCode}`,
    `• *Qty / Amount:* ${Math.max(1, quantity)} | ₹${amountStr}`,
    `• *Buyer:* ${maskedBuyer}`,
    '• *Status:* Admin Verified',
    '',
    '🔗 *Admin Portal:*',
    adminPortalUrl,
  ].join('\n');

  const thumbUrl = product
    ? resolveProductThumbnailUrl(product, params.reqBaseUrl)
    : null;
  const sendRes = thumbUrl
    ? await sendWhatsAppImageOrText(sellerPhone, thumbUrl, caption)
    : await sendWhatsAppText(sellerPhone, caption);

  if (!sendRes.ok) {
    console.warn('[wa-seller-verify-failed]', {
      orderKind: params.orderKind,
      orderNumber,
      phoneLast4: getLast10Digits(sellerPhone).slice(-4) || '????',
      reason: sendRes.timelocked ? 'timelocked' : (sendRes.error || 'send-failed').slice(0, 80),
    });
    return {
      sellerNotified: false,
      reason: sendRes.timelocked ? 'timelocked' : 'send-failed',
    };
  }

  rememberSellerVerifiedKey(dedupeKey);
  const notifiedAt = new Date();
  if (params.orderKind === 'ORDER') {
    await prisma.order.update({
      where: { id: params.orderRecordId },
      data: { sellerVerifiedNotifiedAt: notifiedAt, sentToSeller: true },
    });
  } else {
    await prisma.directOrder.update({
      where: { id: params.orderRecordId },
      data: { sellerVerifiedNotifiedAt: notifiedAt },
    });
  }

  console.info('[wa-seller-verify-sent]', {
    orderKind: params.orderKind,
    orderNumber,
    phoneLast4: getLast10Digits(sellerPhone).slice(-4) || '????',
  });
  return { sellerNotified: true };
}

export interface BrandLedgerWhatsappOrderItem {
  productName: string;
  orderNumber: string;
  amount: number;
  statusLabel: string;
  productCode?: string | null;
  productImageUrl?: string | null;
  quantity?: number;
}

function formatLedgerMoney(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return Number.isInteger(safe)
    ? safe.toLocaleString('en-IN')
    : safe.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export async function sendBrandLedgerWhatsapp(params: {
  brandName: string;
  sellerPhone: string;
  filterLabel: string;
  totalOrders?: number;
  completedOrders: number;
  totalOrderVolume: number;
  amountReceivedFromSeller: number;
  pendingAmount: number;
  orders: BrandLedgerWhatsappOrderItem[];
  note?: string;
  includeThumbnails?: boolean;
  shareUrl?: string | null;
  completedOnly?: boolean;
}): Promise<{
  ok: boolean;
  sentTo: string;
  itemCount: number;
  thumbnailsSent: number;
  skipped?: boolean;
  timelocked?: boolean;
  error?: string;
}> {
  const sellerPhone = String(params.sellerPhone ?? '').trim();
  const maskedPhone = maskPhoneForPrivacy(sellerPhone);
  if (!sellerPhone) {
    return {
      ok: false,
      sentTo: maskedPhone,
      itemCount: 0,
      thumbnailsSent: 0,
      error: 'Seller WhatsApp number not set for this brand.',
    };
  }

  if (await isSellerHumanTakeoverActive(sellerPhone)) {
    return {
      ok: false,
      sentTo: maskedPhone,
      itemCount: 0,
      thumbnailsSent: 0,
      skipped: true,
      error: 'Human takeover cooldown is active for this seller chat. Try again later.',
    };
  }

  const isCompletedOnly = params.completedOnly !== false;
  const maxRows = 12;
  const shown = params.orders.slice(0, maxRows);
  const extraCount = Math.max(0, params.orders.length - shown.length);
  const orderLines =
    shown.length > 0
      ? shown.map((o) => {
          const name = sanitizeWaText(o.productName, 36) || 'Product';
          const ref = sanitizeWaText(o.orderNumber, 24) || '—';
          const st = sanitizeWaText(o.statusLabel, 24) || (isCompletedOnly ? 'Completed' : 'Pending');
          return `• ${name} | #${ref} | ₹${formatLedgerMoney(o.amount)} | ${st}`;
        })
      : [isCompletedOnly ? '• No completed orders yet.' : '• No orders match this filter.'];
  if (extraCount > 0) {
    orderLines.push(`• +${extraCount} more completed order(s)`);
  }

  const safeNote = params.note ? sanitizeWaText(params.note, 200) : '';
  const safeShareUrl =
    typeof params.shareUrl === 'string' && /^https?:\/\//i.test(params.shareUrl.trim())
      ? params.shareUrl.trim()
      : '';
  const message = isCompletedOnly
    ? [
        `📊 *ShopVault Brand Ledger — ${sanitizeWaText(params.brandName, 50)}*`,
        'Filter: COMPLETED ONLY',
        '',
        `• *Completed Orders:* ${params.completedOrders}`,
        `• *Completed Order Amount:* ₹${formatLedgerMoney(params.totalOrderVolume)}`,
        `• *Received from you:* ₹${formatLedgerMoney(params.amountReceivedFromSeller)}`,
        `• *Completed Pending Balance:* ₹${formatLedgerMoney(params.pendingAmount)}`,
        ...(safeNote ? ['', `📝 *Note:* ${safeNote}`] : []),
        ...(safeShareUrl
          ? ['', '🔗 *View Full Completed Ledger (Read-Only Snapshot):*', safeShareUrl]
          : ['', '🌐 *View portal:*', getPublicAppUrl()]),
      ].join('\n')
    : [
        `📊 *ShopVault Brand Ledger — ${sanitizeWaText(params.brandName, 50)}*`,
        `Filter: ${sanitizeWaText(params.filterLabel, 60) || 'ALL'}`,
        `• *Total Orders:* ${params.totalOrders ?? params.completedOrders}`,
        `• *Completed Orders:* ${params.completedOrders}`,
        `• *Order Volume:* ₹${formatLedgerMoney(params.totalOrderVolume)}`,
        `• *Received from you:* ₹${formatLedgerMoney(params.amountReceivedFromSeller)}`,
        `• *Pending:* ₹${formatLedgerMoney(params.pendingAmount)}`,
        '',
        '🧾 *Recent/Completed Orders:*',
        ...orderLines,
        ...(safeNote ? ['', `📝 *Note:* ${safeNote}`] : []),
        ...(safeShareUrl
          ? ['', '🔗 *Read-only ledger:*', safeShareUrl]
          : ['', '🌐 *View portal:*', getPublicAppUrl()]),
      ].join('\n');

  const firstThumb = isCompletedOnly
    ? null
    : params.orders.find((o) => /^https?:\/\//i.test(String(o.productImageUrl ?? '')))
        ?.productImageUrl ?? null;

  const summaryRes = firstThumb
    ? await sendWhatsAppImageOrText(sellerPhone, firstThumb, message)
    : await sendWhatsAppText(sellerPhone, message);

  if (!summaryRes.ok) {
    return {
      ok: false,
      sentTo: maskedPhone,
      itemCount: shown.length,
      thumbnailsSent: 0,
      timelocked: summaryRes.timelocked,
      error: summaryRes.timelocked
        ? 'WhatsApp reach-out timelock active for this seller number.'
        : summaryRes.error || 'Failed to send ledger via WhatsApp.',
    };
  }

  let thumbnailsSent = firstThumb && summaryRes.ok ? 1 : 0;
  if (params.includeThumbnails) {
    const thumbOrders = params.orders
      .filter((o) => /^https?:\/\//i.test(String(o.productImageUrl ?? '')))
      .slice(0, 5);
    thumbnailsSent = 0;
    for (const item of thumbOrders) {
      const cap = [
        `🧾 *Order #${sanitizeWaText(item.orderNumber, 28)}*`,
        `• *Product:* ${sanitizeWaText(item.productName, 60)}`,
        ...(item.productCode ? [`• *Code:* ${sanitizeWaText(item.productCode, 24)}`] : []),
        `• *Qty / Amount:* ${Math.max(1, item.quantity ?? 1)} | ₹${formatLedgerMoney(item.amount)}`,
        `• *Status:* ${sanitizeWaText(item.statusLabel, 30)}`,
      ].join('\n');
      const r = await sendWhatsAppImageOrText(
        sellerPhone,
        item.productImageUrl!,
        cap,
      );
      if (r.ok) thumbnailsSent += 1;
      if (r.timelocked) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  return {
    ok: true,
    sentTo: maskedPhone,
    itemCount: params.orders.length,
    thumbnailsSent,
  };
}

export function resolveUserPayoutWhatsappPhone(params: {
  whatsappNumber?: string | null;
  forUserPhone?: string | null;
  userPhone?: string | null;
}): string | null {
  const candidates = [
    params.whatsappNumber,
    params.forUserPhone,
    params.userPhone,
  ];
  for (const raw of candidates) {
    const normalized = normalizePhone(raw);
    if (normalized) {
      return normalized.replace(/^\+/, '');
    }
    const digits = String(raw ?? '').replace(/\D/g, '');
    if (digits.length >= 10) {
      return digits.length === 10 ? `91${digits}` : digits;
    }
  }
  return null;
}

export async function sendUserPayoutPaidWhatsApp(params: {
  recipientName?: string | null;
  whatsappNumber?: string | null;
  forUserPhone?: string | null;
  userPhone?: string | null;
  orderNumber: string;
  productName: string;
  orderAmount: number;
  visibleAmount: number | null;
  amountToPayUser: number;
  createdByRole?: string | null;
  userRole?: string | null;
}): Promise<{
  ok: boolean;
  sentTo: string;
  reason?: 'no_phone' | 'timelocked' | 'send_failed';
  error?: string;
}> {
  const phone = resolveUserPayoutWhatsappPhone(params);
  if (!phone) {
    return { ok: false, sentTo: '', reason: 'no_phone' };
  }
  const maskedPhone = maskPhoneForPrivacy(phone);
  const name = sanitizeWaText(params.recipientName || 'Member', 48) || 'Member';
  const orderNo = sanitizeWaText(params.orderNumber, 32) || 'Order';
  const productName = sanitizeWaText(params.productName, 80) || 'ShopVault Product';
  const roleStr = String(params.userRole || params.createdByRole || 'user').toLowerCase();
  const isMediator = roleStr === 'mediator';
  const ordersPath = isMediator ? '/mediator/orders' : '/user/orders';
  const ordersUrl = `${getPublicAppUrl()}${ordersPath}`;
  const visibleCostLine =
    params.visibleAmount === null
      ? '• *Your Cost/Fee:* Price on Request'
      : `• *Your Cost/Fee:* ₹${formatLedgerMoney(params.visibleAmount)}`;

  const message = [
    '💸 *Payment Sent — ShopVault*',
    '',
    `Hi *${name}*,`,
    `We have sent your payout/refund for Order *#${orderNo}*.`,
    '',
    `• *Product:* ${productName}`,
    `• *Order Amount:* ₹${formatLedgerMoney(params.orderAmount)}`,
    visibleCostLine,
    `• *Amount Paid to You:* ₹${formatLedgerMoney(params.amountToPayUser)}`,
    '• *Status:* Paid ✓',
    '',
    '🔗 *Track in Orders:*',
    ordersUrl,
    '',
    'Thank you for shopping with ShopVault 💚',
  ].join('\n');

  const res = await sendWhatsAppText(phone, message);
  if (!res.ok) {
    return {
      ok: false,
      sentTo: maskedPhone,
      reason: res.timelocked ? 'timelocked' : 'send_failed',
      error: res.error || 'Failed to send payout confirmation on WhatsApp.',
    };
  }
  return { ok: true, sentTo: maskedPhone };
}

function resolveInvoiceThumbnailInput(params: {
  productId?: string | null;
  productImageUrl?: string | null;
  productUpdatedAt?: Date | string | null;
  reqBaseUrl?: string | null;
}): string | null {
  const raw = String(params.productImageUrl ?? '').trim();
  // Allow inline base64 JPEG/PNG directly for PDF embedding without network hops
  if (/^data:image\/(?:jpeg|jpg|png);base64,/i.test(raw)) {
    return raw;
  }
  if (/^https?:\/\//i.test(raw)) {
    return raw;
  }
  const cleanBase = params.reqBaseUrl ? params.reqBaseUrl.replace(/\/+$/, '') : '';
  if (raw.startsWith('/')) {
    if (cleanBase) return `${cleanBase}${raw}`;
    const abs = resolveAbsoluteAssetUrl(raw);
    if (/^https?:\/\//i.test(abs)) return abs;
    return `${getPublicAppUrl()}${raw}`;
  }
  if (params.productId) {
    const resolved = resolveProductImageUrl(
      params.productId,
      raw,
      params.productUpdatedAt,
    );
    if (resolved && resolved.startsWith('/')) {
      if (cleanBase) return `${cleanBase}${resolved}`;
      const abs = resolveAbsoluteAssetUrl(resolved);
      if (/^https?:\/\//i.test(abs)) return abs;
    }
  }
  return null;
}

function resolveOrdersTrackUrl(orderedByRole?: string | null): string {
  const base = getPublicAppUrl();
  return String(orderedByRole ?? '').trim().toLowerCase() === 'mediator'
    ? `${base}/mediator/orders`
    : `${base}/user/orders`;
}

function requiresReviewOrRatingReminder(dealType?: string | null): boolean {
  if (!dealType) return false;
  return /review|rating|both/i.test(String(dealType));
}

function buildOrderThankYouMessage(params: {
  buyerName?: string | null;
  orderNumber: string;
  productName: string;
  orderedByRole?: string | null;
  dealType?: string | null;
  invoiceStatus: 'SENT_PDF' | 'SENT_TEXT_FALLBACK' | 'FAILED';
}): string {
  const displayName = sanitizeWaText(params.buyerName, 40) || 'there';
  const safeProduct = sanitizeWaText(params.productName, 70) || 'ShopVault Product';
  const trackUrl = resolveOrdersTrackUrl(params.orderedByRole);
  const invoiceLine =
    params.invoiceStatus === 'SENT_PDF'
      ? '🧾 Invoice PDF is attached above.'
      : params.invoiceStatus === 'SENT_TEXT_FALLBACK'
        ? '🧾 Invoice summary is attached above.'
        : `🧾 Reply *INVOICE ${params.orderNumber}* anytime for your invoice copy.`;
  const reviewNote = requiresReviewOrRatingReminder(params.dealType)
    ? "We'll remind you when it's time to submit your review/rating."
    : '';

  return [
    '🎉 Thank you for your order!',
    '',
    `Hi *${displayName}*,`,
    `Your Order *#${params.orderNumber}* (${safeProduct}) is confirmed.`,
    '',
    invoiceLine,
    ...(reviewNote ? [reviewNote] : []),
    '',
    '📊 *Track Orders:*',
    trackUrl,
  ].join('\n');
}

/**
 * Records an auto-confirmed WhatsApp order record and immediately sends the
 * buyer's Invoice PDF (with thumbnail, watermark, signature) followed by a
 * clean Thank You message — no "Reply OK/ACCEPTED" barrier required.
 * Strictly skips EMPTY_BOX / EXCHANGE / return / refund / cancelled / issue orders.
 */
export async function createAndSendOrderConfirmation(params: {
  orderKind: 'ORDER' | 'DIRECT_ORDER';
  orderRecordId: string;
  orderNumber: string;
  buyerPhone: string;
  buyerName?: string | null;
  orderedByRole?: string | null;
  mediatorName?: string | null;
  productId?: string | null;
  productName: string;
  productCode?: string | null;
  amazonAsin?: string | null;
  productImageUrl?: string | null;
  productUpdatedAt?: Date | string | null;
  reqBaseUrl?: string | null;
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

  const now = new Date();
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
      status: 'CONFIRMED',
      requestSentAt: now,
      confirmedAt: now,
    },
    update: {},
  });

  if (record.invoiceSentAt) {
    return { created: false, sent: true, skippedReason: 'already-sent' };
  }

  const fees = Number.isFinite(params.fees) ? Math.max(0, Number(params.fees)) : 0;
  const thumbSource = resolveInvoiceThumbnailInput({
    productId: params.productId,
    productImageUrl: params.productImageUrl,
    productUpdatedAt: params.productUpdatedAt,
    reqBaseUrl: params.reqBaseUrl,
  });

  const invRes = await sendOrderInvoiceAsync(
    {
      ...record,
      fees,
      mediatorName: params.mediatorName ?? null,
      productImageUrl: thumbSource,
    },
    params.buyerPhone,
  );

  if (invRes.timelocked) {
    console.warn('[whatsapp-order-confirmation] timelocked; invoice deferred');
    await notifyAdminsForWhatsappAlert({
      title: `Order Invoice Timelocked (#${params.orderNumber})`,
      message: `Buyer invoice WhatsApp for Order #${params.orderNumber} hit OpenWA timelock. Order is recorded CONFIRMED; buyer can request INVOICE ${params.orderNumber} later.`,
      type: 'WHATSAPP_SUPPORT_ESCALATION',
    });
    return { created: Boolean(record?.id), sent: false, skippedReason: 'timelocked' };
  }

  const thankYouMsg = buildOrderThankYouMessage({
    buyerName: params.buyerName,
    orderNumber: params.orderNumber,
    productName: params.productName,
    orderedByRole: params.orderedByRole,
    dealType: params.dealType,
    invoiceStatus: invRes.status,
  });
  const thankRes = await sendWhatsAppText(params.buyerPhone, thankYouMsg);

  return {
    created: Boolean(record?.id),
    sent: invRes.status !== 'FAILED' || thankRes.ok,
    ...(invRes.status === 'FAILED' && !thankRes.ok
      ? { skippedReason: 'invoice-send-failed' }
      : {}),
  };
}

export function parseOrderConfirmationDecision(text: string): 'CONFIRM' | 'DECLINE' | null {
  const clean = String(text ?? '')
    .trim()
    .replace(/[.!👍✅🙏]+$/g, '')
    .trim()
    .toUpperCase();
  if (['OK', 'OKAY', 'ACCEPTED', 'ACCEPT', 'CONFIRM', 'CONFIRMED', 'YES'].includes(clean)) {
    return 'CONFIRM';
  }
  if (['CANCEL', 'DECLINE', 'REJECT', 'NO', 'NAHI', 'NAHIN', 'NAI'].includes(clean)) {
    return 'DECLINE';
  }
  return null;
}

export function isExplicitConfirmKeyword(text: string): boolean {
  const clean = String(text ?? '')
    .trim()
    .replace(/[.!👍✅🙏]+$/g, '')
    .trim()
    .toUpperCase();
  return ['ACCEPTED', 'ACCEPT', 'CONFIRM', 'CONFIRMED'].includes(clean);
}

async function sendOrderInvoiceAsync(
  record: {
    id: string;
    orderKind: string;
    orderNumber: string;
    buyerPhone: string;
    buyerName: string | null;
    mediatorName?: string | null;
    productName: string;
    productCode: string | null;
    amazonAsin: string | null;
    productImageUrl?: string | null;
    unitPrice: number;
    quantity: number;
    totalAmount: number;
    fees?: number;
  },
  replyTo: string,
): Promise<{
  status: 'SENT_PDF' | 'SENT_TEXT_FALLBACK' | 'FAILED';
  invoiceUrl: string | null;
  timelocked?: boolean;
}> {
  const fees = Number.isFinite(record.fees) ? Math.max(0, Number(record.fees)) : 0;
  const invoiceInput: InvoicePdfInput = {
    invoiceNumber: `INV-${record.orderNumber.slice(-10).replace(/[^A-Z0-9-]/gi, '').toUpperCase() || record.id.slice(-6).toUpperCase()}`,
    invoiceDate: new Date(),
    orderNumber: record.orderNumber,
    orderKind: record.orderKind === 'DIRECT_ORDER' ? 'DIRECT_ORDER' : 'ORDER',
    buyerName: record.buyerName,
    buyerNameMasked: maskBuyerName(record.buyerName),
    buyerPhone: record.buyerPhone,
    mediatorName: record.mediatorName ?? null,
    productName: record.productName,
    productCode: record.productCode,
    amazonAsin: record.amazonAsin,
    productImageUrl: record.productImageUrl ?? null,
    quantity: record.quantity,
    unitPrice: record.unitPrice,
    totalAmount: record.totalAmount,
    ...(fees > 0 ? { fees } : {}),
    status: 'CONFIRMED',
  };

  let status: 'SENT_PDF' | 'SENT_TEXT_FALLBACK' | 'FAILED' = 'FAILED';
  let invoiceUrl: string | null = null;
  let timelocked = false;
  try {
    const productImage = await fetchProductThumbnailForPdf(record.productImageUrl, 5000);
    const pdfBuf = generateInvoicePdfBuffer({ ...invoiceInput, productImage });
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
    } else if (docRes.timelocked) {
      timelocked = true;
      status = 'FAILED';
    } else {
      const txtRes = await sendWhatsAppText(replyTo, buildTextInvoiceSummary(invoiceInput));
      if (txtRes.timelocked) timelocked = true;
      status = txtRes.ok ? 'SENT_TEXT_FALLBACK' : 'FAILED';
    }
  } catch (err) {
    console.warn('[whatsapp-invoice-failed]', {
      orderNumber: record.orderNumber,
      reason: err instanceof Error ? err.message.slice(0, 80) : 'unknown',
    });
    const txtRes = await sendWhatsAppText(replyTo, buildTextInvoiceSummary(invoiceInput));
    if (txtRes.timelocked) timelocked = true;
    status = txtRes.ok ? 'SENT_TEXT_FALLBACK' : 'FAILED';
  }

  await prisma.whatsappOrderConfirmation
    .update({
      where: { id: record.id },
      data: {
        ...(timelocked ? {} : { invoiceSentAt: new Date() }),
        invoiceStatus: status,
        ...(invoiceUrl ? { invoiceUrl } : {}),
      },
    })
    .catch(() => {});

  return { status, invoiceUrl, ...(timelocked ? { timelocked: true } : {}) };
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
      product: { select: { id: true, name: true, imageUrl: true, updatedAt: true, productCode: true, amazonAsin: true } },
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
    const thumbSource = resolveInvoiceThumbnailInput({
      productId: direct.product?.id ?? direct.productId,
      productImageUrl: direct.product?.imageUrl,
      productUpdatedAt: direct.product?.updatedAt,
    });
    const invRes = await sendOrderInvoiceAsync({ ...conf, productImageUrl: thumbSource }, params.replyTo);
    return { found: true, authorized: true, repliesSent: invRes.status === 'FAILED' ? 0 : 1, reason: `invoice-${invRes.status.toLowerCase()}` };
  }

  const order = await prisma.order.findFirst({
    where: { orderId: { equals: cleanOrderNo, mode: 'insensitive' } },
    include: {
      product: { select: { id: true, name: true, imageUrl: true, updatedAt: true, productCode: true, amazonAsin: true, dealFee: true } },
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
  const thumbSource = resolveInvoiceThumbnailInput({
    productId: order.product?.id ?? order.productId,
    productImageUrl: order.product?.imageUrl,
    productUpdatedAt: order.product?.updatedAt,
  });
  const invRes = await sendOrderInvoiceAsync(
    {
      ...conf,
      fees: order.dealFee || order.product?.dealFee || 0,
      mediatorName: order.mediatorName || null,
      productImageUrl: thumbSource,
    },
    params.replyTo,
  );
  return { found: true, authorized: true, repliesSent: invRes.status === 'FAILED' ? 0 : 1, reason: `invoice-${invRes.status.toLowerCase()}` };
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
    include: { product: { select: { id: true, name: true, imageUrl: true, updatedAt: true, productCode: true, amazonAsin: true, dealFee: true } } },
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
    const thumbSource = resolveInvoiceThumbnailInput({
      productId: order.product?.id ?? order.productId,
      productImageUrl: order.product?.imageUrl,
      productUpdatedAt: order.product?.updatedAt,
    });
    const invRes = await sendOrderInvoiceAsync(
      {
        ...conf,
        fees: order.dealFee || order.product?.dealFee || 0,
        mediatorName: order.mediatorName || null,
        productImageUrl: thumbSource,
      },
      conf.buyerPhone,
    );
    return { ok: invRes.status !== 'FAILED', statusCode: invRes.status === 'FAILED' ? 502 : 200, invoiceStatus: invRes.status };
  }

  const direct = await prisma.directOrder.findUnique({
    where: { id: orderRecordId },
    include: { product: { select: { id: true, name: true, imageUrl: true, updatedAt: true, productCode: true, amazonAsin: true } } },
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
    const thumbSource = resolveInvoiceThumbnailInput({
      productId: direct.product?.id ?? direct.productId,
      productImageUrl: direct.product?.imageUrl,
      productUpdatedAt: direct.product?.updatedAt,
    });
    const invRes = await sendOrderInvoiceAsync(
      { ...conf, productImageUrl: thumbSource },
      conf.buyerPhone,
    );
    return { ok: invRes.status !== 'FAILED', statusCode: invRes.status === 'FAILED' ? 502 : 200, invoiceStatus: invRes.status };
  }

  return { ok: false, statusCode: 404, error: 'Order not found.' };
}

/**
 * Handles buyer replies (`OK` / `ACCEPTED` / `CONFIRM` / `YES` / `CANCEL` / `DECLINE` / `NO`).
 * - Legacy PENDING row: confirms immediately and sends Invoice PDF + single Thank You.
 * - Recent auto-confirmed row (<= 7 days):
 *   * CONFIRM -> polite idempotent "already confirmed" reply with ZERO duplicate invoice.
 *   * DECLINE -> marks DECLINED, alerts admins, sends support link.
 * - No matching order: returns `{ handled: false }` so normal chat/AI continues.
 */
export async function handleOrderConfirmationReply(params: {
  senderPhone: string;
  replyTo: string;
  decision: 'CONFIRM' | 'DECLINE';
  rawText?: string;
}): Promise<{ handled: boolean; status?: string; repliesSent: number }> {
  const last10 = getLast10Digits(params.senderPhone);
  if (last10.length !== 10) return { handled: false, repliesSent: 0 };

  const resolveOrderMeta = async (row: {
    orderKind: string;
    orderRecordId: string;
  }): Promise<{
    orderedByRole: string | null;
    mediatorName: string | null;
    dealType: string | null;
    fees: number;
    productImageUrl: string | null;
  }> => {
    if (row.orderKind === 'DIRECT_ORDER') {
      const d = await prisma.directOrder.findUnique({
        where: { id: row.orderRecordId },
        select: {
          orderedByRole: true,
          productId: true,
          product: { select: { id: true, imageUrl: true, updatedAt: true } },
        },
      });
      return {
        orderedByRole: d?.orderedByRole ?? null,
        mediatorName: null,
        dealType: null,
        fees: 0,
        productImageUrl: d
          ? resolveInvoiceThumbnailInput({
              productId: d.product?.id ?? d.productId,
              productImageUrl: d.product?.imageUrl,
              productUpdatedAt: d.product?.updatedAt,
            })
          : null,
      };
    }
    const o = await prisma.order.findUnique({
      where: { id: row.orderRecordId },
      select: {
        createdByRole: true,
        mediatorName: true,
        dealType: true,
        dealFee: true,
        productId: true,
        product: { select: { id: true, imageUrl: true, updatedAt: true, dealFee: true } },
      },
    });
    return {
      orderedByRole: o?.createdByRole ?? null,
      mediatorName: o?.mediatorName ?? null,
      dealType: o?.dealType ?? null,
      fees: o?.dealFee || o?.product?.dealFee || 0,
      productImageUrl: o
        ? resolveInvoiceThumbnailInput({
            productId: o.product?.id ?? o.productId,
            productImageUrl: o.product?.imageUrl,
            productUpdatedAt: o.product?.updatedAt,
          })
        : null,
    };
  };

  const pending = await prisma.whatsappOrderConfirmation.findFirst({
    where: {
      status: 'PENDING',
      buyerPhone: { endsWith: last10 },
    },
    orderBy: { requestSentAt: 'desc' },
  });

  if (pending) {
    const meta = await resolveOrderMeta(pending);
    if (params.decision === 'CONFIRM') {
      await prisma.whatsappOrderConfirmation.update({
        where: { id: pending.id },
        data: {
          status: 'CONFIRMED',
          confirmedAt: new Date(),
        },
      });
      const invStatus = pending.invoiceSentAt
        ? ('SENT_PDF' as const)
        : (
            await sendOrderInvoiceAsync(
              {
                ...pending,
                fees: meta.fees,
                mediatorName: meta.mediatorName,
                productImageUrl: meta.productImageUrl,
              },
              params.replyTo,
            )
          ).status;
      const thankYou = buildOrderThankYouMessage({
        buyerName: pending.buyerName,
        orderNumber: pending.orderNumber,
        productName: pending.productName,
        orderedByRole: meta.orderedByRole,
        dealType: meta.dealType,
        invoiceStatus: invStatus,
      });
      const r = await sendWhatsAppText(params.replyTo, thankYou);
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

  // Pending-only confirmation/decline rule:
  // If no PENDING confirmation exists for this phone, return silently (no reply, no decline, no spam).
  return { handled: false, repliesSent: 0 };
}

/**
 * Skips already-confirmed and already-invoiced orders completely.
 * Safely handles only legacy PENDING rows that have no invoice sent yet.
 */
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
      invoiceSentAt: null,
      reminderSentAt: null,
      requestSentAt: { lte: reminderCutoff },
    },
    orderBy: { requestSentAt: 'asc' },
    take: 50,
  });

  const remindedIds: string[] = [];
  for (const row of dueRows) {
    if (row.invoiceSentAt) continue;
    // Skip reminder if a human team member is active in this chat (or bot paused)
    try {
      const last10 = getLast10Digits(row.buyerPhone);
      if (last10.length === 10) {
        const chatState = await prisma.whatsappChatState.findUnique({
          where: { phone: last10 },
          select: { humanActiveUntil: true, botPaused: true },
        });
        if (
          chatState &&
          (chatState.botPaused ||
            (chatState.humanActiveUntil && chatState.humanActiveUntil.getTime() > Date.now()))
        ) {
          continue;
        }
      }
    } catch {
      // Fail open in mocked environments
    }
    const msg = [
      'ℹ️ *ShopVault Order Update*',
      '',
      `Hi *${sanitizeWaText(row.buyerName, 40) || 'there'}*,`,
      `Your Order *#${row.orderNumber}* (${sanitizeWaText(row.productName, 50)}) is recorded.`,
      '',
      `Reply *INVOICE ${row.orderNumber}* anytime for your invoice copy, or visit your Orders page:`,
      `${getPublicAppUrl()}/user/orders`,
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
      // keep reminderSentAt null so legacy rows retry after cooldown.
      break;
    }
  }

  return { remindedCount: remindedIds.length, confirmationIds: remindedIds };
}

export { sendOrderInvoiceAsync as __sendOrderInvoiceForTests };
