// ShopVault Order Sync — Manifest V3 Background Service Worker
// NOTE: Uses regex/entity HTML parsing instead of DOMParser because
// Chrome MV3 service workers do not expose window/DOMParser.

const ALARM_NAME = 'shopvault-sync';

const DEFAULT_CONFIG = {
  shopvaultBaseUrl: '',
  extApiKey: '',
  receiverLocation: '',
  intervalMinutes: 30,
  amazonDomain: 'www.amazon.in',
};

const ORDER_ID_RE = /\b(\d{3}-\d{7}-\d{7})\b/;
const ORDER_ID_EXACT_RE = /^\d{3}-\d{7}-\d{7}$/;
const MAX_HISTORY_PAGES = 10;
const MAX_ORDERS_PER_SYNC = 100;

let syncInFlight = false;

// ---------------------------------------------------------------------
// Utility Helpers
// ---------------------------------------------------------------------

function decodeHtmlEntities(input) {
  if (!input) return '';
  return String(input)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    });
}

function stripTags(html) {
  if (!html) return '';
  return decodeHtmlEntities(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function clampInterval(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 30;
  return Math.min(240, Math.max(5, Math.round(n)));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelayMs(minMs = 1000, maxMs = 2000) {
  return minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
}

function normalizeUrl(rawUrl, domain) {
  if (!rawUrl) return '';
  const cleaned = decodeHtmlEntities(String(rawUrl)).trim();
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  if (cleaned.startsWith('//')) return `https:${cleaned}`;
  if (cleaned.startsWith('/')) return `https://${domain}${cleaned}`;
  return '';
}

function isAmazonSignInPage(url, html) {
  const lowerUrl = String(url || '').toLowerCase();
  if (lowerUrl.includes('/ap/signin') || lowerUrl.includes('/ap/mfa')) {
    return true;
  }
  if (!html) return false;
  return /name=["']signIn["']/i.test(html) && /type=["']password["']/i.test(html);
}

// ---------------------------------------------------------------------
// Status Classification, Order Date & ETA Parsing
// ---------------------------------------------------------------------

function classifyDeliveryStatus(etaRaw) {
  const text = String(etaRaw || '').toLowerCase().trim();
  if (!text) return 'UNKNOWN';
  if (text.includes('delivered')) return 'DELIVERED';
  if (text.includes('out for delivery')) return 'OUT_FOR_DELIVERY';
  if (text.includes('arriving today')) return 'ARRIVING_TODAY';
  if (text.includes('arriving tomorrow')) return 'ARRIVING_TOMORROW';
  if (text.includes('arriving') && /(?:today|by\s+\d)/i.test(text)) {
    return 'ARRIVING_TODAY';
  }
  if (text.includes('arriving')) return 'ARRIVING_SOON';
  if (text.includes('shipped') || text.includes('dispatched')) return 'SHIPPED';
  if (text.includes('preparing') || text.includes('packing')) return 'PREPARING';
  if (text.includes('ordered')) return 'ORDERED';
  return 'UNKNOWN';
}

const MONTH_INDEX = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function formatIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseExpectedDeliveryDate(etaRaw, now = new Date()) {
  const text = String(etaRaw || '').toLowerCase();
  if (!text) return null;

  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (text.includes('today')) return formatIsoDate(base);
  if (text.includes('tomorrow')) {
    base.setDate(base.getDate() + 1);
    return formatIsoDate(base);
  }

  const dayMonth = text.match(
    /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/,
  );
  const monthDay = !dayMonth
    ? text.match(
        /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\b/,
      )
    : null;

  let day = null;
  let month = null;
  if (dayMonth) {
    day = parseInt(dayMonth[1], 10);
    month = MONTH_INDEX[dayMonth[2]];
  } else if (monthDay) {
    month = MONTH_INDEX[monthDay[1]];
    day = parseInt(monthDay[2], 10);
  }

  if (month === undefined || month === null || !Number.isFinite(day) || day < 1 || day > 31) {
    return null;
  }

  let candidate = new Date(now.getFullYear(), month, day);
  const sevenDaysAgo = new Date(base.getTime() - 7 * 24 * 60 * 60 * 1000);
  if (candidate < sevenDaysAgo) {
    candidate = new Date(now.getFullYear() + 1, month, day);
  }
  return formatIsoDate(candidate);
}

function extractOrderDate(html) {
  const source = String(html || '');
  const fullMonth =
    '(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)';
  const dateTokenRe = new RegExp(
    `\\b(\\d{1,2}\\s+${fullMonth}\\s+20\\d{2}|${fullMonth}\\s+\\d{1,2},?\\s+20\\d{2})\\b`,
    'i',
  );

  // Priority: date immediately following "ORDER PLACED" / "Ordered on"
  const placedSliceMatch = source.match(
    /(?:order\s+placed|ordered\s+on)[\s\S]{0,400}/i,
  );
  if (placedSliceMatch) {
    const cleanSlice = stripTags(placedSliceMatch[0]);
    const hit = cleanSlice.match(dateTokenRe);
    if (hit) return hit[1].trim().slice(0, 64);
  }

  // Fallback: first unambiguous full date with 4-digit year in card text
  const text = stripTags(source);
  const fallbackHit = text.match(dateTokenRe);
  return fallbackHit ? fallbackHit[1].trim().slice(0, 64) : '';
}

// ---------------------------------------------------------------------
// Robust Amazon Product Image Extraction
// ---------------------------------------------------------------------

function isBadAmazonImageUrl(url) {
  const s = String(url || '').trim().toLowerCase();
  if (!s || !/^https?:\/\//i.test(s)) return true;
  if (s.startsWith('data:')) return true;
  if (
    /grey-pixel|transparent-pixel|loading|spinner|sprite|nav-sprite|icon|logo|badge|play-button|\.gif(?:$|\?)/i.test(
      s,
    )
  ) {
    return true;
  }
  return false;
}

function getTagAttr(tag, attrName) {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = String(tag || '').match(re);
  if (!m) return '';
  return decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? '').trim();
}

function pickBestSrcsetUrl(srcset) {
  if (!srcset) return '';
  const candidates = String(srcset)
    .split(',')
    .map((entry) => {
      const parts = entry.trim().split(/\s+/);
      const url = parts[0] || '';
      const desc = parts[1] || '1x';
      const weight = desc.endsWith('w')
        ? parseFloat(desc)
        : desc.endsWith('x')
          ? parseFloat(desc) * 1000
          : 1;
      return { url, weight: Number.isFinite(weight) ? weight : 1 };
    })
    .filter((c) => !isBadAmazonImageUrl(c.url));
  candidates.sort((a, b) => b.weight - a.weight);
  return candidates[0]?.url || '';
}

function pickBestDynamicImageUrl(rawJson) {
  if (!rawJson) return '';
  try {
    const parsed = JSON.parse(decodeHtmlEntities(rawJson));
    if (parsed && typeof parsed === 'object') {
      let bestUrl = '';
      let bestArea = -1;
      for (const [url, dims] of Object.entries(parsed)) {
        if (isBadAmazonImageUrl(url)) continue;
        const area =
          Array.isArray(dims) && dims.length >= 2
            ? Number(dims[0] || 0) * Number(dims[1] || 0)
            : 1;
        if (area >= bestArea) {
          bestArea = area;
          bestUrl = url;
        }
      }
      if (bestUrl) return bestUrl;
    }
  } catch {
    // Fallback regex inside malformed JSON attribute
    const hit = String(rawJson).match(
      /https?:\/\/[^"'\s]+(?:media-amazon|ssl-images-amazon)\.com\/images\/I\/[^"'\s]+/i,
    );
    if (hit && !isBadAmazonImageUrl(hit[0])) return hit[0];
  }
  return '';
}

function extractBestImageUrlFromImgTag(imgTag, domain) {
  const candidates = [
    getTagAttr(imgTag, 'data-a-hires'),
    getTagAttr(imgTag, 'data-src'),
    pickBestSrcsetUrl(getTagAttr(imgTag, 'srcset')),
    pickBestDynamicImageUrl(getTagAttr(imgTag, 'data-a-dynamic-image')),
    getTagAttr(imgTag, 'src'),
  ];
  for (const raw of candidates) {
    const norm = normalizeUrl(raw, domain);
    if (norm && !isBadAmazonImageUrl(norm)) {
      return norm;
    }
  }
  return '';
}

function findFirstProductImageInHtml(html, domain) {
  const source = String(html || '');
  const imgTags = source.matchAll(/<img\b[^>]*>/gi);
  let fallbackValid = '';

  for (const m of imgTags) {
    const url = extractBestImageUrlFromImgTag(m[0], domain);
    if (!url) continue;
    // Prefer real Amazon product image CDN paths
    if (/(?:media-amazon|ssl-images-amazon)\.com\/images\/I\//i.test(url)) {
      return url;
    }
    if (!fallbackValid && /(?:media-amazon|ssl-images-amazon)\.com\//i.test(url)) {
      fallbackValid = url;
    }
  }

  // Last-resort direct URL scan in case JSON/script blobs carry the product image
  const direct = source.match(
    /https?:\/\/(?:m\.media-amazon|images-[a-z]+\.ssl-images-amazon)\.com\/images\/I\/[A-Za-z0-9+._%\-]+/i,
  );
  if (direct && !isBadAmazonImageUrl(direct[0])) return direct[0];

  return fallbackValid;
}

// ---------------------------------------------------------------------
// Multi-Item Concatenation (extension-side only; zero backend changes)
// ---------------------------------------------------------------------

function buildProductSummary(items) {
  const cleanItems = (Array.isArray(items) ? items : [])
    .map((it) => ({
      title: String(it?.title || '').replace(/\s+/g, ' ').trim(),
      quantity:
        Number.isFinite(Number(it?.quantity)) && Number(it.quantity) >= 1
          ? Math.floor(Number(it.quantity))
          : 1,
      imageUrl: String(it?.imageUrl || '').trim(),
    }))
    .filter((it) => it.title.length > 0);

  if (cleanItems.length === 0) {
    return {
      productTitle: 'Amazon Order Parcel',
      available: 1,
      productImageUrl: '',
    };
  }

  const totalQty = cleanItems.reduce((sum, it) => sum + it.quantity, 0);
  const firstImage =
    cleanItems.find((it) => !isBadAmazonImageUrl(it.imageUrl))?.imageUrl || '';

  const rawTitle =
    cleanItems.length === 1
      ? cleanItems[0].title
      : cleanItems.map((it) => `${it.title} (x${it.quantity})`).join(', ');

  return {
    productTitle: rawTitle.slice(0, 300),
    available: Math.max(1, totalQty),
    productImageUrl: firstImage,
  };
}

// ---------------------------------------------------------------------
// Amazon HTML Parsers (multiple fallback selectors, defensive try/catch)
// ---------------------------------------------------------------------

function splitOrderCardChunks(html) {
  const source = String(html || '');
  const markers = [
    /(?=<div[^>]+class=["'][^"']*order-card[^"']*["'])/gi,
    /(?=<div[^>]+class=["'][^"']*js-order-card[^"']*["'])/gi,
    /(?=<div[^>]+data-component=["']orderCard["'])/gi,
  ];
  for (const re of markers) {
    const parts = source.split(re).filter((p) => ORDER_ID_RE.test(p));
    if (parts.length > 0 && parts.some((p) => p.length < source.length)) {
      return parts.slice(0, 50);
    }
  }
  const seen = new Set();
  const chunks = [];
  const allMatches = source.matchAll(
    /order-details\?[^"']*orderID=(\d{3}-\d{7}-\d{7})/gi,
  );
  for (const m of allMatches) {
    const id = m[1];
    if (seen.has(id) || m.index === undefined) continue;
    seen.add(id);
    const start = Math.max(0, m.index - 2200);
    const end = Math.min(source.length, m.index + 8000);
    chunks.push(source.slice(start, end));
    if (chunks.length >= 50) break;
  }
  return chunks;
}

function extractItemsFromHtml(chunk, domain) {
  const items = [];
  const seenTitles = new Set();
  const chunkBestImage = findFirstProductImageInHtml(chunk, domain);

  const linkRe =
    /<a[^>]+href=["']([^"']*(?:\/dp\/|\/gp\/product\/)([A-Z0-9]{10})[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of chunk.matchAll(linkRe)) {
    const asin = m[2].toUpperCase();
    const text = stripTags(m[3]);
    if (
      !text ||
      text.length < 3 ||
      /^buy it again$/i.test(text) ||
      /^view your item$/i.test(text)
    ) {
      continue;
    }
    const key = `${asin}:${text.toLowerCase().slice(0, 40)}`;
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);

    const winStart = Math.max(0, (m.index || 0) - 2600);
    const winEnd = Math.min(chunk.length, (m.index || 0) + m[0].length + 1600);
    const near = chunk.slice(winStart, winEnd);

    const qtyMatch =
      near.match(/item-view-qty[^>]*>\s*(\d+)\s*</i) ||
      near.match(/\bqty\s*[:\-]?\s*(\d+)\b/i) ||
      near.match(/\bquantity\s*[:\-]?\s*(\d+)\b/i);
    const quantity = qtyMatch ? Math.max(1, parseInt(qtyMatch[1], 10) || 1) : 1;

    const imageUrl = findFirstProductImageInHtml(near, domain) || chunkBestImage;
    items.push({ asin, title: text, quantity, imageUrl });
  }

  // Secondary fallback: scan any product <img> with alt attribute in any order
  if (items.length === 0) {
    for (const m of chunk.matchAll(/<img\b[^>]*>/gi)) {
      const tag = m[0];
      const title = getTagAttr(tag, 'alt');
      if (!title || title.length < 6 || /^amazon$/i.test(title)) continue;
      const imageUrl = extractBestImageUrlFromImgTag(tag, domain);
      if (!imageUrl) continue;
      const k = title.toLowerCase().slice(0, 50);
      if (seenTitles.has(k)) continue;
      seenTitles.add(k);
      items.push({ asin: '', title, quantity: 1, imageUrl });
    }
  } else if (!items.some((it) => !isBadAmazonImageUrl(it.imageUrl)) && chunkBestImage) {
    items[0].imageUrl = chunkBestImage;
  }

  return items;
}

function extractEtaFromHtml(html) {
  const patterns = [
    /data-testid=["']delivery-estimate["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    /class=["'][^"']*delivery-estimate[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    /class=["'][^"']*delivery-box__primary-text[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    /class=["'][^"']*js-shipment-info-container[^"']*["'][^>]*>([\s\S]*?)<\/div>/i,
    /\b((?:Arriving|Delivered|Out for delivery|Expected|Shipped|Dispatched|Preparing|Ordered)[^<\n]{0,70})/i,
  ];
  for (const re of patterns) {
    const m = String(html || '').match(re);
    if (!m) continue;
    const cleaned = stripTags(m[1]).replace(/\s+/g, ' ').trim();
    if (cleaned.length >= 4 && cleaned.length <= 160) {
      return cleaned;
    }
  }
  return '';
}

function extractNextPageUrl(html, domain, currentStartIndex) {
  const source = String(html || '');
  // Standard Amazon pagination: <li class="a-last"><a href="...">Next</a></li>
  const lastLi = source.match(
    /<li([^>]+class=["'][^"']*\ba-last\b[^"']*["'][^>]*)>([\s\S]*?)<\/li>/i,
  );
  if (lastLi) {
    if (/\ba-disabled\b/i.test(lastLi[1])) {
      return '';
    }
    const nextA = lastLi[2].match(/<a[^>]+href=["']([^"']+)["']/i);
    if (nextA) {
      const url = normalizeUrl(nextA[1], domain);
      if (url) return url;
    }
    return '';
  }

  // Fallback: any anchor with startIndex strictly greater than currentStartIndex
  const startMatches = source.matchAll(/href=["']([^"']*startIndex=(\d+)[^"']*)["']/gi);
  let bestUrl = '';
  let bestIdx = Number.MAX_SAFE_INTEGER;
  for (const m of startMatches) {
    const idx = parseInt(m[2], 10);
    if (Number.isFinite(idx) && idx > currentStartIndex && idx < bestIdx) {
      bestIdx = idx;
      bestUrl = normalizeUrl(m[1], domain);
    }
  }
  return bestUrl;
}

function parseOrderList(html, domain) {
  const orders = [];
  const seenIds = new Set();
  const chunks = splitOrderCardChunks(html);

  for (const chunk of chunks) {
    try {
      const detailLinkMatch = chunk.match(
        /href=["']([^"']*order-details\?[^"']*orderID=(\d{3}-\d{7}-\d{7})[^"']*)["']/i,
      );
      const idMatch = detailLinkMatch
        ? [detailLinkMatch[2], detailLinkMatch[2]]
        : chunk.match(ORDER_ID_RE);
      if (!idMatch) continue;
      const orderId = String(idMatch[1]).trim();
      if (!ORDER_ID_EXACT_RE.test(orderId) || seenIds.has(orderId)) continue;
      seenIds.add(orderId);

      const orderUrl = detailLinkMatch
        ? normalizeUrl(detailLinkMatch[1], domain)
        : `https://${domain}/gp/your-account/order-details?orderID=${encodeURIComponent(orderId)}`;

      const etaRaw = extractEtaFromHtml(chunk);
      const orderDate = extractOrderDate(chunk);
      const items = extractItemsFromHtml(chunk, domain);
      orders.push({ orderId, orderUrl, etaRaw, orderDate, items });
    } catch (err) {
      console.warn('parseOrderList card error:', err);
    }
  }
  return orders;
}

function extractTrackingId(html) {
  const text = stripTags(html);

  const selectorPatterns = [
    /data-testid=["']tracking-id["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    /class=["'][^"']*tracking-number[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    /tracking(?:Id|Number|_id)=([A-Z0-9\-]{6,40})/i,
    /shipmentId=([A-Z0-9\-]{6,40})/i,
  ];
  for (const re of selectorPatterns) {
    const m = String(html || '').match(re);
    if (!m) continue;
    const candidate = stripTags(m[1])
      .replace(/^tracking\s*(?:id|number|#)?\s*[:\-]?\s*/i, '')
      .trim();
    if (/^[A-Z0-9\-]{6,40}$/i.test(candidate)) {
      return candidate.toUpperCase();
    }
  }

  const nearTracking = text.match(
    /tracking(?:\s+id|\s+number|\s+#)?\s*[:\-]?\s*([A-Z0-9]{8,30})\b/i,
  );
  if (nearTracking) {
    const token = nearTracking[1].toUpperCase();
    if (/\d/.test(token)) return token;
  }

  const waybill = text.match(/\b(TBA\d{8,}|1Z[A-Z0-9]{16})\b/i);
  if (waybill) return waybill[1].toUpperCase();

  return '';
}

function extractCarrier(html) {
  const patterns = [
    /data-testid=["']carrier["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    /class=["'][^"']*carrier-name[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    /shipped\s+with\s+([A-Za-z][A-Za-z0-9\s]{1,32})/i,
  ];
  for (const re of patterns) {
    const m = String(html || '').match(re);
    if (!m) continue;
    const cleaned = stripTags(m[1]).trim();
    if (cleaned) return cleaned.slice(0, 60);
  }
  return '';
}

function parseOrderDetails(html, domain, fallbackOrder) {
  try {
    const trackingId = extractTrackingId(html);
    const carrier = extractCarrier(html);
    const etaRaw = extractEtaFromHtml(html) || fallbackOrder.etaRaw || '';
    const orderDate = fallbackOrder.orderDate || extractOrderDate(html) || '';
    const detailItems = extractItemsFromHtml(html, domain);
    const detailImage = findFirstProductImageInHtml(html, domain);

    let items = detailItems.length > 0 ? detailItems : fallbackOrder.items || [];
    if (items.length === 0) {
      items = [];
    } else if (!items.some((it) => !isBadAmazonImageUrl(it.imageUrl))) {
      const cardImage =
        (fallbackOrder.items || []).find((it) => !isBadAmazonImageUrl(it.imageUrl))
          ?.imageUrl || detailImage;
      if (cardImage) {
        items = items.map((it, idx) =>
          idx === 0 ? { ...it, imageUrl: cardImage } : it,
        );
      }
    }

    return {
      ...fallbackOrder,
      trackingId,
      carrier,
      etaRaw,
      orderDate,
      items,
    };
  } catch (err) {
    console.warn(`parseOrderDetails failed for ${fallbackOrder.orderId}:`, err);
    return {
      ...fallbackOrder,
      trackingId: '',
      carrier: '',
    };
  }
}

// ---------------------------------------------------------------------
// Storage, Alarm & Badge Helpers
// ---------------------------------------------------------------------

async function loadConfig() {
  const data = await chrome.storage.local.get('config');
  const raw = data?.config || {};
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    intervalMinutes: clampInterval(raw.intervalMinutes),
    amazonDomain:
      raw.amazonDomain === 'www.amazon.com' ? 'www.amazon.com' : 'www.amazon.in',
  };
}

async function recreateAlarm(intervalMinutes) {
  const period = clampInterval(intervalMinutes);
  await chrome.alarms.clear(ALARM_NAME);
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: period });
}

function setBadge(text, color) {
  try {
    chrome.action.setBadgeText({ text: String(text || '') });
    chrome.action.setBadgeBackgroundColor({ color });
  } catch (err) {
    console.warn('setBadge error:', err);
  }
}

function sendNotification(title, message) {
  try {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title,
      message: String(message || '').slice(0, 180),
    });
  } catch (err) {
    console.warn('notification error:', err);
  }
}

// ---------------------------------------------------------------------
// Core Sync Pipeline (paginated order history + non-delivered refresh)
// ---------------------------------------------------------------------

async function syncAll() {
  if (syncInFlight) {
    return { ok: false, skipped: true, reason: 'Sync already in progress.' };
  }
  syncInFlight = true;
  const startedAt = new Date().toISOString();
  const errors = [];
  let ordersCount = 0;
  let pushedCount = 0;
  let arrivingTodayCount = 0;

  try {
    const config = await loadConfig();
    const baseUrl = String(config.shopvaultBaseUrl || '').trim().replace(/\/+$/, '');
    const extApiKey = String(config.extApiKey || '').trim();
    const domain = config.amazonDomain || 'www.amazon.in';

    if (!baseUrl) {
      const msg = 'ShopVault Backend URL is empty. Set it in Options.';
      setBadge('!', '#d93a3a');
      await chrome.storage.local.set({
        lastSync: { at: startedAt, count: 0, pushed: 0, arrivingToday: 0, errors: [msg] },
      });
      return { ok: false, errors: [msg] };
    }

    if (!extApiKey) {
      const msg = 'EXT_API_KEY is empty. Set it in Options.';
      setBadge('!', '#d93a3a');
      await chrome.storage.local.set({
        lastSync: { at: startedAt, count: 0, pushed: 0, arrivingToday: 0, errors: [msg] },
      });
      return { ok: false, errors: [msg] };
    }

    // Fetch all pages of Amazon order history (last 30 days)
    const allOrders = [];
    const seenOrderIds = new Set();
    let nextPageUrl = `https://${domain}/gp/your-account/order-history?timeFilter=last30&startIndex=0`;
    let currentStartIndex = 0;

    for (let page = 0; page < MAX_HISTORY_PAGES && nextPageUrl; page += 1) {
      if (page > 0) {
        await sleep(randomDelayMs(1000, 2000));
      }

      const listRes = await fetch(nextPageUrl, { credentials: 'include' });
      const listHtml = await listRes.text();

      if (isAmazonSignInPage(listRes.url, listHtml)) {
        const msg = `Not signed in to ${domain} in this Chrome profile.`;
        setBadge('!', '#d93a3a');
        await chrome.storage.local.set({
          lastSync: { at: startedAt, count: 0, pushed: 0, arrivingToday: 0, errors: [msg] },
        });
        return { ok: false, errors: [msg] };
      }

      if (!listRes.ok) {
        if (page === 0) {
          throw new Error(`Amazon order-history returned HTTP ${listRes.status}`);
        }
        console.warn(`Pagination page ${page + 1} returned HTTP ${listRes.status}`);
        break;
      }

      const pageOrders = parseOrderList(listHtml, domain);
      let newOnPage = 0;
      for (const ord of pageOrders) {
        if (seenOrderIds.has(ord.orderId)) continue;
        seenOrderIds.add(ord.orderId);
        allOrders.push(ord);
        newOnPage += 1;
        if (allOrders.length >= MAX_ORDERS_PER_SYNC) break;
      }

      if (newOnPage === 0 || allOrders.length >= MAX_ORDERS_PER_SYNC) break;

      const candidateNext = extractNextPageUrl(listHtml, domain, currentStartIndex);
      if (!candidateNext || candidateNext === nextPageUrl) break;
      const idxMatch = candidateNext.match(/startIndex=(\d+)/i);
      currentStartIndex = idxMatch ? parseInt(idxMatch[1], 10) : currentStartIndex + 10;
      nextPageUrl = candidateNext;
    }

    ordersCount = allOrders.length;

    const statusStore = await chrome.storage.local.get([
      'lastStatusMap',
      'orderMetaCache',
    ]);
    const prevStatusMap = statusStore?.lastStatusMap || {};
    const nextStatusMap = { ...prevStatusMap };
    const metaCache = { ...(statusStore?.orderMetaCache || {}) };

    for (let i = 0; i < allOrders.length; i += 1) {
      const card = allOrders[i];
      const orderNumber = String(card.orderId || '').trim();
      if (!ORDER_ID_EXACT_RE.test(orderNumber)) {
        console.warn(`Skipping invalid Amazon orderNumber: "${orderNumber}"`);
        continue;
      }

      try {
        const cachedMeta = metaCache[orderNumber] || {};
        const cardStatus = classifyDeliveryStatus(card.etaRaw);
        const alreadyComplete =
          cardStatus === 'DELIVERED' &&
          Boolean(cachedMeta.trackingId) &&
          Boolean(cachedMeta.imageUrl) &&
          Boolean(cachedMeta.orderDate);

        let enriched = {
          ...card,
          trackingId: cachedMeta.trackingId || '',
          carrier: cachedMeta.carrier || '',
          orderDate: card.orderDate || cachedMeta.orderDate || '',
        };

        // Always fetch details for non-delivered orders or orders missing tracking/image/orderDate
        if (!alreadyComplete) {
          if (i > 0) {
            await sleep(randomDelayMs(1000, 2000));
          }
          try {
            const detailRes = await fetch(card.orderUrl, { credentials: 'include' });
            if (detailRes.ok) {
              const detailHtml = await detailRes.text();
              if (!isAmazonSignInPage(detailRes.url, detailHtml)) {
                enriched = parseOrderDetails(detailHtml, domain, enriched);
              }
            }
          } catch (detailErr) {
            console.warn(`Order details fetch failed for ${orderNumber}:`, detailErr);
          }
        }

        const deliveryStatus = classifyDeliveryStatus(enriched.etaRaw);
        const expectedIsoDate = parseExpectedDeliveryDate(enriched.etaRaw);
        const summary = buildProductSummary(enriched.items);
        const bestImageUrl = summary.productImageUrl || cachedMeta.imageUrl || '';
        const bestOrderDate = String(enriched.orderDate || cachedMeta.orderDate || '')
          .trim()
          .slice(0, 64);

        metaCache[orderNumber] = {
          trackingId: enriched.trackingId || cachedMeta.trackingId || '',
          carrier: enriched.carrier || cachedMeta.carrier || '',
          imageUrl: bestImageUrl,
          orderDate: bestOrderDate,
        };

        if (deliveryStatus === 'ARRIVING_TODAY') {
          arrivingTodayCount += 1;
        }

        const prevStatus = prevStatusMap[orderNumber];
        if (prevStatus !== 'ARRIVING_TODAY' && deliveryStatus === 'ARRIVING_TODAY') {
          sendNotification('Arriving Today', summary.productTitle);
        } else if (prevStatus !== 'DELIVERED' && deliveryStatus === 'DELIVERED') {
          sendNotification('Delivered', summary.productTitle);
        }
        nextStatusMap[orderNumber] = deliveryStatus;

        // Shared-pool payload: exactly one POST per validated Amazon order
        const payload = {
          orderNumber,
          productTitle: summary.productTitle,
          available: summary.available,
        };
        if (metaCache[orderNumber].trackingId) {
          payload.trackingId = metaCache[orderNumber].trackingId;
        }
        if (bestImageUrl) {
          payload.productImageUrl = bestImageUrl;
        }
        if (bestOrderDate) {
          payload.orderDate = bestOrderDate;
        }
        const etaLabel = String(enriched.etaRaw || '').trim();
        if (etaLabel) {
          payload.expectedDate = etaLabel.slice(0, 48);
        } else if (expectedIsoDate) {
          payload.expectedDate = expectedIsoDate;
        }

        const pushRes = await fetch(`${baseUrl}/api/vine-hub/manual-item`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': extApiKey,
          },
          body: JSON.stringify(payload),
        });

        if (pushRes.ok) {
          pushedCount += 1;
        } else {
          let errBody = '';
          try {
            errBody = await pushRes.text();
          } catch {
            errBody = '';
          }
          const shortErr = `Order ${orderNumber}: HTTP ${pushRes.status}${errBody ? ` — ${errBody.slice(0, 120)}` : ''}`;
          console.warn(shortErr);
          errors.push(shortErr);
        }
      } catch (orderErr) {
        const msg = `Order ${orderNumber}: ${orderErr?.message || String(orderErr)}`;
        console.warn(msg);
        errors.push(msg);
      }
    }

    await chrome.storage.local.set({
      lastStatusMap: nextStatusMap,
      orderMetaCache: metaCache,
      lastSync: {
        at: startedAt,
        count: ordersCount,
        pushed: pushedCount,
        arrivingToday: arrivingTodayCount,
        errors: errors.slice(0, 10),
      },
    });

    if (arrivingTodayCount > 0) {
      setBadge(String(arrivingTodayCount), '#e53935');
    } else {
      setBadge('', '#2e7d32');
    }

    return {
      ok: true,
      at: startedAt,
      count: ordersCount,
      pushed: pushedCount,
      arrivingToday: arrivingTodayCount,
      errors,
    };
  } catch (err) {
    const msg = err?.message || String(err);
    console.warn('syncAll failed:', err);
    errors.push(msg);
    setBadge('!', '#d93a3a');
    await chrome.storage.local.set({
      lastSync: {
        at: startedAt,
        count: ordersCount,
        pushed: pushedCount,
        arrivingToday: arrivingTodayCount,
        errors: errors.slice(0, 10),
      },
    });
    return { ok: false, errors };
  } finally {
    syncInFlight = false;
  }
}

// ---------------------------------------------------------------------
// Chrome MV3 Lifecycle Hooks
// ---------------------------------------------------------------------

if (typeof chrome !== 'undefined' && chrome.runtime) {
  chrome.runtime.onInstalled.addListener(async () => {
    const cfg = await loadConfig();
    await recreateAlarm(cfg.intervalMinutes);
  });

  chrome.runtime.onStartup.addListener(async () => {
    const cfg = await loadConfig();
    await recreateAlarm(cfg.intervalMinutes);
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAME) {
      void syncAll();
    }
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'SYNC_NOW') {
      syncAll()
        .then((res) => sendResponse(res))
        .catch((err) =>
          sendResponse({ ok: false, errors: [err?.message || String(err)] }),
        );
      return true;
    }
    if (message?.type === 'CONFIG_SAVED') {
      loadConfig()
        .then((cfg) => recreateAlarm(cfg.intervalMinutes))
        .then(() => sendResponse({ ok: true }))
        .catch((err) =>
          sendResponse({ ok: false, error: err?.message || String(err) }),
        );
      return true;
    }
    return false;
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    classifyDeliveryStatus,
    parseExpectedDeliveryDate,
    extractOrderDate,
    extractBestImageUrlFromImgTag,
    findFirstProductImageInHtml,
    extractNextPageUrl,
    buildProductSummary,
    parseOrderList,
    parseOrderDetails,
    extractTrackingId,
    clampInterval,
  };
}
