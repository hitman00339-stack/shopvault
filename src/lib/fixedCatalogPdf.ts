import { jsPDF } from 'jspdf';
import type { PublicFixedCatalogItem } from './api';
import { API_BASE_URL } from './apiClient';
import {
  DEFAULT_TELEGRAM_CHANNEL_URL,
  SHOPVAULT_SITE_URL,
  loadCachedTelegramUrl,
  sanitizeExternalUrl,
} from './constants';
import { drawPdfDiagonalWatermark, formatPdfCurrency } from './pdfWatermark';
import {
  getPublicDiscountPercent,
  getPublicMrp,
  getPublicVisiblePrice,
} from './publicPrice';

// Branded PDF palette (ShapVault restrained emerald + slate navy)
const PDF_ACCENT: [number, number, number] = [26, 127, 75];
const PDF_ACCENT_BRIGHT: [number, number, number] = [44, 168, 102];
const PDF_ACCENT_SOFT: [number, number, number] = [232, 243, 236];
const PDF_NAVY: [number, number, number] = [14, 24, 36];
const PDF_TELEGRAM: [number, number, number] = [34, 158, 217];
const PDF_INK: [number, number, number] = [29, 29, 31];
const PDF_MUTED: [number, number, number] = [104, 104, 112];
const PDF_TERTIARY: [number, number, number] = [142, 142, 147];
const PDF_LINE: [number, number, number] = [224, 224, 230];
const PDF_SHADOW: [number, number, number] = [234, 234, 240];
const PDF_CANVAS: [number, number, number] = [245, 245, 248];
const PDF_CARD_ALT: [number, number, number] = [252, 252, 254];
const PDF_DANGER: [number, number, number] = [217, 58, 58];
const PDF_WARNING: [number, number, number] = [184, 110, 0];
const PDF_INFO: [number, number, number] = [28, 92, 180];

export interface PdfEmbeddedImage {
  dataUrl: string;
  width: number;
  height: number;
}

export interface FixedCatalogPdfOptions {
  title?: string;
  generatedAt?: string;
  products: PublicFixedCatalogItem[];
  isShared?: boolean;
  telegramUrl?: string;
  siteUrl?: string;
  sharedCatalogUrl?: string;
  preloadedImages?: Map<string, PdfEmbeddedImage | null>;
  logoImage?: PdfEmbeddedImage | null;
}

import {
  DEFAULT_PUBLIC_SITE_ORIGIN,
  getLiveSiteOrigin,
} from './constants';

function getSiteOrigin(siteUrl: string): string {
  try {
    return new URL(siteUrl).origin;
  } catch {
    return getLiveSiteOrigin();
  }
}

/**
 * Resolves the clickable destination URL for a catalog product card:
 * 1. Valid https sourceUrl if explicitly provided on the product item.
 * 2. ShopVault direct fixed-product route (/fixed-product/:id).
 * 3. Shared catalog anchor fallback (#product-:id).
 */
export function resolveCatalogProductUrl(
  product: Pick<PublicFixedCatalogItem, 'id' | 'sourceUrl'>,
  options?: { siteUrl?: string; sharedCatalogUrl?: string },
): string {
  const safeSource = sanitizeExternalUrl(product.sourceUrl, {
    httpsOnly: true,
  });
  if (safeSource) return safeSource;

  const siteUrl = sanitizeExternalUrl(options?.siteUrl) ?? SHOPVAULT_SITE_URL;
  const origin = getSiteOrigin(siteUrl);
  if (product.id && product.id.trim().length > 0) {
    return `${origin}/fixed-product/${encodeURIComponent(product.id.trim())}`;
  }

  const safeShared = sanitizeExternalUrl(options?.sharedCatalogUrl);
  if (safeShared) {
    return `${safeShared.split('#')[0]}#product-${encodeURIComponent(product.id || 'item')}`;
  }

  return siteUrl;
}

