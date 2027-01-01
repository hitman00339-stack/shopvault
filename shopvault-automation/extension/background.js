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
const PARSER_VERSION = '1.5.3';
const ORDER_CUTOFF_UTC = Date.UTC(2026, 11, 23); // 23 December 2026 inclusive
const FETCH_TIMEOUT_MS = 25000;
const PUSH_TIMEOUT_MS = 30000;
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
  let s = String(html);
  for (let pass = 0; pass < 2; pass += 1) {
    s = s
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (pass === 0) {
      s = decodeHtmlEntities(s);
    }
  }
  return s;
}

function stripStyleAndScript(html) {
  if (!html) return '';
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ');
}

function clampInterval(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 30;
  return Math.min(240, Math.max(5, Math.round(n)));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function setSyncState(state) {
  try {
    await chrome.storage.local.set({ syncState: state });
  } catch (err) {
    console.warn('[ShopVault Sync] failed to update syncState:', err);
  }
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

const WEEKDAY_INDEX = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

function detectVineOrZeroTotalOrder(html) {
  const text = stripTags(String(html || ''));
  if (!text) return false;
  if (/\bamazon\s+vine\b|\bvine\s+(?:voice|order|item|review)\b/i.test(text)) {
    return true;
  }
  if (
    /\b(?:order\s+total|grand\s+total|total)\b[\s\S]{0,60}(?:₹|rs\.?|inr|\$)\s*0(?:\.00)?\b/i.test(
      text,
    )
  ) {
    return true;
  }
  if (/(?:₹|rs\.?|inr)\s*0\.00\b/i.test(text)) {
    return true;
  }
  return false;
}

function extractOrderDate(html, now = new Date()) {
  const source = String(html || '').replace(/\\\//g, '/');
  const fullMonth =
    '(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)';
  const dateTokenRe = new RegExp(
    `\\b(\\d{1,2}\\s+${fullMonth},?\\s+20\\d{2}|${fullMonth}\\s+\\d{1,2},?\\s+20\\d{2}|20\\d{2}-\\d{2}-\\d{2})\\b`,
    'i',
  );
  const shortDateRe = new RegExp(
    `\\b(\\d{1,2}\\s+${fullMonth}|${fullMonth}\\s+\\d{1,2})\\b`,
    'i',
  );

  // Priority: date immediately following "ORDER PLACED" / "Ordered on" / JSON orderDate
  const placedSliceMatch = source.match(
    /(?:order\s+placed|ordered\s+on|"orderDate"|"placedDate")[\s\S]{0,450}/i,
  );
  if (placedSliceMatch) {
    const cleanSlice = stripTags(placedSliceMatch[0]);
    const hit = cleanSlice.match(dateTokenRe);
    if (hit) return hit[1].trim().slice(0, 64);
    const shortHit = cleanSlice.match(shortDateRe);
    if (shortHit) {
      const utc = parseOrderPlacedDate(shortHit[1], now);
      if (utc !== null) return formatIsoDate(new Date(utc));
    }
  }

  const text = stripTags(source);
  const fallbackHit = text.match(dateTokenRe);
  if (fallbackHit) return fallbackHit[1].trim().slice(0, 64);

  const etaMatch = text.match(
    /\b(?:arriving|delivered|expected)\s+([^<\n"'{}\\]+?)(?=[<\n"'{}\\]|$)/i,
  );
  if (etaMatch) {
    const utc = parseOrderPlacedDate(etaMatch[1], now);
    if (utc !== null) return formatIsoDate(new Date(utc));
  }
  return '';
}

function parseOrderPlacedDate(raw, now = new Date()) {
  const s = String(raw || '')
    .replace(/\b(?:order\s+placed|ordered\s+on|arriving|delivered|expected)\b\s*[:\-]?\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;

  const lower = s.toLowerCase();
  const baseUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (lower.includes('today')) return baseUtc;
  if (lower.includes('tomorrow')) return baseUtc + 86400000;
  if (lower.includes('yesterday')) return baseUtc - 86400000;

  // ISO yyyy-mm-dd
  let m = s.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (m) {
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10) - 1;
    const day = parseInt(m[3], 10);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return Date.UTC(year, month, day);
    }
  }

  // "26 December 2026" / "1 Jan 2027"
  m = s.match(/\b(\d{1,2})\s+([A-Za-z]+),?\s+(20\d{2})\b/);
  if (m) {
    const month = MONTH_INDEX[m[2].toLowerCase()];
    const day = parseInt(m[1], 10);
    const year = parseInt(m[3], 10);
    if (month !== undefined && day >= 1 && day <= 31) {
      return Date.UTC(year, month, day);
    }
  }

  // "December 26, 2026" / "Jan 1, 2027"
  m = s.match(/\b([A-Za-z]+)\s+(\d{1,2}),?\s+(20\d{2})\b/);
  if (m) {
    const month = MONTH_INDEX[m[1].toLowerCase()];
    const day = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    if (month !== undefined && day >= 1 && day <= 31) {
      return Date.UTC(year, month, day);
    }
  }

  // Year-less "8 January" / "Jan 8"
  m = s.match(/\b(\d{1,2})\s+([A-Za-z]+)\b/);
  if (m && MONTH_INDEX[m[2].toLowerCase()] !== undefined) {
    const month = MONTH_INDEX[m[2].toLowerCase()];
    const day = parseInt(m[1], 10);
    if (day >= 1 && day <= 31) {
      let year = now.getUTCFullYear();
      if (now.getUTCMonth() === 11 && month === 0) year += 1;
      else if (now.getUTCMonth() === 0 && month === 11) year -= 1;
      return Date.UTC(year, month, day);
    }
  }
  m = s.match(/\b([A-Za-z]+)\s+(\d{1,2})\b/);
  if (m && MONTH_INDEX[m[1].toLowerCase()] !== undefined) {
    const month = MONTH_INDEX[m[1].toLowerCase()];
    const day = parseInt(m[2], 10);
    if (day >= 1 && day <= 31) {
      let year = now.getUTCFullYear();
      if (now.getUTCMonth() === 11 && month === 0) year += 1;
      else if (now.getUTCMonth() === 0 && month === 11) year -= 1;
      return Date.UTC(year, month, day);
    }
  }

  // Relative weekday such as "Arriving Monday"
  const weekdayMatch = lower.match(
    /\b(monday|mon|tuesday|tues?|wednesday|wed|thursday|thurs?|friday|fri|saturday|sat|sunday|sun)\b/,
  );
  if (weekdayMatch && WEEKDAY_INDEX[weekdayMatch[1]] !== undefined) {
    const diff = (WEEKDAY_INDEX[weekdayMatch[1]] - now.getUTCDay() + 7) % 7;
    return baseUtc + diff * 86400000;
  }

  return null;
}

async function pushOrderWithRetry(url, headers, body, orderNumber, maxRetries = 3) {
  let lastErr = '';
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (attempt > 0) {
      await sleep(1500 * Math.pow(2, attempt - 1));
    }
    try {
      const pushRes = await fetchWithTimeout(
        url,
        { method: 'POST', headers, body },
        PUSH_TIMEOUT_MS,
      );
      if (pushRes.ok) {
        return { ok: true, status: pushRes.status };
      }
      const isRetryable =
        pushRes.status === 502 ||
        pushRes.status === 503 ||
        pushRes.status === 504;
      let errBody = '';
      try {
        errBody = await pushRes.text();
      } catch {
        errBody = '';
      }
      const looksHtml = /<\s*(?:!doctype|html)/i.test(errBody);
      lastErr = looksHtml
        ? `Order ${orderNumber}: HTTP ${pushRes.status} (Server waking up / Bad Gateway)`
        : `Order ${orderNumber}: HTTP ${pushRes.status}${errBody ? ` — ${errBody.slice(0, 140)}` : ''}`;
      if (!isRetryable || attempt === maxRetries) {
        return { ok: false, status: pushRes.status, error: lastErr };
      }
      console.warn(`[ShopVault Sync] retry ${attempt + 1}/${maxRetries}: ${lastErr}`);
    } catch (err) {
      lastErr = `Order ${orderNumber}: ${err?.message || String(err)}`;
      if (attempt === maxRetries) {
        return { ok: false, status: 0, error: lastErr };
      }
      console.warn(`[ShopVault Sync] retry ${attempt + 1}/${maxRetries}: ${lastErr}`);
    }
  }
  return { ok: false, status: 0, error: lastErr };
}

function isOnOrAfterCutoffDate(raw) {
  const utc = parseOrderPlacedDate(raw);
  if (utc === null) return null; // unknown date — let caller decide
  return utc >= ORDER_CUTOFF_UTC;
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

  // Last-resort direct URL scan including JSON-escaped \/ slashes inside data-a-state / script blobs
  const unescaped = source.replace(/\\\//g, '/').replace(/\\u002F/gi, '/');
  const directMatches = unescaped.matchAll(
    /https?:\/\/(?:m\.media-amazon|images-[a-z]+\.ssl-images-amazon)\.com\/images\/I\/[A-Za-z0-9+._%\-]+/gi,
  );
  for (const dm of directMatches) {
    if (!isBadAmazonImageUrl(dm[0])) return dm[0];
  }

  return fallbackValid;
}

// ---------------------------------------------------------------------
// Multi-Item Concatenation (extension-side only; zero backend changes)
// ---------------------------------------------------------------------

function buildProductSummary(items) {
  const cleanItems = (Array.isArray(items) ? items : [])
    .map((it) => ({
      title: sanitizeProductTitle(it?.title || ''),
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

function isJunkProductTitle(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t || t.length < 4) return true;
  if (
    t.startsWith('<') ||
    t.includes('{') ||
    t.includes('}') ||
    t.includes('#') ||
    /(?:nav-flyout|@media|\b(?:width|height|padding|margin|display|position|font-size)\s*:)/i.test(
      t,
    )
  ) {
    return true;
  }
  if (
    /^(?:buy it again|view your item|track package|get help|write a product review|order details|view invoice|return or replace|leave seller feedback|ask product question|amazon|amazon\.in|shopvault|shipped|delivered|ordered|amazon order parcel)$/i.test(
      t,
    )
  ) {
    return true;
  }
  return false;
}

function sanitizeProductTitle(raw) {
  if (!raw) return '';
  const cleaned = stripTags(raw);
  if (
    !cleaned ||
    cleaned.startsWith('<') ||
    cleaned.includes('{') ||
    cleaned.includes('#')
  ) {
    return '';
  }
  if (isJunkProductTitle(cleaned)) return '';
  return cleaned;
}

function extractItemsFromHtml(chunk, domain) {
  const items = [];
  const seenTitles = new Set();
  const safeChunk = stripStyleAndScript(chunk);
  const chunkBestImage = findFirstProductImageInHtml(chunk, domain);

  const pushItem = (rawTitle, matchIndex, matchLength, asin = '') => {
    const text = sanitizeProductTitle(rawTitle);
    if (!text) return false;
    const key = asin
      ? `${asin}:${text.toLowerCase().slice(0, 40)}`
      : text.toLowerCase().slice(0, 60);
    if (seenTitles.has(key)) return false;
    seenTitles.add(key);

    const winStart = Math.max(0, (matchIndex || 0) - 2600);
    const winEnd = Math.min(safeChunk.length, (matchIndex || 0) + matchLength + 1600);
    const near = safeChunk.slice(winStart, winEnd);

    const qtyMatch =
      near.match(/item-view-qty[^>]*>\s*(\d+)\s*</i) ||
      near.match(/\bqty\s*[:\-]?\s*(\d+)\b/i) ||
      near.match(/\bquantity\s*[:\-]?\s*(\d+)\b/i);
    const quantity = qtyMatch ? Math.max(1, parseInt(qtyMatch[1], 10) || 1) : 1;

    const imageUrl = findFirstProductImageInHtml(near, domain) || chunkBestImage;
    items.push({ asin, title: text, quantity, imageUrl });
    return true;
  };

  // Priority 1: Explicit Amazon order/tracking title selectors (in exact priority order)
  const prioritySelectors = [
    // [data-component='itemTitle']
    /<([a-z0-9]+)[^>]*\bdata-component=["']itemTitle["'][^>]*>([\s\S]{1,2000}?)<\/\1>/gi,
    // .yohtmlc-product-title
    /<([a-z0-9]+)[^>]*\bclass=["'][^"']*\byohtmlc-product-title\b[^"']*["'][^>]*>([\s\S]{1,2000}?)<\/\1>/gi,
    // .yohtmlc-item a
    /<[a-z0-9]+[^>]*\bclass=["'][^"']*\byohtmlc-item\b[^"']*["'][^>]*>[\s\S]{0,1200}?<a\b[^>]*>([\s\S]{1,1200}?)<\/a>/gi,
    // div.a-column.a-span10 > a
    /<div[^>]*\bclass=["'](?=[^"']*\ba-column\b)(?=[^"']*\ba-span10\b)[^"']*["'][^>]*>\s*<a\b[^>]*>([\s\S]{1,1200}?)<\/a>/gi,
    // div.a-column.a-span10 > span
    /<div[^>]*\bclass=["'](?=[^"']*\ba-column\b)(?=[^"']*\ba-span10\b)[^"']*["'][^>]*>\s*<span\b[^>]*>([\s\S]{1,1200}?)<\/span>/gi,
    // .yo-enhanced-title a
    /<[a-z0-9]+[^>]*\bclass=["'][^"']*\byo-enhanced-title\b[^"']*["'][^>]*>[\s\S]{0,600}?<a\b[^>]*>([\s\S]{1,1200}?)<\/a>/gi,
    // div.a-col-right a > p
    /<div[^>]*\bclass=["'][^"']*\ba-col-right\b[^"']*["'][^>]*>[\s\S]{0,1200}?<a\b[^>]*>[\s\S]{0,400}?<p\b[^>]*>([\s\S]{1,1200}?)<\/p>/gi,
    // Secondary known Amazon title classes/testids
    /<([a-z0-9]+)[^>]*\bdata-testid=["']item-title["'][^>]*>([\s\S]{1,1500}?)<\/\1>/gi,
    /<([a-z0-9]+)[^>]*\bclass=["'][^"']*(?:\bproduct-title\b|\bitem-title\b|\bpt-item-title\b)[^"']*["'][^>]*>([\s\S]{1,1500}?)<\/\1>/gi,
  ];
  for (const re of prioritySelectors) {
    for (const m of safeChunk.matchAll(re)) {
      const inner = m.length >= 3 ? m[2] : m[1];
      pushItem(inner, m.index || 0, m[0].length);
    }
    if (items.length > 0) break;
  }

  // Priority 2: anchor links pointing to /dp/, /gp/product/, /gp/aw/d/, or asin=
  if (items.length === 0) {
    const linkRe =
      /<a[^>]+href=["']([^"']*(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|asin=)([A-Z0-9]{10})[^"']*)["'][^>]*>([\s\S]{1,1200}?)<\/a>/gi;
    for (const m of safeChunk.matchAll(linkRe)) {
      pushItem(m[3], m.index || 0, m[0].length, m[2].toUpperCase());
    }
  }

  // Priority 3: any <img alt="..."> regardless of whether image URL resolved
  if (items.length === 0) {
    for (const m of safeChunk.matchAll(/<img\b[^>]*>/gi)) {
      const tag = m[0];
      const title = sanitizeProductTitle(getTagAttr(tag, 'alt'));
      if (!title || title.length < 8) continue;
      const imageUrl = extractBestImageUrlFromImgTag(tag, domain) || chunkBestImage;
      const k = title.toLowerCase().slice(0, 60);
      if (seenTitles.has(k)) continue;
      seenTitles.add(k);
      items.push({ asin: '', title, quantity: 1, imageUrl });
    }
  } else if (!items.some((it) => !isBadAmazonImageUrl(it.imageUrl)) && chunkBestImage) {
    items[0].imageUrl = chunkBestImage;
  }

  // Priority 4: JSON-embedded itemTitle / productTitle only (never generic "title" which hits nav-flyout HTML/CSS)
  if (items.length === 0) {
    const jsonTitleRe = /"(?:itemTitle|productTitle)"\s*:\s*"([^"\\]{6,260})"/gi;
    for (const m of String(chunk || '').matchAll(jsonTitleRe)) {
      const text = sanitizeProductTitle(m[1]);
      if (!text) continue;
      const k = text.toLowerCase().slice(0, 60);
      if (seenTitles.has(k)) continue;
      seenTitles.add(k);
      items.push({ asin: '', title: text, quantity: 1, imageUrl: chunkBestImage });
      if (items.length >= 5) break;
    }
  }

  return items;
}

function urlMatchesExpectedOrder(url, expectedOrderId) {
  if (!expectedOrderId) return true;
  const m = String(url || '').match(/[?&](?:orderId|orderID)=(\d{3}-\d{7}-\d{7})\b/i);
  if (m && m[1] !== expectedOrderId) {
    return false;
  }
  return true;
}

function extractTrackPackageLinks(html, domain, expectedOrderId = '') {
  const source = String(html || '')
    .replace(/\\\//g, '/')
    .replace(/\\u002F/gi, '/');
  const seen = new Set();
  const urls = [];
  const pushUrl = (raw) => {
    const full = normalizeUrl(raw, domain);
    if (!full || seen.has(full)) return;
    if (/\/ap\/signin/i.test(full)) return;
    if (!urlMatchesExpectedOrder(full, expectedOrderId)) return;
    seen.add(full);
    urls.push(full);
  };

  // 1. Anchors whose visible text is "Track package" or "See all updates"
  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,400}?)<\/a>/gi;
  for (const m of source.matchAll(anchorRe)) {
    const href = m[1];
    const label = stripTags(m[2]);
    if (
      /\b(?:track\s+package|see\s+all\s+updates)\b/i.test(label) ||
      /\/(?:progress-tracker|ship-track|gp\/your-account\/ship-track|gp\/css\/shiptrack|gp\/track)/i.test(
        href,
      )
    ) {
      pushUrl(href);
      if (urls.length >= 5) return urls;
    }
  }

  // 2. Fallback URL pattern scan (covers escaped JSON links / buttons)
  const patterns = [
    /href=["']([^"']*\/progress-tracker\/[^"']*)["']/gi,
    /href=["']([^"']*\/ship-track[^"']*)["']/gi,
    /href=["']([^"']*\/gp\/your-account\/ship-track[^"']*)["']/gi,
    /href=["']([^"']*\/gp\/css\/shiptrack\/[^"']*)["']/gi,
    /href=["']([^"']*\/gp\/track[^"']*)["']/gi,
    /["'](\/progress-tracker\/package\/[^"'\s\\]+)["']/gi,
    /["'](\/gp\/your-account\/ship-track[^"'\s\\]+)["']/gi,
  ];
  for (const re of patterns) {
    for (const m of source.matchAll(re)) {
      pushUrl(m[1]);
      if (urls.length >= 5) return urls;
    }
  }
  return urls;
}

function sanitizeExpectedDate(raw) {
  if (!raw) return '';
  let s = String(raw);
  // Cut at the first JSON/markup delimiter (", }, \, {)
  const cutIdx = s.search(/["}\\{]/);
  if (cutIdx >= 0) {
    s = s.slice(0, cutIdx);
  }
  s = s
    .replace(/[,:;.\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
  if (!s || /(?:packageIndex|locale|shipmentId)/i.test(s)) return '';
  return s;
}

function extractEtaFromHtml(html) {
  const safeHtml = stripStyleAndScript(html);
  const patterns = [
    /data-testid=["']delivery-estimate["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    /class=["'][^"']*delivery-estimate[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    /class=["'][^"']*delivery-box__primary-text[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    /class=["'][^"']*pt-delivery-card-primary-text[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    /class=["'][^"']*promise-message[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    /class=["'][^"']*js-shipment-info-container[^"']*["'][^>]*>([\s\S]*?)<\/div>/i,
    /\b((?:Arriving|Delivered|Out for delivery|Expected)\s+[^<\n"'{}\\]+?)(?=[<\n"'{}\\]|$)/i,
    /\b((?:Shipped|Dispatched|Preparing|Ordered)(?:\s+[^<\n"'{}\\]+?)?)(?=[<\n"'{}\\]|$)/i,
  ];
  let best = '';
  for (const re of patterns) {
    const m = safeHtml.match(re);
    if (!m) continue;
    const cleaned = sanitizeExpectedDate(stripTags(m[1]));
    if (cleaned.length < 4 || cleaned.length > 48) continue;
    // Prefer specific arrival/delivery wording over plain "Shipped"
    if (/(?:arriving|out for delivery|delivered|expected)/i.test(cleaned)) {
      return cleaned;
    }
    if (!best) best = cleaned;
  }
  return best;
}

function etaRank(eta) {
  const t = String(eta || '').toLowerCase();
  if (!t) return 0;
  if (t.includes('delivered') || t.includes('out for delivery')) return 4;
  if (/arriving\s+(?:today|tomorrow|\d|[a-z]+day)/i.test(t)) return 3;
  if (t.includes('arriving') || t.includes('expected')) return 2;
  return 1;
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
      const isVine = detectVineOrZeroTotalOrder(chunk);
      const items = extractItemsFromHtml(chunk, domain);
      const trackUrls = extractTrackPackageLinks(chunk, domain, orderId);
      orders.push({ orderId, orderUrl, etaRaw, orderDate, isVine, items, trackUrls });
    } catch (err) {
      console.warn('parseOrderList card error:', err);
    }
  }
  return orders;
}

function isNumericAtsTrackingId(raw) {
  return /^\d{10,18}$/.test(String(raw || '').trim());
}

function isValidRealTrackingId(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return false;
  if (/^\d{10,18}$/.test(s)) return true;
  if (/^TBA\d{8,}$/.test(s)) return true;
  if (/^AMZ(?=[A-Z0-9]*\d)[A-Z0-9]{6,21}$/.test(s)) return true;
  if (/^1Z[A-Z0-9]{16}$/.test(s)) return true;
  return false;
}

function isLikelyShortAmazonToken(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return false;
  if (isValidRealTrackingId(s)) return false;
  // Short alphanumeric/alpha Amazon tokens like T6DVM9FLZ / TGDQMQFLZ / TXQ3CLHYR
  return /^[A-Z0-9]{6,10}$/.test(s) && /[A-Z]/.test(s);
}

function trackingIdFormatRank(clean) {
  if (/^3[67]\d{10}$/.test(clean)) return 0; // Common 12-digit Amazon India ATS (36.../37...)
  if (/^\d{12,15}$/.test(clean)) return 1;
  if (/^\d{10,18}$/.test(clean)) return 2;
  if (/^(?:TBA|AMZ|1Z)/.test(clean)) return 3;
  return 4;
}

function scopeHtmlForOrder(source, expectedOrderId) {
  if (!expectedOrderId) return source;
  if (!source.includes(expectedOrderId)) return '';
  const allOrderIds = Array.from(
    new Set(Array.from(stripTags(source).matchAll(/\b(\d{3}-\d{7}-\d{7})\b/g)).map((m) => m[1])),
  );
  if (allOrderIds.length <= 1) {
    return source;
  }
  // If Amazon explicitly declares multiple orders in this single package containing expectedOrderId, keep full package card
  const plain = stripTags(source);
  const multiPkgMatch = plain.match(/(\d+)\s+orders?\s+in\s+this\s+package/i);
  if (multiPkgMatch && parseInt(multiPkgMatch[1], 10) > 1 && allOrderIds.includes(expectedOrderId)) {
    return source;
  }
  // Otherwise isolate strictly to the order card chunk that matches ONLY expectedOrderId
  const chunks = splitOrderCardChunks(source).filter((ch) => ch.includes(expectedOrderId));
  if (chunks.length > 0) {
    const cleanChunk = chunks.find((ch) => {
      const ids = Array.from(
        new Set(Array.from(stripTags(ch).matchAll(/\b(\d{3}-\d{7}-\d{7})\b/g)).map((m) => m[1])),
      );
      return ids.length === 1 && ids[0] === expectedOrderId;
    });
    return cleanChunk || '';
  }
  return '';
}

function extractTrackingId(html, expectedOrderId = '') {
  const rawSource = stripStyleAndScript(html);
  const source = scopeHtmlForOrder(rawSource, expectedOrderId);
  if (!source) return '';
  const text = stripTags(source);
  const candidates = [];

  const pushCandidate = (raw, priority, allowLabeledAlphaNum = false) => {
    const clean = String(raw || '')
      .replace(/^(?:tracking\s*(?:id|number|#)?|awb|waybill)\s*[:#\-\s]*/i, '')
      .trim()
      .toUpperCase();
    if (!clean || ORDER_ID_EXACT_RE.test(clean)) return;
    if (allowLabeledAlphaNum) {
      // Explicit "Tracking ID / # / Number" label or tracking selector:
      // must contain at least one digit (avoids words like "Details"/"Available" & alpha-only tokens like "TGDQMQFLZ")
      if (!/^[A-Z0-9\-]{6,30}$/.test(clean) || !/\d/.test(clean)) return;
    } else if (!isValidRealTrackingId(clean)) {
      return;
    }
    candidates.push({
      id: clean,
      priority,
      formatRank: trackingIdFormatRank(clean),
    });
  };

  // (a) Explicit visible label: "Tracking ID:", "Tracking ID ", "Tracking #:", "Tracking Number:"
  for (const m of text.matchAll(
    /Tracking\s*(?:ID|#|Number)\s*[:#]?\s*([A-Z0-9\-]{6,30})\b/gi,
  )) {
    pushCandidate(m[1], 1, true);
  }

  // (b) Explicit .pt-delivery-card-trackingId / [data-testid="tracking-id"] / .tracking-number DOM elements
  const selectorPatterns = [
    /class=["'][^"']*\bpt-delivery-card-trackingId\b[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/gi,
    /data-testid=["']tracking-id["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/gi,
    /class=["'][^"']*\btracking-number\b[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/gi,
  ];
  for (const re of selectorPatterns) {
    for (const m of source.matchAll(re)) {
      const innerText = stripTags(m[1]);
      pushCandidate(innerText, 2, true);
      const nested = innerText.match(/\b([A-Z0-9\-]{6,30})\b/i);
      if (nested) pushCandidate(nested[1], 2, true);
    }
  }

  // (c) Real courier prefixes (TBA / AMZ / 1Z) inside this order's scoped container only
  for (const m of text.matchAll(
    /\b(TBA\d{8,}|AMZ(?=[A-Z0-9]*\d)[A-Z0-9]{6,21}|1Z[A-Z0-9]{16})\b/gi,
  )) {
    pushCandidate(m[1], 3, false);
  }
  // Never run a page-wide numeric fallback when expectedOrderId is missing or when multiple unrelated order IDs exist
  const scopedOrderIds = Array.from(
    new Set(Array.from(text.matchAll(/\b(\d{3}-\d{7}-\d{7})\b/g)).map((m) => m[1])),
  );
  const canScanScopedNumeric =
    scopedOrderIds.length <= 1 && (!expectedOrderId || scopedOrderIds.includes(expectedOrderId));
  if (canScanScopedNumeric) {
    for (const m of text.matchAll(/\b(\d{10,18})\b/g)) {
      const val = m[1];
      const start = Math.max(0, (m.index || 0) - 180);
      const end = Math.min(text.length, (m.index || 0) + val.length + 140);
      const ctx = text.slice(start, end);
      if (
        /(?:tracking|track\s+package|see\s+all\s+updates|waybill|awb|delivery\s+by\s+amazon|carrier|courier|shipped\s+with)/i.test(
          ctx,
        )
      ) {
        pushCandidate(val, 4, false);
      }
    }
  }

  if (candidates.length === 0) return '';

  // Sort: prefer real Amazon India numeric formats (36/37 12-digit) over generic labeled tokens, then source priority
  candidates.sort((a, b) => {
    const aReal = a.formatRank <= 3 ? 0 : 1;
    const bReal = b.formatRank <= 3 ? 0 : 1;
    if (aReal !== bReal) return aReal - bReal;
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.formatRank - b.formatRank;
  });
  return candidates[0].id;
}

function extractOrdersInPackageInfo(html, domain, expectedOrderId = '') {
  const source = String(html || '');
  const text = stripTags(source);
  const countMatch = text.match(/(\d+)\s+orders?\s+in\s+this\s+package/i);
  const rawDeclaredCount = countMatch ? parseInt(countMatch[1], 10) : 1;

  const orderIds = Array.from(
    new Set(
      Array.from(text.matchAll(/\b(\d{3}-\d{7}-\d{7})\b/g)).map((m) => m[1]),
    ),
  );
  const matchesExpected = !expectedOrderId || orderIds.includes(expectedOrderId);
  const explicitMultiPackage =
    Number.isFinite(rawDeclaredCount) && rawDeclaredCount > 1 && matchesExpected && orderIds.length > 1;

  const items = extractItemsFromHtml(source, domain);

  // Collect distinct product image thumbnails shown inside the package card
  const packageImages = [];
  const seenImgs = new Set();
  for (const m of source.matchAll(/<img\b[^>]*>/gi)) {
    const url = extractBestImageUrlFromImgTag(m[0], domain);
    if (!url || !/(?:media-amazon|ssl-images-amazon)\.com\/images\/I\//i.test(url)) continue;
    const baseKey = url.split('._')[0];
    if (seenImgs.has(baseKey)) continue;
    seenImgs.add(baseKey);
    packageImages.push({
      url,
      alt: getTagAttr(m[0], 'alt') || '',
    });
  }

  return {
    explicitMultiPackage,
    declaredCount: explicitMultiPackage ? rawDeclaredCount : 1,
    orderIds: explicitMultiPackage ? orderIds : matchesExpected && expectedOrderId ? [expectedOrderId] : [],
    items,
    packageImages,
  };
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
    const trackingId =
      extractTrackingId(html, fallbackOrder.orderId) || fallbackOrder.trackingId || '';
    const carrier = extractCarrier(html) || fallbackOrder.carrier || '';
    const pageEta = extractEtaFromHtml(html);
    const etaRaw =
      etaRank(pageEta) >= etaRank(fallbackOrder.etaRaw)
        ? pageEta || fallbackOrder.etaRaw || ''
        : fallbackOrder.etaRaw || pageEta || '';
    const orderDate = fallbackOrder.orderDate || extractOrderDate(html) || '';
    const detailItems = extractItemsFromHtml(html, domain);
    const detailImage = findFirstProductImageInHtml(html, domain);
    const trackUrls = Array.from(
      new Set([
        ...(fallbackOrder.trackUrls || []),
        ...extractTrackPackageLinks(html, domain, fallbackOrder.orderId),
      ]),
    )
      .filter((u) => urlMatchesExpectedOrder(u, fallbackOrder.orderId))
      .slice(0, 5);

    let items = detailItems.length > 0 ? detailItems : fallbackOrder.items || [];
    if (items.length > 0 && !items.some((it) => !isBadAmazonImageUrl(it.imageUrl))) {
      const bestImage =
        (fallbackOrder.items || []).find((it) => !isBadAmazonImageUrl(it.imageUrl))
          ?.imageUrl || detailImage;
      if (bestImage) {
        items = items.map((it, idx) =>
          idx === 0 ? { ...it, imageUrl: bestImage } : it,
        );
      }
    }

    return {
      ...fallbackOrder,
      trackingId,
      carrier,
      etaRaw,
      orderDate,
      isVine: Boolean(fallbackOrder.isVine) || detectVineOrZeroTotalOrder(html),
      items,
      trackUrls,
    };
  } catch (err) {
    console.warn(`parseOrderDetails failed for ${fallbackOrder.orderId}:`, err);
    return {
      ...fallbackOrder,
      trackingId: fallbackOrder.trackingId || '',
      carrier: fallbackOrder.carrier || '',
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
    console.info('[ShopVault Sync] skipped duplicate trigger — sync already in progress.');
    return {
      ok: true,
      alreadyRunning: true,
      reason: 'Sync is already running (may take 1–5 min). Please wait…',
    };
  }
  syncInFlight = true;
  const startedAt = new Date().toISOString();
  const errors = [];
  const skippedOrders = [];
  let ordersCount = 0;
  let pushedCount = 0;
  let unchangedCount = 0;
  let arrivingTodayCount = 0;

  await setSyncState({ running: true, phase: 'Loading order history', current: 0, total: 0, startedAt });
  console.info(`[ShopVault Sync] started v${PARSER_VERSION} (cutoff >= 23 Dec 2026)`);

  try {
    const config = await loadConfig();
    const baseUrl = String(config.shopvaultBaseUrl || '').trim().replace(/\/+$/, '');
    const extApiKey = String(config.extApiKey || '').trim();
    const domain = config.amazonDomain || 'www.amazon.in';

    if (!baseUrl) {
      const msg = 'ShopVault Backend URL is empty. Set it in Options.';
      setBadge('!', '#d93a3a');
      await chrome.storage.local.set({
        lastSync: { at: startedAt, count: 0, pushed: 0, unchanged: 0, skipped: [], arrivingToday: 0, errors: [msg] },
      });
      return { ok: false, reason: msg, errors: [msg] };
    }

    if (!extApiKey) {
      const msg = 'EXT_API_KEY is empty. Set it in Options.';
      setBadge('!', '#d93a3a');
      await chrome.storage.local.set({
        lastSync: { at: startedAt, count: 0, pushed: 0, unchanged: 0, skipped: [], arrivingToday: 0, errors: [msg] },
      });
      return { ok: false, reason: msg, errors: [msg] };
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

      await setSyncState({
        running: true,
        phase: `Reading history page ${page + 1}`,
        current: allOrders.length,
        total: 0,
        startedAt,
      });

      const listRes = await fetchWithTimeout(nextPageUrl, { credentials: 'include' }, FETCH_TIMEOUT_MS);
      const listHtml = await listRes.text();

      if (isAmazonSignInPage(listRes.url, listHtml)) {
        const msg = `Not signed in to ${domain} in this Chrome profile.`;
        console.warn('[ShopVault Sync]', msg);
        setBadge('!', '#d93a3a');
        await chrome.storage.local.set({
          lastSync: { at: startedAt, count: 0, pushed: 0, unchanged: 0, skipped: [], arrivingToday: 0, errors: [msg] },
        });
        return { ok: false, reason: msg, errors: [msg] };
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
      let hitPreCutoff = false;
      for (const ord of pageOrders) {
        if (seenOrderIds.has(ord.orderId)) continue;
        seenOrderIds.add(ord.orderId);
        // Only skip clearly pre-cutoff NON-Vine orders; never skip Vine / ₹0.00 orders.
        const afterCutoff = isOnOrAfterCutoffDate(ord.orderDate);
        if (!ord.isVine && afterCutoff === false) {
          hitPreCutoff = true;
          continue;
        }
        allOrders.push(ord);
        newOnPage += 1;
        if (allOrders.length >= MAX_ORDERS_PER_SYNC) break;
      }

      if (hitPreCutoff || newOnPage === 0 || allOrders.length >= MAX_ORDERS_PER_SYNC) break;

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
        await setSyncState({
          running: true,
          phase: `Syncing ${orderNumber}`,
          current: i + 1,
          total: allOrders.length,
          startedAt,
        });
        const cachedMeta = metaCache[orderNumber] || {};
        const cacheFromCurrentParser = cachedMeta.parserVersion === PARSER_VERSION;
        const cachedTrackingValid =
          Boolean(cachedMeta.trackingId) &&
          !isLikelyShortAmazonToken(cachedMeta.trackingId);
        const cardHasImage = (card.items || []).some(
          (it) => !isBadAmazonImageUrl(it.imageUrl),
        );
        const cardHasTitle = (card.items || []).some(
          (it) => Boolean(sanitizeProductTitle(it.title)),
        );
        const cardStatus = classifyDeliveryStatus(card.etaRaw);
        const alreadyComplete =
          cacheFromCurrentParser &&
          cardStatus === 'DELIVERED' &&
          cachedTrackingValid &&
          Boolean(cachedMeta.imageUrl || cardHasImage) &&
          Boolean(cachedMeta.orderDate || card.orderDate) &&
          Boolean(cachedMeta.hasRealTitle || cardHasTitle);

        let enriched = {
          ...card,
          // Never keep a cached short Amazon token like T6DVM9FLZ / TGDQMQFLZ / TXQ3CLHYR
          trackingId: cachedTrackingValid ? cachedMeta.trackingId : '',
          carrier: cachedMeta.carrier || '',
          orderDate: card.orderDate || cachedMeta.orderDate || '',
          trackUrls: card.trackUrls || [],
        };

        // Always fetch order details when not delivered OR missing tracking/image/orderDate/title
        if (!alreadyComplete) {
          if (i > 0) {
            await sleep(randomDelayMs(1000, 2000));
          }
          try {
            const detailRes = await fetchWithTimeout(card.orderUrl, { credentials: 'include' }, FETCH_TIMEOUT_MS);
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

        // Re-check 23 Dec cutoff only for NON-Vine orders with a clearly parsed older date
        if (!enriched.isVine && isOnOrAfterCutoffDate(enriched.orderDate) === false) {
          skippedOrders.push({ orderNumber, reason: `Before 23 Dec (${enriched.orderDate})` });
          console.info(`[ShopVault Sync] skipped ${orderNumber}: before 23 Dec (${enriched.orderDate})`);
          continue;
        }

        // Follow Track package / See all updates links to capture Tracking ID, carrier, ETA, images & "N orders in this package"
        const shipments = [];
        const hasWeakOrDirtyEta =
          etaRank(enriched.etaRaw) < 2 ||
          /(?:packageIndex|locale|[{}\\"])/i.test(String(enriched.etaRaw || ''));
        const needTrackFetch =
          (enriched.trackUrls || []).length > 0 &&
          (!enriched.trackingId ||
            isLikelyShortAmazonToken(enriched.trackingId) ||
            !(enriched.items || []).some((it) => Boolean(sanitizeProductTitle(it.title))) ||
            !(enriched.items || []).some((it) => !isBadAmazonImageUrl(it.imageUrl)) ||
            !enriched.orderDate ||
            hasWeakOrDirtyEta ||
            (enriched.trackUrls || []).length > 1);

        if (needTrackFetch && !alreadyComplete) {
          const seenTrackIds = new Set();
          for (const tUrl of enriched.trackUrls.slice(0, 5)) {
            if (!urlMatchesExpectedOrder(tUrl, orderNumber)) {
              console.warn(`[ShopVault Sync] skipping mismatched trackUrl for ${orderNumber}`);
              continue;
            }
            await sleep(randomDelayMs(1000, 2000));
            try {
              const trackRes = await fetchWithTimeout(tUrl, { credentials: 'include' }, FETCH_TIMEOUT_MS);
              if (!trackRes.ok) continue;
              const trackHtml = await trackRes.text();
              if (isAmazonSignInPage(trackRes.url, trackHtml)) continue;

              const tTracking = extractTrackingId(trackHtml, orderNumber);
              const tCarrier = extractCarrier(trackHtml);
              const tEta = extractEtaFromHtml(trackHtml);
              const pkgInfo = extractOrdersInPackageInfo(trackHtml, domain, orderNumber);
              const tItems = pkgInfo.items;
              const tImage =
                pkgInfo.packageImages[0]?.url ||
                findFirstProductImageInHtml(trackHtml, domain);
              const tOrderDate = extractOrderDate(trackHtml);

              if (tOrderDate && !enriched.orderDate) enriched.orderDate = tOrderDate;
              if (tCarrier && !enriched.carrier) enriched.carrier = tCarrier;
              if (
                tEta &&
                (etaRank(tEta) > etaRank(enriched.etaRaw) ||
                  /(?:packageIndex|locale|[{}\\"])/i.test(String(enriched.etaRaw || '')))
              ) {
                enriched.etaRaw = tEta;
              }
              if (
                tTracking &&
                !isLikelyShortAmazonToken(tTracking) &&
                (!enriched.trackingId || isLikelyShortAmazonToken(enriched.trackingId))
              ) {
                enriched.trackingId = tTracking;
              }

              if ((enriched.items || []).length === 0 && tItems.length > 0) {
                enriched.items = tItems;
              } else if (
                tImage &&
                !(enriched.items || []).some((it) => !isBadAmazonImageUrl(it.imageUrl)) &&
                (enriched.items || []).length > 0
              ) {
                enriched.items = enriched.items.map((it, idx) =>
                  idx === 0 ? { ...it, imageUrl: tImage } : it,
                );
              }

              // Build bundleItems ONLY when Amazon explicitly states "N orders in this package" containing orderNumber
              const bundleItems = [];
              if (pkgInfo.explicitMultiPackage) {
                const maxLen = Math.max(
                  pkgInfo.orderIds.length,
                  pkgInfo.items.length,
                  pkgInfo.packageImages.length,
                );
                for (let b = 0; b < Math.min(maxLen, 10); b += 1) {
                  const bi = pkgInfo.items[b];
                  const bImg = pkgInfo.packageImages[b]?.url || bi?.imageUrl || '';
                  const bTitle = sanitizeProductTitle(
                    bi?.title || pkgInfo.packageImages[b]?.alt || '',
                  );
                  if (!bTitle) continue;
                  const bDate = enriched.orderDate || formatIsoDate(new Date());
                  if (!enriched.isVine && isOnOrAfterCutoffDate(bDate) === false) continue;
                  bundleItems.push({
                    orderNumber: pkgInfo.orderIds[b] || orderNumber,
                    productTitle: bTitle.slice(0, 300),
                    productImageUrl: bImg || null,
                    available: bi?.quantity || 1,
                    orderDate: bDate,
                  });
                }
              }

              if (tTracking && !seenTrackIds.has(tTracking)) {
                seenTrackIds.add(tTracking);
                shipments.push({
                  trackingId: tTracking,
                  etaRaw: etaRank(tEta) >= etaRank(enriched.etaRaw) ? tEta : enriched.etaRaw,
                  items: tItems.length > 0 ? tItems : enriched.items,
                  imageUrl: tImage,
                  explicitMultiPackage: pkgInfo.explicitMultiPackage && bundleItems.length > 1,
                  ordersInPackage: pkgInfo.explicitMultiPackage ? pkgInfo.declaredCount : 1,
                  packageOrderNumbers: pkgInfo.explicitMultiPackage ? pkgInfo.orderIds : [],
                  bundleItems,
                });
              }
            } catch (trackErr) {
              console.warn(`Track package fetch failed for ${orderNumber}:`, trackErr);
            }
          }
        }

        // Never skip Vine / ₹0.00 orders or orders with missing/relative dates (fallback to today).
        const resolvedOrderDate =
          String(enriched.orderDate || cachedMeta.orderDate || '').trim() ||
          formatIsoDate(new Date());
        if (!enriched.isVine && isOnOrAfterCutoffDate(resolvedOrderDate) === false) {
          skippedOrders.push({ orderNumber, reason: `Order date ${resolvedOrderDate} (< 23 Dec)` });
          console.info(`[ShopVault Sync] skipped ${orderNumber}: orderDate="${resolvedOrderDate}"`);
          continue;
        }

        const deliveryStatus = classifyDeliveryStatus(enriched.etaRaw);
        const expectedIsoDate = parseExpectedDeliveryDate(enriched.etaRaw);
        const primarySummary = buildProductSummary(enriched.items);
        const hasRealTitle = primarySummary.productTitle !== 'Amazon Order Parcel';
        const bestImageUrl = primarySummary.productImageUrl || cachedMeta.imageUrl || '';
        const bestOrderDate = resolvedOrderDate.slice(0, 64);

        if (!hasRealTitle || !bestImageUrl || !bestOrderDate) {
          console.warn(
            `Order ${orderNumber} partial parse: hasRealTitle=${hasRealTitle} hasImage=${Boolean(bestImageUrl)} hasOrderDate=${Boolean(bestOrderDate)} trackLinks=${(enriched.trackUrls || []).length}`,
          );
        }

        const nextTrackedId =
          enriched.trackingId && !isLikelyShortAmazonToken(enriched.trackingId)
            ? enriched.trackingId
            : cachedTrackingValid
              ? cachedMeta.trackingId
              : '';

        metaCache[orderNumber] = {
          parserVersion: PARSER_VERSION,
          trackingId: nextTrackedId,
          carrier: enriched.carrier || cachedMeta.carrier || '',
          imageUrl: bestImageUrl,
          orderDate: bestOrderDate,
          hasRealTitle:
            hasRealTitle ||
            (cacheFromCurrentParser && Boolean(cachedMeta.hasRealTitle)),
          lastPayloadHash: cachedMeta.lastPayloadHash || '',
        };

        if (deliveryStatus === 'ARRIVING_TODAY') {
          arrivingTodayCount += 1;
        }

        const prevStatus = prevStatusMap[orderNumber];
        if (prevStatus !== 'ARRIVING_TODAY' && deliveryStatus === 'ARRIVING_TODAY') {
          sendNotification('Arriving Today', primarySummary.productTitle);
        } else if (prevStatus !== 'DELIVERED' && deliveryStatus === 'DELIVERED') {
          sendNotification('Delivered', primarySummary.productTitle);
        }
        nextStatusMap[orderNumber] = deliveryStatus;

        const outgoingPackages =
          shipments.length > 1
            ? shipments.map((sh, sIdx) => ({
                orderNumber: sIdx === 0 ? orderNumber : `${orderNumber}-P${sIdx + 1}`,
                trackingId: sh.trackingId,
                etaRaw: sh.etaRaw,
                summary: buildProductSummary(sh.items),
                imageFallback: sh.imageUrl || bestImageUrl,
                explicitMultiPackage: Boolean(sh.explicitMultiPackage),
                ordersInPackage: sh.ordersInPackage || 1,
                packageOrderNumbers: sh.packageOrderNumbers || [],
                bundleItems: sh.bundleItems || [],
              }))
            : [
                {
                  orderNumber,
                  trackingId: shipments[0]?.trackingId || metaCache[orderNumber].trackingId,
                  etaRaw: shipments[0]?.etaRaw || enriched.etaRaw,
                  summary: primarySummary,
                  imageFallback: shipments[0]?.imageUrl || bestImageUrl,
                  explicitMultiPackage: Boolean(shipments[0]?.explicitMultiPackage),
                  ordersInPackage: shipments[0]?.ordersInPackage || 1,
                  packageOrderNumbers: shipments[0]?.packageOrderNumbers || [],
                  bundleItems: shipments[0]?.bundleItems || [],
                },
              ];

        for (const pkg of outgoingPackages) {
          if (!enriched.isVine && isOnOrAfterCutoffDate(bestOrderDate) === false) {
            const reason = `orderDate "${bestOrderDate}" < 23 Dec`;
            skippedOrders.push({ orderNumber: pkg.orderNumber, reason });
            console.warn(`[ShopVault Sync] Skipping ${pkg.orderNumber}: ${reason}`);
            continue;
          }
          const cleanTitle = sanitizeProductTitle(pkg.summary.productTitle);
          if (!cleanTitle || cleanTitle.toLowerCase() === 'amazon order parcel') {
            const reason = 'No real product title (placeholder refused)';
            skippedOrders.push({ orderNumber: pkg.orderNumber, reason });
            console.warn(`[ShopVault Sync] Skipping ${pkg.orderNumber}: ${reason}`);
            continue;
          }

          const payload = {
            orderNumber: pkg.orderNumber,
            productTitle: cleanTitle,
            available: pkg.summary.available,
            ...(enriched.isVine ? { isVine: true, totalAmount: 0 } : {}),
          };
          if (pkg.trackingId && !isLikelyShortAmazonToken(pkg.trackingId)) {
            payload.trackingId = pkg.trackingId;
          }
          const pkgImage = pkg.summary.productImageUrl || pkg.imageFallback;
          if (pkgImage) {
            payload.productImageUrl = pkgImage;
          }
          if (bestOrderDate) {
            payload.orderDate = bestOrderDate;
          }
          if (
            pkg.explicitMultiPackage &&
            pkg.ordersInPackage > 1 &&
            Array.isArray(pkg.packageOrderNumbers) &&
            pkg.packageOrderNumbers.length > 1 &&
            pkg.packageOrderNumbers.includes(orderNumber) &&
            Array.isArray(pkg.bundleItems) &&
            pkg.bundleItems.length > 1
          ) {
            payload.ordersInPackage = pkg.ordersInPackage;
            payload.packageOrderNumbers = pkg.packageOrderNumbers;
            payload.bundleItems = pkg.bundleItems;
          }
          const etaLabel = sanitizeExpectedDate(pkg.etaRaw || expectedIsoDate);
          if (etaLabel) {
            payload.expectedDate = etaLabel;
          }

          // Avoid redundant no-op POSTs when local cached payload matches exactly
          const payloadHash = JSON.stringify(payload);
          if (
            outgoingPackages.length === 1 &&
            cacheFromCurrentParser &&
            cachedMeta.lastPayloadHash === payloadHash &&
            Boolean(payload.trackingId) &&
            hasRealTitle &&
            Boolean(pkgImage) &&
            Boolean(bestOrderDate)
          ) {
            unchangedCount += 1;
            continue;
          }

          const pushRes = await pushOrderWithRetry(
            `${baseUrl}/api/vine-hub/manual-item`,
            {
              'Content-Type': 'application/json',
              'x-api-key': extApiKey,
            },
            payloadHash,
            pkg.orderNumber,
          );

          if (pushRes.ok) {
            pushedCount += 1;
            if (outgoingPackages.length === 1) {
              metaCache[orderNumber].lastPayloadHash = payloadHash;
            }
          } else {
            const shortErr = pushRes.error || `Order ${pkg.orderNumber}: HTTP ${pushRes.status}`;
            console.warn(shortErr);
            errors.push(shortErr);
          }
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
        unchanged: unchangedCount,
        skipped: skippedOrders.slice(0, 15),
        arrivingToday: arrivingTodayCount,
        errors: errors.slice(0, 10),
      },
    });

    if (arrivingTodayCount > 0) {
      setBadge(String(arrivingTodayCount), '#e53935');
    } else {
      setBadge('', '#2e7d32');
    }

    console.info(
      `[ShopVault Sync] finished: orders=${ordersCount} pushed=${pushedCount} unchanged=${unchangedCount} skipped=${skippedOrders.length} errors=${errors.length}`,
    );

    return {
      ok: true,
      at: startedAt,
      count: ordersCount,
      pushed: pushedCount,
      unchanged: unchangedCount,
      skipped: skippedOrders,
      arrivingToday: arrivingTodayCount,
      errors,
    };
  } catch (err) {
    const msg = err?.message || String(err);
    console.error('[ShopVault Sync] syncAll failed:', err);
    errors.push(msg);
    setBadge('!', '#d93a3a');
    await chrome.storage.local.set({
      lastSync: {
        at: startedAt,
        count: ordersCount,
        pushed: pushedCount,
        unchanged: unchangedCount,
        skipped: skippedOrders.slice(0, 15),
        arrivingToday: arrivingTodayCount,
        errors: errors.slice(0, 10),
      },
    });
    return { ok: false, reason: msg, errors };
  } finally {
    syncInFlight = false;
    await setSyncState({ running: false, phase: '', current: ordersCount, total: ordersCount, finishedAt: new Date().toISOString() });
  }
}

// ---------------------------------------------------------------------
// Chrome MV3 Lifecycle Hooks
// ---------------------------------------------------------------------

if (typeof chrome !== 'undefined' && chrome.runtime) {
  chrome.runtime.onInstalled.addListener(async () => {
    await setSyncState({ running: false, phase: '', current: 0, total: 0 });
    const cfg = await loadConfig();
    await recreateAlarm(cfg.intervalMinutes);
  });

  chrome.runtime.onStartup.addListener(async () => {
    await setSyncState({ running: false, phase: '', current: 0, total: 0 });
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
      if (syncInFlight) {
        sendResponse({
          ok: true,
          alreadyRunning: true,
          reason: 'Sync is already running (may take 1–5 min). Please wait…',
        });
        return true;
      }
      try {
        syncAll()
          .then((res) => sendResponse(res))
          .catch((err) => {
            const msg = err?.message || String(err);
            console.error('[ShopVault Sync] SYNC_NOW handler error:', err);
            sendResponse({ ok: false, reason: msg, errors: [msg] });
          });
      } catch (err) {
        const msg = err?.message || String(err);
        console.error('[ShopVault Sync] SYNC_NOW synchronous error:', err);
        sendResponse({ ok: false, reason: msg, errors: [msg] });
      }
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
    parseOrderPlacedDate,
    isOnOrAfterCutoffDate,
    detectVineOrZeroTotalOrder,
    pushOrderWithRetry,
    sanitizeExpectedDate,
    extractEtaFromHtml,
    extractBestImageUrlFromImgTag,
    findFirstProductImageInHtml,
    extractTrackPackageLinks,
    extractOrdersInPackageInfo,
    sanitizeProductTitle,
    isValidRealTrackingId,
    isLikelyShortAmazonToken,
    extractNextPageUrl,
    buildProductSummary,
    parseOrderList,
    parseOrderDetails,
    extractTrackingId,
    clampInterval,
  };
}
