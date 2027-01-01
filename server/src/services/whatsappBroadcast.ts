import { prisma } from '../prisma';
import { getPublicAppUrl } from '../utils/appUrl';
import {
  buildCanonicalAmazonProductUrl,
  extractAmazonAsinFromUrl,
  normalizeAmazonAsin,
  type AmazonMarketplace,
} from '../utils/amazonLinkResolver';
import {
  resolveAbsoluteAssetUrl,
  resolveProductImageUrl,
} from '../utils/productImage';
import {
  getPublicDiscountPercent,
  getPublicMrp,
  getPublicVisiblePrice,
} from '../utils/publicPrice';
import { normalizePhone } from '../utils/referral/phone';
import {
  getSellerWhatsappLast10Set,
  normalizeSellerPhoneLast10,
} from '../utils/sellerPhone';
import {
  getWhatsappSenderStatus,
  isRecipientTimelocked,
  sendWhatsAppImageOrText,
} from './referral/whatsappSender';

export type BroadcastMode = 'COPY_READY' | 'PROVIDER_BROADCAST';

export interface BroadcastProductFilter {
  category?: string;
  brandId?: string;
  status?: string;
  pricingMode?: string;
  search?: string;
}

export interface BroadcastPublicProduct {
  id: string;
  name: string;
  imageUrl: string;
  category: string;
  sourcePlatform: string;
  sourceUrl: string;
  pricingMode: string;
  catalogType: string;
  offerPrice: number;
  actualPrice: number;
  visiblePrice: number | null;
  mrp: number;
  discountPercent: number;
  dealFee: number | null;
  dealModel: string | null;
  available: number;
  status: string;
  dealCategory: string;
  dealType: string;
  amazonAsin: string | null;
  productCode: string | null;
  isVisible: boolean;
  updatedAt: Date;
}

export interface BroadcastPreviewItem {
  productId: string;
  name: string;
  imageUrl: string | null;
  imageMissing: boolean;
  category: string;
  sourcePlatform: string;
  pricingMode: string;
  catalogType: string;
  offerPrice: number;
  actualPrice: number;
  visiblePrice: number | null;
  mrp: number;
  discountPercent: number;
  dealFee: number | null;
  dealModel: string | null;
  available: number;
  status: string;
  productCode: string;
  publicUrl: string;
  orderLink: string;
  caption: string;
  channelPost: string;
  waOrderLink: string | null;
  dealTypeLabel: string;
}

const BROADCAST_PRODUCT_SELECT = {
  id: true,
  name: true,
  imageUrl: true,
  category: true,
  sourcePlatform: true,
  sourceUrl: true,
  pricingMode: true,
  catalogType: true,
  offerPrice: true,
  actualPrice: true,
  dealFee: true,
  dealModel: true,
  available: true,
  status: true,
  dealCategory: true,
  dealType: true,
  amazonAsin: true,
  productCode: true,
  isVisible: true,
  updatedAt: true,
} as const;

const BROADCAST_BATCH_SIZE = 20;
const BROADCAST_BATCH_DELAY_MS = 350;
const MAX_PRODUCTS_PER_BROADCAST = 100;
const MAX_CAPTION_LEN = 900;
const MAX_CHANNEL_POST_LEN = 700;
const MAX_COPY_ALL_CHANNEL_POSTS = 10;
const CHANNEL_POST_SEPARATOR = '\n\n————————————\n\n';
const MAX_DELIVERY_IDEMPOTENCY_KEYS = 20_000;
const ASYNC_QUEUE_THRESHOLD = 20;

