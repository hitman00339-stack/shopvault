// ShopVault Order Sync — Manifest V3 Background Service Worker (v1.8.1)
// Strict per-item HTML extraction, ASIN/URL verification, recommendation stripping,
// deterministic fingerprint deduplication, preview/confirm batch flow, and HTML-safe HTTP handling.
// NOTE: Uses balanced-tag & regex HTML parsing instead of DOMParser because
// Chrome MV3 service workers do not expose window/DOMParser.

const ALARM_NAME = 'shopvault-sync';

const DEFAULT_BACKEND_URL = 'https://shopvault-backend-ul0n.onrender.com';

const DEFAULT_CONFIG = {
  shopvaultBaseUrl: DEFAULT_BACKEND_URL,
  extApiKey: '',
  receiverLocation: '',
  sourceAccount: 'auto',
  intervalMinutes: 30,
  amazonDomain: 'www.amazon.in',
};

function normalizeBackendUrl(raw) {
  const cleaned = String(raw || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/\S+/i.test(cleaned)) return '';
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return '';
    return cleaned.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

const ORDER_ID_RE = /\b(\d{3}-\d{7}-\d{7})\b/;
const ORDER_ID_EXACT_RE = /^\d{3}-\d{7}-\d{7}$/;
const OUTGOING_ORDER_ID_RE = /^\d{3}-\d{7}-\d{7}(?:-P\d+)?$/;
const ASIN_RE = /^[A-Z0-9]{10}$/;
const PARSER_VERSION = '1.8.1';

function normalizeSourceAccount(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('rajat')) return { sourceAccount: 'rajat', sourceAccountDisplay: 'Rajat' };
  if (s.includes('vikas')) return { sourceAccount: 'vikas', sourceAccountDisplay: 'Vikas' };
  if (s.includes('satyendra')) return { sourceAccount: 'satyendra', sourceAccountDisplay: 'Satyendra' };
  return { sourceAccount: '', sourceAccountDisplay: '' };
}

function detectSourceAccountFromAmazonHeader(html, fallbackSetting = 'auto') {
  const source = String(html || '');
  const headerPatterns = [
    /id=["']nav-link-accountList-nav-line-1["'][^>]*>([\s\S]{0,120}?)<\/span>/i,
    /\bhello[,!\s]+([A-Za-z][A-Za-z\s]{1,32}?)(?=[<\n"'|,]|$)/i,
    /"customerName"\s*:\s*"([^"]{2,48})"/i,
    /"accountHolderName"\s*:\s*"([^"]{2,48})"/i,
  ];
  for (const re of headerPatterns) {
    const m = source.match(re);
    if (m && m[1]) {
      const hit = normalizeSourceAccount(stripTags(m[1]));
      if (hit.sourceAccount) return hit;
    }
  }
  return normalizeSourceAccount(fallbackSetting);
}

function parseOrderPlacedIsoDate(raw, now = new Date()) {
  const s = String(raw || '').trim();
  if (!s) return null;
  // Reject delivery/ETA strings so arriving/delivered dates never become orderPlacedAt
  if (/\b(?:arriving|delivered|out\s+for\s+delivery|expected)\b/i.test(s) && !/\border\s+placed|ordered\s+on\b/i.test(s)) {
    return null;
  }
  const utc = parseOrderPlacedDate(s, now);
  if (utc === null) return null;
  return new Date(utc).toISOString().slice(0, 10);
}
const PRIMARY_WINDOW_DAYS = 20; // Primary fetch filter: order date >= now - 20 days
const FETCH_TIMEOUT_MS = 75000;
const PUSH_TIMEOUT_MS = 75000;
const KEEPALIVE_INTERVAL_MS = 20000;
const RETRY_BACKOFF_MS = [5000, 15000];
const COLD_START_EXHAUSTED_MSG = 'Server is waking up — please retry in 30 seconds';
const MAX_HISTORY_PAGES = 10;
const MAX_ORDERS_PER_SYNC = 100;
const MAX_STORED_FINGERPRINTS = 600;
const MAX_PREVIEW_ITEMS = 120;

let syncInFlight = false;
let keepaliveRefCount = 0;
let keepaliveTimer = null;

function pingServiceWorkerKeepalive() {
  try {
    if (
      typeof chrome !== 'undefined' &&
      chrome.runtime &&
      typeof chrome.runtime.getPlatformInfo === 'function'
    ) {
      chrome.runtime.getPlatformInfo(() => {
        void chrome.runtime.lastError;
      });
    }
  } catch {
    // Ignore keepalive errors in non-extension contexts
  }
}

function startServiceWorkerKeepalive() {
  keepaliveRefCount += 1;
  if (keepaliveTimer !== null) return;
  keepaliveTimer = setInterval(pingServiceWorkerKeepalive, KEEPALIVE_INTERVAL_MS);
}

function stopServiceWorkerKeepalive() {
  keepaliveRefCount = Math.max(0, keepaliveRefCount - 1);
  if (keepaliveRefCount === 0 && keepaliveTimer !== null) {
    clearInterval(keepaliveTimer);
    keepaliveTimer = null;
  }
}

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
      .replace(/<!--[\s\S]*?-->/g, ' ')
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
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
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
  startServiceWorkerKeepalive();
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      const timeoutErr = new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
      timeoutErr.code = 'TIMEOUT';
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    stopServiceWorkerKeepalive();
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
// Balanced HTML Block Extractor & Recommendation Section Stripper
// ---------------------------------------------------------------------

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

function extractBalancedElementAt(html, startIdx, tagName) {
  const lowerTag = String(tagName || '').toLowerCase();
  if (!lowerTag || VOID_TAGS.has(lowerTag)) {
    const end = html.indexOf('>', startIdx);
    return end >= 0 ? { start: startIdx, end: end + 1, html: html.slice(startIdx, end + 1) } : null;
  }
  const tagRe = new RegExp(`<(\/?)${lowerTag}\\b[^>]*>`, 'gi');
  tagRe.lastIndex = startIdx;
  let depth = 0;
  let match;
  while ((match = tagRe.exec(html)) !== null) {
    const token = match[0];
    const isClose = match[1] === '/';
    const isSelfClose = token.endsWith('/>');
    if (isClose) {
      depth -= 1;
      if (depth <= 0) {
        const end = match.index + token.length;
        return { start: startIdx, end, html: html.slice(startIdx, end) };
      }
    } else if (!isSelfClose) {
      depth += 1;
    } else if (depth === 0) {
      const end = match.index + token.length;
      return { start: startIdx, end, html: html.slice(startIdx, end) };
    }
  }
  return null;
}

function extractBalancedBlocks(html, openTagRe) {
  const source = String(html || '');
  const blocks = [];
  const flags = openTagRe.flags.includes('g') ? openTagRe.flags : `${openTagRe.flags}g`;
  const re = new RegExp(openTagRe.source, flags);
  let cursor = 0;
  let match;
  while ((match = re.exec(source)) !== null) {
    if (match.index < cursor) continue;
    const tagMatch = match[0].match(/^<([a-z0-9]+)/i);
    if (!tagMatch) continue;
    const block = extractBalancedElementAt(source, match.index, tagMatch[1]);
    if (!block) continue;
    blocks.push(block);
    cursor = block.end;
    re.lastIndex = cursor;
  }
  return blocks;
}