function formatHostLabel(url: string, fallback: string): string {
  try {
    const parsed = new URL(url);
    const cleanPath = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${parsed.host}${cleanPath}`.slice(0, 42);
  } catch {
    return fallback;
  }
}

function fitContain(
  imgW: number,
  imgH: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
): { x: number; y: number; w: number; h: number } {
  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  const scale = Math.min(boxW / safeW, boxH / safeH);
  const w = safeW * scale;
  const h = safeH * scale;
  return {
    x: boxX + (boxW - w) / 2,
    y: boxY + (boxH - h) / 2,
    w,
    h,
  };
}

function clampLinesWithEllipsis(
  doc: jsPDF,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const raw = (text ?? '').replace(/\s+/g, ' ').trim() || 'Untitled Product';
  const lines = doc.splitTextToSize(raw, maxWidth) as string[];
  if (lines.length <= maxLines) return lines;
  const sliced = lines.slice(0, maxLines);
  let last = sliced[maxLines - 1] ?? '';
  while (last.length > 3 && doc.getTextWidth(`${last}...`) > maxWidth) {
    last = last.slice(0, -1).trimEnd();
  }
  sliced[maxLines - 1] = `${last}...`;
  return sliced;
}

function drawVectorArrow(
  doc: jsPDF,
  x: number,
  y: number,
  size: number,
  color: [number, number, number],
  lineWidth = 1.2,
): void {
  doc.setDrawColor(...color);
  doc.setLineWidth(lineWidth);
  doc.line(x, y, x + size, y);
  doc.line(x + size - size * 0.38, y - size * 0.34, x + size, y);
  doc.line(x + size - size * 0.38, y + size * 0.34, x + size, y);
}

function drawMonogramPlaceholder(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  compact = false,
): void {
  doc.setFillColor(...PDF_CANVAS);
  doc.setDrawColor(...PDF_LINE);
  doc.setLineWidth(0.5);
  doc.roundedRect(x, y, w, h, compact ? 6 : 8, compact ? 6 : 8, 'FD');

  const badgeR = compact ? 14 : 22;
  const cx = x + w / 2;
  const cy = compact ? y + h / 2 : y + h / 2 - 8;

  doc.setFillColor(...PDF_ACCENT_SOFT);
  doc.circle(cx, cy, badgeR, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 11 : 16);
  doc.setTextColor(...PDF_ACCENT);
  doc.text('SV', cx, cy + (compact ? 4 : 5.5), { align: 'center' });

  if (!compact) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...PDF_TERTIARY);
    doc.text('Image unavailable', cx, cy + badgeR + 13, { align: 'center' });
  }
}

function drawBannerGradient(
  doc: jsPDF,
  width: number,
  height: number,
): void {
  const steps = 48;
  const stepW = width / steps;
  for (let i = 0; i < steps; i += 1) {
    const t = i / (steps - 1);
    const r = Math.round(PDF_NAVY[0] + (PDF_ACCENT[0] - PDF_NAVY[0]) * t);
    const g = Math.round(PDF_NAVY[1] + (PDF_ACCENT[1] - PDF_NAVY[1]) * t);
    const b = Math.round(PDF_NAVY[2] + (PDF_ACCENT[2] - PDF_NAVY[2]) * t);
    doc.setFillColor(r, g, b);
    doc.rect(i * stepW, 0, stepW + 0.8, height, 'F');
  }
  doc.setFillColor(...PDF_ACCENT_BRIGHT);
  doc.rect(0, 0, width, 4, 'F');
}

function drawEmbeddedImage(
  doc: jsPDF,
  image: PdfEmbeddedImage | null | undefined,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  compact = false,
): void {
  if (!image?.dataUrl) {
    drawMonogramPlaceholder(doc, boxX, boxY, boxW, boxH, compact);
    return;
  }
  try {
    const rect = fitContain(image.width, image.height, boxX, boxY, boxW, boxH);
    const fmt = image.dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
    doc.addImage(image.dataUrl, fmt, rect.x, rect.y, rect.w, rect.h, undefined, 'FAST');
  } catch {
    drawMonogramPlaceholder(doc, boxX, boxY, boxW, boxH, compact);
  }
}

function bitmapToJpegDataUrl(
  source: ImageBitmap | HTMLImageElement,
  naturalW: number,
  naturalH: number,
  maxPx: number,
  quality: number,
): PdfEmbeddedImage | null {
  const ratio = Math.min(1, maxPx / Math.max(naturalW, naturalH, 1));
  const width = Math.max(1, Math.round(naturalW * ratio));
  const height = Math.max(1, Math.round(naturalH * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return {
    dataUrl: canvas.toDataURL('image/jpeg', quality),
    width,
    height,
  };
}

async function fetchImageViaCorsFetch(
  url: string,
  maxPx: number,
  quality: number,
  timeoutMs = 5000,
): Promise<PdfEmbeddedImage | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    try {
      return bitmapToJpegDataUrl(
        bitmap,
        bitmap.width,
        bitmap.height,
        maxPx,
        quality,
      );
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function fetchImageViaHtmlImage(
  url: string,
  maxPx: number,
  quality: number,
  timeoutMs = 5000,
): Promise<PdfEmbeddedImage | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: PdfEmbeddedImage | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    img.onload = () => {
      try {
        finish(
          bitmapToJpegDataUrl(
            img,
            img.naturalWidth || img.width,
            img.naturalHeight || img.height,
            maxPx,
            quality,
          ),
        );
      } catch {
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = url;
  });
}

/**
 * Fetches an external/relative image URL into a compact, crisp JPEG data URL
 * with natural dimensions for undistorted contain-fit PDF rendering.
 * Falls back to crossOrigin <img> and then the backend zero-SSRF product image proxy.
 */
async function loadPdfImageDataUrl(
  rawUrl: string,
  options: { maxPx: number; quality: number; fallbackProxyUrl?: string },
): Promise<PdfEmbeddedImage | null> {
  if (!rawUrl || typeof window === 'undefined') return null;

  const direct = await fetchImageViaCorsFetch(
    rawUrl,
    options.maxPx,
    options.quality,
  );
  if (direct) return direct;

  const viaImg = await fetchImageViaHtmlImage(
    rawUrl,
    options.maxPx,
    options.quality,
  );
  if (viaImg) return viaImg;

  if (options.fallbackProxyUrl && options.fallbackProxyUrl !== rawUrl) {
    return fetchImageViaCorsFetch(
      options.fallbackProxyUrl,
      options.maxPx,
      options.quality,
      6500,
    );
  }
  return null;
}

async function resolveThumbnailsInBatches(
  items: PublicFixedCatalogItem[],
  maxPx: number,
  quality: number,
  concurrency = 5,
): Promise<Map<string, PdfEmbeddedImage | null>> {
  const result = new Map<string, PdfEmbeddedImage | null>();
  for (let i = 0; i < items.length; i += concurrency) {
    const slice = items.slice(i, i + concurrency);
    const settled = await Promise.all(
      slice.map(async (item) => {
        const isHttp = /^https?:\/\//i.test(item.imageUrl ?? '');
        const fallbackProxyUrl =
          isHttp && item.id
            ? `${API_BASE_URL}/api/fixed-catalog/product/${encodeURIComponent(item.id)}/image`
            : undefined;
        return {
          id: item.id,
          image: await loadPdfImageDataUrl(item.imageUrl, {
            maxPx,
            quality,
            fallbackProxyUrl,
          }),
        };
      }),
    );
    for (const entry of settled) {
      result.set(entry.id, entry.image);
    }
  }
  return result;
}

function drawFooter(
  doc: jsPDF,
  opts: {
    pageNum: number;
    totalPages: number;
    pageWidth: number;
    pageHeight: number;
    marginX: number;
    formattedDate: string;
    telegramUrl: string;
    siteUrl: string;
    sharedCatalogUrl: string | null;
  },
): void {
  const {
    pageNum,
    totalPages,
    pageWidth,
    pageHeight,
    marginX,
    formattedDate,
    telegramUrl,
    siteUrl,
    sharedCatalogUrl,
  } = opts;
  const lineY = pageHeight - 38;
  const textY = pageHeight - 23;

  doc.setDrawColor(...PDF_LINE);
  doc.setLineWidth(0.6);
  doc.line(marginX, lineY, pageWidth - marginX, lineY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...PDF_MUTED);
  doc.text(`Generated ${formattedDate}`, marginX, textY);

  // Centered clickable links (Telegram · ShopVault [· Live Catalog])
  const tgLabel = 'Telegram';
  const siteLabel = 'ShopVault';
  const liveLabel = 'Live Catalog';
  const sep = '  |  ';
  const totalLinkW =
    doc.getTextWidth(tgLabel) +
    doc.getTextWidth(sep) +
    doc.getTextWidth(siteLabel) +
    (sharedCatalogUrl
      ? doc.getTextWidth(sep) + doc.getTextWidth(liveLabel)
      : 0);

  let lx = (pageWidth - totalLinkW) / 2;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...PDF_TELEGRAM);
  doc.textWithLink(tgLabel, lx, textY, { url: telegramUrl });
  lx += doc.getTextWidth(tgLabel);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...PDF_TERTIARY);
  doc.text(sep, lx, textY);
  lx += doc.getTextWidth(sep);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...PDF_ACCENT);
  doc.textWithLink(siteLabel, lx, textY, { url: siteUrl });
  lx += doc.getTextWidth(siteLabel);

  if (sharedCatalogUrl) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...PDF_TERTIARY);
    doc.text(sep, lx, textY);
    lx += doc.getTextWidth(sep);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...PDF_INFO);
    doc.textWithLink(liveLabel, lx, textY, { url: sharedCatalogUrl });
  }

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...PDF_MUTED);
  doc.text(`Page ${pageNum} of ${totalPages}`, pageWidth - marginX, textY, {
    align: 'right',
  });
}

/**
 * Generates a boutique visual Fixed Catalog PDF featuring:
 * - Page 1: Branded gradient hero cover, KPI cards, featured clickable thumbnails,
 *   Telegram & ShopVault CTA banners.
 * - Pages 2+: 2-column visual card grid with large undistorted product images,
 *   category chip, availability, pricing (Rs. / MRP strikethrough), and clickable
 *   image/title/CTA hyperlinks.
 * - Every page: low-opacity diagonal ShopVault watermark, clickable header & footer.
 * Strict privacy: never prints brand names, seller/mediator commissions, or admin profit.
 */
export async function buildFixedCatalogPdfDocument(
  options: FixedCatalogPdfOptions,
): Promise<{ doc: jsPDF; filename: string; linkCount: number }> {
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

  const siteUrl = sanitizeExternalUrl(options.siteUrl) ?? SHOPVAULT_SITE_URL;
  const fallbackTg =
    typeof window !== 'undefined'
      ? loadCachedTelegramUrl()
      : DEFAULT_TELEGRAM_CHANNEL_URL;
  const telegramUrl = sanitizeExternalUrl(options.telegramUrl) ?? fallbackTg;
  const sharedCatalogUrl = sanitizeExternalUrl(options.sharedCatalogUrl);

  // Tune JPEG resolution/quality based on catalog size to stay under 3-5 MB
  const isLargeCatalog = products.length > 35;
  const targetMaxPx = isLargeCatalog ? 460 : 540;
  const targetQuality = isLargeCatalog ? 0.74 : 0.78;

  const [logoImage, thumbMap] = await Promise.all([
    options.logoImage !== undefined
      ? Promise.resolve(options.logoImage)
      : loadPdfImageDataUrl('/logo.png', { maxPx: 220, quality: 0.85 }),
    options.preloadedImages
      ? Promise.resolve(options.preloadedImages)
      : resolveThumbnailsInBatches(products, targetMaxPx, targetQuality, 5),
  ]);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 595.28
  const pageHeight = doc.internal.pageSize.getHeight(); // 841.89
  let linkCount = 0;

  const addLink = (x: number, y: number, w: number, h: number, url: string) => {
    doc.link(x, y, w, h, { url });
    linkCount += 1;
  };

  // ==================== PAGE 1: PREMIUM COVER ====================
  const coverMarginX = 40;
  const coverContentW = pageWidth - coverMarginX * 2;
  const bannerH = 264;

  doc.setFillColor(...PDF_CANVAS);
  doc.rect(0, 0, pageWidth, pageHeight, 'F');

  drawBannerGradient(doc, pageWidth, bannerH);

  // Logo badge + brand text (clickable to website)
  const logoBoxX = coverMarginX;
  const logoBoxY = 36;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(logoBoxX, logoBoxY, 44, 44, 10, 10, 'F');
  if (logoImage?.dataUrl) {
    drawEmbeddedImage(doc, logoImage, logoBoxX + 4, logoBoxY + 4, 36, 36, true);
  } else {
    doc.setFillColor(...PDF_ACCENT);
    doc.roundedRect(logoBoxX + 4, logoBoxY + 4, 36, 36, 8, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text('SV', logoBoxX + 22, logoBoxY + 27, { align: 'center' });
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  doc.text('ShopVault', logoBoxX + 56, logoBoxY + 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(198, 224, 210);
  doc.text('SHOPVAULT FIXED CATALOG', logoBoxX + 56, logoBoxY + 34);
  addLink(logoBoxX, logoBoxY, 220, 44, siteUrl);

  // Top-right badge pill
  const badgeText = isShared ? 'READ-ONLY CATALOG' : 'DIRECT STORE';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  const badgeW = doc.getTextWidth(badgeText) + 20;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(
    pageWidth - coverMarginX - badgeW,
    logoBoxY + 11,
    badgeW,
    22,
    11,
    11,
    'F',
  );
  doc.setTextColor(...PDF_ACCENT);
  doc.text(
    badgeText,
    pageWidth - coverMarginX - badgeW / 2,
    logoBoxY + 25,
    { align: 'center' },
  );

  // Cover main title & subtitle
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(30);
  doc.setTextColor(255, 255, 255);
  const titleLines = clampLinesWithEllipsis(doc, title, coverContentW, 2);
  doc.text(titleLines, coverMarginX, 130);

  const subY = 130 + titleLines.length * 34 + 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(218, 232, 225);
  doc.text(
    'Curated Direct-Order products available on ShopVault',
    coverMarginX,
    subY,
  );

  // KPI Cards overlapping bottom edge of hero banner
  const categorySet = new Set<string>();
  let inStockCount = 0;
  for (const item of products) {
    const cleanCat = (item.category ?? '').trim();
    if (cleanCat) categorySet.add(cleanCat.toLowerCase());
    if (item.available > 0 && (item.status ?? '').toLowerCase() !== 'sold_out') {
      inStockCount += 1;
    }
  }
  const kpiGap = 12;
  const kpiW = (coverContentW - kpiGap * 2) / 3;
  const kpiH = 72;
  const kpiY = bannerH - 30;
  const kpis = [
    {
      label: 'TOTAL PRODUCTS',
      value: `${products.length}`,
      sub: `${inStockCount} in stock`,
      accent: true,
    },
    {
      label: 'CATEGORIES',
      value: `${Math.max(categorySet.size, products.length > 0 ? 1 : 0)}`,
      sub: 'Curated collections',
      accent: false,
    },
    {
      label: 'GENERATED DATE',
      value: formattedDate,
      sub: 'Live catalog edition',
      accent: false,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const kx = coverMarginX + idx * (kpiW + kpiGap);
    doc.setFillColor(...PDF_SHADOW);
    doc.roundedRect(kx + 1.5, kpiY + 2.5, kpiW, kpiH, 10, 10, 'F');
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...PDF_LINE);
    doc.setLineWidth(0.6);
    doc.roundedRect(kx, kpiY, kpiW, kpiH, 10, 10, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...PDF_TERTIARY);
    doc.text(kpi.label, kx + 14, kpiY + 20);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(idx === 2 ? 13 : 20);
    doc.setTextColor(...(kpi.accent ? PDF_ACCENT : PDF_INK));
    doc.text(kpi.value, kx + 14, kpiY + (idx === 2 ? 43 : 45));

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...PDF_MUTED);
    doc.text(kpi.sub, kx + 14, kpiY + 60);
  });

  // Featured product preview strip (up to 4 clickable rounded cards)
  const featHeaderY = kpiY + kpiH + 34;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...PDF_INK);
  doc.text('FEATURED HIGHLIGHTS', coverMarginX, featHeaderY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...PDF_MUTED);
  doc.text(
    'Click any preview card to open product page',
    pageWidth - coverMarginX,
    featHeaderY,
    { align: 'right' },
  );

  const featuredPool = [
    ...products.filter((p) => Boolean(thumbMap.get(p.id)?.dataUrl)),
    ...products.filter((p) => !thumbMap.get(p.id)?.dataUrl),
  ].slice(0, 4);

  const featY = featHeaderY + 14;
  const featGap = 12;
  const featCount = Math.max(1, featuredPool.length);
  const featW =
    featuredPool.length >= 3
      ? (coverContentW - featGap * (featCount - 1)) / featCount
      : (coverContentW - featGap * 3) / 4;
  const featH = 198;

  if (featuredPool.length === 0) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...PDF_LINE);
    doc.roundedRect(coverMarginX, featY, coverContentW, featH, 10, 10, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...PDF_MUTED);
    doc.text(
      'No fixed catalog products available yet.',
      pageWidth / 2,
      featY + featH / 2,
      { align: 'center' },
    );
  } else {
    const totalRowW =
      featuredPool.length * featW + (featuredPool.length - 1) * featGap;
    const startFeatX =
      featuredPool.length < 3
        ? coverMarginX + (coverContentW - totalRowW) / 2
        : coverMarginX;

    featuredPool.forEach((item, idx) => {
      const fx = startFeatX + idx * (featW + featGap);
      const itemUrl = resolveCatalogProductUrl(item, {
        siteUrl,
        sharedCatalogUrl: sharedCatalogUrl ?? undefined,
      });

      doc.setFillColor(...PDF_SHADOW);
      doc.roundedRect(fx + 1, featY + 2, featW, featH, 9, 9, 'F');
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...PDF_LINE);
      doc.setLineWidth(0.5);
      doc.roundedRect(fx, featY, featW, featH, 9, 9, 'FD');

      const imgBoxX = fx + 7;
      const imgBoxY = featY + 7;
      const imgBoxW = featW - 14;
      const imgBoxH = 122;
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...PDF_CANVAS);
      doc.roundedRect(imgBoxX, imgBoxY, imgBoxW, imgBoxH, 6, 6, 'FD');
      drawEmbeddedImage(
        doc,
        thumbMap.get(item.id),
        imgBoxX + 4,
        imgBoxY + 4,
        imgBoxW - 8,
        imgBoxH - 8,
        true,
      );

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...PDF_INK);
      const fLines = clampLinesWithEllipsis(doc, item.name, featW - 14, 2);
      doc.text(fLines, fx + 7, imgBoxY + imgBoxH + 15);

      const priceY = featY + featH - 13;
      if (item.pricingMode === 'REQUEST' || item.offerPrice === null) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(...PDF_INFO);
        doc.text('Price on Request', fx + 7, priceY);
      } else {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...PDF_ACCENT);
        doc.text(formatPdfCurrency(item.offerPrice), fx + 7, priceY);
      }

      addLink(fx, featY, featW, featH, itemUrl);
    });
  }

  // Prominent CTA buttons row (Telegram + ShopVault website)
  const ctaRowY = featY + featH + 34;
  const ctaGap = 14;
  const ctaW = (coverContentW - ctaGap) / 2;
  const ctaH = 58;

  // Telegram CTA button
  doc.setFillColor(...PDF_TELEGRAM);
  doc.roundedRect(coverMarginX, ctaRowY, ctaW, ctaH, 10, 10, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text('Join Telegram Channel', coverMarginX + 18, ctaRowY + 25);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(224, 244, 255);
  doc.text(
    `${formatHostLabel(telegramUrl, 't.me/shopvault')}  |  Daily deal drops`,
    coverMarginX + 18,
    ctaRowY + 42,
  );
  drawVectorArrow(
    doc,
    coverMarginX + ctaW - 30,
    ctaRowY + ctaH / 2,
    12,
    [255, 255, 255],
    1.5,
  );
  addLink(coverMarginX, ctaRowY, ctaW, ctaH, telegramUrl);

  // ShopVault Website CTA button
  const webX = coverMarginX + ctaW + ctaGap;
  doc.setFillColor(...PDF_ACCENT);
  doc.roundedRect(webX, ctaRowY, ctaW, ctaH, 10, 10, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text('Visit ShopVault', webX + 18, ctaRowY + 25);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(214, 242, 226);
  doc.text(
    `${formatHostLabel(siteUrl, new URL(DEFAULT_PUBLIC_SITE_ORIGIN).host)}  |  Order direct`,
    webX + 18,
    ctaRowY + 42,
  );
  drawVectorArrow(
    doc,
    webX + ctaW - 30,
    ctaRowY + ctaH / 2,
    12,
    [255, 255, 255],
    1.5,
  );
  addLink(webX, ctaRowY, ctaW, ctaH, siteUrl);

  // Optional live shared catalog link banner
  let noteY = ctaRowY + ctaH + 28;
  if (sharedCatalogUrl) {
    const bannerBtnH = 38;
    const bannerBtnY = ctaRowY + ctaH + 14;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...PDF_ACCENT);
    doc.setLineWidth(0.75);
    doc.roundedRect(
      coverMarginX,
      bannerBtnY,
      coverContentW,
      bannerBtnH,
      8,
      8,
      'FD',
    );
    const sharedBannerLabel = 'Open Interactive Shared Fixed Catalog Online';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...PDF_ACCENT);
    const sharedLabelW = doc.getTextWidth(sharedBannerLabel);
    const sharedStartX = (pageWidth - (sharedLabelW + 16)) / 2;
    doc.text(sharedBannerLabel, sharedStartX, bannerBtnY + 22);
    drawVectorArrow(
      doc,
      sharedStartX + sharedLabelW + 6,
      bannerBtnY + 19,
      10,
      PDF_ACCENT,
      1.3,
    );
    addLink(coverMarginX, bannerBtnY, coverContentW, bannerBtnH, sharedCatalogUrl);
    noteY = bannerBtnY + bannerBtnH + 26;
  }

  // Quiet bottom highlights strip
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_MUTED);
  doc.text(
    'Direct Website Checkout   |   Live Prices & Availability   |   Every Card Is Clickable',
    pageWidth / 2,
    Math.min(noteY, pageHeight - 62),
    { align: 'center' },
  );

  // ==================== PAGES 2+: 2-COLUMN VISUAL CARD GRID ====================
  const marginX = 36;
  const contentW = pageWidth - marginX * 2; // 523.28
  const gapX = 16;
  const gapY = 16;
  const cols = 2;
  const rowsPerPage = 2;
  const perPage = cols * rowsPerPage;
  const gridTopY = 62;
  const cardW = (contentW - gapX) / cols; // ~253.64pt
  const cardH = 344;
  const cardPad = 12;

  const productPages = Math.max(1, Math.ceil(products.length / perPage));
  for (let pageIdx = 0; pageIdx < productPages; pageIdx += 1) {
    doc.addPage();
    doc.setFillColor(...PDF_CANVAS);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');

    const slice = products.slice(pageIdx * perPage, (pageIdx + 1) * perPage);
    if (slice.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(...PDF_MUTED);
      doc.text('No products found in this catalog.', pageWidth / 2, pageHeight / 2, {
        align: 'center',
      });
      continue;
    }

    slice.forEach((product, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cardX = marginX + col * (cardW + gapX);
      const cardY = gridTopY + row * (cardH + gapY);
      const innerW = cardW - cardPad * 2;
      const productUrl = resolveCatalogProductUrl(product, {
        siteUrl,
        sharedCatalogUrl: sharedCatalogUrl ?? undefined,
      });

      // Subtle shadow + alternating light card surface
      doc.setFillColor(...PDF_SHADOW);
      doc.roundedRect(cardX + 1.5, cardY + 2, cardW, cardH, 10, 10, 'F');
      const cardFill: [number, number, number] =
        idx % 2 === 1 ? PDF_CARD_ALT : [255, 255, 255];
      doc.setFillColor(...cardFill);
      doc.setDrawColor(...PDF_LINE);
      doc.setLineWidth(0.6);
      doc.roundedRect(cardX, cardY, cardW, cardH, 10, 10, 'FD');

      // Large undistorted product image frame (clickable #1)
      const imgX = cardX + cardPad;
      const imgY = cardY + cardPad;
      const imgW = innerW; // ~229.6pt
      const imgH = 194;
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...PDF_CANVAS);
      doc.setLineWidth(0.6);
      doc.roundedRect(imgX, imgY, imgW, imgH, 8, 8, 'FD');
      drawEmbeddedImage(
        doc,
        thumbMap.get(product.id),
        imgX + 6,
        imgY + 6,
        imgW - 12,
        imgH - 12,
        false,
      );
      addLink(imgX, imgY, imgW, imgH, productUrl);

      // Category chip + stock line
      const metaY = imgY + imgH + 10;
      const catLabel = ((product.category ?? '').trim() || 'Electronics').slice(
        0,
        24,
      );
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      const chipW = Math.min(innerW - 76, doc.getTextWidth(catLabel) + 14);
      doc.setFillColor(...PDF_ACCENT_SOFT);
      doc.roundedRect(imgX, metaY, chipW, 16, 8, 8, 'F');
      doc.setTextColor(...PDF_ACCENT);
      doc.text(catLabel, imgX + chipW / 2, metaY + 10.5, { align: 'center' });

      const isSoldOut =
        (product.status ?? '').toLowerCase() === 'sold_out' ||
        product.available <= 0;
      const stockText = isSoldOut
        ? 'Out of stock'
        : product.available <= 5
          ? `Only ${product.available} left`
          : `${product.available} units`;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(
        ...(isSoldOut ? PDF_DANGER : product.available <= 5 ? PDF_WARNING : PDF_MUTED),
      );
      doc.text(stockText, cardX + cardW - cardPad, metaY + 10.5, {
        align: 'right',
      });

      // Product Name (up to 3 lines, bold, clickable #2)
      const nameTopY = metaY + 30;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...PDF_INK);
      const nameLines = clampLinesWithEllipsis(doc, product.name, innerW, 3);
      doc.text(nameLines, imgX, nameTopY);
      const nameBlockH = Math.max(14, nameLines.length * 12.5 + 4);
      addLink(imgX, nameTopY - 10, innerW, nameBlockH, productUrl);

      // Price row (Rs. X + MRP strikethrough or Price on Request)
      const priceY = cardY + cardH - 48;
      const visiblePrice = getPublicVisiblePrice({ ...product, catalogType: 'FIXED' });
      const mrpPrice = getPublicMrp(product);
      const pct = getPublicDiscountPercent({ ...product, catalogType: 'FIXED' });
      if (visiblePrice === null || (product.offerPrice === null && visiblePrice <= 0)) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...PDF_INFO);
        doc.text('Price on Request', imgX, priceY);
      } else {
        const sellText = formatPdfCurrency(visiblePrice);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(...PDF_ACCENT);
        doc.text(sellText, imgX, priceY);

        if (mrpPrice > visiblePrice && visiblePrice > 0) {
          const sellW = doc.getTextWidth(sellText);
          const mrpText = `MRP ${formatPdfCurrency(mrpPrice)}`;
          const mrpX = imgX + sellW + 8;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(...PDF_TERTIARY);
          doc.text(mrpText, mrpX, priceY - 0.5);
          const mrpW = doc.getTextWidth(mrpText);
          doc.setDrawColor(...PDF_TERTIARY);
          doc.setLineWidth(0.5);
          doc.line(mrpX, priceY - 3, mrpX + mrpW, priceY - 3);

          if (pct > 0) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.5);
            doc.setTextColor(...PDF_ACCENT);
            doc.text(`${pct}% OFF`, cardX + cardW - cardPad, priceY - 0.5, {
              align: 'right',
            });
          }
        }
      }

      // Clickable CTA button (clickable #3)
      const btnX = imgX;
      const btnY = cardY + cardH - 36;
      const btnW = innerW;
      const btnH = 24;
      doc.setFillColor(...PDF_ACCENT_SOFT);
      doc.setDrawColor(...PDF_ACCENT);
      doc.setLineWidth(0.55);
      doc.roundedRect(btnX, btnY, btnW, btnH, 6, 6, 'FD');

      const ctaText = 'View / Buy on ShopVault';
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...PDF_ACCENT);
      const ctaTextW = doc.getTextWidth(ctaText);
      const startTextX = btnX + (btnW - (ctaTextW + 14)) / 2;
      doc.text(ctaText, startTextX, btnY + 15);
      drawVectorArrow(
        doc,
        startTextX + ctaTextW + 5,
        btnY + 12,
        8.5,
        PDF_ACCENT,
        1.1,
      );
      addLink(btnX, btnY, btnW, btnH, productUrl);
    });
  }

  // ==================== HEADER, FOOTER & WATERMARK ON EVERY PAGE ====================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);

    if (p >= 2) {
      doc.setFillColor(...PDF_ACCENT);
      doc.rect(0, 0, pageWidth, 4, 'F');

      // Clickable left header: ShopVault · Fixed Catalog
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...PDF_INK);
      const brandLabel = 'ShopVault';
      doc.textWithLink(brandLabel, marginX, 32, { url: siteUrl });
      linkCount += 1;

      const brandW = doc.getTextWidth(brandLabel);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(...PDF_MUTED);
      doc.text('  |  Fixed Catalog', marginX + brandW, 32);

      // Clickable right header: Telegram link
      const tgHeader = 'Join Telegram';
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...PDF_TELEGRAM);
      const tgHeaderW = doc.getTextWidth(tgHeader);
      const tgHeaderX = pageWidth - marginX - tgHeaderW - 12;
      doc.textWithLink(tgHeader, tgHeaderX, 32, { url: telegramUrl });
      linkCount += 1;
      drawVectorArrow(
        doc,
        tgHeaderX + tgHeaderW + 4,
        29,
        7.5,
        PDF_TELEGRAM,
        1.0,
      );

      doc.setDrawColor(...PDF_LINE);
      doc.setLineWidth(0.6);
      doc.line(marginX, 44, pageWidth - marginX, 44);
    }

    drawPdfDiagonalWatermark(doc, {
      text: 'ShopVault',
      subtitle: isShared ? 'Read-Only Catalog' : undefined,
      opacity: p === 1 ? 0.045 : 0.055,
      angle: -35,
    });

    drawFooter(doc, {
      pageNum: p,
      totalPages,
      pageWidth,
      pageHeight,
      marginX: p === 1 ? coverMarginX : marginX,
      formattedDate,
      telegramUrl,
      siteUrl,
      sharedCatalogUrl,
    });
    // Count footer clickable links: Telegram + ShopVault (+ optional Live Catalog)
    linkCount += sharedCatalogUrl ? 3 : 2;
  }

  return {
    doc,
    filename: `shopvault-fixed-catalog-${dateStr}.pdf`,
    linkCount,
  };
}

export async function downloadFixedCatalogPdf(
  options: FixedCatalogPdfOptions,
): Promise<{ filename: string; pageCount: number; linkCount: number }> {
  const { doc, filename, linkCount } =
    await buildFixedCatalogPdfDocument(options);
  doc.save(filename);
  return {
    filename,
    pageCount: doc.getNumberOfPages(),
    linkCount,
  };
}