function isValidHttpUrl(raw: string | null | undefined): string {
  const clean = String(raw ?? '').trim();
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function getEnvWhatsappChannelUrl(): string {
  return (
    isValidHttpUrl(process.env.WHATSAPP_CHANNEL_URL) ||
    isValidHttpUrl(process.env.REFERRAL_WHATSAPP_CHANNEL_URL)
  );
}

async function resolveBroadcastChannelUrl(): Promise<string> {
  const envUrl = getEnvWhatsappChannelUrl();
  if (envUrl) return envUrl;
  try {
    const campaign = await prisma.referralCampaign.findFirst({
      where: {
        status: 'ACTIVE',
        whatsappChannelUrl: { not: null },
      },
      orderBy: { updatedAt: 'desc' },
      select: { whatsappChannelUrl: true },
    });
    return isValidHttpUrl(campaign?.whatsappChannelUrl);
  } catch {
    return '';
  }
}

export function resolveBroadcastDealTypeLabel(product: {
  catalogType?: string | null;
  dealType?: string | null;
}): string {
  if (String(product.catalogType ?? 'NORMAL').toUpperCase() === 'FIXED') {
    return 'Direct Buy';
  }
  const dt = String(product.dealType ?? '').trim().toUpperCase();
  if (dt === 'RATING') return 'Rating';
  if (dt === 'BOTH') return 'Review + Rating';
  return 'Review';
}

export function buildWaOrderLink(
  orderWhatsappNumber: string | null | undefined,
  productCode: string,
): string | null {
  const digits = String(orderWhatsappNumber ?? '').replace(/\D/g, '');
  if (digits.length < 8) return null;
  const cleanCode = String(productCode ?? '').trim();
  if (!cleanCode) return null;
  return `https://wa.me/${digits}?text=BUY%20${encodeURIComponent(cleanCode)}`;
}

/**
 * Builds a clean, copy-ready WhatsApp Channel post caption for both Normal deals
 * and Fixed Store products. Never trims productCode or wa.me tap-to-order link.
 */
export function buildChannelPostCaption(
  product: Pick<
    BroadcastPublicProduct,
    | 'id'
    | 'name'
    | 'pricingMode'
    | 'catalogType'
    | 'offerPrice'
    | 'actualPrice'
    | 'dealFee'
    | 'dealModel'
    | 'dealCategory'
    | 'dealType'
    | 'amazonAsin'
    | 'productCode'
  >,
  orderWhatsappNumber: string | null | undefined,
  _publicAppUrl: string,
  channelUrl?: string | null,
): string {
  const uniqueCode = resolveBroadcastProductCode(product);
  const waOrderLink = buildWaOrderLink(orderWhatsappNumber, uniqueCode);
  const resolvedChannelUrl = isValidHttpUrl(
    channelUrl !== undefined ? channelUrl : getEnvWhatsappChannelUrl(),
  );

  const isFixed = String(product.catalogType ?? 'NORMAL').toUpperCase() === 'FIXED';
  const isRequest = String(product.pricingMode ?? 'FIXED').toUpperCase() === 'REQUEST';
  const isCommission = String(product.dealModel ?? '').toUpperCase() === 'COMMISSION';
  const dealCat = String(product.dealCategory ?? '').trim().toUpperCase();
  const mrp = Number(product.actualPrice ?? 0);
  const offer = Number(product.offerPrice ?? 0);
  const fee = Number(product.dealFee ?? 0);
  const dealTypeLabel = resolveBroadcastDealTypeLabel(product);

  const priceLines: string[] = [];
  if (isRequest) {
    priceLines.push('💰 *Price:* Price on Request');
    if (fee > 0) priceLines.push(`💼 *Deal Fee:* ₹${formatMoney(fee)}`);
  } else {
    const visiblePrice = getPublicVisiblePrice(product);
    const actualMrp = getPublicMrp(product);
    const discountPct = getPublicDiscountPercent(product);
    if (visiblePrice === null) {
      priceLines.push('💰 *Price:* Price on Request');
    } else if (visiblePrice > 0) {
      priceLines.push(`💰 *Offer Price:* ₹${formatMoney(visiblePrice)}`);
    } else {
      priceLines.push('💰 *Offer Price:* Check link');
    }
    if (visiblePrice !== null && actualMrp > visiblePrice && actualMrp > 0) {
      priceLines.push(`🏷️ *Original Price:* ~₹${formatMoney(actualMrp)}~`);
    }
    if (discountPct > 0) {
      priceLines.push(`🔥 *Discount:* ${discountPct}% OFF`);
    }
    if (!isCommission && fee > 0) {
      priceLines.push(`💼 *Deal Fee:* ₹${formatMoney(fee)}`);
    }
  }

  const typeLines: string[] = [];
  if (isFixed) {
    typeLines.push('🛒 *Type:* Direct Buy (Fixed Catalog)');
  } else {
    typeLines.push(`🔥 Deal Type: ${dealTypeLabel}`);
  }
  if (dealCat === 'EXCHANGE') {
    typeLines.push('🔁 *Type:* Exchange Deal');
  } else if (dealCat === 'EMPTY_BOX') {
    typeLines.push('📦 *Type:* Empty Box Deal');
  }

  const tailLines: string[] = [
    ...priceLines,
    ...typeLines,
    `🔖 Code: ${uniqueCode}`,
    '👤 *Mediator:* Kaleen',
    ...(waOrderLink
      ? ['', '👉 Tap to Order on WhatsApp:', waOrderLink]
      : []),
    ...(resolvedChannelUrl
      ? ['', `📢 Join our channel for daily deals: ${resolvedChannelUrl}`]
      : []),
  ];
  const tailBlock = tailLines.join('\n');

  const nameBudgets = [80, 64, 48, 36];
  for (const maxLen of nameBudgets) {
    const title = sanitizeCaptionLine(product.name, maxLen) || 'ShopVault Deal';
    const candidate = `🛍️ ${title}\n\n${tailBlock}`.trim();
    if (candidate.length <= MAX_CHANNEL_POST_LEN) {
      return candidate;
    }
  }
  const shortTitle = sanitizeCaptionLine(product.name, 28) || 'ShopVault Deal';
  return `🛍️ ${shortTitle}\n\n${tailBlock}`.trim();
}

/**
 * Joins up to 10 channel posts with a clean visual separator for one-click Copy All.
 */
export function buildChannelPostsAll(
  products: Array<
    Pick<
      BroadcastPublicProduct,
      | 'id'
      | 'name'
      | 'pricingMode'
      | 'catalogType'
      | 'offerPrice'
      | 'actualPrice'
      | 'dealFee'
      | 'dealModel'
      | 'dealCategory'
      | 'dealType'
      | 'amazonAsin'
      | 'productCode'
    >
  >,
  orderWhatsappNumber: string | null | undefined,
  publicAppUrl: string,
  channelUrl?: string | null,
): string | null {
  if (!Array.isArray(products) || products.length === 0) return null;
  const posts = products
    .slice(0, MAX_COPY_ALL_CHANNEL_POSTS)
    .map((p) => buildChannelPostCaption(p, orderWhatsappNumber, publicAppUrl, channelUrl));
  return posts.join(CHANNEL_POST_SEPARATOR);
}

/**
 * Resolves the ShopVault WhatsApp order number used in broadcast captions & Post Cards.
 * Priority: WHATSAPP_ORDER_NUMBER -> SUPPORT_WHATSAPP_CONTACT -> null.
 * Formats Indian/Philippine 12-digit numbers nicely for readability; never returns URLs.
 */
export function getOrderWhatsappNumber(): string | null {
  const candidates = [
    process.env.WHATSAPP_ORDER_NUMBER,
    process.env.SUPPORT_WHATSAPP_CONTACT,
  ];
  for (const rawCandidate of candidates) {
    const raw = String(rawCandidate ?? '').trim();
    if (!raw) continue;
    if (/^https?:\/\//i.test(raw)) continue;
    const digits = raw.replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('63')) {
      return `+63 ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
    }
    if (digits.length === 12 && digits.startsWith('91')) {
      return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
    }
    if (digits.length === 10 && /^[6-9]/.test(digits)) {
      return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
    }
    if (digits.length >= 11 && digits.length <= 15) {
      return `+${digits}`;
    }
    return raw.slice(0, 32);
  }
  return null;
}

const sentDeliveryKeys = new Set<string>();

function rememberDeliveryKey(key: string): void {
  if (sentDeliveryKeys.size >= MAX_DELIVERY_IDEMPOTENCY_KEYS) {
    const oldest = sentDeliveryKeys.values().next().value;
    if (oldest) sentDeliveryKeys.delete(oldest);
  }
  sentDeliveryKeys.add(key);
}

export function __resetBroadcastIdempotencyForTests(): void {
  sentDeliveryKeys.clear();
}

function sanitizeCaptionLine(raw: string | null | undefined, maxLen = 120): string {
  return String(raw ?? '')
    .replace(/[*_~`\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function resolveBroadcastProductCode(product: {
  id: string;
  productCode?: string | null;
  amazonAsin?: string | null;
}): string {
  const code = String(product.productCode ?? '').trim();
  if (code) return code;
  const asin = normalizeAmazonAsin(product.amazonAsin);
  if (asin) return asin;
  return product.id;
}

export function buildBroadcastOrderLink(
  product: {
    id: string;
    catalogType?: string | null;
    amazonAsin?: string | null;
    sourceUrl?: string | null;
  },
  publicAppUrl: string,
): string {
  const isFixed = String(product.catalogType ?? 'NORMAL').toUpperCase() === 'FIXED';
  if (isFixed) {
    return `${publicAppUrl}/fixed-product/${encodeURIComponent(product.id)}`;
  }

  const storedAsin = normalizeAmazonAsin(product.amazonAsin);
  if (storedAsin) {
    const marketplace: AmazonMarketplace =
      typeof product.sourceUrl === 'string' && /amazon\.com/i.test(product.sourceUrl)
        ? 'amazon.com'
        : 'amazon.in';
    return buildCanonicalAmazonProductUrl(storedAsin, marketplace);
  }

  const extracted = extractAmazonAsinFromUrl(product.sourceUrl ?? '');
  if (extracted) {
    return buildCanonicalAmazonProductUrl(extracted.asin, extracted.marketplace);
  }

  return `${publicAppUrl}/product/${encodeURIComponent(product.id)}`;
}

export function resolveBroadcastImageUrl(
  product: Pick<BroadcastPublicProduct, 'id' | 'imageUrl' | 'updatedAt'>,
  reqBaseUrl?: string,
): { imageUrl: string | null; imageMissing: boolean } {
  const raw = typeof product.imageUrl === 'string' ? product.imageUrl.trim() : '';
  const resolved = resolveProductImageUrl(product.id, raw, product.updatedAt);
  if (!resolved || resolved.toLowerCase().startsWith('data:')) {
    return { imageUrl: null, imageMissing: true };
  }
  if (/^https:\/\//i.test(resolved)) {
    return { imageUrl: resolved, imageMissing: false };
  }
  if (resolved.startsWith('/')) {
    const publicAppUrl = getPublicAppUrl().replace(/\/+$/, '');
    const cleanReqBase = reqBaseUrl ? reqBaseUrl.replace(/\/+$/, '') : '';
    const isApiAsset =
      resolved.startsWith('/api/') || resolved.startsWith('/uploads/');
    const absFromEnv = resolveAbsoluteAssetUrl(resolved);
    const candidate = isApiAsset
      ? /^https:\/\//i.test(absFromEnv)
        ? absFromEnv
        : /^https:\/\//i.test(cleanReqBase)
          ? `${cleanReqBase}${resolved}`
          : /^https:\/\//i.test(publicAppUrl)
            ? `${publicAppUrl}${resolved}`
            : ''
      : /^https:\/\//i.test(publicAppUrl)
        ? `${publicAppUrl}${resolved}`
        : /^https:\/\//i.test(absFromEnv)
          ? absFromEnv
          : '';
    if (candidate && /^https:\/\//i.test(candidate)) {
      return { imageUrl: candidate, imageMissing: false };
    }
  }
  return { imageUrl: null, imageMissing: true };
}

function formatMoney(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/**
 * Builds a concise, caption-friendly WhatsApp broadcast message containing ONLY
 * public product fields (never adminProfit, sellerCommission, sellerDealAmount, or brand secrets).
 */
export function buildBroadcastCaption(
  product: BroadcastPublicProduct,
  publicAppUrl: string,
  messageTemplate?: string | null,
  orderWhatsappNumber?: string | null,
): string {
  const uniqueCode = resolveBroadcastProductCode(product);
  const isFixed = String(product.catalogType ?? 'NORMAL').toUpperCase() === 'FIXED';
  const publicUrl = isFixed
    ? `${publicAppUrl}/fixed-product/${encodeURIComponent(product.id)}`
    : `${publicAppUrl}/product/${encodeURIComponent(product.id)}`;
  const isRequest = String(product.pricingMode ?? 'FIXED').toUpperCase() === 'REQUEST';
  const isCommission = String(product.dealModel ?? '').toUpperCase() === 'COMMISSION';
  const safeName = sanitizeCaptionLine(product.name, 90) || 'ShopVault Deal';
  const safeCategory = sanitizeCaptionLine(product.category, 40) || 'General';
  const mrp = Number(product.actualPrice ?? 0);
  const offer = Number(product.offerPrice ?? 0);
  const fee = Number(product.dealFee ?? 0);
  const resolvedWaNumber =
    orderWhatsappNumber !== undefined ? orderWhatsappNumber : getOrderWhatsappNumber();

  const priceLines: string[] = [];
  if (isRequest) {
    priceLines.push('• *Price:* Price on Request');
  } else {
    const visiblePrice = getPublicVisiblePrice(product);
    const actualMrp = getPublicMrp(product);
    const discountPct = getPublicDiscountPercent(product);
    if (visiblePrice === null) {
      priceLines.push('• *Price:* Price on Request');
    } else if (visiblePrice > 0) {
      priceLines.push(`• *Offer Price:* ₹${formatMoney(visiblePrice)}`);
    } else {
      priceLines.push('• *Offer Price:* Check link');
    }
    if (visiblePrice !== null && actualMrp > visiblePrice && actualMrp > 0) {
      priceLines.push(`• *MRP:* ~₹${formatMoney(actualMrp)}~`);
    }
    if (discountPct > 0) {
      priceLines.push(`• *Discount:* ${discountPct}% OFF`);
    }
    if (!isCommission && fee > 0) {
      priceLines.push(`• *Deal Fee:* ₹${formatMoney(fee)}`);
    }
  }

  const stockText =
    Number.isFinite(product.available) && product.available > 0
      ? `${product.available} left`
      : 'Out of stock';

  const footerLines = [
    '📲 *Order on WhatsApp:*',
    ...(resolvedWaNumber ? [resolvedWaNumber] : []),
    '',
    `सिर्फ इतना भेजें 👉 *BUY ${uniqueCode}*`,
    'या ऑर्डर चेक करने के लिए 👉 *ORDER <order no>*',
    '',
    `To order: send *BUY ${uniqueCode}*`,
    'To check order: send *ORDER <order no>*',
  ];
  const footerBlock = footerLines.join('\n');

  const buildBody = (noteMaxLen: number, nameMaxLen: number): string => {
    const note = messageTemplate ? sanitizeCaptionLine(messageTemplate, noteMaxLen) : '';
    const title = sanitizeCaptionLine(product.name, nameMaxLen) || safeName;
    return [
      ...(note ? [note, ''] : []),
      `🛍️ *${title}*`,
      '',
      `• Code: ${uniqueCode}`,
      ...priceLines,
      `• Category: ${safeCategory}`,
      `• Stock: ${stockText}`,
      '👤 *Mediator:* Kaleen',
      '',
      '🔗 *Product Page / Order Here:*',
      publicUrl,
    ].join('\n');
  };

  // Preserve the Order on WhatsApp footer intact by trimming optional note/title first.
  const noteBudget = [180, 100, 60, 0];
  const nameBudget = [90, 70, 50];
  for (const nLen of noteBudget) {
    for (const tLen of nameBudget) {
      const candidate = `${buildBody(nLen, tLen)}\n\n${footerBlock}`.trim();
      if (candidate.length <= MAX_CAPTION_LEN) {
        return candidate;
      }
    }
  }

  const minimal = `${buildBody(0, 40)}\n\n${footerBlock}`.trim();
  if (minimal.length <= MAX_CAPTION_LEN) return minimal;
  const maxBodyLen = Math.max(80, MAX_CAPTION_LEN - footerBlock.length - 4);
  return `${buildBody(0, 40).slice(0, maxBodyLen).trim()}…\n\n${footerBlock}`;
}

function toPreviewItem(
  product: BroadcastPublicProduct,
  publicAppUrl: string,
  messageTemplate?: string | null,
  reqBaseUrl?: string,
  orderWhatsappNumber?: string | null,
  channelUrl?: string | null,
): BroadcastPreviewItem {
  const productCode = resolveBroadcastProductCode(product);
  const publicUrl = `${publicAppUrl}/product/${encodeURIComponent(product.id)}`;
  const orderLink = buildBroadcastOrderLink(product, publicAppUrl);
  const { imageUrl, imageMissing } = resolveBroadcastImageUrl(product, reqBaseUrl);
  const resolvedWaNumber =
    orderWhatsappNumber !== undefined ? orderWhatsappNumber : getOrderWhatsappNumber();
  const waOrderLink = buildWaOrderLink(resolvedWaNumber, productCode);
  const dealTypeLabel = resolveBroadcastDealTypeLabel(product);
  return {
    productId: product.id,
    name: product.name,
    imageUrl,
    imageMissing,
    category: product.category,
    sourcePlatform: product.sourcePlatform,
    pricingMode: product.pricingMode,
    catalogType: product.catalogType,
    offerPrice: product.offerPrice,
    actualPrice: product.actualPrice,
    visiblePrice: getPublicVisiblePrice(product),
    mrp: getPublicMrp(product),
    discountPercent: getPublicDiscountPercent(product),
    dealFee: product.dealFee,
    dealModel: product.dealModel,
    available: product.available,
    status: product.status,
    productCode,
    publicUrl,
    orderLink,
    caption: buildBroadcastCaption(
      product,
      publicAppUrl,
      messageTemplate,
      resolvedWaNumber,
    ),
    channelPost: buildChannelPostCaption(
      product,
      resolvedWaNumber,
      publicAppUrl,
      channelUrl,
    ),
    waOrderLink,
    dealTypeLabel,
  };
}

async function fetchBroadcastProducts(params: {
  productIds?: string[];
  filter?: BroadcastProductFilter;
}): Promise<BroadcastPublicProduct[]> {
  const ids = Array.isArray(params.productIds)
    ? Array.from(
        new Set(
          params.productIds
            .map((id) => String(id ?? '').trim())
            .filter(Boolean),
        ),
      ).slice(0, MAX_PRODUCTS_PER_BROADCAST)
    : [];

  if (ids.length > 0) {
    const rows = (await prisma.product.findMany({
      where: { id: { in: ids } },
      select: BROADCAST_PRODUCT_SELECT,
      take: MAX_PRODUCTS_PER_BROADCAST,
    })) as BroadcastPublicProduct[];
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => byId.get(id)).filter((r): r is BroadcastPublicProduct => Boolean(r));
  }

  const f = params.filter ?? {};
  const where: Record<string, unknown> = { isVisible: true };
  if (f.category && f.category.trim() && f.category.toUpperCase() !== 'ALL') {
    where.category = { equals: f.category.trim(), mode: 'insensitive' };
  }
  if (f.brandId && f.brandId.trim()) {
    where.brandId = f.brandId.trim();
  }
  if (f.status && f.status.trim() && f.status.toUpperCase() !== 'ALL') {
    where.status = { equals: f.status.trim(), mode: 'insensitive' };
  }
  if (f.pricingMode && f.pricingMode.trim() && f.pricingMode.toUpperCase() !== 'ALL') {
    where.pricingMode = f.pricingMode.trim().toUpperCase();
  }
  if (f.search && f.search.trim()) {
    const q = f.search.trim();
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { productCode: { equals: q.toUpperCase(), mode: 'insensitive' } },
      { amazonAsin: { equals: q.toUpperCase(), mode: 'insensitive' } },
    ];
  }

  return (await prisma.product.findMany({
    where,
    select: BROADCAST_PRODUCT_SELECT,
    orderBy: { updatedAt: 'desc' },
    take: MAX_PRODUCTS_PER_BROADCAST,
  })) as BroadcastPublicProduct[];
}

export async function previewBroadcastProducts(params: {
  productIds?: string[];
  filter?: BroadcastProductFilter;
  messageTemplate?: string | null;
  reqBaseUrl?: string;
}): Promise<{
  items: BroadcastPreviewItem[];
  total: number;
  publicAppUrl: string;
  orderWhatsappNumber: string | null;
  channelPostsAll: string | null;
}> {
  const publicAppUrl = getPublicAppUrl();
  const orderWhatsappNumber = getOrderWhatsappNumber();
  const [channelUrl, products] = await Promise.all([
    resolveBroadcastChannelUrl(),
    fetchBroadcastProducts({
      productIds: params.productIds,
      filter: params.filter,
    }),
  ]);
  const items = products.map((p) =>
    toPreviewItem(
      p,
      publicAppUrl,
      params.messageTemplate,
      params.reqBaseUrl,
      orderWhatsappNumber,
      channelUrl,
    ),
  );
  const channelPostsAll = buildChannelPostsAll(
    products,
    orderWhatsappNumber,
    publicAppUrl,
    channelUrl,
  );
  return { items, total: items.length, publicAppUrl, orderWhatsappNumber, channelPostsAll };
}

export async function createProductBroadcast(params: {
  productIds?: string[];
  filter?: BroadcastProductFilter;
  mode: BroadcastMode;
  title?: string | null;
  messageTemplate?: string | null;
  createdBy?: string | null;
  reqBaseUrl?: string;
}) {
  const publicAppUrl = getPublicAppUrl();
  const products = await fetchBroadcastProducts({
    productIds: params.productIds,
    filter: params.filter,
  });
  if (products.length === 0) {
    const err = new Error('No matching products found for this broadcast.');
    (err as Error & { status?: number }).status = 400;
    throw err;
  }

  const mode: BroadcastMode =
    params.mode === 'PROVIDER_BROADCAST' ? 'PROVIDER_BROADCAST' : 'COPY_READY';
  const senderStatus = getWhatsappSenderStatus();
  const productIds = products.map((p) => p.id);
  const initialStatus = mode === 'COPY_READY' ? 'READY' : 'DRAFT';

  const broadcast = await prisma.$transaction(async (tx) => {
    const created = await tx.productBroadcast.create({
      data: {
        title: params.title ? String(params.title).trim().slice(0, 120) : null,
        messageTemplate: params.messageTemplate
          ? String(params.messageTemplate).trim().slice(0, 500)
          : null,
        productIds,
        mode,
        provider: senderStatus.provider ?? null,
        status: initialStatus,
        totalCount: products.length,
        createdBy: params.createdBy ?? null,
      },
    });
    await tx.productBroadcastItem.createMany({
      data: productIds.map((productId) => ({
        broadcastId: created.id,
        productId,
        status: 'PENDING',
      })),
    });
    return created;
  });

  const orderWhatsappNumber = getOrderWhatsappNumber();
  const channelUrl = await resolveBroadcastChannelUrl();
  const previews = products.map((p) =>
    toPreviewItem(
      p,
      publicAppUrl,
      broadcast.messageTemplate,
      params.reqBaseUrl,
      orderWhatsappNumber,
      channelUrl,
    ),
  );

  return {
    broadcast,
    items: previews,
    orderWhatsappNumber,
    channelPostsAll: buildChannelPostsAll(
      products,
      orderWhatsappNumber,
      publicAppUrl,
      channelUrl,
    ),
  };
}

export async function listProductBroadcasts(params: { take?: number; skip?: number }) {
  const take = Math.max(1, Math.min(100, Number(params.take) || 20));
  const skip = Math.max(0, Number(params.skip) || 0);
  const [total, broadcasts] = await Promise.all([
    prisma.productBroadcast.count(),
    prisma.productBroadcast.findMany({
      orderBy: { createdAt: 'desc' },
      take,
      skip,
    }),
  ]);
  return { total, hasMore: skip + broadcasts.length < total, broadcasts };
}

export async function getProductBroadcastDetails(id: string, reqBaseUrl?: string) {
  const broadcast = await prisma.productBroadcast.findUnique({
    where: { id },
    include: {
      items: {
        orderBy: { id: 'asc' },
      },
    },
  });
  if (!broadcast) {
    return null;
  }

  const publicAppUrl = getPublicAppUrl();
  const orderWhatsappNumber = getOrderWhatsappNumber();
  const channelUrl = await resolveBroadcastChannelUrl();
  const ids = Array.from(new Set(broadcast.items.map((item) => item.productId)));
  const products = ids.length
    ? ((await prisma.product.findMany({
        where: { id: { in: ids } },
        select: BROADCAST_PRODUCT_SELECT,
      })) as BroadcastPublicProduct[])
    : [];
  const productMap = new Map(products.map((p) => [p.id, p]));

  const detailedItems = broadcast.items.map((item) => {
    const product = productMap.get(item.productId);
    const preview = product
      ? toPreviewItem(
          product,
          publicAppUrl,
          broadcast.messageTemplate,
          reqBaseUrl,
          orderWhatsappNumber,
          channelUrl,
        )
      : null;
    const deliveryMode =
      item.status === 'SENT'
        ? item.error && item.error.startsWith('TEXT_FALLBACK:')
          ? 'text_fallback'
          : preview?.imageUrl
            ? 'image'
            : 'text'
        : null;
    return {
      id: item.id,
      productId: item.productId,
      status: item.status,
      deliveryMode,
      error: item.error,
      sentAt: item.sentAt?.toISOString() ?? null,
      preview,
    };
  });

  const detailChannelPosts = detailedItems
    .map((i) => i.preview?.channelPost)
    .filter((c): c is string => Boolean(c));

  return {
    broadcast,
    items: detailedItems,
    orderWhatsappNumber,
    channelPostsAll:
      detailChannelPosts.length > 0
        ? detailChannelPosts.slice(0, MAX_COPY_ALL_CHANNEL_POSTS).join(CHANNEL_POST_SEPARATOR)
        : null,
    copyReadyText: detailedItems
      .map((i) => i.preview?.caption)
      .filter((c): c is string => Boolean(c))
      .join('\n\n──────────\n\n'),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runProviderBroadcastBatch(params: {
  broadcastId: string;
  items: Array<{ id: string; productId: string; preview: BroadcastPreviewItem }>;
  subscribers: Array<{ id: string; phone: string }>;
}): Promise<{ sentCount: number; failedCount: number; skippedCount: number; status: string }> {
  let sentCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  let opsInBatch = 0;

  for (const item of params.items) {
    let itemSent = 0;
    let itemSentFallback = 0;
    let itemFailed = 0;
    let itemSkipped = 0;
    let lastError: string | null = null;

    for (const sub of params.subscribers) {
      const deliveryKey = `${params.broadcastId}:${item.productId}:${sub.phone}`;
      if (sentDeliveryKeys.has(deliveryKey)) {
        itemSkipped += 1;
        continue;
      }
      if (isRecipientTimelocked(sub.phone)) {
        itemFailed += 1;
        lastError = 'Recipient temporarily timelocked.';
        continue;
      }

      const sendRes = await sendWhatsAppImageOrText(
        sub.phone,
        item.preview.imageUrl,
        item.preview.caption,
      );
      if (sendRes.ok) {
        rememberDeliveryKey(deliveryKey);
        itemSent += 1;
        if (sendRes.deliveryMode === 'text_fallback' || sendRes.fallbackToText) {
          itemSentFallback += 1;
        }
      } else {
        itemFailed += 1;
        lastError = (sendRes.error || 'send_failed').slice(0, 180);
      }

      opsInBatch += 1;
      if (opsInBatch >= BROADCAST_BATCH_SIZE) {
        opsInBatch = 0;
        await sleep(BROADCAST_BATCH_DELAY_MS);
      }
    }

    const itemStatus =
      itemSent > 0
        ? 'SENT'
        : itemFailed > 0
          ? 'FAILED'
          : itemSkipped > 0
            ? 'SKIPPED'
            : 'FAILED';

    if (itemStatus === 'SENT') sentCount += 1;
    else if (itemStatus === 'FAILED') failedCount += 1;
    else skippedCount += 1;

    await prisma.productBroadcastItem.update({
      where: { id: item.id },
      data: {
        status: itemStatus,
        error:
          itemStatus === 'SENT'
            ? itemSentFallback > 0
              ? `TEXT_FALLBACK: Sent text with image link (${itemSentFallback}/${itemSent})`
              : null
            : lastError,
        sentAt: itemStatus === 'SENT' ? new Date() : null,
      },
    });
  }

  const finalStatus =
    sentCount === params.items.length
      ? 'SENT'
      : sentCount > 0 || skippedCount > 0
        ? failedCount > 0
          ? 'PARTIAL'
          : 'SENT'
        : 'FAILED';

  await prisma.productBroadcast.update({
    where: { id: params.broadcastId },
    data: {
      status: finalStatus,
      sentCount,
      failedCount,
      sentAt: sentCount > 0 ? new Date() : null,
    },
  });

  console.info('[whatsapp-broadcast] finished', {
    broadcastId: params.broadcastId,
    status: finalStatus,
    sentCount,
    failedCount,
    skippedCount,
  });

  return { sentCount, failedCount, skippedCount, status: finalStatus };
}

export async function sendProductBroadcast(params: {
  broadcastId: string;
  target?: 'channel' | 'subscribers';
  reqBaseUrl?: string;
}) {
  const details = await getProductBroadcastDetails(params.broadcastId, params.reqBaseUrl);
  if (!details) {
    const err = new Error('Broadcast not found.');
    (err as Error & { status?: number }).status = 404;
    throw err;
  }

  const { broadcast, items } = details;
  if (broadcast.mode === 'COPY_READY') {
    if (broadcast.status !== 'READY') {
      await prisma.productBroadcast.update({
        where: { id: broadcast.id },
        data: { status: 'READY' },
      });
    }
    return {
      ok: true,
      httpStatus: 200,
      status: 'READY',
      broadcastId: broadcast.id,
      copyReadyText: details.copyReadyText,
      items,
      instructions:
        'WhatsApp Channels do not support API posting. Copy each caption + image and post manually in your WhatsApp Channel.',
    };
  }

  const senderStatus = getWhatsappSenderStatus();
  if (params.target === 'channel' || !senderStatus.configured) {
    await prisma.productBroadcast.update({
      where: { id: broadcast.id },
      data: { status: 'READY', provider: senderStatus.provider ?? null },
    });
    return {
      ok: true,
      httpStatus: 200,
      status: 'channel_not_supported',
      fallbackMode: 'COPY_READY',
      broadcastId: broadcast.id,
      copyReadyText: details.copyReadyText,
      items,
      instructions:
        params.target === 'channel'
          ? 'WhatsApp Channels do not have a public posting API. Switched to copy-ready fallback — copy caption + image and post manually.'
          : 'WhatsApp sender provider is not configured on this server. Use copy-ready mode to post manually.',
    };
  }

  const rawSubscribers = await prisma.whatsappBroadcastSubscriber.findMany({
    where: { isActive: true },
    select: { id: true, phone: true },
    orderBy: { optedInAt: 'asc' },
  });
  const sellerSet = await getSellerWhatsappLast10Set();
  const subscribers = rawSubscribers.filter(
    (s) => !sellerSet.has(normalizeSellerPhoneLast10(s.phone)),
  );
  if (subscribers.length === 0) {
    const err = new Error(
      rawSubscribers.length > 0
        ? 'All active subscribers match Brand seller numbers (skipped by default). Use Copy-Ready mode for WhatsApp Channel.'
        : 'No active opted-in subscribers found. Add subscribers or use Copy-Ready mode for WhatsApp Channel.',
    );
    (err as Error & { status?: number }).status = 400;
    throw err;
  }

  const pendingItems = items.filter(
    (item): item is typeof item & { preview: BroadcastPreviewItem } =>
      item.status !== 'SENT' && Boolean(item.preview),
  );
  if (pendingItems.length === 0) {
    return {
      ok: true,
      httpStatus: 200,
      status: broadcast.status,
      broadcastId: broadcast.id,
      alreadySent: true,
      sentCount: broadcast.sentCount,
      failedCount: broadcast.failedCount,
    };
  }

  const totalDeliveries = pendingItems.length * subscribers.length;
  if (totalDeliveries > ASYNC_QUEUE_THRESHOLD) {
    await prisma.productBroadcast.update({
      where: { id: broadcast.id },
      data: { status: 'SENDING', provider: senderStatus.provider ?? null },
    });
    setImmediate(() => {
      void runProviderBroadcastBatch({
        broadcastId: broadcast.id,
        items: pendingItems.map((i) => ({
          id: i.id,
          productId: i.productId,
          preview: i.preview,
        })),
        subscribers,
      }).catch((err) => {
        console.error('[whatsapp-broadcast] background-error', {
          broadcastId: broadcast.id,
          reason: err instanceof Error ? err.message.slice(0, 120) : 'unknown',
        });
      });
    });
    return {
      ok: true,
      httpStatus: 202,
      status: 'SENDING',
      queued: true,
      broadcastId: broadcast.id,
      subscriberCount: subscribers.length,
      itemCount: pendingItems.length,
      totalDeliveries,
    };
  }

  const outcome = await runProviderBroadcastBatch({
    broadcastId: broadcast.id,
    items: pendingItems.map((i) => ({
      id: i.id,
      productId: i.productId,
      preview: i.preview,
    })),
    subscribers,
  });

  return {
    ok: outcome.status !== 'FAILED',
    httpStatus: 200,
    broadcastId: broadcast.id,
    subscriberCount: subscribers.length,
    ...outcome,
  };
}

export async function upsertBroadcastSubscriber(params: {
  phone: string;
  name?: string | null;
}) {
  const normalized = normalizePhone(params.phone);
  if (!normalized) {
    const err = new Error('Enter a valid WhatsApp phone number (10-digit Indian or E.164).');
    (err as Error & { status?: number }).status = 400;
    throw err;
  }
  const cleanName = params.name ? String(params.name).trim().slice(0, 80) : null;
  return prisma.whatsappBroadcastSubscriber.upsert({
    where: { phone: normalized },
    create: {
      phone: normalized,
      name: cleanName,
      isActive: true,
    },
    update: {
      ...(cleanName !== null ? { name: cleanName } : {}),
      isActive: true,
    },
  });
}

export async function listBroadcastSubscribers(params?: { includeInactive?: boolean }) {
  const includeInactive = Boolean(params?.includeInactive);
  const subscribers = await prisma.whatsappBroadcastSubscriber.findMany({
    where: includeInactive ? undefined : { isActive: true },
    orderBy: [{ isActive: 'desc' }, { optedInAt: 'desc' }],
  });
  return {
    total: subscribers.length,
    activeCount: subscribers.filter((s) => s.isActive).length,
    subscribers,
  };
}

export async function deactivateBroadcastSubscriber(id: string) {
  const existing = await prisma.whatsappBroadcastSubscriber.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) {
    const err = new Error('Subscriber not found.');
    (err as Error & { status?: number }).status = 404;
    throw err;
  }
  return prisma.whatsappBroadcastSubscriber.update({
    where: { id },
    data: { isActive: false },
  });
}