const RECOMMENDATION_OPEN_RE =
  /<(div|section|aside|ul|li)\b[^>]*(?:id|class|data-component|data-feature-name|data-testid|aria-label)=["'][^"']*(?:buy[\s_-]*it[\s_-]*again|buyitagain|yo-buy-again|recommended|recommendation|rhf-frame|rhf-container|p13n-sc-|sims-consolidated|also[\s_-]*bought|frequently[\s_-]*bought|recently[\s_-]*viewed|browsing[\s_-]*history|inspired[\s_-]*by|similar[\s_-]*items|related[\s_-]*items|sponsored|ad-feedback|carousel-container)[^"']*["'][^>]*>/i;

const RECOMMENDATION_HEADING_RE =
  /<(h[1-6]|div|span)\b[^>]*>\s*(?:buy\s+it\s+again|recommended\s+(?:for\s+you|based\s+on)|customers\s+(?:who\s+bought|also\s+(?:bought|viewed))|inspired\s+by\s+your\s+browsing|related\s+to\s+items\s+you['’]?ve\s+viewed|frequently\s+bought\s+together|your\s+recently\s+viewed|pick\s+up\s+where\s+you\s+left\s+off|keep\s+shopping\s+for)\b[\s\S]{0,160}?<\/\1>/gi;

function stripRecommendationSections(html) {
  let source = stripStyleAndScript(html);
  if (!source) return '';

  // Remove balanced recommendation/Buy-Again containers without bleeding into sibling order cards.
  for (let pass = 0; pass < 3; pass += 1) {
    const blocks = extractBalancedBlocks(source, RECOMMENDATION_OPEN_RE);
    if (blocks.length === 0) break;
    let out = '';
    let pos = 0;
    for (const blk of blocks) {
      // Never strip a container that actually wraps an Amazon order card
      if (/(?:order-card|js-order-card|data-component=["']orderCard["'])/i.test(blk.html)) {
        continue;
      }
      out += source.slice(pos, blk.start) + ' ';
      pos = blk.end;
    }
    out += source.slice(pos);
    if (out === source) break;
    source = out;
  }

  // On single order-details HTML pages, trim trailing "Buy it again" / recommendation section headings
  // strictly when NO subsequent order card appears after the heading.
  const headingMatches = Array.from(source.matchAll(RECOMMENDATION_HEADING_RE));
  for (const hm of headingMatches) {
    if (hm.index === undefined) continue;
    const after = source.slice(hm.index);
    if (/(?:order-card|js-order-card|data-component=["']orderCard["']|order-details\?)/i.test(after)) {
      continue;
    }
    source = source.slice(0, hm.index);
    break;
  }

  return source;
}

// ---------------------------------------------------------------------
// Status Classification, Order Date, ETA & Order Total Parsing
// ---------------------------------------------------------------------

function parseDeliveryStatusInfo(etaRaw) {
  const rawClean = String(etaRaw || '').replace(/\s+/g, ' ').trim();
  const text = rawClean.toLowerCase();
  const isFutureDelivered =
    /\b(?:will\s+be|to\s+be|expected\s+to\s+be)\s+delivered\b/i.test(text) ||
    /\bnot\s+delivered\b/i.test(text);
  if (text.includes('delivered') && !isFutureDelivered) {
    return {
      code: 'DELIVERED',
      label: 'Delivered',
      isDelivered: true,
    };
  }
  if (text.includes('out for delivery')) {
    return { code: 'OUT_FOR_DELIVERY', label: 'Out for delivery', isDelivered: false };
  }
  if (text.includes('arriving today') || (text.includes('arriving') && /(?:today|by\s+\d)/i.test(text))) {
    return { code: 'ARRIVING_TODAY', label: 'Arriving', isDelivered: false };
  }
  if (text.includes('arriving tomorrow')) {
    return { code: 'ARRIVING_TOMORROW', label: 'Arriving', isDelivered: false };
  }
  if (text.includes('arriving') || text.includes('expected')) {
    return { code: 'ARRIVING_SOON', label: 'Arriving', isDelivered: false };
  }
  if (text.includes('in transit')) {
    return { code: 'SHIPPED', label: 'In transit', isDelivered: false };
  }
  if (text.includes('shipped') || text.includes('dispatched')) {
    return { code: 'SHIPPED', label: 'Shipped', isDelivered: false };
  }
  if (text.includes('preparing') || text.includes('packing')) {
    return { code: 'PREPARING', label: 'Preparing', isDelivered: false };
  }
  if (text.includes('ordered')) {
    return { code: 'ORDERED', label: 'Ordered', isDelivered: false };
  }
  return { code: 'UNKNOWN', label: '', isDelivered: false };
}

function classifyDeliveryStatus(etaRaw) {
  return parseDeliveryStatusInfo(etaRaw).code;
}

const MONTH_INDEX = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const WEEKDAY_INDEX = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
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

  const isDeliveredPhrase =
    /\bdelivered\b/i.test(text) && !/\b(?:not|will\s+be|to\s+be)\s+delivered\b/i.test(text);
  const explicitYearMatch =
    text.match(/\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?),?\s+(20\d{2})\b/) ||
    text.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2}),?\s+(20\d{2})\b/);
  if (explicitYearMatch) {
    const isDayFirst = /^\d/.test(explicitYearMatch[1]);
    const yDay = parseInt(isDayFirst ? explicitYearMatch[1] : explicitYearMatch[2], 10);
    const yMonth = MONTH_INDEX[isDayFirst ? explicitYearMatch[2] : explicitYearMatch[1]];
    const yYear = parseInt(explicitYearMatch[3], 10);
    if (yMonth !== undefined && yDay >= 1 && yDay <= 31) {
      return formatIsoDate(new Date(yYear, yMonth, yDay));
    }
  }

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

  let inferredYear = now.getFullYear();
  if (isDeliveredPhrase) {
    // Delivered is a past event: in Jan 2027, "Delivered 18 December" -> Dec 2026
    if (month > now.getMonth() || (month === now.getMonth() && day > now.getDate() + 1)) {
      inferredYear -= 1;
    }
    return formatIsoDate(new Date(inferredYear, month, day));
  }

  // Arriving / Expected is current-or-future unless slightly in the past
  let candidate = new Date(inferredYear, month, day);
  if (now.getMonth() === 11 && month === 0) {
    candidate = new Date(inferredYear + 1, month, day);
  } else if (now.getMonth() === 0 && month === 11 && day > 1) {
    // In Jan, "Arriving 28 December" refers to recent Dec of previous year
    candidate = new Date(inferredYear - 1, month, day);
  } else {
    const thirtyDaysAgo = new Date(base.getTime() - 30 * 24 * 60 * 60 * 1000);
    if (candidate < thirtyDaysAgo) {
      candidate = new Date(inferredYear + 1, month, day);
    }
  }
  return formatIsoDate(candidate);
}

function parseMoneyValue(raw) {
  const cleaned = String(raw || '').replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function extractShipToInfo(html) {
  const source = stripRecommendationSections(html);
  if (!source) return { shipToName: '', shipToAddress: '' };

  let shipToName = '';
  let shipToAddress = '';

  const nameSelectors = [
    /<li\b[^>]*class=["'][^"']*\bdisplayAddressFullName\b[^"']*["'][^>]*>([\s\S]{1,180}?)<\/li>/i,
    /<span\b[^>]*class=["'][^"']*\bdisplayAddressFullName\b[^"']*["'][^>]*>([\s\S]{1,180}?)<\/span>/i,
    /<div\b[^>]*data-testid=["']ship-to-name["'][^>]*>([\s\S]{1,180}?)<\/div>/i,
  ];
  for (const re of nameSelectors) {
    const m = source.match(re);
    if (m) {
      const cleaned = stripTags(m[1]).replace(/\s+/g, ' ').trim();
      if (cleaned && cleaned.length >= 2 && cleaned.length <= 80) {
        shipToName = cleaned;
        break;
      }
    }
  }

  if (!shipToName) {
    const text = stripTags(source);
    const labelMatch = text.match(
      /\b(?:ship\s+to|shipping\s+address|deliver\s+to|delivered\s+to|dispatch\s+to)\s*[:\-]?\s*([A-Za-z][A-Za-z.\s]{1,60}?)(?=\s+(?:order\s+#|order\s+details|view\s+invoice|track\s+package|arriving|total|₹|rs\.?|\d{3}-\d{7}-\d{7}|\d{5,6}|india\b)|[,|\n]|$)/i,
    );
    if (labelMatch) {
      const candidate = labelMatch[1].replace(/\s+/g, ' ').trim();
      if (
        candidate.length >= 2 &&
        !/^(?:home|work|office|india|address|recipient|amazon)$/i.test(candidate)
      ) {
        shipToName = candidate.slice(0, 80);
      }
    }
  }

  const addrDivMatch = source.match(
    /<(?:div|ul)\b[^>]*class=["'][^"']*\b(?:displayAddressDiv|displayAddressUL|recipient-address|shipping-address)\b[^"']*["'][^>]*>([\s\S]{1,800}?)<\/(?:div|ul)>/i,
  );
  if (addrDivMatch) {
    const addrText = stripTags(addrDivMatch[1]).replace(/\s+/g, ' ').trim();
    if (addrText) {
      shipToAddress = addrText.slice(0, 240);
    }
  } else {
    const addrParts = [];
    for (const m of source.matchAll(
      /<li\b[^>]*class=["'][^"']*\bdisplayAddress(?:AddressLine\d|CityStateOrRegionPostalCode|CountryName)\b[^"']*["'][^>]*>([\s\S]{1,200}?)<\/li>/gi,
    )) {
      const part = stripTags(m[1]).replace(/\s+/g, ' ').trim();
      if (part) addrParts.push(part);
    }
    if (addrParts.length > 0) {
      shipToAddress = addrParts.join(', ').slice(0, 240);
    }
  }

  return { shipToName, shipToAddress };
}

function isNirmalShipTo(shipToName, shipToAddress) {
  const check = (raw) => {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!clean || !/\bnirmal\b/i.test(clean)) return false;
    const scrubbed = clean
      .replace(/\bnirmal\s+(?:nagar|colony|chowk|road|marg|street|lane|market|bazaar|bazar|pur|puram|vihar|enclave|sector|ward|city|town|district|building|apartment|apartments|tower|residency|heights|plaza|complex|hospital|clinic|school|college|temple|mandir|chauraha|circle|square|point|park|garden|farms?|hotel|dhaba|store|shop|traders|enterprise|enterprises)\b/gi, ' ')
      .replace(/\b(?:near|opp\.?|opposite|behind|beside|next\s+to|at\s+post|landmark|via)\s+(?:[a-z]+\s+){0,2}nirmal\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!scrubbed) return false;
    return /\britik\s+nirmal\b/i.test(scrubbed) || /\bnirmal\b/i.test(scrubbed);
  };
  return check(shipToName) || check(shipToAddress);
}

function extractOrderTotalAmount(html) {
  const text = stripTags(stripRecommendationSections(html));
  if (!text) return { amount: null, isZero: false, currency: '' };

  const labeledRe =
    /\b(?:order\s+total|grand\s+total|total\s+paid|total)\s*[:\-]?\s*(₹|rs\.?|inr|\$)?\s*([\d,]+(?:\.\d{1,2})?)\b/i;
  const hit = text.match(labeledRe);
  if (hit) {
    const val = parseMoneyValue(hit[2]);
    if (val !== null) {
      return {
        amount: val,
        isZero: val === 0,
        currency: (hit[1] || '').trim(),
      };
    }
  }
  const zeroHit = text.match(/(₹|rs\.?|inr|\$)\s*0(?:\.00)?\b/i);
  if (zeroHit) {
    return { amount: 0, isZero: true, currency: zeroHit[1].trim() };
  }
  return { amount: null, isZero: false, currency: '' };
}

function detectVineOrZeroTotalOrder(html) {
  const text = stripTags(stripRecommendationSections(html));
  if (!text) return false;
  if (/\bamazon\s+vine\b|\bvine\s+(?:voice|order|item|review)\b/i.test(text)) {
    return true;
  }
  const totalInfo = extractOrderTotalAmount(html);
  if (totalInfo.isZero) return true;
  if (/(?:₹|rs\.?|inr)\s*0\.00\b/i.test(text)) {
    return true;
  }
  return false;
}

function extractOrderDate(html, now = new Date()) {
  const source = stripRecommendationSections(html).replace(/\\\//g, '/');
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

  const placedSliceMatch = source.match(
    /(?:order\s+placed|ordered\s+on|"orderDate"|"placedDate")[\s\S]{0,700}/i,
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

  let m = s.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (m) {
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10) - 1;
    const day = parseInt(m[3], 10);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return Date.UTC(year, month, day);
    }
  }

  m = s.match(/\b(\d{1,2})\s+([A-Za-z]+),?\s+(20\d{2})\b/);
  if (m) {
    const month = MONTH_INDEX[m[2].toLowerCase()];
    const day = parseInt(m[1], 10);
    const year = parseInt(m[3], 10);
    if (month !== undefined && day >= 1 && day <= 31) {
      return Date.UTC(year, month, day);
    }
  }

  m = s.match(/\b([A-Za-z]+)\s+(\d{1,2}),?\s+(20\d{2})\b/);
  if (m) {
    const month = MONTH_INDEX[m[1].toLowerCase()];
    const day = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    if (month !== undefined && day >= 1 && day <= 31) {
      return Date.UTC(year, month, day);
    }
  }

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

  const weekdayMatch = lower.match(
    /\b(monday|mon|tuesday|tues?|wednesday|wed|thursday|thurs?|friday|fri|saturday|sat|sunday|sun)\b/,
  );
  if (weekdayMatch && WEEKDAY_INDEX[weekdayMatch[1]] !== undefined) {
    const diff = (WEEKDAY_INDEX[weekdayMatch[1]] - now.getUTCDay() + 7) % 7;
    return baseUtc + diff * 86400000;
  }

  return null;
}

function formatDeliveryStatusLabel(status) {
  const map = {
    DELIVERED: 'Delivered',
    OUT_FOR_DELIVERY: 'Out for delivery',
    ARRIVING_TODAY: 'Arriving today',
    ARRIVING_TOMORROW: 'Arriving tomorrow',
    ARRIVING_SOON: 'Arriving soon',
    SHIPPED: 'Shipped',
    PREPARING: 'Preparing for dispatch',
    ORDERED: 'Ordered',
  };
  return map[String(status || '').toUpperCase()] || '';
}

function getPrimaryWindowCutoffUtc(now = new Date()) {
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return todayUtc - PRIMARY_WINDOW_DAYS * 86400000;
}

function isWithinPrimaryWindow(raw, now = new Date()) {
  const utc = parseOrderPlacedDate(raw, now);
  if (utc === null) return null;
  return utc >= getPrimaryWindowCutoffUtc(now);
}

function isOnOrAfterCutoffDate(raw, now = new Date()) {
  return isWithinPrimaryWindow(raw, now);
}

function matchesExpectedOrder(orderNumber, asin, expectedLookup) {
  if (!expectedLookup) return false;
  const cleanOrder = String(orderNumber || '').trim().toUpperCase();
  if (!cleanOrder) return false;
  const entry =
    expectedLookup instanceof Map
      ? expectedLookup.get(cleanOrder)
      : expectedLookup[cleanOrder];
  if (!entry) return false;
  if (String(entry.status || '').toUpperCase() !== 'EXPECTED') return false;
  const cleanAsin = String(asin || '').trim().toUpperCase();
  const storedAsin = String(entry.asin || '').trim().toUpperCase();
  if (cleanAsin && storedAsin && cleanAsin !== storedAsin) return false;
  return true;
}

async function fetchExpectedOrdersLookup(baseUrl, extApiKey) {
  const map = new Map();
  let oldestDateUtc = null;
  try {
    const res = await fetchWithTimeout(
      `${baseUrl}/api/vine-hub/extension/expected`,
      {
        method: 'GET',
        headers: { 'x-api-key': extApiKey },
      },
      FETCH_TIMEOUT_MS,
    );
    if (!res.ok) {
      console.warn(`[ShopVault Sync] expected lookup HTTP ${res.status}; proceeding with 20-day primary window.`);
      return { map, oldestDateUtc };
    }
    const text = await res.text();
    if (/<\s*(?:!doctype|html|head|body)\b/i.test(text)) {
      console.warn('[ShopVault Sync] expected lookup returned HTML; proceeding with 20-day primary window.');
      return { map, oldestDateUtc };
    }
    const data = JSON.parse(text || '{}');
    const items = Array.isArray(data?.items) ? data.items : [];
    for (const item of items) {
      const ord = String(item?.orderNumber || '').trim().toUpperCase();
      if (!ord || String(item?.status || '').toUpperCase() !== 'EXPECTED') continue;
      map.set(ord, {
        orderNumber: ord,
        asin: String(item?.asin || '').trim().toUpperCase(),
        status: 'EXPECTED',
        trackingId: String(item?.trackingId || '').trim().toUpperCase(),
        expectedDelivery: String(item?.expectedDelivery || '').trim(),
        shipToName: String(item?.shipToName || '').trim(),
        orderDate: String(item?.orderDate || '').trim(),
      });
      const dt = parseOrderPlacedDate(item?.orderDate);
      if (dt !== null && (oldestDateUtc === null || dt < oldestDateUtc)) {
        oldestDateUtc = dt;
      }
    }
  } catch (err) {
    console.warn(`[ShopVault Sync] expected lookup failed (${err?.message || String(err)}); proceeding with 20-day primary window.`);
  }
  return { map, oldestDateUtc };
}

// ---------------------------------------------------------------------
// HTML-Safe Push Response Parsing & Retry
// ---------------------------------------------------------------------

function parsePushResponse(status, rawBody, orderNumber) {
  const text = String(rawBody || '').trim();
  const looksHtml = /<\s*(?:!doctype|html|head|body)\b/i.test(text);
  let json = null;
  if (!looksHtml && text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (status === 409) {
    return {
      ok: true,
      outcome: 'duplicate',
      status,
      reason: json?.error || 'Already received/added',
      data: json,
    };
  }

  if (status >= 200 && status < 300) {
    if (looksHtml) {
      return {
        ok: false,
        outcome: 'failed',
        status,
        error: `Order ${orderNumber}: Received HTML instead of JSON from server.`,
      };
    }
    if (json && json.skipped) {
      return {
        ok: true,
        outcome: 'skipped',
        status,
        reason: json.reason || 'Skipped by server validation',
        data: json,
      };
    }
    if (json && (json.duplicate || json.unchanged || json.alreadyBundled)) {
      return {
        ok: true,
        outcome: 'duplicate',
        status,
        reason: json.alreadyBundled
          ? 'Already bundled in another order'
          : 'Already added',
        data: json,
      };
    }
    if (json && json.updated) {
      return {
        ok: true,
        outcome: 'updated',
        status,
        reason: 'Updated existing entry',
        data: json,
      };
    }
    return {
      ok: true,
      outcome: 'added',
      status,
      data: json,
    };
  }

  if (status === 400 && json?.code === 'SKIPPED_AMBIGUOUS') {
    return {
      ok: true,
      outcome: 'skipped',
      status,
      reason: json.error || 'Ambiguous item skipped by server',
      data: json,
    };
  }

  const serverErr = json?.error || json?.message || '';
  const error = looksHtml
    ? `Order ${orderNumber}: HTTP ${status} (Server waking up / Bad Gateway). Retry shortly.`
    : `Order ${orderNumber}: HTTP ${status}${serverErr ? ` — ${String(serverErr).slice(0, 140)}` : ''}`;

  return {
    ok: false,
    outcome: 'failed',
    status,
    error,
    retryable: status === 502 || status === 503 || status === 504 || status === 429,
  };
}

async function pushOrderWithRetry(url, headers, body, orderNumber, optionsOrMaxRetries = {}) {
  const isLegacyNum = typeof optionsOrMaxRetries === 'number';
  const opts = isLegacyNum ? {} : optionsOrMaxRetries || {};
  const maxAttempts = isLegacyNum
    ? Math.max(1, optionsOrMaxRetries)
    : Math.max(1, Number(opts.maxAttempts) || 3);
  const backoffMs = Array.isArray(opts.backoffMs) && opts.backoffMs.length > 0
    ? opts.backoffMs
    : RETRY_BACKOFF_MS;
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : PUSH_TIMEOUT_MS;
  const onRetry = typeof opts.onRetry === 'function' ? opts.onRetry : null;

  let lastResult = {
    ok: false,
    outcome: 'failed',
    status: 0,
    error: COLD_START_EXHAUSTED_MSG,
    coldStart: true,
  };
  let sawColdStartFailure = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (attempt > 1) {
      const waitMs = backoffMs[Math.min(attempt - 2, backoffMs.length - 1)] ?? 15000;
      if (onRetry) {
        try {
          await onRetry(attempt, maxAttempts, waitMs);
        } catch {
          // Never fail retry loop over UI state update
        }
      }
      await sleep(waitMs);
    }
    try {
      const pushRes = await fetchWithTimeout(
        url,
        { method: 'POST', headers, body },
        timeoutMs,
      );
      let rawText = '';
      try {
        rawText = await pushRes.text();
      } catch {
        rawText = '';
      }
      const parsed = parsePushResponse(pushRes.status, rawText, orderNumber);
      if (parsed.ok) return parsed;
      lastResult = parsed;
      const isWakeStatus =
        pushRes.status === 502 ||
        pushRes.status === 503 ||
        pushRes.status === 504;
      if (isWakeStatus) sawColdStartFailure = true;
      if (!parsed.retryable || attempt === maxAttempts) {
        if (attempt === maxAttempts && sawColdStartFailure) {
          return { ...parsed, error: COLD_START_EXHAUSTED_MSG, coldStart: true };
        }
        return parsed;
      }
      console.warn(`[ShopVault Sync] retry ${attempt + 1}/${maxAttempts}: ${parsed.error}`);
    } catch (err) {
      sawColdStartFailure = true;
      lastResult = {
        ok: false,
        outcome: 'failed',
        status: 0,
        error: `Order ${orderNumber}: ${err?.message || String(err)}`,
        coldStart: true,
      };
      if (attempt === maxAttempts) {
        return { ...lastResult, error: COLD_START_EXHAUSTED_MSG };
      }
      console.warn(`[ShopVault Sync] retry ${attempt + 1}/${maxAttempts}: ${lastResult.error}`);
    }
  }
  return sawColdStartFailure ? { ...lastResult, error: COLD_START_EXHAUSTED_MSG } : lastResult;
}

// ---------------------------------------------------------------------
// Robust Amazon Product Image & ASIN Helpers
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
  const source = stripRecommendationSections(html);
  const imgTags = source.matchAll(/<img\b[^>]*>/gi);
  let fallbackValid = '';

  for (const m of imgTags) {
    const url = extractBestImageUrlFromImgTag(m[0], domain);
    if (!url) continue;
    if (/(?:media-amazon|ssl-images-amazon)\.com\/images\/I\//i.test(url)) {
      return url;
    }
    if (!fallbackValid && /(?:media-amazon|ssl-images-amazon)\.com\//i.test(url)) {
      fallbackValid = url;
    }
  }

  const unescaped = source.replace(/\\\//g, '/').replace(/\\u002F/gi, '/');
  const directMatches = unescaped.matchAll(
    /https?:\/\/(?:m\.media-amazon|images-[a-z]+\.ssl-images-amazon)\.com\/images\/I\/[A-Za-z0-9+._%\-]+/gi,
  );
  for (const dm of directMatches) {
    if (!isBadAmazonImageUrl(dm[0])) return dm[0];
  }

  return fallbackValid;
}

function extractAsinFromUrl(rawUrl) {
  const s = String(rawUrl || '');
  const m = s.match(/(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|[?&]asin=)([A-Z0-9]{10})(?:[/?&#"'\s]|$)/i);
  return m ? m[1].toUpperCase() : '';
}

function extractDistinctAsinsInRow(rowHtml) {
  const set = new Set();
  const s = String(rowHtml || '');
  for (const m of s.matchAll(/\bdata-asin\s*=\s*["']([A-Z0-9]{10})["']/gi)) {
    set.add(m[1].toUpperCase());
  }
  for (const m of s.matchAll(/(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|[?&]asin=)([A-Z0-9]{10})(?:[/?&#"'\s]|$)/gi)) {
    set.add(m[1].toUpperCase());
  }
  return Array.from(set);
}

// ---------------------------------------------------------------------
// Fingerprint & Validation (Strict Anti-Dupe & Anti-Mixing)
// ---------------------------------------------------------------------

function buildItemFingerprint({ orderNumber, asin, quantity, trackingId }) {
  const cleanOrder = String(orderNumber || '').trim().toUpperCase();
  const cleanAsin = String(asin || '').trim().toUpperCase();
  const cleanQty = Math.max(1, Math.floor(Number(quantity) || 1));
  const cleanTrack = String(trackingId || '').trim().toUpperCase();
  return `${cleanOrder}|${cleanAsin}|q${cleanQty}|${cleanTrack}`;
}

function buildCanonicalPayloadHash(payload) {
  const keys = Object.keys(payload || {}).sort();
  const normalized = {};
  for (const k of keys) {
    if (k === 'syncedAt') continue;
    normalized[k] = payload[k];
  }
  return JSON.stringify(normalized);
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
    /^(?:buy\s+it\s+again|recommended(?:\s+for\s+you)?|view\s+your\s+item|track\s+package|get\s+help|write\s+a\s+product\s+review|order\s+details|view\s+invoice|return\s+or\s+replace|leave\s+seller\s+feedback|ask\s+product\s+question|amazon|amazon\.in|shopvault|shipped|delivered|ordered|sponsored|amazon\s+order\s+parcel|frequently\s+bought\s+together|customers\s+also\s+bought)$/i.test(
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

function validatePreparedItem(item) {
  const orderNumber = String(item?.orderNumber || '').trim();
  if (!OUTGOING_ORDER_ID_RE.test(orderNumber)) {
    return { valid: false, code: 'SKIPPED_AMBIGUOUS', reason: 'SKIPPED_AMBIGUOUS: Invalid or missing order number' };
  }
  if (item?.ambiguous) {
    return {
      valid: false,
      code: 'SKIPPED_AMBIGUOUS',
      reason: `SKIPPED_AMBIGUOUS: ${item.ambiguityReason || 'Ambiguous row mapping'}`,
    };
  }
  const title = sanitizeProductTitle(item?.productTitle || '');
  if (!title) {
    return {
      valid: false,
      code: 'SKIPPED_AMBIGUOUS',
      reason: 'SKIPPED_AMBIGUOUS: Product title missing or generic label',
    };
  }
  const asin = String(item?.asin || '').trim().toUpperCase();
  if (asin && !ASIN_RE.test(asin)) {
    return {
      valid: false,
      code: 'SKIPPED_AMBIGUOUS',
      reason: `SKIPPED_AMBIGUOUS: Invalid ASIN format (${asin})`,
    };
  }
  if (item?.itemUrl) {
    const urlAsin = extractAsinFromUrl(item.itemUrl);
    if (asin && urlAsin && asin !== urlAsin) {
      return {
        valid: false,
        code: 'SKIPPED_AMBIGUOUS',
        reason: `SKIPPED_AMBIGUOUS: ASIN/URL mismatch (${asin} vs ${urlAsin})`,
      };
    }
  }
  if (item?.trackingId && isLikelyShortAmazonToken(item.trackingId)) {
    return {
      valid: false,
      code: 'SKIPPED_INVALID_TRACKING',
      reason: `SKIPPED_INVALID_TRACKING: Invalid short tracking token (${item.trackingId})`,
    };
  }
  return { valid: true };
}

function dedupeItemsByFingerprint(items, existingFingerprints = {}) {
  const seenBatch = new Set();
  const ready = [];
  const duplicates = [];

  for (const item of items) {
    const fp = item.fingerprint || buildItemFingerprint(item);
    const prev = existingFingerprints[fp];
    if (seenBatch.has(fp)) {
      duplicates.push({ ...item, fingerprint: fp, status: 'DUPLICATE', reason: 'Duplicate in current scan' });
      continue;
    }
    seenBatch.add(fp);
    if (prev && prev.hash === item.payloadHash) {
      duplicates.push({ ...item, fingerprint: fp, status: 'DUPLICATE', reason: 'Already added' });
      continue;
    }
    ready.push({ ...item, fingerprint: fp, status: 'READY' });
  }

  return { ready, duplicates };
}

// ---------------------------------------------------------------------
// Strict Per-Item Row Extraction (zero cross-card bleed)
// ---------------------------------------------------------------------

function splitOrderCardChunks(html) {
  const source = stripRecommendationSections(html);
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

  // Balanced fallback around orderID only if card markers are absent
  const seen = new Set();
  const chunks = [];
  const allMatches = source.matchAll(
    /order-details\?[^"']*orderID=(\d{3}-\d{7}-\d{7})/gi,
  );
  for (const m of allMatches) {
    const id = m[1];
    if (seen.has(id) || m.index === undefined) continue;
    seen.add(id);
    // Stop slicing at the previous/next orderID occurrence so cards never overlap!
    const prevIdx = source.lastIndexOf('order-details?', Math.max(0, m.index - 1));
    const start = prevIdx >= 0 ? Math.max(0, prevIdx - 1200) : Math.max(0, m.index - 1200);
    const nextMatch = source.slice(m.index + m[0].length).search(/order-details\?[^"']*orderID=\d{3}-\d{7}-\d{7}/i);
    const end = nextMatch >= 0
      ? Math.min(source.length, m.index + m[0].length + nextMatch)
      : Math.min(source.length, m.index + 6000);
    chunks.push(source.slice(start, end));
    if (chunks.length >= 50) break;
  }
  return chunks;
}

function extractItemRowBlocks(orderHtml) {
  const clean = stripRecommendationSections(orderHtml);
  const rowSelectors = [
    /<div\b[^>]*\bdata-component=["'](?:purchasedItems|orderItem|itemRow)["'][^>]*>/i,
    /<div\b[^>]*\bclass=["'][^"']*\b(?:yohtmlc-item|order-item|js-item-row)\b[^"']*["'][^>]*>/i,
    /<li\b[^>]*\bdata-testid=["']order-item["'][^>]*>/i,
    /<div\b[^>]*\bclass=["'][^"']*\ba-fixed-left-grid-inner\b[^"']*["'][^>]*>/i,
  ];

  for (const re of rowSelectors) {
    const blocks = extractBalancedBlocks(clean, re).filter((blk) => {
      // Must actually look like a product row, not a header/button container
      return (
        /(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|data-component=["']itemTitle["']|yohtmlc-product-title|item-title|product-title|<img\b)/i.test(
          blk.html,
        ) &&
        !/(?:^\s*(?:order\s+placed|track\s+package|write\s+a\s+product\s+review))/i.test(
          stripTags(blk.html).slice(0, 48),
        )
      );
    });
    if (blocks.length > 0) {
      return blocks.map((b) => b.html);
    }
  }

  return [];
}

function extractSingleRowItem(rowHtml, domain, expectedOrderId = '') {
  const cleanRow = stripRecommendationSections(rowHtml);
  if (!cleanRow) return null;

  // Reject if row explicitly belongs to a different Amazon order ID
  const rowOrderIds = Array.from(
    new Set(Array.from(stripTags(cleanRow).matchAll(/\b(\d{3}-\d{7}-\d{7})\b/g)).map((m) => m[1])),
  );
  if (expectedOrderId && rowOrderIds.length > 0 && !rowOrderIds.includes(expectedOrderId)) {
    return null;
  }
  if (expectedOrderId && rowOrderIds.length > 1) {
    return {
      asin: '',
      itemUrl: '',
      title: '',
      quantity: 1,
      imageUrl: '',
      itemAmount: null,
      orderId: '',
      ambiguous: true,
      ambiguityReason: 'Multiple order IDs inside one item row',
    };
  }

  const distinctAsins = extractDistinctAsinsInRow(cleanRow);
  const linkMatch = cleanRow.match(
    /<a\b[^>]*href=["']([^"']*(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|[?&]asin=)([A-Z0-9]{10})[^"']*)["'][^>]*>([\s\S]{0,1200}?)<\/a>/i,
  );
  const itemUrl = linkMatch ? normalizeUrl(linkMatch[1], domain) : '';
  const urlAsin = linkMatch ? linkMatch[2].toUpperCase() : '';
  const rowOrderId = rowOrderIds.length === 1 ? rowOrderIds[0] : '';

  if (distinctAsins.length > 1) {
    return {
      asin: distinctAsins[0],
      itemUrl,
      title: '',
      quantity: 1,
      imageUrl: '',
      itemAmount: null,
      orderId: rowOrderId,
      ambiguous: true,
      ambiguityReason: `Conflicting ASINs in item row (${distinctAsins.join(', ')})`,
    };
  }

  const dataAsinMatch = cleanRow.match(/\bdata-asin=["'](B0[A-Z0-9]{8})["']/i);
  const asin =
    urlAsin ||
    distinctAsins[0] ||
    (dataAsinMatch ? dataAsinMatch[1].toUpperCase() : '');

  // Title strictly from inside this row
  const titlePatterns = [
    /<([a-z0-9]+)[^>]*\bdata-component=["']itemTitle["'][^>]*>([\s\S]{1,2000}?)<\/\1>/i,
    /<([a-z0-9]+)[^>]*\bclass=["'][^"']*\byohtmlc-product-title\b[^"']*["'][^>]*>([\s\S]{1,2000}?)<\/\1>/i,
    /<([a-z0-9]+)[^>]*\bdata-testid=["']item-title["'][^>]*>([\s\S]{1,1500}?)<\/\1>/i,
    /<([a-z0-9]+)[^>]*\bclass=["'][^"']*(?:\bproduct-title\b|\bitem-title\b|\bpt-item-title\b|\byo-enhanced-title\b)[^"']*["'][^>]*>([\s\S]{1,1500}?)<\/\1>/i,
  ];
  let title = '';
  for (const re of titlePatterns) {
    const m = cleanRow.match(re);
    if (m) {
      const candidate = sanitizeProductTitle(m[2]);
      if (candidate) {
        title = candidate;
        break;
      }
    }
  }
  if (!title && linkMatch) {
    title = sanitizeProductTitle(linkMatch[3]);
  }
  if (!title) {
    for (const m of cleanRow.matchAll(/<img\b[^>]*>/gi)) {
      const alt = sanitizeProductTitle(getTagAttr(m[0], 'alt'));
      if (alt && alt.length >= 6) {
        title = alt;
        break;
      }
    }
  }
  if (!title) return null;

  // Image strictly from inside this row — NEVER borrows from sibling rows or parent card!
  const imageUrl = findFirstProductImageInHtml(cleanRow, domain);

  // Quantity strictly from inside this row
  const qtyMatch =
    cleanRow.match(/item-view-qty[^>]*>\s*(\d+)\s*</i) ||
    stripTags(cleanRow).match(/\b(?:qty|quantity)\s*[:\-]?\s*(\d+)\b/i);
  const quantity = qtyMatch ? Math.max(1, parseInt(qtyMatch[1], 10) || 1) : 1;

  // Item-level price strictly from inside this row (never order-level Grand Total)
  let itemAmount = null;
  const priceMatch = cleanRow.match(
    /(?:class=["'][^"']*(?:price|a-color-price|yohtmlc-item-price)[^"']*["'][^>]*>)([\s\S]{0,80}?)<\/[a-z0-9]+>/i,
  );
  if (priceMatch) {
    const priceText = stripTags(priceMatch[1]);
    const pm = priceText.match(/(?:₹|rs\.?|inr|\$)\s*([\d,]+(?:\.\d{1,2})?)/i);
    if (pm) itemAmount = parseMoneyValue(pm[1]);
  }

  return {
    asin,
    itemUrl,
    title,
    quantity,
    imageUrl,
    itemAmount,
    orderId: rowOrderId,
    ambiguous: false,
    ambiguityReason: '',
  };
}

function extractItemsFromHtml(chunk, domain, expectedOrderId = '') {
  const cleanChunk = stripRecommendationSections(chunk);
  const items = [];
  const seenKeys = new Set();

  // Priority 1: strict isolated row blocks (zero cross-row mixing!)
  const rows = extractItemRowBlocks(cleanChunk);
  if (rows.length > 0) {
    for (const row of rows) {
      const parsed = extractSingleRowItem(row, domain, expectedOrderId);
      if (!parsed) continue;
      const key = parsed.ambiguous
        ? `amb:${items.length}`
        : `${parsed.asin || ''}:${parsed.title.toLowerCase().slice(0, 50)}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      items.push(parsed);
    }
    if (items.length > 0) return items;
  }

  // Priority 2: single-item fallback ONLY when the chunk contains at most 1 distinct ASIN (no guessing!)
  const chunkAsins = extractDistinctAsinsInRow(cleanChunk);
  if (chunkAsins.length <= 1) {
    const single = extractSingleRowItem(cleanChunk, domain, expectedOrderId);
    if (single) {
      return [single];
    }
  } else {
    // Multiple distinct ASINs with no isolated item-row wrappers -> flag as ambiguous instead of mixing!
    return [
      {
        asin: '',
        itemUrl: '',
        title: '',
        quantity: 1,
        imageUrl: '',
        itemAmount: null,
        orderId: '',
        ambiguous: true,
        ambiguityReason: `Multiple items (${chunkAsins.length} ASINs) without isolated row containers`,
      },
    ];
  }

  // Priority 3: JSON-embedded itemTitle / productTitle (strictly when single unambiguous match)
  const jsonTitles = [];
  const jsonTitleRe = /"(?:itemTitle|productTitle)"\s*:\s*"([^"\\]{6,260})"/gi;
  for (const m of String(cleanChunk || '').matchAll(jsonTitleRe)) {
    const text = sanitizeProductTitle(m[1]);
    if (!text) continue;
    const k = text.toLowerCase().slice(0, 60);
    if (seenKeys.has(k)) continue;
    seenKeys.add(k);
    jsonTitles.push(text);
  }
  if (jsonTitles.length === 1) {
    return [
      {
        asin: chunkAsins[0] || '',
        itemUrl: '',
        title: jsonTitles[0],
        quantity: 1,
        imageUrl: findFirstProductImageInHtml(cleanChunk, domain),
        itemAmount: null,
        orderId: '',
        ambiguous: false,
        ambiguityReason: '',
      },
    ];
  }

  return items;
}

// ---------------------------------------------------------------------
// Multi-Item Concatenation (never mixes ambiguous items)
// ---------------------------------------------------------------------

function buildProductSummary(items) {
  const arr = Array.isArray(items) ? items : [];
  const ambiguous = arr.find((it) => it?.ambiguous);
  if (ambiguous) {
    return {
      productTitle: '',
      available: 1,
      productImageUrl: '',
      asin: '',
      itemUrl: '',
      itemAmount: null,
      ambiguous: true,
      ambiguityReason: ambiguous.ambiguityReason || 'Ambiguous item mapping',
    };
  }

  const cleanItems = arr
    .map((it) => ({
      title: sanitizeProductTitle(it?.title || ''),
      quantity:
        Number.isFinite(Number(it?.quantity)) && Number(it.quantity) >= 1
          ? Math.floor(Number(it.quantity))
          : 1,
      imageUrl: String(it?.imageUrl || '').trim(),
      asin: String(it?.asin || '').trim().toUpperCase(),
      itemUrl: String(it?.itemUrl || '').trim(),
      itemAmount: typeof it?.itemAmount === 'number' && Number.isFinite(it.itemAmount) ? it.itemAmount : null,
    }))
    .filter((it) => it.title.length > 0);

  if (cleanItems.length === 0) {
    return {
      productTitle: '',
      available: 1,
      productImageUrl: '',
      asin: '',
      itemUrl: '',
      itemAmount: null,
      ambiguous: false,
      ambiguityReason: '',
    };
  }

  const totalQty = cleanItems.reduce((sum, it) => sum + it.quantity, 0);
  const firstImage =
    cleanItems.find((it) => !isBadAmazonImageUrl(it.imageUrl))?.imageUrl || '';
  const single = cleanItems.length === 1;

  const rawTitle = single
    ? cleanItems[0].title
    : cleanItems.map((it) => `${it.title} (x${it.quantity})`).join(', ');

  return {
    productTitle: rawTitle.slice(0, 300),
    available: Math.max(1, totalQty),
    productImageUrl: firstImage,
    asin: single ? cleanItems[0].asin : '',
    itemUrl: single ? cleanItems[0].itemUrl : '',
    itemAmount: single ? cleanItems[0].itemAmount : null,
    ambiguous: false,
    ambiguityReason: '',
  };
}

// ---------------------------------------------------------------------
// Track Links, ETA, Pagination, Order List & Order Details Parsers
// ---------------------------------------------------------------------

function urlMatchesExpectedOrder(url, expectedOrderId) {
  if (!expectedOrderId) return true;
  const m = String(url || '').match(/[?&](?:orderId|orderID)=(\d{3}-\d{7}-\d{7})\b/i);
  if (m && m[1] !== expectedOrderId) {
    return false;
  }
  return true;
}

function extractTrackPackageLinks(html, domain, expectedOrderId = '') {
  const source = stripRecommendationSections(html)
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
  const safeHtml = stripRecommendationSections(html);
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
      const totalInfo = extractOrderTotalAmount(chunk);
      const shipTo = extractShipToInfo(chunk);
      const isVine = detectVineOrZeroTotalOrder(chunk) || totalInfo.isZero;
      const items = extractItemsFromHtml(chunk, domain, orderId);
      const trackUrls = extractTrackPackageLinks(chunk, domain, orderId);
      orders.push({
        orderId,
        orderUrl,
        etaRaw,
        orderDate,
        orderTotalAmount: totalInfo.amount,
        shipToName: shipTo.shipToName,
        shipToAddress: shipTo.shipToAddress,
        isVine,
        items,
        trackUrls,
      });
    } catch (err) {
      console.warn('parseOrderList card error:', err);
    }
  }
  return orders;
}

function normalizeTrackingId(raw, orderNumber = '', asin = '') {
  const trimmed = String(raw || '').trim().toUpperCase();
  if (!trimmed) return '';
  if (/^\d{3}-\d{7}-\d{7}$/.test(trimmed)) return '';
  if (/^20\d{2}-\d{2}-\d{2}$/.test(trimmed)) return '';
  const compact = trimmed.replace(/[\s-]+/g, '');
  if (!compact) return '';
  if (orderNumber) {
    const ordDigits = String(orderNumber).replace(/\D/g, '');
    if (ordDigits.length >= 10 && compact.replace(/\D/g, '') === ordDigits) return '';
  }
  if (asin && compact === String(asin).trim().toUpperCase()) return '';
  if (/^B0[A-Z0-9]{8}$/.test(compact)) return '';
  if (/^(?:RS|INR|MRP)\d+(?:\.\d+)?$/.test(compact)) return '';
  if (/^20\d{6}$/.test(compact)) return '';
  if (/^\d{10,18}$/.test(compact)) return compact;
  if (/^TBA\d{8,17}$/.test(compact)) return compact;
  if (/^AMZ(?=[A-Z0-9]*\d)[A-Z0-9]{7,17}$/.test(compact)) return compact;
  if (/^1Z[A-Z0-9]{16}$/.test(compact)) return compact;
  if (/^(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{10,20}$/.test(compact)) {
    return compact;
  }
  return '';
}

function isValidRealTrackingId(raw, orderNumber = '', asin = '') {
  return Boolean(normalizeTrackingId(raw, orderNumber, asin));
}

function isLikelyShortAmazonToken(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return false;
  if (isValidRealTrackingId(s)) return false;
  return /^[A-Z0-9]{6,10}$/.test(s) && /[A-Z]/.test(s);
}

function trackingIdFormatRank(clean) {
  if (/^3[67]\d{10}$/.test(clean)) return 0;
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
  const plain = stripTags(source);
  const multiPkgMatch = plain.match(/(\d+)\s+orders?\s+in\s+this\s+package/i);
  if (multiPkgMatch && parseInt(multiPkgMatch[1], 10) > 1 && allOrderIds.includes(expectedOrderId)) {
    return source;
  }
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
  const rawSource = stripRecommendationSections(html);
  const source = scopeHtmlForOrder(rawSource, expectedOrderId);
  if (!source) return '';
  const text = stripTags(source);
  const candidates = [];

  const pushCandidate = (raw, priority) => {
    const rawClean = String(raw || '')
      .replace(/^(?:tracking\s*(?:id|number|#)?|awb|waybill)\s*[:#\-\s]*/i, '')
      .trim()
      .toUpperCase();
    const clean = normalizeTrackingId(rawClean, expectedOrderId);
    if (!clean) return;
    candidates.push({
      id: clean,
      priority,
      formatRank: trackingIdFormatRank(clean),
    });
  };

  for (const m of text.matchAll(
    /Tracking\s*(?:ID|#|Number)\s*[:#]?\s*([A-Z0-9\-]{6,30})\b/gi,
  )) {
    pushCandidate(m[1], 1, true);
  }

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

  for (const m of text.matchAll(
    /\b(TBA\d{8,}|AMZ(?=[A-Z0-9]*\d)[A-Z0-9]{6,21}|1Z[A-Z0-9]{16})\b/gi,
  )) {
    pushCandidate(m[1], 3, false);
  }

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
  const source = stripRecommendationSections(html);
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

  // Strictly extract items scoped inside isolated rows (passing '' orderId ONLY when explicit multi-package)
  const items = extractItemsFromHtml(
    source,
    domain,
    explicitMultiPackage ? '' : expectedOrderId,
  );

  // Only allow bundle pairing when EVERY item row explicitly carries its own valid orderId —
  // NEVER zip unrelated arrays by raw index b!
  const allRowsHaveOrderIds =
    explicitMultiPackage &&
    items.length > 1 &&
    items.every((it) => !it.ambiguous && ORDER_ID_EXACT_RE.test(it.orderId || ''));

  return {
    explicitMultiPackage: allRowsHaveOrderIds,
    packageAmbiguous: explicitMultiPackage && !allRowsHaveOrderIds,
    declaredCount: explicitMultiPackage ? rawDeclaredCount : 1,
    orderIds: explicitMultiPackage ? orderIds : matchesExpected && expectedOrderId ? [expectedOrderId] : [],
    items,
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
    const detailTotal = extractOrderTotalAmount(html);
    const detailShipTo = extractShipToInfo(html);
    const orderTotalAmount =
      fallbackOrder.orderTotalAmount !== null && fallbackOrder.orderTotalAmount !== undefined
        ? fallbackOrder.orderTotalAmount
        : detailTotal.amount;
    const shipToName = fallbackOrder.shipToName || detailShipTo.shipToName || '';
    const shipToAddress = fallbackOrder.shipToAddress || detailShipTo.shipToAddress || '';

    const cleanDetail = stripRecommendationSections(html);
    const scopedDetail = scopeHtmlForOrder(cleanDetail, fallbackOrder.orderId) || cleanDetail;
    const detailItems = extractItemsFromHtml(scopedDetail, domain, fallbackOrder.orderId);
    const trackUrls = Array.from(
      new Set([
        ...(fallbackOrder.trackUrls || []),
        ...extractTrackPackageLinks(scopedDetail, domain, fallbackOrder.orderId),
      ]),
    )
      .filter((u) => urlMatchesExpectedOrder(u, fallbackOrder.orderId))
      .slice(0, 5);

    const hasUsableDetail =
      detailItems.length > 0 && !detailItems.some((it) => it.ambiguous);
    const items = hasUsableDetail
      ? detailItems
      : (fallbackOrder.items && fallbackOrder.items.length > 0 ? fallbackOrder.items : detailItems);

    return {
      ...fallbackOrder,
      trackingId,
      carrier,
      etaRaw,
      orderDate,
      orderTotalAmount,
      shipToName,
      shipToAddress,
      isVine: Boolean(fallbackOrder.isVine) || detectVineOrZeroTotalOrder(scopedDetail) || detailTotal.isZero,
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
  const rawUrl = raw.shopvaultBaseUrl || raw.backendUrl || '';
  const validUrl = normalizeBackendUrl(rawUrl);
  const resolvedUrl = validUrl || DEFAULT_BACKEND_URL;
  const normalized = {
    ...DEFAULT_CONFIG,
    ...raw,
    shopvaultBaseUrl: resolvedUrl,
    extApiKey: String(raw.extApiKey || raw.apiKey || '').trim(),
    receiverLocation: String(raw.receiverLocation || '').trim(),
    sourceAccount: String(raw.sourceAccount || 'auto').trim().toLowerCase() || 'auto',
    intervalMinutes: clampInterval(raw.intervalMinutes),
    amazonDomain:
      raw.amazonDomain === 'www.amazon.com' ? 'www.amazon.com' : 'www.amazon.in',
  };
  // Persist default/normalized https:// backend URL when storage was empty or invalid
  if (!validUrl || raw.shopvaultBaseUrl !== resolvedUrl) {
    try {
      await chrome.storage.local.set({ config: normalized });
    } catch {
      // Ignore storage write errors in restricted contexts
    }
  }
  return normalized;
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

function trimFingerprints(map) {
  const entries = Object.entries(map || {});
  if (entries.length <= MAX_STORED_FINGERPRINTS) return map || {};
  entries.sort((a, b) => String(b[1]?.at || '').localeCompare(String(a[1]?.at || '')));
  const next = {};
  for (const [k, v] of entries.slice(0, MAX_STORED_FINGERPRINTS)) {
    next[k] = v;
  }
  return next;
}

// ---------------------------------------------------------------------
// Build & Push Batch Pipeline (Preview-Safe + Idempotent)
// ---------------------------------------------------------------------

function buildPreparedBatchItem({
  pkg,
  orderNumber,
  bestOrderDate,
  expectedIsoDate,
  isVine,
  orderTotalAmount,
  shipToName,
  shipToAddress,
  receiverLocation,
  syncedAt,
  deliveryStatus = '',
  updateOnly = false,
  sourceAccount = '',
  sourceAccountDisplay = '',
}) {
  const summary = pkg.summary;
  const cleanTitle = sanitizeProductTitle(summary.productTitle);
  const asin = summary.asin || '';
  const trackingId = normalizeTrackingId(pkg.trackingId, orderNumber, asin);
  const pkgImage = summary.productImageUrl || pkg.imageFallback || '';
  const itemUrl = summary.itemUrl || '';
  const quantity = Math.max(1, Math.floor(Number(summary.available) || 1));
  const statusInfo = parseDeliveryStatusInfo(pkg.etaRaw || expectedIsoDate);
  const resolvedDeliveryStatus =
    String(deliveryStatus || '').trim() ||
    statusInfo.label ||
    statusInfo.code;
  const resolvedIsDelivered = statusInfo.isDelivered || /^delivered$/i.test(resolvedDeliveryStatus);
  const expectedDelivery =
    sanitizeExpectedDate(pkg.etaRaw || expectedIsoDate) ||
    formatDeliveryStatusLabel(statusInfo.code);
  const cleanShipToName = String(pkg.shipToName || shipToName || '').trim().slice(0, 120);
  const cleanShipToAddress = String(pkg.shipToAddress || shipToAddress || '').trim().slice(0, 240);

  // Only attach order-level total when unambiguously single-item; never apply order total across multi-item orders!
  let resolvedAmount;
  if (isVine) {
    resolvedAmount = 0;
  } else if (typeof summary.itemAmount === 'number') {
    resolvedAmount = summary.itemAmount;
  } else if (
    quantity === 1 &&
    !pkg.isSplitShipment &&
    !pkg.sharedBoxOrder &&
    typeof orderTotalAmount === 'number' &&
    Number.isFinite(orderTotalAmount)
  ) {
    resolvedAmount = orderTotalAmount;
  }

  const normAcct = normalizeSourceAccount(sourceAccount || sourceAccountDisplay);
  const orderPlacedAtIso = parseOrderPlacedIsoDate(bestOrderDate);

  const candidate = {
    orderNumber: pkg.orderNumber,
    parentOrderNumber: orderNumber,
    productTitle: cleanTitle,
    productImageUrl: pkgImage || null,
    asin,
    itemUrl,
    trackingId,
    available: quantity,
    quantity,
    orderDate: bestOrderDate,
    orderPlacedAt: orderPlacedAtIso,
    expectedDate: expectedDelivery,
    expectedDelivery,
    deliveryStatus: resolvedDeliveryStatus,
    isDelivered: resolvedIsDelivered,
    updateOnly: Boolean(updateOnly),
    shipToName: cleanShipToName,
    shipToAddress: cleanShipToAddress,
    sourceAccount: normAcct.sourceAccount,
    sourceAccountDisplay: normAcct.sourceAccountDisplay,
    isNirmalAddress: isNirmalShipTo(cleanShipToName, cleanShipToAddress),
    isVine: Boolean(isVine),
    totalAmount: resolvedAmount,
    itemAmount: typeof resolvedAmount === 'number' ? resolvedAmount : null,
    receiverLocation: receiverLocation || '',
    syncedAt,
    sharedBoxOrder: Boolean(pkg.sharedBoxOrder),
    ordersInPackage: pkg.ordersInPackage || 1,
    ambiguous: Boolean(summary.ambiguous || pkg.packageAmbiguous),
    ambiguityReason:
      summary.ambiguityReason ||
      (pkg.packageAmbiguous ? 'Ambiguous multi-order package mapping' : ''),
  };

  const validation = validatePreparedItem(candidate);
  if (!validation.valid) {
    return {
      ...candidate,
      status: validation.code || 'SKIPPED_AMBIGUOUS',
      reason: validation.reason,
    };
  }

  const fingerprint = buildItemFingerprint({
    orderNumber: candidate.orderNumber,
    asin: candidate.asin,
    quantity: candidate.available,
    trackingId: candidate.trackingId,
  });

  const payload = {
    orderNumber: candidate.orderNumber,
    productTitle: candidate.productTitle,
    available: candidate.available,
    quantity: candidate.quantity,
    idempotencyKey: fingerprint,
    syncedAt,
    ...(candidate.asin ? { asin: candidate.asin } : {}),
    ...(candidate.orderPlacedAt ? { orderPlacedAt: candidate.orderPlacedAt } : {}),
    ...(candidate.sourceAccount ? { sourceAccount: candidate.sourceAccount, sourceAccountDisplay: candidate.sourceAccountDisplay } : {}),
    ...(typeof candidate.itemAmount === 'number' ? { itemAmount: candidate.itemAmount } : {}),
    ...(candidate.deliveryStatus ? { deliveryStatus: candidate.deliveryStatus } : {}),
    isDelivered: Boolean(candidate.isDelivered),
    ...(candidate.updateOnly ? { updateOnly: true, suppressNirmalAlert: true } : {}),
    ...(candidate.isVine
      ? { isVine: true, totalAmount: 0 }
      : typeof candidate.totalAmount === 'number'
        ? { totalAmount: candidate.totalAmount }
        : {}),
    ...(candidate.receiverLocation ? { receiverLocation: candidate.receiverLocation } : {}),
    shipToName: candidate.shipToName || '',
    shipToAddress: candidate.shipToAddress || '',
    ...(candidate.expectedDelivery ? { expectedDelivery: candidate.expectedDelivery } : {}),
    ...(candidate.sharedBoxOrder ? { sharedBoxOrder: true, ordersInPackage: candidate.ordersInPackage } : {}),
  };
  payload.trackingId = candidate.trackingId || null;
  if (candidate.productImageUrl) payload.productImageUrl = candidate.productImageUrl;
  if (candidate.orderDate) payload.orderDate = candidate.orderDate;
  if (candidate.expectedDate) payload.expectedDate = candidate.expectedDate;

  if (
    pkg.explicitMultiPackage &&
    Array.isArray(pkg.bundleItems) &&
    pkg.bundleItems.length > 1 &&
    pkg.packageOrderNumbers.includes(orderNumber)
  ) {
    payload.ordersInPackage = pkg.ordersInPackage;
    payload.packageOrderNumbers = pkg.packageOrderNumbers;
    payload.bundleItems = pkg.bundleItems;
  }

  return {
    ...candidate,
    fingerprint,
    payload,
    payloadHash: buildCanonicalPayloadHash(payload),
    status: 'READY',
  };
}

async function scanOrdersToBatch() {
  const startedAt = new Date().toISOString();
  const config = await loadConfig();
  const baseUrl = String(config.shopvaultBaseUrl || '').trim().replace(/\/+$/, '');
  const extApiKey = String(config.extApiKey || '').trim();
  const receiverLocation = String(config.receiverLocation || '').trim();
  const domain = config.amazonDomain || 'www.amazon.in';

  if (!baseUrl) {
    throw new Error('ShopVault Backend URL is empty. Set it in Options.');
  }
  if (!extApiKey) {
    throw new Error('EXT_API_KEY is empty. Set it in Options.');
  }

  const expectedLookup = await fetchExpectedOrdersLookup(baseUrl, extApiKey);
  const stopDateUtc =
    expectedLookup.oldestDateUtc !== null
      ? Math.min(getPrimaryWindowCutoffUtc(), expectedLookup.oldestDateUtc - 2 * 86400000)
      : getPrimaryWindowCutoffUtc();

  const allOrders = [];
  const seenOrderIds = new Set();
  let detectedAccount = normalizeSourceAccount(config.sourceAccount || 'auto');
  let nextPageUrl = `https://${domain}/gp/your-account/order-history?timeFilter=last30&startIndex=0`;
  let currentStartIndex = 0;

  for (let page = 0; page < MAX_HISTORY_PAGES && nextPageUrl; page += 1) {
    if (page > 0) await sleep(randomDelayMs(1000, 2000));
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
      throw new Error(`Not signed in to ${domain} in this Chrome profile.`);
    }
    if (!listRes.ok) {
      if (page === 0) {
        throw new Error(`Amazon order-history returned HTTP ${listRes.status}`);
      }
      break;
    }

    if (page === 0 || !detectedAccount.sourceAccount) {
      const autoHit = detectSourceAccountFromAmazonHeader(listHtml, config.sourceAccount || 'auto');
      if (autoHit.sourceAccount) detectedAccount = autoHit;
    }

    const pageOrders = parseOrderList(listHtml, domain);
    let newOnPage = 0;
    let hitStopDate = false;
    for (const ord of pageOrders) {
      if (seenOrderIds.has(ord.orderId)) continue;
      seenOrderIds.add(ord.orderId);
      const inWindow = isWithinPrimaryWindow(ord.orderDate);
      if (!ord.isVine && inWindow === false) {
        if (matchesExpectedOrder(ord.orderId, '', expectedLookup.map)) {
          allOrders.push({ ...ord, isOldExpectedCandidate: true });
          newOnPage += 1;
        } else {
          const ordUtc = parseOrderPlacedDate(ord.orderDate);
          if (ordUtc !== null && ordUtc < stopDateUtc) {
            hitStopDate = true;
          }
        }
        if (allOrders.length >= MAX_ORDERS_PER_SYNC) break;
        continue;
      }
      allOrders.push(ord);
      newOnPage += 1;
      if (allOrders.length >= MAX_ORDERS_PER_SYNC) break;
    }

    if (hitStopDate || (page > 0 && newOnPage === 0) || pageOrders.length === 0 || allOrders.length >= MAX_ORDERS_PER_SYNC) break;

    const candidateNext = extractNextPageUrl(listHtml, domain, currentStartIndex);
    if (!candidateNext || candidateNext === nextPageUrl) break;
    const idxMatch = candidateNext.match(/startIndex=(\d+)/i);
    currentStartIndex = idxMatch ? parseInt(idxMatch[1], 10) : currentStartIndex + 10;
    nextPageUrl = candidateNext;
  }

  const statusStore = await chrome.storage.local.get([
    'lastStatusMap',
    'orderMetaCache',
    'pushedFingerprints',
  ]);
  const prevStatusMap = statusStore?.lastStatusMap || {};
  const nextStatusMap = { ...prevStatusMap };
  const metaCache = { ...(statusStore?.orderMetaCache || {}) };
  const pushedFingerprints = { ...(statusStore?.pushedFingerprints || {}) };

  const detectedItems = [];
  const skipped = [];
  const failed = [];
  let arrivingTodayCount = 0;

  for (let i = 0; i < allOrders.length; i += 1) {
    const card = allOrders[i];
    const orderNumber = String(card.orderId || '').trim();
    if (!ORDER_ID_EXACT_RE.test(orderNumber)) {
      skipped.push({
        orderNumber: orderNumber || 'UNKNOWN',
        status: 'SKIPPED_AMBIGUOUS',
        reason: 'Invalid Amazon order number',
      });
      continue;
    }

    try {
      await setSyncState({
        running: true,
        phase: `Checking ${orderNumber}`,
        current: i + 1,
        total: allOrders.length,
        startedAt,
      });

      const cachedMeta = metaCache[orderNumber] || {};
      const cacheFromCurrentParser = cachedMeta.parserVersion === PARSER_VERSION;
      const cachedTrackingValid =
        Boolean(cachedMeta.trackingId) &&
        !isLikelyShortAmazonToken(cachedMeta.trackingId);
      const cardHasImage = (card.items || []).some((it) => !isBadAmazonImageUrl(it.imageUrl));
      const cardHasTitle = (card.items || []).some(
        (it) => !it.ambiguous && Boolean(sanitizeProductTitle(it.title)),
      );
      const cardStatus = classifyDeliveryStatus(card.etaRaw);
      const alreadyComplete =
        !card.isOldExpectedCandidate &&
        cacheFromCurrentParser &&
        cardStatus === 'DELIVERED' &&
        cachedTrackingValid &&
        Boolean(cachedMeta.imageUrl || cardHasImage) &&
        Boolean(cachedMeta.orderDate || card.orderDate) &&
        Boolean(cachedMeta.hasRealTitle || cardHasTitle);

      let enriched = {
        ...card,
        trackingId: cachedTrackingValid ? cachedMeta.trackingId : '',
        carrier: cachedMeta.carrier || '',
        orderDate: card.orderDate || cachedMeta.orderDate || '',
        trackUrls: card.trackUrls || [],
      };

      if (!alreadyComplete) {
        if (i > 0) await sleep(randomDelayMs(1000, 2000));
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

      let isOldExpectedUpdate = Boolean(card.isOldExpectedCandidate);
      if (!enriched.isVine && isWithinPrimaryWindow(enriched.orderDate) === false) {
        if (matchesExpectedOrder(orderNumber, '', expectedLookup.map)) {
          isOldExpectedUpdate = true;
        } else {
          skipped.push({
            orderNumber,
            productTitle: (card.items?.[0]?.title || '').slice(0, 100),
            status: 'SKIPPED_OLDER_THAN_20_DAYS',
            reason: `SKIPPED_OLDER_THAN_20_DAYS: Order date ${enriched.orderDate} (> ${PRIMARY_WINDOW_DAYS} days & not EXPECTED in Vine Hub)`,
          });
          continue;
        }
      }

      const shipments = [];
      const hasWeakOrDirtyEta =
        etaRank(enriched.etaRaw) < 2 ||
        /(?:packageIndex|locale|[{}\\"])/i.test(String(enriched.etaRaw || ''));
      const needTrackFetch =
        (enriched.trackUrls || []).length > 0 &&
        (!enriched.trackingId ||
          isLikelyShortAmazonToken(enriched.trackingId) ||
          !(enriched.items || []).some((it) => !it.ambiguous && Boolean(sanitizeProductTitle(it.title))) ||
          !(enriched.items || []).some((it) => !isBadAmazonImageUrl(it.imageUrl)) ||
          !enriched.orderDate ||
          hasWeakOrDirtyEta ||
          (enriched.trackUrls || []).length > 1);

      if (needTrackFetch && !alreadyComplete) {
        const seenTrackIds = new Set();
        for (const tUrl of enriched.trackUrls.slice(0, 5)) {
          if (!urlMatchesExpectedOrder(tUrl, orderNumber)) continue;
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
            const tOrderDate = extractOrderDate(trackHtml);
            const tShipTo = extractShipToInfo(trackHtml);

            if (tShipTo.shipToName && !enriched.shipToName) enriched.shipToName = tShipTo.shipToName;
            if (tShipTo.shipToAddress && !enriched.shipToAddress) enriched.shipToAddress = tShipTo.shipToAddress;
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

            if ((enriched.items || []).length === 0 && tItems.length > 0 && !tItems.some((it) => it.ambiguous)) {
              enriched.items = tItems;
            }

            const bundleItems = [];
            if (pkgInfo.explicitMultiPackage) {
              for (const bi of pkgInfo.items) {
                const bTitle = sanitizeProductTitle(bi.title);
                if (!bTitle || !ORDER_ID_EXACT_RE.test(bi.orderId || '')) continue;
                const bDate = enriched.orderDate || formatIsoDate(new Date());
                bundleItems.push({
                  orderNumber: bi.orderId,
                  productTitle: bTitle.slice(0, 300),
                  productImageUrl: bi.imageUrl || null,
                  available: bi.quantity || 1,
                  asin: bi.asin || '',
                  itemUrl: bi.itemUrl || '',
                  itemAmount: bi.itemAmount ?? null,
                  orderDate: bDate,
                });
              }
            }

            if (tTracking && !seenTrackIds.has(tTracking)) {
              seenTrackIds.add(tTracking);
              shipments.push({
                trackingId: tTracking,
                etaRaw: etaRank(tEta) >= etaRank(enriched.etaRaw) ? tEta : enriched.etaRaw,
                items: tItems.length > 0 && !tItems.some((it) => it.ambiguous) ? tItems : enriched.items,
                explicitMultiPackage: pkgInfo.explicitMultiPackage && bundleItems.length > 1,
                packageAmbiguous: Boolean(pkgInfo.packageAmbiguous),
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

      const resolvedOrderDate =
        String(enriched.orderDate || cachedMeta.orderDate || '').trim() ||
        formatIsoDate(new Date());
      if (!enriched.isVine && isWithinPrimaryWindow(resolvedOrderDate) === false) {
        if (matchesExpectedOrder(orderNumber, '', expectedLookup.map)) {
          isOldExpectedUpdate = true;
        } else {
          skipped.push({
            orderNumber,
            productTitle: (enriched.items?.[0]?.title || '').slice(0, 100),
            status: 'SKIPPED_OLDER_THAN_20_DAYS',
            reason: `SKIPPED_OLDER_THAN_20_DAYS: Order date ${resolvedOrderDate} (> ${PRIMARY_WINDOW_DAYS} days & not EXPECTED in Vine Hub)`,
          });
          continue;
        }
      }

      const deliveryStatus = classifyDeliveryStatus(enriched.etaRaw);
      const expectedIsoDate = parseExpectedDeliveryDate(enriched.etaRaw);
      const primarySummary = buildProductSummary(enriched.items);
      const hasRealTitle = Boolean(sanitizeProductTitle(primarySummary.productTitle));
      const bestImageUrl = primarySummary.productImageUrl || '';
      const bestOrderDate = resolvedOrderDate.slice(0, 64);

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
        hasRealTitle,
      };

      if (deliveryStatus === 'ARRIVING_TODAY') {
        arrivingTodayCount += 1;
      }

      const prevStatus = prevStatusMap[orderNumber];
      if (prevStatus !== 'ARRIVING_TODAY' && deliveryStatus === 'ARRIVING_TODAY' && hasRealTitle) {
        sendNotification('Arriving Today', primarySummary.productTitle);
      } else if (prevStatus !== 'DELIVERED' && deliveryStatus === 'DELIVERED' && hasRealTitle) {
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
              imageFallback: '',
              isSplitShipment: true,
              explicitMultiPackage: Boolean(sh.explicitMultiPackage),
              packageAmbiguous: Boolean(sh.packageAmbiguous),
              ordersInPackage: sh.ordersInPackage || 1,
              packageOrderNumbers: sh.packageOrderNumbers || [],
              bundleItems: sh.bundleItems || [],
            }))
          : [
              {
                orderNumber,
                trackingId: shipments[0]?.trackingId || nextTrackedId,
                etaRaw: shipments[0]?.etaRaw || enriched.etaRaw,
                summary: primarySummary,
                imageFallback: '',
                isSplitShipment: false,
                explicitMultiPackage: Boolean(shipments[0]?.explicitMultiPackage),
                packageAmbiguous: Boolean(shipments[0]?.packageAmbiguous),
                ordersInPackage: shipments[0]?.ordersInPackage || 1,
                packageOrderNumbers: shipments[0]?.packageOrderNumbers || [],
                bundleItems: shipments[0]?.bundleItems || [],
              },
            ];

      for (const pkg of outgoingPackages) {
        // Multi-order in one box: when every row carries its own orderId + valid title/ASIN,
        // emit SEPARATE payloads sharing the same trackingId instead of collapsing into one row!
        if (
          pkg.explicitMultiPackage &&
          Array.isArray(pkg.bundleItems) &&
          pkg.bundleItems.length > 1
        ) {
          for (const bi of pkg.bundleItems) {
            if (isOldExpectedUpdate) {
              if (!matchesExpectedOrder(bi.orderNumber, bi.asin || '', expectedLookup.map)) {
                skipped.push({
                  orderNumber: bi.orderNumber,
                  productTitle: bi.productTitle || 'Unknown item',
                  status: 'SKIPPED_OLDER_THAN_20_DAYS',
                  reason: `SKIPPED_OLDER_THAN_20_DAYS: Older than ${PRIMARY_WINDOW_DAYS} days & orderNumber+ASIN not EXPECTED in Vine Hub`,
                });
                continue;
              }
            }
            const subPrepared = buildPreparedBatchItem({
              pkg: {
                orderNumber: bi.orderNumber,
                trackingId: pkg.trackingId,
                etaRaw: pkg.etaRaw,
                summary: {
                  productTitle: bi.productTitle,
                  productImageUrl: bi.productImageUrl || '',
                  available: bi.available || 1,
                  asin: bi.asin || '',
                  itemUrl: bi.itemUrl || '',
                  itemAmount: bi.itemAmount ?? null,
                  ambiguous: false,
                  ambiguityReason: '',
                },
                imageFallback: '',
                isSplitShipment: false,
                sharedBoxOrder: true,
                explicitMultiPackage: true,
                ordersInPackage: pkg.ordersInPackage || pkg.bundleItems.length,
                packageOrderNumbers: pkg.packageOrderNumbers || [],
                bundleItems: [],
              },
              orderNumber,
              bestOrderDate: bi.orderDate || bestOrderDate,
              expectedIsoDate,
              isVine: enriched.isVine,
              orderTotalAmount: null,
              shipToName: enriched.shipToName,
              shipToAddress: enriched.shipToAddress,
              receiverLocation,
              syncedAt: startedAt,
              deliveryStatus: parseDeliveryStatusInfo(pkg.etaRaw || enriched.etaRaw).label,
              updateOnly: isOldExpectedUpdate,
              sourceAccount: detectedAccount.sourceAccount,
              sourceAccountDisplay: detectedAccount.sourceAccountDisplay,
            });
            if (subPrepared.status === 'READY') {
              detectedItems.push(subPrepared);
            } else {
              skipped.push({
                orderNumber: subPrepared.orderNumber,
                productTitle: subPrepared.productTitle || 'Unknown item',
                status: subPrepared.status,
                reason: subPrepared.reason || 'Skipped',
              });
            }
          }
          continue;
        }

        if (isOldExpectedUpdate) {
          const itemAsin = pkg.summary?.asin || '';
          if (!matchesExpectedOrder(pkg.orderNumber, itemAsin, expectedLookup.map)) {
            skipped.push({
              orderNumber: pkg.orderNumber,
              productTitle: pkg.summary?.productTitle || 'Unknown item',
              status: 'SKIPPED_OLDER_THAN_20_DAYS',
              reason: `SKIPPED_OLDER_THAN_20_DAYS: Older than ${PRIMARY_WINDOW_DAYS} days & orderNumber+ASIN not EXPECTED in Vine Hub`,
            });
            continue;
          }
        }

        const prepared = buildPreparedBatchItem({
          pkg,
          orderNumber,
          bestOrderDate,
          expectedIsoDate,
          isVine: enriched.isVine,
          orderTotalAmount: enriched.orderTotalAmount,
          shipToName: enriched.shipToName,
          shipToAddress: enriched.shipToAddress,
          receiverLocation,
          syncedAt: startedAt,
          deliveryStatus: parseDeliveryStatusInfo(pkg.etaRaw || enriched.etaRaw).label,
          updateOnly: isOldExpectedUpdate,
          sourceAccount: detectedAccount.sourceAccount,
          sourceAccountDisplay: detectedAccount.sourceAccountDisplay,
        });
        if (prepared.status === 'READY') {
          detectedItems.push(prepared);
        } else {
          skipped.push({
            orderNumber: prepared.orderNumber,
            productTitle: prepared.productTitle || 'Unknown item',
            status: prepared.status,
            reason: prepared.reason || 'Skipped',
          });
        }
      }
    } catch (orderErr) {
      failed.push({
        orderNumber,
        error: `Order ${orderNumber}: ${orderErr?.message || String(orderErr)}`,
      });
    }
  }

  const { ready, duplicates } = dedupeItemsByFingerprint(detectedItems, pushedFingerprints);

  await chrome.storage.local.set({
    lastStatusMap: nextStatusMap,
    orderMetaCache: metaCache,
  });

  if (arrivingTodayCount > 0) {
    setBadge(String(arrivingTodayCount), '#e53935');
  } else {
    setBadge('', '#2e7d32');
  }

  const batch = {
    at: startedAt,
    baseUrl,
    extApiKeyConfigured: true,
    receiverLocation,
    detectedCount: detectedItems.length + skipped.length,
    readyItems: ready.slice(0, MAX_PREVIEW_ITEMS),
    duplicateItems: duplicates.slice(0, MAX_PREVIEW_ITEMS),
    skippedItems: skipped.slice(0, MAX_PREVIEW_ITEMS),
    failedItems: failed.slice(0, 50),
    arrivingToday: arrivingTodayCount,
  };

  return { batch, extApiKey, pushedFingerprints };
}

async function pushBatchItems(readyItems, { baseUrl, extApiKey, pushedFingerprints, startedAt }) {
  const added = [];
  const updated = [];
  const duplicates = [];
  const skipped = [];
  const failed = [];
  const nextFingerprints = { ...(pushedFingerprints || {}) };

  for (let i = 0; i < readyItems.length; i += 1) {
    const item = readyItems[i];
    await setSyncState({
      running: true,
      phase: `Pushing ${i + 1}/${readyItems.length} (${item.orderNumber})`,
      current: i + 1,
      total: readyItems.length,
      startedAt,
    });

    const bodyStr = JSON.stringify(item.payload);
    const pushRes = await pushOrderWithRetry(
      `${baseUrl}/api/vine-hub/manual-item`,
      {
        'Content-Type': 'application/json',
        'x-api-key': extApiKey,
      },
      bodyStr,
      item.orderNumber,
      {
        maxAttempts: 3,
        backoffMs: RETRY_BACKOFF_MS,
        timeoutMs: PUSH_TIMEOUT_MS,
        onRetry: async (nextAttempt, maxAttempts) => {
          await setSyncState({
            running: true,
            retrying: true,
            phase: `Server waking up… retrying (${nextAttempt}/${maxAttempts})`,
            current: i + 1,
            total: readyItems.length,
            startedAt,
          });
        },
      },
    );

    if (pushRes.ok) {
      if (pushRes.outcome === 'added') {
        added.push(item);
        nextFingerprints[item.fingerprint] = { hash: item.payloadHash, at: new Date().toISOString() };
      } else if (pushRes.outcome === 'updated') {
        updated.push(item);
        nextFingerprints[item.fingerprint] = { hash: item.payloadHash, at: new Date().toISOString() };
      } else if (pushRes.outcome === 'duplicate') {
        duplicates.push({ ...item, reason: pushRes.reason || 'Already added' });
        nextFingerprints[item.fingerprint] = { hash: item.payloadHash, at: new Date().toISOString() };
      } else if (pushRes.outcome === 'skipped') {
        skipped.push({
          orderNumber: item.orderNumber,
          productTitle: item.productTitle,
          status: 'SKIPPED_AMBIGUOUS',
          reason: pushRes.reason || 'Skipped by server',
        });
      }
    } else {
      failed.push({
        ...item,
        status: 'FAILED',
        error: pushRes.error || `Order ${item.orderNumber}: HTTP ${pushRes.status}`,
      });
    }
  }

  return {
    added,
    updated,
    duplicates,
    skipped,
    failed,
    pushedFingerprints: trimFingerprints(nextFingerprints),
  };
}

function toCompactSummaryItem(item) {
  return {
    orderNumber: item.orderNumber,
    productTitle: item.productTitle || '',
    productImageUrl: item.productImageUrl || '',
    asin: item.asin || '',
    trackingId: item.trackingId || '',
    available: item.available || 1,
    totalAmount: typeof item.totalAmount === 'number' ? item.totalAmount : null,
    isVine: Boolean(item.isVine),
    sourceAccount: item.sourceAccount || '',
    sourceAccountDisplay: item.sourceAccountDisplay || '',
    orderPlacedAt: item.orderPlacedAt || null,
    updateOnly: Boolean(item.updateOnly),
    deliveryStatus: item.deliveryStatus || '',
    receiverLocation: item.receiverLocation || '',
    status: item.status || 'READY',
    reason: item.reason || item.error || '',
  };
}

async function runPreviewSync() {
  if (syncInFlight) {
    return {
      ok: true,
      alreadyRunning: true,
      reason: 'A scan or sync is already running. Please wait…',
    };
  }
  syncInFlight = true;
  const startedAt = new Date().toISOString();
  await setSyncState({ running: true, phase: 'Scanning orders for preview', current: 0, total: 0, startedAt });

  try {
    const { batch } = await scanOrdersToBatch();
    await chrome.storage.local.set({ pendingBatch: batch });
    return {
      ok: true,
      preview: true,
      at: batch.at,
      detected: batch.detectedCount,
      ready: batch.readyItems.length,
      duplicates: batch.duplicateItems.length,
      skipped: batch.skippedItems.length,
      failed: batch.failedItems.length,
      arrivingToday: batch.arrivingToday,
    };
  } catch (err) {
    const msg = err?.message || String(err);
    setBadge('!', '#d93a3a');
    return { ok: false, reason: msg, errors: [msg] };
  } finally {
    syncInFlight = false;
    await setSyncState({ running: false, phase: '', current: 0, total: 0, finishedAt: new Date().toISOString() });
  }
}

async function runPushPendingBatch() {
  if (syncInFlight) {
    return {
      ok: true,
      alreadyRunning: true,
      reason: 'Sync is already running. Please wait…',
    };
  }
  syncInFlight = true;
  const startedAt = new Date().toISOString();
  try {
    const store = await chrome.storage.local.get(['pendingBatch', 'pushedFingerprints']);
    const batch = store?.pendingBatch;
    if (!batch || !Array.isArray(batch.readyItems) || batch.readyItems.length === 0) {
      return { ok: false, reason: 'No ready items in preview batch to push.' };
    }
    const config = await loadConfig();
    const baseUrl = String(config.shopvaultBaseUrl || batch.baseUrl || '').trim().replace(/\/+$/, '');
    const extApiKey = String(config.extApiKey || '').trim();
    if (!baseUrl || !extApiKey) {
      return { ok: false, reason: 'Backend URL and EXT_API_KEY must be configured in Options.' };
    }

    const res = await pushBatchItems(batch.readyItems, {
      baseUrl,
      extApiKey,
      pushedFingerprints: store?.pushedFingerprints || {},
      startedAt,
    });

    const allSkipped = [...(batch.skippedItems || []), ...res.skipped];
    const allDuplicates = [...(batch.duplicateItems || []), ...res.duplicates];
    const lastSync = {
      at: startedAt,
      count: batch.detectedCount,
      ready: batch.readyItems.length,
      added: res.added.length,
      updated: res.updated.length,
      pushed: res.added.length + res.updated.length,
      unchanged: allDuplicates.length,
      duplicates: allDuplicates.length,
      skipped: allSkipped.slice(0, 60).map(toCompactSummaryItem),
      skippedCount: allSkipped.length,
      failedItems: res.failed.slice(0, 50),
      failedCount: res.failed.length,
      arrivingToday: batch.arrivingToday || 0,
      errors: res.failed.slice(0, 10).map((f) => f.error || 'Push failed'),
    };

    await chrome.storage.local.set({
      pushedFingerprints: res.pushedFingerprints,
      lastSync,
      pendingBatch: null,
    });

    return { ok: res.failed.length === 0, ...lastSync };
  } catch (err) {
    const msg = err?.message || String(err);
    setBadge('!', '#d93a3a');
    return { ok: false, reason: msg, errors: [msg] };
  } finally {
    syncInFlight = false;
    await setSyncState({ running: false, phase: '', current: 0, total: 0, finishedAt: new Date().toISOString() });
  }
}

async function runRetryFailed() {
  if (syncInFlight) {
    return {
      ok: true,
      alreadyRunning: true,
      reason: 'Sync is already running. Please wait…',
    };
  }
  syncInFlight = true;
  const startedAt = new Date().toISOString();
  try {
    const store = await chrome.storage.local.get(['lastSync', 'pushedFingerprints']);
    const prev = store?.lastSync;
    const retryable = (prev?.failedItems || []).filter((it) => it && it.payload && it.orderNumber);
    if (retryable.length === 0) {
      return { ok: false, reason: 'No failed items available to retry.' };
    }
    const config = await loadConfig();
    const baseUrl = String(config.shopvaultBaseUrl || '').trim().replace(/\/+$/, '');
    const extApiKey = String(config.extApiKey || '').trim();
    if (!baseUrl || !extApiKey) {
      return { ok: false, reason: 'Backend URL and EXT_API_KEY must be configured in Options.' };
    }

    const res = await pushBatchItems(retryable, {
      baseUrl,
      extApiKey,
      pushedFingerprints: store?.pushedFingerprints || {},
      startedAt,
    });

    const lastSync = {
      ...prev,
      at: startedAt,
      added: (prev?.added || 0) + res.added.length,
      updated: (prev?.updated || 0) + res.updated.length,
      pushed: (prev?.pushed || 0) + res.added.length + res.updated.length,
      duplicates: (prev?.duplicates || 0) + res.duplicates.length,
      unchanged: (prev?.unchanged || 0) + res.duplicates.length,
      skipped: [...(prev?.skipped || []), ...res.skipped.map(toCompactSummaryItem)].slice(0, 60),
      skippedCount: (prev?.skippedCount || 0) + res.skipped.length,
      failedItems: res.failed.slice(0, 50),
      failedCount: res.failed.length,
      errors: res.failed.slice(0, 10).map((f) => f.error || 'Push failed'),
    };

    await chrome.storage.local.set({
      pushedFingerprints: res.pushedFingerprints,
      lastSync,
    });

    return { ok: res.failed.length === 0, ...lastSync };
  } catch (err) {
    const msg = err?.message || String(err);
    return { ok: false, reason: msg, errors: [msg] };
  } finally {
    syncInFlight = false;
    await setSyncState({ running: false, phase: '', current: 0, total: 0, finishedAt: new Date().toISOString() });
  }
}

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
  await setSyncState({ running: true, phase: 'Loading order history', current: 0, total: 0, startedAt });
  console.info(`[ShopVault Sync] started v${PARSER_VERSION} (window=${PRIMARY_WINDOW_DAYS}d + EXPECTED updates)`);

  try {
    const { batch, extApiKey, pushedFingerprints } = await scanOrdersToBatch();
    const res = await pushBatchItems(batch.readyItems, {
      baseUrl: batch.baseUrl,
      extApiKey,
      pushedFingerprints,
      startedAt,
    });

    const allSkipped = [...batch.skippedItems, ...res.skipped];
    const allDuplicates = [...batch.duplicateItems, ...res.duplicates];
    const allFailed = [...batch.failedItems, ...res.failed];

    const lastSync = {
      at: startedAt,
      count: batch.detectedCount,
      ready: batch.readyItems.length,
      added: res.added.length,
      updated: res.updated.length,
      pushed: res.added.length + res.updated.length,
      unchanged: allDuplicates.length,
      duplicates: allDuplicates.length,
      skipped: allSkipped.slice(0, 60).map(toCompactSummaryItem),
      skippedCount: allSkipped.length,
      failedItems: allFailed.slice(0, 50),
      failedCount: allFailed.length,
      arrivingToday: batch.arrivingToday,
      errors: allFailed.slice(0, 10).map((f) => f.error || 'Sync failed'),
    };

    await chrome.storage.local.set({
      pushedFingerprints: res.pushedFingerprints,
      pendingBatch: null,
      lastSync,
    });

    console.info(
      `[ShopVault Sync] finished: detected=${lastSync.count} added=${lastSync.added} updated=${lastSync.updated} dupes=${lastSync.duplicates} skipped=${lastSync.skippedCount} failed=${lastSync.failedCount}`,
    );
    return { ok: allFailed.length === 0, ...lastSync };
  } catch (err) {
    const msg = err?.message || String(err);
    console.error('[ShopVault Sync] syncAll failed:', err);
    setBadge('!', '#d93a3a');
    await chrome.storage.local.set({
      lastSync: {
        at: startedAt,
        count: 0,
        ready: 0,
        added: 0,
        updated: 0,
        pushed: 0,
        unchanged: 0,
        duplicates: 0,
        skipped: [],
        skippedCount: 0,
        failedItems: [],
        failedCount: 1,
        arrivingToday: 0,
        errors: [msg],
      },
    });
    return { ok: false, reason: msg, errors: [msg] };
  } finally {
    syncInFlight = false;
    await setSyncState({ running: false, phase: '', current: 0, total: 0, finishedAt: new Date().toISOString() });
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
    const handle = (promise) => {
      promise
        .then((res) => sendResponse(res))
        .catch((err) => {
          const msg = err?.message || String(err);
          sendResponse({ ok: false, reason: msg, errors: [msg] });
        });
      return true;
    };

    if (message?.type === 'PREVIEW_SYNC') {
      return handle(runPreviewSync());
    }
    if (message?.type === 'PUSH_PENDING_BATCH') {
      return handle(runPushPendingBatch());
    }
    if (message?.type === 'RETRY_FAILED') {
      return handle(runRetryFailed());
    }
    if (message?.type === 'CLEAR_PREVIEW') {
      return handle(chrome.storage.local.set({ pendingBatch: null }).then(() => ({ ok: true })));
    }
    if (message?.type === 'SYNC_NOW') {
      return handle(syncAll());
    }
    if (message?.type === 'CONFIG_SAVED') {
      return handle(
        loadConfig()
          .then((cfg) => recreateAlarm(cfg.intervalMinutes))
          .then(() => ({ ok: true })),
      );
    }
    return false;
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    PARSER_VERSION,
    DEFAULT_BACKEND_URL,
    normalizeBackendUrl,
    loadConfig,
    PRIMARY_WINDOW_DAYS,
    normalizeSourceAccount,
    detectSourceAccountFromAmazonHeader,
    parseOrderPlacedIsoDate,
    FETCH_TIMEOUT_MS,
    PUSH_TIMEOUT_MS,
    KEEPALIVE_INTERVAL_MS,
    RETRY_BACKOFF_MS,
    COLD_START_EXHAUSTED_MSG,
    getPrimaryWindowCutoffUtc,
    isWithinPrimaryWindow,
    matchesExpectedOrder,
    fetchExpectedOrdersLookup,
    scanOrdersToBatch,
    stripRecommendationSections,
    extractItemRowBlocks,
    extractSingleRowItem,
    extractItemsFromHtml,
    extractOrderTotalAmount,
    extractShipToInfo,
    isNirmalShipTo,
    extractAsinFromUrl,
    buildItemFingerprint,
    buildCanonicalPayloadHash,
    validatePreparedItem,
    dedupeItemsByFingerprint,
    buildPreparedBatchItem,
    parsePushResponse,
    parseDeliveryStatusInfo,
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
    normalizeTrackingId,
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
