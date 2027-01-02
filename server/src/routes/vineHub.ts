import crypto from 'crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { Resend } from 'resend';
import { prisma } from '../prisma';
import { authenticate, type AuthenticatedRequest } from '../middleware/auth';
import {
  MAX_STORAGE_UPLOAD_BYTES,
  uploadImageToSupabase,
} from '../utils/supabaseStorage';
import {
  detectNirmalRecipient,
  getNirmalAdminStatus,
  isNirmalRecipient,
  isOrderDelivered,
  notifyNirmalBoxOrParcels,
  notifyNirmalParcelOnce,
  processNirmalUnreceivedReminders,
  sendNirmalWeeklyReport,
  setNirmalWhatsappNumber,
} from '../services/vineNirmal';

const ALLOWED_VINE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const vineImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_STORAGE_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || '').toLowerCase().trim();
    if (ALLOWED_VINE_IMAGE_MIMES.has(mime)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPG, PNG, or WebP images are allowed.'));
    }
  },
});

function parseOptionalVineImage(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!req.is('multipart/form-data')) {
    next();
    return;
  }
  vineImageUpload.single('image')(req, res, (err: unknown) => {
    if (err) {
      const code = (err as { code?: string })?.code;
      const status = code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      const msg =
        code === 'LIMIT_FILE_SIZE'
          ? 'Image must be 2 MB or smaller.'
          : err instanceof Error
            ? err.message
            : 'Invalid image upload.';
      res.status(status).json({ error: msg });
      return;
    }
    next();
  });
}

const router = Router();

// ---------------------------------------------------------------------
// Security & Constant-Time PIN / Secret Verification
// ---------------------------------------------------------------------

function safeEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || b.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function getHeaderString(req: Request, name: string): string {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return (val[0] ?? '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

function requireVineSecret(
  envKey: 'VINE_INBOUND_SECRET' | 'VINE_RECEIVER_PIN' | 'VINE_ADMIN_PIN',
  headerName: string,
  label: string,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const expected = (process.env[envKey] ?? '').trim();
    if (!expected) {
      res.status(503).json({
        error: `${label} is not configured on the server (${envKey}).`,
      });
      return;
    }
    const provided = getHeaderString(req, headerName);
    if (!provided || !safeEquals(provided, expected)) {
      res.status(401).json({ error: `Invalid ${label}.` });
      return;
    }
    next();
  };
}

const requireInboundSecret = requireVineSecret(
  'VINE_INBOUND_SECRET',
  'x-vine-secret',
  'Vine inbound secret',
);
interface VineReceiverInfo {
  id: string;
  name: string;
  linkedMediatorName?: string | null;
}

interface VineRequest extends AuthenticatedRequest {
  vineReceiver?: VineReceiverInfo;
  isVineAdmin?: boolean;
}

const DEFAULT_VINE_RECEIVERS: Array<{ name: string; pin: string }> = [
  { name: 'Sudhanshu', pin: '1001' },
  { name: 'Kaleen', pin: '1002' },
  { name: 'Nirmal', pin: '1003' },
];

let defaultReceiversSeeded = false;

async function ensureDefaultVineReceivers(): Promise<void> {
  if (defaultReceiversSeeded) return;
  try {
    const count = await prisma.vineReceiver.count();
    if (count === 0) {
      for (const r of DEFAULT_VINE_RECEIVERS) {
        await prisma.vineReceiver.upsert({
          where: { pin: r.pin },
          update: {},
          create: { name: r.name, pin: r.pin, isActive: true },
        });
      }
    }
    defaultReceiversSeeded = true;
  } catch (err) {
    console.error('ensureDefaultVineReceivers error:', err);
  }
}

async function lookupReceiverByPin(
  providedPin: string,
): Promise<VineReceiverInfo | null> {
  if (!providedPin) return null;
  await ensureDefaultVineReceivers();
  try {
    const matched = await prisma.vineReceiver.findUnique({
      where: { pin: providedPin },
      select: {
        id: true,
        name: true,
        linkedMediatorName: true,
        isActive: true,
      },
    });
    if (matched && matched.isActive) {
      return {
        id: matched.id,
        name: matched.name,
        linkedMediatorName: matched.linkedMediatorName,
      };
    }
  } catch (err) {
    console.error('Vine receiver PIN lookup error:', err);
  }

  const legacyExpected = (process.env.VINE_RECEIVER_PIN ?? '').trim();
  if (legacyExpected && safeEquals(providedPin, legacyExpected)) {
    return { id: 'legacy', name: 'Receiver', linkedMediatorName: null };
  }
  return null;
}

async function requireReceiverPin(
  req: VineRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const provided = getHeaderString(req, 'x-vine-receiver-pin');
  if (!provided) {
    res.status(401).json({ error: 'Receiver PIN required.' });
    return;
  }
  const receiver = await lookupReceiverByPin(provided);
  if (!receiver) {
    res.status(401).json({ error: 'Invalid Receiver PIN.' });
    return;
  }
  req.vineReceiver = receiver;
  next();
}

function requireVineAdminOrAdminJwt(
  req: VineRequest,
  res: Response,
  next: NextFunction,
): void {
  const adminExpected = (process.env.VINE_ADMIN_PIN ?? '').trim();
  const adminProvided = getHeaderString(req, 'x-vine-admin-pin');
  if (adminExpected && adminProvided && safeEquals(adminProvided, adminExpected)) {
    req.isVineAdmin = true;
    next();
    return;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    authenticate(req, res, () => {
      if (req.user?.role?.toLowerCase() === 'admin') {
        req.isVineAdmin = true;
        next();
        return;
      }
      res.status(403).json({ error: 'Admin access required.' });
    });
    return;
  }

  res.status(401).json({ error: 'Invalid Admin PIN or Admin authentication.' });
}

function requireManualItemAuth(
  req: VineRequest,
  res: Response,
  next: NextFunction,
): void {
  const extExpected = (process.env.EXT_API_KEY ?? '').trim();
  const extProvided = getHeaderString(req, 'x-api-key');
  if (extExpected && extProvided && safeEquals(extProvided, extExpected)) {
    req.isVineAdmin = true;
    next();
    return;
  }
  requireVineAdminOrAdminJwt(req, res, next);
}

async function requireReceiverOrAdminPin(
  req: VineRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const adminExpected = (process.env.VINE_ADMIN_PIN ?? '').trim();
  const adminProvided = getHeaderString(req, 'x-vine-admin-pin');
  if (adminExpected && adminProvided && safeEquals(adminProvided, adminExpected)) {
    req.isVineAdmin = true;
    next();
    return;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    authenticate(req, res, () => {
      if (req.user?.role?.toLowerCase() === 'admin') {
        req.isVineAdmin = true;
        next();
        return;
      }
      res.status(403).json({ error: 'Admin access required.' });
    });
    return;
  }

  const receiverProvided = getHeaderString(req, 'x-vine-receiver-pin');
  if (receiverProvided) {
    const receiver = await lookupReceiverByPin(receiverProvided);
    if (receiver) {
      req.vineReceiver = receiver;
      next();
      return;
    }
  }

  res.status(401).json({ error: 'Invalid Receiver or Admin authentication.' });
}

function resolveReceiverAttribution(req: VineRequest): {
  receiverId: string;
  receiverName: string;
} {
  if (req.vineReceiver && req.vineReceiver.id !== 'legacy') {
    return {
      receiverId: req.vineReceiver.id,
      receiverName: req.vineReceiver.name,
    };
  }
  const headerId = getHeaderString(req, 'x-vine-receiver-id').slice(0, 80);
  const headerName = getHeaderString(req, 'x-vine-receiver-name').slice(0, 80);
  return {
    receiverId: headerId || req.vineReceiver?.id || 'legacy',
    receiverName: headerName || req.vineReceiver?.name || 'Receiver',
  };
}

// ---------------------------------------------------------------------
// In-Memory LRU Dedupe for QR/Barcode Scan Endpoint (3s TTL, max 500)
// ---------------------------------------------------------------------

const SCAN_DEDUPE_TTL_MS = 3000;
const SCAN_DEDUPE_MAX = 500;
const scanCache = new Map<string, { ts: number; result: unknown }>();

function getScanCache(key: string): unknown | undefined {
  const hit = scanCache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.ts > SCAN_DEDUPE_TTL_MS) {
    scanCache.delete(key);
    return undefined;
  }
  // Refresh insertion order (LRU)
  scanCache.delete(key);
  scanCache.set(key, hit);
  return hit.result;
}

function setScanCache(key: string, result: unknown): void {
  if (scanCache.has(key)) scanCache.delete(key);
  scanCache.set(key, { ts: Date.now(), result });
  if (scanCache.size > SCAN_DEDUPE_MAX) {
    const oldestKey = scanCache.keys().next().value;
    if (oldestKey !== undefined) scanCache.delete(oldestKey);
  }
}

// ---------------------------------------------------------------------
// Helpers: Select, Serialization, Pagination
// ---------------------------------------------------------------------

const VINE_EXPECTED_SELECT = {
  id: true,
  memberCode: true,
  orderNumber: true,
  asin: true,
  sourceAccount: true,
  sourceAccountDisplay: true,
  orderPlacedAt: true,
  deliveryStatus: true,
  productTitle: true,
  productImageUrl: true,
  category: true,
  pricingMode: true,
  sellingPrice: true,
  mrp: true,
  available: true,
  description: true,
  linkedProductId: true,
  expectedDate: true,
  expectedDelivery: true,
  orderDate: true,
  bundleCount: true,
  bundledItemsJson: true,
  linkedOrderNumbers: true,
  recipient: true,
  shipToName: true,
  shipToAddress: true,
  isNirmalAddress: true,
  nirmalNotifiedAt: true,
  nirmalReminderSentAt: true,
  shipmentId: true,
  trackingId: true,
  amwb: true,
  manualEntry: true,
  assignedToName: true,
  assignedToType: true,
  autoPublished: true,
  status: true,
  receivedAt: true,
  receivedByReceiverId: true,
  receivedByReceiverName: true,
  sentAt: true,
  sentBy: true,
  sentByReceiverId: true,
  sentByReceiverName: true,
  sentToName: true,
  sentToPhone: true,
  sentToMemberCode: true,
  approvedAt: true,
  approvedBy: true,
  handedOverAt: true,
  publishedProductId: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const VINE_LOG_SELECT = {
  id: true,
  expectedId: true,
  orderNumber: true,
  memberCode: true,
  sourceAccount: true,
  shipToName: true,
  orderPlacedAt: true,
  productTitle: true,
  productImageUrl: true,
  receivedBy: true,
  receiverId: true,
  receiverName: true,
  receivedAt: true,
  isUnknown: true,
  scanCode: true,
  notes: true,
} as const;

const VINE_RECEIVER_PUBLIC_SELECT = {
  id: true,
  name: true,
  linkedMediatorId: true,
  linkedMediatorName: true,
  isActive: true,
  createdAt: true,
} as const;

function generateManualOrderNumber(): string {
  return `MANUAL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function sanitizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed.slice(0, 1000);
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 1000);
    }
  } catch {
    return null;
  }
  return null;
}

interface BundledParcelItem {
  orderNumber: string;
  productTitle: string;
  productImageUrl: string | null;
  available: number;
  orderDate: string | null;
}

function parseBundledItems(raw: string | null | undefined): BundledParcelItem[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
      .map((x) => ({
        orderNumber: typeof x.orderNumber === 'string' ? x.orderNumber.trim() : '',
        productTitle:
          typeof x.productTitle === 'string' ? x.productTitle.trim().slice(0, 300) : '',
        productImageUrl:
          typeof x.productImageUrl === 'string' && x.productImageUrl.trim()
            ? x.productImageUrl.trim()
            : null,
        available:
          Number.isFinite(Number(x.available)) && Number(x.available) >= 1
            ? Math.floor(Number(x.available))
            : 1,
        orderDate:
          typeof x.orderDate === 'string' && x.orderDate.trim()
            ? x.orderDate.trim().slice(0, 64)
            : null,
      }))
      .filter((x) => x.productTitle.length > 0);
  } catch {
    return [];
  }
}

function isPlaceholderParcelTitle(title: string | null | undefined): boolean {
  const clean = (title ?? '').trim().toLowerCase();
  return !clean || clean === 'amazon order parcel';
}

function isRawHtmlOrCssTitle(title: string | null | undefined): boolean {
  const raw = String(title ?? '').trim();
  if (!raw) return false;
  return (
    raw.startsWith('<') ||
    /<\/?(?:style|script|div|span|a|img|p|br|table|tr|td|ul|li|nav|meta|link)\b/i.test(raw) ||
    /(?:nav-flyout|@media|\{[^{}]*:[^}]*\}|\b(?:width|height|padding|margin|display|position|font-size)\s*:)/i.test(
      raw,
    )
  );
}

function sanitizeIncomingParcelTitle(
  raw: string | null | undefined,
  strictHashReject = false,
): string {
  if (!raw) return '';
  const stripped = String(raw)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  if (!stripped) return '';
  if (
    stripped.startsWith('<') ||
    stripped.includes('{') ||
    stripped.includes('}') ||
    (strictHashReject && stripped.includes('#')) ||
    isRawHtmlOrCssTitle(stripped)
  ) {
    return '';
  }
  return stripped;
}

function etaSpecificityRank(eta: string | null | undefined): number {
  const t = (eta ?? '').toLowerCase().trim();
  if (!t) return 0;
  if (t.includes('delivered') || t.includes('out for delivery')) return 4;
  if (t.includes('arriving today') || t.includes('arriving tomorrow') || /arriving\s+\d/.test(t) || /arriving\s+[a-z]+day/i.test(t)) return 3;
  if (t.includes('arriving') || t.includes('expected')) return 2;
  return 1; // e.g. "Shipped", "Ordered"
}

const VINE_ORDER_CUTOFF_UTC = Date.UTC(2026, 11, 23); // 23 December 2026 inclusive
const VINE_ASIN_RE = /\b(B0[A-Z0-9]{8})\b/i;

function extractFirstAsinFromRow(row: {
  productTitle?: string | null;
  description?: string | null;
  rawEmailSnippet?: string | null;
  bundledItemsJson?: string | null;
}): string | null {
  const blob = [
    row.productTitle,
    row.description,
    row.rawEmailSnippet,
    row.bundledItemsJson,
  ]
    .filter(Boolean)
    .join(' ');
  const hit = blob.match(VINE_ASIN_RE);
  return hit ? hit[1].toUpperCase() : null;
}

function formatDeliveryStatusFallback(status: string | null): string | null {
  if (!status) return null;
  const map: Record<string, string> = {
    DELIVERED: 'Delivered',
    OUT_FOR_DELIVERY: 'Out for delivery',
    ARRIVING_TODAY: 'Arriving today',
    ARRIVING_TOMORROW: 'Arriving tomorrow',
    ARRIVING_SOON: 'Arriving soon',
    SHIPPED: 'Shipped',
    PREPARING: 'Preparing for dispatch',
    ORDERED: 'Ordered',
  };
  return map[status] ?? null;
}
const VINE_ORDER_MONTH_INDEX: Record<string, number> = {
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

const VINE_WEEKDAY_INDEX: Record<string, number> = {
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

function parseParcelOrderDateUtc(
  raw: string | null | undefined,
  now = new Date(),
): number | null {
  const cleaned = String(raw ?? '')
    .replace(/\b(?:order\s+placed|ordered\s+on|arriving|delivered|expected)\b\s*[:\-]?\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();
  const baseUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (lower.includes('today')) return baseUtc;
  if (lower.includes('tomorrow')) return baseUtc + 86_400_000;
  if (lower.includes('yesterday')) return baseUtc - 86_400_000;

  let m = cleaned.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (m) {
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10) - 1;
    const day = parseInt(m[3], 10);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return Date.UTC(year, month, day);
    }
  }
  m = cleaned.match(/\b(\d{1,2})\s+([A-Za-z]+),?\s+(20\d{2})\b/);
  if (m) {
    const month = VINE_ORDER_MONTH_INDEX[m[2].toLowerCase()];
    const day = parseInt(m[1], 10);
    const year = parseInt(m[3], 10);
    if (month !== undefined && day >= 1 && day <= 31) {
      return Date.UTC(year, month, day);
    }
  }
  m = cleaned.match(/\b([A-Za-z]+)\s+(\d{1,2}),?\s+(20\d{2})\b/);
  if (m) {
    const month = VINE_ORDER_MONTH_INDEX[m[1].toLowerCase()];
    const day = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    if (month !== undefined && day >= 1 && day <= 31) {
      return Date.UTC(year, month, day);
    }
  }
  // Year-less date such as "8 January" or "Jan 8"
  m = cleaned.match(/\b(\d{1,2})\s+([A-Za-z]+)\b/);
  if (m && VINE_ORDER_MONTH_INDEX[m[2].toLowerCase()] !== undefined) {
    const month = VINE_ORDER_MONTH_INDEX[m[2].toLowerCase()];
    const day = parseInt(m[1], 10);
    if (day >= 1 && day <= 31) {
      let year = now.getUTCFullYear();
      if (now.getUTCMonth() === 11 && month === 0) year += 1;
      else if (now.getUTCMonth() === 0 && month === 11) year -= 1;
      return Date.UTC(year, month, day);
    }
  }
  m = cleaned.match(/\b([A-Za-z]+)\s+(\d{1,2})\b/);
  if (m && VINE_ORDER_MONTH_INDEX[m[1].toLowerCase()] !== undefined) {
    const month = VINE_ORDER_MONTH_INDEX[m[1].toLowerCase()];
    const day = parseInt(m[2], 10);
    if (day >= 1 && day <= 31) {
      let year = now.getUTCFullYear();
      if (now.getUTCMonth() === 11 && month === 0) year += 1;
      else if (now.getUTCMonth() === 0 && month === 11) year -= 1;
      return Date.UTC(year, month, day);
    }
  }
  // Weekday name such as "Arriving Monday"
  const weekdayMatch = lower.match(
    /\b(monday|mon|tuesday|tues?|wednesday|wed|thursday|thurs?|friday|fri|saturday|sat|sunday|sun)\b/,
  );
  if (weekdayMatch) {
    const targetDay = VINE_WEEKDAY_INDEX[weekdayMatch[1]];
    if (targetDay !== undefined) {
      const diff = (targetDay - now.getUTCDay() + 7) % 7;
      return baseUtc + diff * 86_400_000;
    }
  }
  return null;
}

function isParcelOrderOnOrAfterCutoff(raw: string | null | undefined): boolean {
  const utc = parseParcelOrderDateUtc(raw);
  return utc !== null && utc >= VINE_ORDER_CUTOFF_UTC;
}

function parseOptionalZeroTotal(raw: unknown): boolean {
  if (raw === 0) return true;
  if (typeof raw === 'string') {
    const stripped = raw.replace(/[₹$,\s]|rs\.?|inr/gi, '').trim();
    if (!stripped) return false;
    const n = Number(stripped);
    return Number.isFinite(n) && n === 0;
  }
  return false;
}

function sanitizeExpectedDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let s = raw;
  const cutIdx = s.search(/["}\\{]/);
  if (cutIdx >= 0) {
    s = s.slice(0, cutIdx);
  }
  s = s
    .replace(/[,:;.\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
  if (!s || /(?:packageIndex|locale|shipmentId)/i.test(s)) return null;
  return s;
}

function pickBetterEta(
  incoming: string | null | undefined,
  existing: string | null | undefined,
): string | null {
  const inc = sanitizeExpectedDate(incoming);
  const exRaw = (existing ?? '').trim() || null;
  const exHasJsonJunk = exRaw
    ? /(?:packageIndex|locale|shipmentId|[{}\\"])/i.test(exRaw)
    : false;
  const ex = exRaw ? sanitizeExpectedDate(exRaw) : null;
  if (!inc) return ex;
  if (!ex) return inc;
  if (exHasJsonJunk) return inc;
  return etaSpecificityRank(inc) >= etaSpecificityRank(ex) ? inc : ex;
}

const LEDGER_ORDER_BY = [
  { orderPlacedAt: { sort: 'desc' as const, nulls: 'last' as const } },
  { createdAt: 'desc' as const },
];

function normalizeSourceAccountInput(
  rawAccount?: unknown,
  rawDisplay?: unknown,
): { sourceAccount: string | null; sourceAccountDisplay: string | null } {
  const s = `${String(rawAccount ?? '')} ${String(rawDisplay ?? '')}`.trim().toLowerCase();
  if (s.includes('rajat')) return { sourceAccount: 'rajat', sourceAccountDisplay: 'Rajat' };
  if (s.includes('vikas')) return { sourceAccount: 'vikas', sourceAccountDisplay: 'Vikas' };
  if (s.includes('satyendra')) return { sourceAccount: 'satyendra', sourceAccountDisplay: 'Satyendra' };
  return { sourceAccount: null, sourceAccountDisplay: null };
}

function parseOrderPlacedAtInput(
  rawOrderPlacedAt?: unknown,
  fallbackOrderDate?: string | null,
): Date | null {
  const tryParse = (val: unknown): Date | null => {
    const s = String(val ?? '').trim();
    if (!s) return null;
    if (
      /\b(?:arriving|delivered|out\s+for\s+delivery|expected)\b/i.test(s) &&
      !/\b(?:order\s+placed|ordered\s+on)\b/i.test(s)
    ) {
      return null;
    }
    if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
      const d = new Date(s);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const utc = parseParcelOrderDateUtc(s);
    if (utc === null) return null;
    return new Date(utc);
  };
  return tryParse(rawOrderPlacedAt) ?? tryParse(fallbackOrderDate);
}

const PROTECTED_VINE_STATUSES = new Set([
  'RECEIVED',
  'SENT',
  'COMPLETED',
  'HANDED_OVER',
]);

function normalizeAndValidateTrackingId(
  raw: string | null | undefined,
  orderNumber?: string | null,
): string | null {
  const trimmed = String(raw ?? '').trim().toUpperCase();
  if (!trimmed) return null;
  // Reject Amazon order numbers before stripping dashes
  if (/^\d{3}-\d{7}-\d{7}$/.test(trimmed)) return null;
  // Reject ISO dates with dashes
  if (/^20\d{2}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const compact = trimmed.replace(/[\s-]+/g, '');
  if (!compact) return null;
  if (orderNumber) {
    const ordDigits = String(orderNumber).replace(/\D/g, '');
    if (ordDigits.length >= 10 && compact.replace(/\D/g, '') === ordDigits) {
      return null;
    }
  }
  // Reject ASINs, price tokens, dates, and pure words
  if (/^B0[A-Z0-9]{8}$/.test(compact)) return null;
  if (/^(?:RS|INR|MRP)\d+(?:\.\d+)?$/.test(compact)) return null;
  if (/^20\d{6}$/.test(compact)) return null;
  if (/^\d{10,18}$/.test(compact)) return compact;
  if (/^TBA\d{8,17}$/.test(compact)) return compact;
  if (/^AMZ(?=[A-Z0-9]*\d)[A-Z0-9]{7,17}$/.test(compact)) return compact;
  if (/^1Z[A-Z0-9]{16}$/.test(compact)) return compact;
  if (/^(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{10,20}$/.test(compact)) {
    return compact;
  }
  return null;
}

function isRealCarrierTrackingId(raw: string | null | undefined): boolean {
  return normalizeAndValidateTrackingId(raw) !== null;
}

function isLikelyShortAmazonToken(raw: string | null | undefined): boolean {
  const s = (raw ?? '').trim().toUpperCase();
  if (!s) return false;
  if (isRealCarrierTrackingId(s)) return false;
  // Matches short Amazon token strings like T6DVM9FLZ / TGDQMQFLZ / TXQ3CLHYR
  return /^[A-Z0-9]{6,10}$/.test(s) && /[A-Z]/.test(s);
}

function normalizeIncomingBundleItems(
  raw: unknown,
  fallbackOrderNo: string | null,
  fallbackOrderDate: string | null,
  enforceCutoff = false,
): BundledParcelItem[] {
  if (!Array.isArray(raw)) return [];
  const out: BundledParcelItem[] = [];
  for (const entry of raw.slice(0, 10)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const title =
      typeof obj.productTitle === 'string'
        ? sanitizeIncomingParcelTitle(obj.productTitle, true)
        : '';
    if (!title || isPlaceholderParcelTitle(title)) continue;
    const itemOrderDate =
      typeof obj.orderDate === 'string' && obj.orderDate.trim()
        ? obj.orderDate.trim().slice(0, 64)
        : fallbackOrderDate;
    if (enforceCutoff && !isParcelOrderOnOrAfterCutoff(itemOrderDate)) {
      continue;
    }
    const qty = Number(obj.available);
    out.push({
      orderNumber:
        typeof obj.orderNumber === 'string' && obj.orderNumber.trim()
          ? obj.orderNumber.trim().slice(0, 64)
          : fallbackOrderNo || '',
      productTitle: title,
      productImageUrl: sanitizeImageUrl(obj.productImageUrl),
      available: Number.isFinite(qty) && qty >= 1 ? Math.floor(qty) : 1,
      orderDate: itemOrderDate,
    });
  }
  return out;
}

function normalizeComparableTitle(title: string | null | undefined): string {
  if (!title) return '';
  let s = String(title).toLowerCase();
  // Strip marketing suffixes after "|"
  const pipeIdx = s.indexOf('|');
  if (pipeIdx > 0) {
    s = s.slice(0, pipeIdx);
  }
  // Strip trailing " - ..." suffix only when prefix is already descriptive (>= 12 chars)
  const dashMatch = s.match(/^(.{12,}?)\s+-\s+/);
  if (dashMatch) {
    s = dashMatch[1];
  }
  return s
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function areTitlesSimilar(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const na = normalizeComparableTitle(a);
  const nb = normalizeComparableTitle(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 12 && nb.length >= 12 && (na.includes(nb) || nb.includes(na))) {
    return true;
  }
  const wa = na.split(' ').filter((w) => w.length >= 2);
  const wb = nb.split(' ').filter((w) => w.length >= 2);
  if (wa.length >= 5 && wb.length >= 5) {
    const prefixA = wa.slice(0, 5).join(' ');
    const prefixB = wb.slice(0, 5).join(' ');
    if (prefixA === prefixB) return true;
  }
  if (wa.length > 0 && wb.length > 0) {
    const setA = new Set(wa);
    const setB = new Set(wb);
    let intersection = 0;
    for (const tok of setA) {
      if (setB.has(tok)) intersection += 1;
    }
    const union = setA.size + setB.size - intersection;
    if (union > 0 && intersection / union >= 0.65) {
      return true;
    }
  }
  return false;
}

function dedupeOrderNumbers(...lists: Array<string | null | undefined>): string | null {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of lists) {
    if (!entry) continue;
    for (const part of String(entry).split(',')) {
      const clean = part.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
    }
  }
  return out.length > 0 ? out.join(', ') : null;
}

function dedupeBundledItems(items: BundledParcelItem[]): BundledParcelItem[] {
  const out: BundledParcelItem[] = [];
  for (const item of items) {
    const cleanTitle = sanitizeIncomingParcelTitle(item.productTitle, true);
    if (!cleanTitle || isPlaceholderParcelTitle(cleanTitle)) continue;
    const normOrd = (item.orderNumber || '').trim().toLowerCase();
    const matchIdx = out.findIndex((prev) => {
      const prevOrd = (prev.orderNumber || '').trim().toLowerCase();
      if (normOrd && prevOrd && normOrd === prevOrd) return true;
      return areTitlesSimilar(prev.productTitle, cleanTitle);
    });
    if (matchIdx >= 0) {
      const prev = out[matchIdx];
      out[matchIdx] = {
        orderNumber: prev.orderNumber || item.orderNumber,
        productTitle:
          prev.productTitle.length >= cleanTitle.length
            ? prev.productTitle
            : cleanTitle,
        productImageUrl: prev.productImageUrl || item.productImageUrl || null,
        available: Math.max(prev.available || 1, item.available || 1),
        orderDate: prev.orderDate || item.orderDate || null,
      };
    } else {
      out.push({
        ...item,
        productTitle: cleanTitle,
        available: item.available >= 1 ? Math.floor(item.available) : 1,
      });
    }
  }
  return out;
}

function buildMergedBundleData(
  owner: {
    orderNumber: string | null;
    productTitle: string;
    productImageUrl: string | null;
    available?: number | null;
    orderDate?: string | null;
    expectedDate: string | null;
    bundleCount?: number | null;
    bundledItemsJson?: string | null;
    linkedOrderNumbers?: string | null;
  },
  incoming: BundledParcelItem,
  incomingEta: string | null,
  explicitMultiBundle = false,
) {
  const ownerOrderNo = (owner.orderNumber ?? '').trim();
  const isManualOwner = /^MANUAL-/i.test(ownerOrderNo);
  const existingList = parseBundledItems(owner.bundledItemsJson);
  const ownerBundleCount =
    owner.bundleCount && owner.bundleCount > 1 ? Math.floor(owner.bundleCount) : 1;
  const linkedOrderNumbers = dedupeOrderNumbers(
    owner.linkedOrderNumbers,
    ownerOrderNo,
    incoming.orderNumber,
  );
  const cleanIncomingTitle = !isPlaceholderParcelTitle(incoming.productTitle)
    ? incoming.productTitle
    : '';
  const similarToOwner = areTitlesSimilar(owner.productTitle, cleanIncomingTitle);

  // Treat as SAME product (enrich only, no false *2 bundle) when:
  //  - titles are similar, OR
  //  - owner is MANUAL-* with bundleCount <= 1 and Amazon did not explicitly report multiple distinct products
  const treatAsSameProduct =
    (ownerBundleCount <= 1 && similarToOwner) ||
    (ownerBundleCount <= 1 && isManualOwner && !explicitMultiBundle);

  if (treatAsSameProduct) {
    return {
      bundleCount: 1,
      bundledItemsJson: null as string | null,
      linkedOrderNumbers,
      available: Math.max(
        owner.available && owner.available >= 1 ? Math.floor(owner.available) : 1,
        incoming.available >= 1 ? Math.floor(incoming.available) : 1,
      ),
      expectedDate: pickBetterEta(incomingEta, owner.expectedDate),
      productImageUrl: owner.productImageUrl || incoming.productImageUrl || null,
      orderDate: owner.orderDate || incoming.orderDate || null,
    };
  }

  const baseList: BundledParcelItem[] =
    existingList.length > 0
      ? existingList
      : [
          {
            orderNumber: ownerOrderNo,
            productTitle: owner.productTitle,
            productImageUrl: owner.productImageUrl,
            available:
              owner.available && owner.available >= 1
                ? Math.floor(owner.available)
                : 1,
            orderDate: owner.orderDate ?? null,
          },
        ];

  const dedupedList = dedupeBundledItems([...baseList, incoming]);
  const totalQty = dedupedList.reduce(
    (sum, it) => sum + (it.available >= 1 ? it.available : 1),
    0,
  );
  const allLinked = dedupeOrderNumbers(
    linkedOrderNumbers,
    ...dedupedList.map((it) => it.orderNumber),
  );

  if (dedupedList.length <= 1) {
    return {
      bundleCount: 1,
      bundledItemsJson: null as string | null,
      linkedOrderNumbers: allLinked,
      available: Math.max(1, totalQty),
      expectedDate: pickBetterEta(incomingEta, owner.expectedDate),
      productImageUrl: owner.productImageUrl || incoming.productImageUrl || null,
      orderDate: owner.orderDate || incoming.orderDate || null,
    };
  }

  return {
    bundleCount: dedupedList.length,
    bundledItemsJson: JSON.stringify(dedupedList),
    linkedOrderNumbers: allLinked,
    available: Math.max(1, totalQty),
    expectedDate: pickBetterEta(incomingEta, owner.expectedDate),
    productImageUrl: owner.productImageUrl || incoming.productImageUrl || null,
    orderDate: owner.orderDate || incoming.orderDate || null,
  };
}

function serializeExpected(row: {
  id: string;
  memberCode: string | null;
  orderNumber: string | null;
  asin?: string | null;
  sourceAccount?: string | null;
  sourceAccountDisplay?: string | null;
  orderPlacedAt?: Date | null;
  deliveryStatus?: string | null;
  productTitle: string;
  productImageUrl: string | null;
  category?: string | null;
  pricingMode?: string | null;
  sellingPrice?: number | null;
  mrp?: number | null;
  available?: number | null;
  description?: string | null;
  linkedProductId?: string | null;
  expectedDate: string | null;
  expectedDelivery?: string | null;
  orderDate?: string | null;
  bundleCount?: number | null;
  bundledItemsJson?: string | null;
  linkedOrderNumbers?: string | null;
  recipient: string | null;
  shipToName?: string | null;
  shipToAddress?: string | null;
  isNirmalAddress?: boolean;
  nirmalNotifiedAt?: Date | null;
  nirmalReminderSentAt?: Date | null;
  shipmentId: string | null;
  trackingId: string | null;
  amwb: string | null;
  manualEntry?: boolean;
  assignedToName?: string | null;
  assignedToType?: string | null;
  autoPublished?: boolean;
  status: string;
  receivedAt: Date | null;
  receivedByReceiverId: string | null;
  receivedByReceiverName: string | null;
  sentAt: Date | null;
  sentBy: string | null;
  sentByReceiverId: string | null;
  sentByReceiverName: string | null;
  sentToName: string | null;
  sentToPhone: string | null;
  sentToMemberCode: string | null;
  approvedAt: Date | null;
  approvedBy: string | null;
  handedOverAt: Date | null;
  publishedProductId: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  const digits = (row.orderNumber ?? '').replace(/\D/g, '');
  const trackingClean = (row.trackingId ?? '').replace(/\s+/g, '').toUpperCase();
  const trackingLast6 = trackingClean ? trackingClean.slice(-6) : '';
  return {
    id: row.id,
    memberCode: row.memberCode ?? null,
    orderNumber: row.orderNumber ?? '',
    asin: row.asin ?? null,
    sourceAccount: row.sourceAccount ?? null,
    sourceAccountDisplay: row.sourceAccountDisplay ?? null,
    orderPlacedAt: row.orderPlacedAt ? row.orderPlacedAt.toISOString() : null,
    deliveryStatus: row.deliveryStatus ?? null,
    last4: digits ? digits.slice(-4) : trackingClean.slice(-4),
    trackingLast6,
    manualEntry: Boolean(row.manualEntry),
    assignedToName: row.assignedToName ?? null,
    assignedToType: row.assignedToType ?? 'PERSON',
    autoPublished: Boolean(row.autoPublished),
    productTitle: row.productTitle,
    productImageUrl: row.productImageUrl,
    category: row.category ?? null,
    pricingMode: row.pricingMode ?? 'REQUEST',
    sellingPrice: row.sellingPrice ?? null,
    mrp: row.mrp ?? null,
    available: row.available ?? 1,
    description: row.description ?? null,
    linkedProductId: row.linkedProductId ?? null,
    expectedDate: row.expectedDate,
    expectedDelivery: row.expectedDelivery ?? row.expectedDate ?? null,
    orderDate: row.orderDate ?? null,
    bundleCount: row.bundleCount && row.bundleCount > 0 ? row.bundleCount : 1,
    bundledItems: parseBundledItems(row.bundledItemsJson),
    linkedOrderNumbers: row.linkedOrderNumbers ?? null,
    recipient: row.recipient,
    shipToName: row.shipToName ?? null,
    shipToAddress: row.shipToAddress ?? null,
    isNirmalAddress: Boolean(row.isNirmalAddress),
    nirmalNotifiedAt: row.nirmalNotifiedAt?.toISOString() ?? null,
    nirmalReminderSentAt: row.nirmalReminderSentAt?.toISOString() ?? null,
    shipmentId: row.shipmentId,
    trackingId: row.trackingId,
    amwb: row.amwb,
    status: row.status,
    receivedAt: row.receivedAt?.toISOString() ?? null,
    receivedByReceiverId: row.receivedByReceiverId,
    receivedByReceiverName: row.receivedByReceiverName,
    sentAt: row.sentAt?.toISOString() ?? null,
    sentBy: row.sentBy,
    sentByReceiverId: row.sentByReceiverId,
    sentByReceiverName: row.sentByReceiverName,
    sentToName: row.sentToName,
    sentToPhone: row.sentToPhone,
    sentToMemberCode: row.sentToMemberCode,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    approvedBy: row.approvedBy,
    handedOverAt: row.handedOverAt?.toISOString() ?? null,
    publishedProductId: row.publishedProductId,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function parsePagination(query: Request['query']): {
  limit: number;
  skip: number;
} {
  const rawLimit = Number(query.limit);
  const rawSkip = Number(query.skip);
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1
      ? Math.min(200, Math.floor(rawLimit))
      : 50;
  const skip =
    Number.isFinite(rawSkip) && rawSkip >= 0 ? Math.floor(rawSkip) : 0;
  return { limit, skip };
}

function normalizeMemberCode(input: unknown): 'A' | 'B' | 'C' | null {
  if (typeof input !== 'string') return null;
  const clean = input.trim().toUpperCase();
  if (clean === 'A' || clean === 'B' || clean === 'C') return clean;
  return null;
}

// ---------------------------------------------------------------------
// Inbound Email Parser (capped HTML <= 200KB, safe Amazon track fetch)
// ---------------------------------------------------------------------

const MAX_EMAIL_HTML_BYTES = 200 * 1024;
const TRACK_FETCH_TIMEOUT_MS = 6000;
const TRACK_FETCH_MAX_BYTES = 150 * 1024;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, num) => {
      const code = parseInt(num, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|li|h[1-6]|td)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

function resolveMemberFromToField(toField: unknown): 'A' | 'B' | 'C' | null {
  const raw = Array.isArray(toField)
    ? toField.map(String).join(', ')
    : typeof toField === 'string'
      ? toField
      : '';
  const match = raw.toLowerCase().match(/\bvine-([abc])(?:\+[^@\s>]+)?@/);
  if (!match) return null;
  const code = match[1].toUpperCase();
  return code === 'A' || code === 'B' || code === 'C' ? code : null;
}

function extractOrderNumber(text: string, html: string): string | null {
  const fromText = text.match(/\b(\d{3}-\d{7}-\d{7})\b/);
  if (fromText) return fromText[1];
  const fromHtml = html.match(/\b(\d{3}-\d{7}-\d{7})\b/);
  return fromHtml ? fromHtml[1] : null;
}

const GENERIC_TITLE_PATTERNS = [
  /^track\s+(package|parcel|your\s+package|shipment)$/i,
  /^(view|manage)\s+(or\s+manage\s+)?(your\s+)?order/i,
  /^buy\s+it\s+again$/i,
  /^amazon(\.in|\.com)?$/i,
  /^shipped$/i,
  /^dispatched$/i,
  /^order\s+details$/i,
  /^shop\s+now$/i,
  /^learn\s+more$/i,
  /^see\s+details$/i,
  /^return\s+or\s+replace/i,
  /^cancel\s+item/i,
  /^get\s+product\s+support/i,
  /^write\s+a\s+product\s+review/i,
  /^click\s+here/i,
];

function isValidProductTitleCandidate(title: string): boolean {
  const clean = title.replace(/\s+/g, ' ').trim();
  if (clean.length < 4 || clean.length > 500) return false;
  if (/^https?:\/\//i.test(clean)) return false;
  if (/\d{3}-\d{7}-\d{7}/.test(clean)) return false;
  return !GENERIC_TITLE_PATTERNS.some((re) => re.test(clean));
}

function extractProductTitles(
  subject: string,
  text: string,
  html: string,
): string {
  const titles: string[] = [];
  const addTitle = (raw: string) => {
    const clean = decodeHtmlEntities(raw.replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .replace(/^["'\u201C\u201D]+|["'\u201C\u201D]+$/g, '')
      .trim();
    if (!isValidProductTitleCandidate(clean)) return;
    const key = clean.toLowerCase();
    // Deduplicate exact or prefix/substring overlaps (e.g. image alt + full title anchor)
    for (let i = 0; i < titles.length; i++) {
      const existingLower = titles[i].toLowerCase();
      if (existingLower === key || existingLower.includes(key)) return;
      if (key.includes(existingLower)) {
        titles[i] = clean;
        return;
      }
    }
    titles.push(clean);
  };

  // 1a. Visible text anchors pointing to Amazon product pages (/dp/ or /gp/product/)
  const productAnchorRe =
    /<a[^>]+href=["'][^"']*(?:\/dp\/|\/gp\/product\/)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
  const anchorAlts: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = productAnchorRe.exec(html)) !== null) {
    const inner = m[1];
    const textPart = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (isValidProductTitleCandidate(textPart)) {
      addTitle(textPart);
    } else {
      const altMatch = inner.match(/\balt=["']([^"']{6,})["']/i);
      if (altMatch) anchorAlts.push(altMatch[1]);
    }
  }
  if (titles.length === 0) {
    for (const alt of anchorAlts) addTitle(alt);
  }

  // 2. Product image alt attributes on Amazon image CDN (if anchors gave nothing)
  if (titles.length === 0) {
    const imgAltRe =
      /<img[^>]+src=["'][^"']*(?:m\.media-amazon\.com|images-na\.ssl-images-amazon\.com|images-eu\.ssl-images-amazon\.com)[^"']*["'][^>]*>/gi;
    while ((m = imgAltRe.exec(html)) !== null) {
      const tag = m[0];
      if (/(logo|sprite|pixel|spacer|badge|icon|prime)/i.test(tag)) continue;
      const altMatch = tag.match(/\balt=["']([^"']{6,})["']/i);
      if (altMatch) addTitle(altMatch[1]);
    }
  }

  // 3. Subject fallback after "Shipped:" / "Dispatched:" / "Out for delivery:"
  if (titles.length === 0 && subject.trim()) {
    const cleanedSubject = subject.trim();
    const afterColon = cleanedSubject.match(
      /(?:shipped|dispatched|out for delivery|arriving|delivered)\s*[:\-–]\s*(.+)$/i,
    );
    if (afterColon && isValidProductTitleCandidate(afterColon[1])) {
      addTitle(afterColon[1].replace(/\s+and\s+\d+\s+more\s+item(?:s)?\.?$/i, '').trim());
    } else {
      const orderOf = cleanedSubject.match(
        /your\s+amazon(?:\.in|\.com)?\s+order\s+of\s+(.+)$/i,
      );
      if (orderOf) {
        addTitle(
          orderOf[1]
            .replace(/\s+(?:has\s+been\s+dispatched|has\s+shipped|is\s+out\s+for\s+delivery).*$/i, '')
            .trim(),
        );
      } else {
        addTitle(cleanedSubject);
      }
    }
  }

  // 4. Plain-text fallback near "Shipped" / "Qty"
  if (titles.length === 0 && text.trim()) {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 6 && l.length <= 240);
    const qtyIdx = lines.findIndex((l) => /\bqty\s*[:\-]?\s*\d+/i.test(l));
    if (qtyIdx > 0 && isValidProductTitleCandidate(lines[qtyIdx - 1])) {
      addTitle(lines[qtyIdx - 1]);
    }
  }

  return titles.length > 0 ? titles.join(' + ') : 'Amazon Vine Parcel';
}

const AMAZON_CDN_HOSTS = [
  'm.media-amazon.com',
  'images-na.ssl-images-amazon.com',
  'images-eu.ssl-images-amazon.com',
  'images-fe.ssl-images-amazon.com',
];

const EXCLUDED_IMG_PATTERNS =
  /(logo|sprite|pixel|spacer|1x1|transparent|nav-|header|footer|social|facebook|twitter|instagram|youtube|smiley|smile|prime[-_]?logo|badge|button|arrow|icon|rating|star|banner|qr[-_]?code|barcode)/i;

function upgradeAmazonImageSize(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return rawUrl;
    const upgradedPath = parsed.pathname.replace(
      /\._(?:SL\d+|SX\d+|SY\d+|SS\d+|UL\d+|SR\d+,\d+|AC_US\d+|AC_SR\d+,\d+|AC_UL\d+|AC_SX\d+|AC_SY\d+|CR\d+,\d+,\d+,\d+)_/gi,
      '._SL1500_',
    );
    // Avoid doubling ._SL1500_._SL1500_
    parsed.pathname = upgradedPath.replace(/(\._SL1500_)+/gi, '._SL1500_');
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function extractFirstProductImageUrl(
  html: string,
  productTitle: string,
): string | null {
  if (!html) return null;

  const titleTokens = productTitle
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4)
    .slice(0, 8);

  const imgRe = /<img\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  let bestUrl: string | null = null;
  let bestScore = -1;

  while ((match = imgRe.exec(html)) !== null) {
    const tag = match[0];
    const index = match.index;
    const srcMatch =
      tag.match(/\bsrc=["']([^"']+)["']/i) ??
      tag.match(/\bdata-src=["']([^"']+)["']/i);
    if (!srcMatch) continue;

    const url = decodeHtmlEntities(srcMatch[1]).trim();
    if (!url || /^data:/i.test(url) || !/^https?:\/\//i.test(url)) continue;

    let hostname = '';
    try {
      hostname = new URL(url).hostname.toLowerCase();
    } catch {
      continue;
    }

    const isAmazonCdn = AMAZON_CDN_HOSTS.some(
      (host) => hostname === host || hostname.endsWith(`.${host}`),
    );
    if (!isAmazonCdn) continue;
    if (EXCLUDED_IMG_PATTERNS.test(url)) continue;

    const altMatch = tag.match(/\balt=["']([^"']*)["']/i);
    const alt = altMatch ? decodeHtmlEntities(altMatch[1]).trim() : '';
    if (alt && EXCLUDED_IMG_PATTERNS.test(alt)) continue;

    // Exclude tiny tracking pixels via explicit width/height attributes
    const widthMatch = tag.match(/\bwidth=["']?(\d+)/i);
    const heightMatch = tag.match(/\bheight=["']?(\d+)/i);
    if (
      (widthMatch && Number(widthMatch[1]) <= 24) ||
      (heightMatch && Number(heightMatch[1]) <= 24)
    ) {
      continue;
    }

    let score = 1;
    if (/\/images\/I\//i.test(url)) score += 6;
    if (/\/images\/P\//i.test(url)) score += 4;
    if (alt && titleTokens.length > 0) {
      const altLower = alt.toLowerCase();
      if (titleTokens.some((tok) => altLower.includes(tok))) score += 5;
    }
    const windowStart = Math.max(0, index - 350);
    const windowEnd = Math.min(html.length, index + tag.length + 350);
    const nearby = html.slice(windowStart, windowEnd);
    if (/\/dp\/|\/gp\/product\//i.test(nearby)) score += 4;
    if (titleTokens.length > 0) {
      const nearbyLower = nearby.toLowerCase();
      if (titleTokens.some((tok) => nearbyLower.includes(tok))) score += 3;
    }

    if (score > bestScore) {
      bestScore = score;
      bestUrl = upgradeAmazonImageSize(url);
    }
  }

  return bestUrl;
}

function extractExpectedDate(text: string): string | null {
  const patterns = [
    /(?:expected\s+by|arriving(?:\s+on|\s+by)?|delivery\s+estimate\s*:?)\s*([A-Za-z0-9, \-\/]{4,48})/i,
    /(?:estimated\s+delivery\s*:?)\s*([A-Za-z0-9, \-\/]{4,48})/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const cleaned = m[1].split(/\n|\.|Track|Order/i)[0].trim();
      if (cleaned.length >= 3 && cleaned.length <= 48) return cleaned;
    }
  }
  return null;
}

function extractRecipient(text: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Look after "shipped to" / "delivering to" / "shipping address"
  const labelIdx = lines.findIndex((l) =>
    /(?:was sent to|shipped to|delivering to|shipping address)/i.test(l),
  );
  if (labelIdx >= 0) {
    const snippet = lines.slice(labelIdx + 1, labelIdx + 4).join(', ');
    if (snippet.length >= 4) return snippet.slice(0, 180);
  }

  // Fallback: line with 6-digit Indian PIN code + surrounding line
  const pinIdx = lines.findIndex((l) => /\b[1-9]\d{5}\b/.test(l));
  if (pinIdx >= 0) {
    const start = Math.max(0, pinIdx - 1);
    return lines.slice(start, pinIdx + 1).join(', ').slice(0, 180);
  }

  return null;
}

interface HiddenIds {
  shipmentId: string | null;
  trackingId: string | null;
  amwb: string | null;
  trackUrl: string | null;
}

function isAllowedAmazonTrackUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'amazon.in' ||
      host.endsWith('.amazon.in') ||
      host === 'amazon.com' ||
      host.endsWith('.amazon.com') ||
      host === 'amzn.in' ||
      host.endsWith('.amzn.in')
    );
  } catch {
    return false;
  }
}

function extractIdsFromTextBlob(
  blob: string,
  orderNumber: string | null,
): Omit<HiddenIds, 'trackUrl'> {
  let shipmentId: string | null = null;
  let trackingId: string | null = null;
  let amwb: string | null = null;

  const tbaMatch = blob.match(/\b(TBA\d{8,})\b/i);
  if (tbaMatch) trackingId = tbaMatch[1].toUpperCase();

  if (!trackingId) {
    const upsMatch = blob.match(/\b(1Z[A-Z0-9]{16})\b/i);
    if (upsMatch) trackingId = upsMatch[1].toUpperCase();
  }

  const queryParamPatterns: Array<{
    key: 'shipmentId' | 'trackingId' | 'amwb';
    re: RegExp;
  }> = [
      { key: 'shipmentId', re: /[?&#"](?:shipmentId|shipment_id|packageId)["']?\s*[:=]\s*["']?([A-Za-z0-9\-_]{6,40})/i },
      { key: 'trackingId', re: /[?&#"](?:trackingId|tracking_id|trackingNumber)["']?\s*[:=]\s*["']?([A-Za-z0-9\-_]{6,40})/i },
      { key: 'amwb', re: /[?&#"](?:amwb|awb|waybill)["']?\s*[:=]\s*["']?([A-Za-z0-9\-_]{6,24})/i },
    ];

  for (const p of queryParamPatterns) {
    const m = blob.match(p.re);
    if (!m) continue;
    if (p.key === 'shipmentId' && !shipmentId) shipmentId = m[1];
    if (p.key === 'trackingId' && !trackingId) trackingId = m[1];
    if (p.key === 'amwb' && !amwb) amwb = m[1];
  }

  const labeledAmwb = blob.match(
    /(?:amwb|awb|waybill)\s*(?:no\.?|number|#|:|\-)?\s*([0-9]{10,14})/i,
  );
  if (labeledAmwb && !amwb) amwb = labeledAmwb[1];

  if (!amwb) {
    const orderDigits = orderNumber ? orderNumber.replace(/\D/g, '') : '';
    const twelveDigitMatches = blob.match(/\b(\d{12})\b/g) ?? [];
    for (const candidate of twelveDigitMatches) {
      if (orderDigits && orderDigits.includes(candidate)) continue;
      // Ignore obvious timestamps like 20261223xxxx
      if (/^20\d{2}[01]\d[0-3]\d/.test(candidate)) continue;
      amwb = candidate;
      break;
    }
  }

  return { shipmentId, trackingId, amwb };
}

function extractHiddenIdentifiers(
  text: string,
  html: string,
  orderNumber: string | null,
): HiddenIds {
  const combined = `${text}\n${html}`;
  const base = extractIdsFromTextBlob(combined, orderNumber);

  // Locate Amazon Track parcel / package URL for optional safe enrichment
  let trackUrl: string | null = null;
  const anchorRe = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html)) !== null) {
    const href = decodeHtmlEntities(m[1]).trim();
    const label = stripTags(m[2]).toLowerCase();
    const looksLikeTrack =
      label.includes('track parcel') ||
      label.includes('track package') ||
      label.includes('track shipment') ||
      /track[-_]?package|ship-track|progress-tracker/i.test(href);
    if (!looksLikeTrack) continue;

    // Also pull query params from the decoded href directly
    if (isAllowedAmazonTrackUrl(href)) {
      const fromHref = extractIdsFromTextBlob(href, orderNumber);
      if (!base.shipmentId && fromHref.shipmentId) base.shipmentId = fromHref.shipmentId;
      if (!base.trackingId && fromHref.trackingId) base.trackingId = fromHref.trackingId;
      if (!base.amwb && fromHref.amwb) base.amwb = fromHref.amwb;
      if (!trackUrl) trackUrl = href;
    }
  }

  return { ...base, trackUrl };
}

async function safelyEnrichFromTrackUrl(
  trackUrl: string,
  orderNumber: string | null,
): Promise<Omit<HiddenIds, 'trackUrl'>> {
  if (!isAllowedAmazonTrackUrl(trackUrl)) {
    return { shipmentId: null, trackingId: null, amwb: null };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TRACK_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(trackUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
      },
    });
    if (!res.ok) {
      return { shipmentId: null, trackingId: null, amwb: null };
    }
    // Check final URL too (redirects often carry trackingId / shipmentId)
    const finalUrlIds = extractIdsFromTextBlob(res.url || '', orderNumber);
    const reader = res.body?.getReader();
    let bodyText = '';
    if (reader) {
      const decoder = new TextDecoder('utf-8');
      let totalBytes = 0;
      while (totalBytes < TRACK_FETCH_MAX_BYTES) {
        const chunk = await reader.read();
        if (chunk.done) break;
        totalBytes += chunk.value.byteLength;
        bodyText += decoder.decode(chunk.value, { stream: true });
      }
      await reader.cancel().catch(() => { });
    } else {
      bodyText = (await res.text()).slice(0, TRACK_FETCH_MAX_BYTES);
    }
    const bodyIds = extractIdsFromTextBlob(bodyText, orderNumber);
    return {
      shipmentId: finalUrlIds.shipmentId || bodyIds.shipmentId,
      trackingId: finalUrlIds.trackingId || bodyIds.trackingId,
      amwb: finalUrlIds.amwb || bodyIds.amwb,
    };
  } catch {
    return { shipmentId: null, trackingId: null, amwb: null };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------
// QR / Barcode Token Normalization & Multi-Field Matching
// ---------------------------------------------------------------------

function collectJsonTokens(value: unknown, addTok: (v: unknown) => void, depth = 0): void {
  if (depth > 5 || value === null || value === undefined) return;
  if (typeof value === 'string' || typeof value === 'number') {
    addTok(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectJsonTokens(item, addTok, depth + 1);
    }
    return;
  }
  if (typeof value === 'object') {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      collectJsonTokens(entry, addTok, depth + 1);
    }
  }
}

function extractScanTokens(rawCode: string): {
  normalized: string;
  orderNumber: string | null;
  last4Digits: string[];
  tokens: string[];
} {
  let decoded = rawCode.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep raw value if percent-encoding is malformed
  }

  const normalized = decoded.replace(/\s+/g, ' ').trim();
  const compact = decoded.replace(/\s+/g, '');
  const orderMatch = normalized.match(/\b(\d{3}-\d{7}-\d{7})\b/);
  const tokenSet = new Set<string>();

  const addTok = (val: unknown) => {
    if (typeof val !== 'string' && typeof val !== 'number') return;
    const s = String(val).trim();
    if (s.length >= 4 && s.length <= 80) tokenSet.add(s);
    const digitsOnly = s.replace(/\D/g, '');
    if (digitsOnly.length >= 4 && digitsOnly.length <= 24) {
      tokenSet.add(digitsOnly);
    }
    for (const run of s.matchAll(/\d{4,}/g)) {
      tokenSet.add(run[0]);
    }
  };

  addTok(normalized);
  addTok(compact);

  // Recursive JSON QR payloads
  if (
    (normalized.startsWith('{') && normalized.endsWith('}')) ||
    (normalized.startsWith('[') && normalized.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(normalized) as unknown;
      collectJsonTokens(parsed, addTok);
    } catch {
      // Ignore invalid JSONc:\Users\HP\AppData\Local\Packages\5319275A.WhatsAppDesktop_cv1g1gvanyjgm\LocalState\sessions\9B786447562DB0A5FE1317D6B367618377FFE042\transfers\2026-52\WhatsApp Image 2026-12-25 at 9.25.50 AM.jpeg
    }
  }

  // URL query parameters & path segments
  if (/^https?:\/\//i.test(normalized)) {
    try {
      const u = new URL(normalized);
      u.searchParams.forEach((v) => addTok(v));
      u.pathname.split('/').forEach((seg) => addTok(seg));
    } catch {
      // Ignore invalid URL
    }
  }

  // Delimited chunks (keep alnum tokens len >= 4 and digit runs len >= 4)
  for (const part of normalized.split(/[|,;:/\s=&?#]+/)) {
    addTok(part);
  }

  // Explicit Amazon order/tracking/waybill regex hits
  for (const m of normalized.matchAll(/\b(\d{3}-\d{7}-\d{7}|TBA\d{8,}|1Z[A-Z0-9]{16}|\d{10,14})\b/gi)) {
    addTok(m[1]);
  }

  const last4Set = new Set<string>();
  for (const t of tokenSet) {
    if (/^\d{4}$/.test(t)) last4Set.add(t);
  }
  const pureDigits = compact.replace(/\D/g, '');
  if (pureDigits.length >= 4 && pureDigits.length <= 20) {
    last4Set.add(pureDigits.slice(-4));
  }

  return {
    normalized,
    orderNumber: orderMatch ? orderMatch[1] : null,
    last4Digits: Array.from(last4Set),
    tokens: Array.from(tokenSet),
  };
}

function extractStoredRefTokens(item: {
  qrPayload?: string | null;
  rawEmailSnippet?: string | null;
}): string[] {
  const blob = `${item.qrPayload ?? ''}\n${item.rawEmailSnippet ?? ''}`;
  if (!blob.trim()) return [];
  const refs = new Set<string>();
  for (const m of blob.matchAll(
    /(?:packageId|package_id|sellerRef|seller_ref|refId|referenceId|fnsku)["']?\s*[:=]\s*["']?([A-Za-z0-9\-_]{5,40})/gi,
  )) {
    refs.add(m[1].toLowerCase());
  }
  return Array.from(refs);
}

function sortByExpectedDateAsc<
  T extends { expectedDate: string | null; createdAt: Date },
>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const aTime = a.expectedDate ? Date.parse(a.expectedDate) : Number.NaN;
    const bTime = b.expectedDate ? Date.parse(b.expectedDate) : Number.NaN;
    const aValid = Number.isFinite(aTime);
    const bValid = Number.isFinite(bTime);
    if (aValid && bValid && aTime !== bTime) return aTime - bTime;
    if (aValid && !bValid) return -1;
    if (!aValid && bValid) return 1;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
}

// ---------------------------------------------------------------------
// Shared Inbound Email Parser & Upsert Helper
// ---------------------------------------------------------------------

interface InboundVineEmailInput {
  to?: unknown;
  from?: unknown;
  subject?: unknown;
  text?: unknown;
  html?: unknown;
}

type InboundVineEmailResult =
  | { ok: true; skipped: true }
  | { ok: true; orderNumber: string; memberCode: 'A' | 'B' | 'C' };

async function processInboundVineEmail(
  body: InboundVineEmailInput,
): Promise<InboundVineEmailResult> {
  const memberCode = resolveMemberFromToField(body.to) ?? 'A';
  const subject = typeof body.subject === 'string' ? body.subject : '';
  const rawText =
    typeof body.text === 'string' ? body.text.slice(0, MAX_EMAIL_HTML_BYTES) : '';
  const rawHtml =
    typeof body.html === 'string' ? body.html.slice(0, MAX_EMAIL_HTML_BYTES) : '';
  const text = rawText.trim() || stripTags(rawHtml);

  const orderNumber =
    extractOrderNumber(text, rawHtml) ?? extractOrderNumber(subject, '');
  if (!orderNumber) {
    return { ok: true, skipped: true };
  }

  const productTitle = extractProductTitles(subject, text, rawHtml);
  const productImageUrl = extractFirstProductImageUrl(rawHtml, productTitle);
  const expectedDate = extractExpectedDate(text);
  const recipient = extractRecipient(text);
  const ids = extractHiddenIdentifiers(text, rawHtml, orderNumber);

  let shipmentId = ids.shipmentId;
  let trackingId = ids.trackingId;
  let amwb = ids.amwb;

  if (ids.trackUrl && (!shipmentId || !trackingId || !amwb)) {
    const enriched = await safelyEnrichFromTrackUrl(ids.trackUrl, orderNumber);
    shipmentId = shipmentId || enriched.shipmentId;
    trackingId = trackingId || enriched.trackingId;
    amwb = amwb || enriched.amwb;
  }

  const rawEmailSnippet = text.replace(/\s+/g, ' ').trim().slice(0, 600) || null;

  const existing = await prisma.vineExpected.findUnique({
    where: { orderNumber },
    select: VINE_EXPECTED_SELECT,
  });

  const inboundShipToName = recipient ? recipient.trim().slice(0, 120) : null;
  const inboundDetect = detectNirmalRecipient(inboundShipToName, null, recipient);
  const inboundIsNirmal = inboundDetect.isNirmal;
  console.info(
    `[vine-nirmal-detect] order=${orderNumber} isNirmal=${inboundIsNirmal} reason=${inboundDetect.reason}`,
  );
  let savedId: string;
  let savedIsNirmal = inboundIsNirmal;
  let savedStatus = 'EXPECTED';

  if (existing) {
    const isProtected = PROTECTED_VINE_STATUSES.has(existing.status);
    savedIsNirmal = isProtected
      ? Boolean(existing.isNirmalAddress)
      : inboundShipToName || recipient
        ? inboundIsNirmal
        : Boolean(existing.isNirmalAddress);
    savedStatus = existing.status;
    const validIncomingTracking = normalizeAndValidateTrackingId(trackingId, orderNumber);
    let nextTracking = existing.trackingId;
    if (
      validIncomingTracking &&
      existing.trackingId &&
      validIncomingTracking.toLowerCase() !== existing.trackingId.toLowerCase()
    ) {
      console.warn(
        `[vine-tracking-conflict] source=inbound order=${orderNumber} existing=${existing.trackingId} incoming=${validIncomingTracking} status=${existing.status} action=KEEP_EXISTING`,
      );
    } else if (!existing.trackingId && validIncomingTracking) {
      nextTracking = validIncomingTracking;
    }

    const patch: Record<string, unknown> = {};
    if (!existing.productImageUrl && productImageUrl) patch.productImageUrl = productImageUrl;
    if (!existing.expectedDate && expectedDate) patch.expectedDate = expectedDate;
    if (!existing.expectedDelivery && expectedDate) patch.expectedDelivery = expectedDate;
    if (!existing.shipToName && inboundShipToName) patch.shipToName = inboundShipToName;
    if (savedIsNirmal !== Boolean(existing.isNirmalAddress)) patch.isNirmalAddress = savedIsNirmal;
    if ((nextTracking ?? null) !== (existing.trackingId ?? null)) patch.trackingId = nextTracking;

    if (!isProtected) {
      if ((!existing.productTitle || existing.productTitle === 'Amazon Vine Parcel') && productTitle) {
        patch.productTitle = productTitle;
      }
      if (!existing.recipient && recipient) patch.recipient = recipient;
      if (!existing.shipmentId && shipmentId) patch.shipmentId = shipmentId;
      if (!existing.amwb && amwb) patch.amwb = amwb;
      if (ids.trackUrl) patch.qrPayload = ids.trackUrl;
      if (rawEmailSnippet) patch.rawEmailSnippet = rawEmailSnippet;
    }

    if (Object.keys(patch).length === 0) {
      console.info(
        `[vine-sync-guard] existing=${existing.status} incoming order=${orderNumber} action=SKIP_STATUS_PROTECTED`,
      );
      savedId = existing.id;
    } else {
      const updatedRow = await prisma.vineExpected.update({
        where: { id: existing.id },
        data: patch,
        select: { id: true },
      });
      console.info(
        `[vine-sync-guard] existing=${existing.status} incoming order=${orderNumber} action=UPDATE_SAFE fields=${Object.keys(patch).join(',')}`,
      );
      savedId = updatedRow.id;
    }
  } else {
    const validTracking = normalizeAndValidateTrackingId(trackingId, orderNumber);
    console.info(
      `[vine-sync-guard] existing=NONE incoming order=${orderNumber} action=CREATE`,
    );
    const createdRow = await prisma.vineExpected.create({
      data: {
        memberCode,
        orderNumber,
        productTitle,
        productImageUrl,
        expectedDate,
        expectedDelivery: expectedDate,
        recipient,
        shipToName: inboundShipToName,
        isNirmalAddress: inboundIsNirmal,
        shipmentId,
        trackingId: validTracking,
        amwb,
        qrPayload: ids.trackUrl,
        rawEmailSnippet,
        status: 'EXPECTED',
      },
      select: { id: true },
    });
    savedId = createdRow.id;
  }

  if (savedIsNirmal && savedStatus === 'EXPECTED') {
    if (isOrderDelivered(null, expectedDate, rawEmailSnippet)) {
      await prisma.vineExpected.updateMany({
        where: { id: savedId, nirmalNotifiedAt: null },
        data: { nirmalNotifiedAt: new Date() },
      });
      console.info(`[vine-nirmal-skip-delivered] order=${orderNumber} source=inbound`);
    } else {
      void notifyNirmalParcelOnce(savedId).catch((err) => {
        console.warn('[vine-nirmal] inbound notify error:', err instanceof Error ? err.message : err);
      });
    }
  }

  return { ok: true, orderNumber, memberCode };
}

// ---------------------------------------------------------------------
// 0. Receiver Multi-PIN Login & Admin Receiver Management
// ---------------------------------------------------------------------

router.post('/receiver-login', async (req: Request, res: Response): Promise<void> => {
  try {
    const rawPin =
      typeof (req.body as { pin?: unknown })?.pin === 'string'
        ? (req.body as { pin: string }).pin.trim()
        : '';
    if (!rawPin) {
      res.status(401).json({ ok: false, error: 'Invalid PIN' });
      return;
    }
    const receiver = await lookupReceiverByPin(rawPin);
    if (!receiver) {
      res.status(401).json({ ok: false, error: 'Invalid PIN' });
      return;
    }
    res.json({
      ok: true,
      receiver: {
        id: receiver.id,
        name: receiver.name,
        linkedMediatorName: receiver.linkedMediatorName ?? null,
      },
    });
  } catch (err) {
    console.error('Vine receiver-login error:', err);
    res.status(500).json({ ok: false, error: 'Failed to verify receiver PIN.' });
  }
});

router.get(
  '/receivers',
  requireVineAdminOrAdminJwt,
  async (_req: Request, res: Response): Promise<void> => {
    try {
      await ensureDefaultVineReceivers();
      const rows = await prisma.vineReceiver.findMany({
        select: VINE_RECEIVER_PUBLIC_SELECT,
        orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
      });
      res.json({
        receivers: rows.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Vine list receivers error:', err);
      res.status(500).json({ error: 'Failed to load Vine receivers.' });
    }
  },
);

router.post(
  '/receivers',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const body = (req.body ?? {}) as {
        id?: string;
        name?: string;
        pin?: string;
        linkedMediatorId?: string | null;
        linkedMediatorName?: string | null;
        isActive?: boolean;
      };
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
      const linkedMediatorId =
        typeof body.linkedMediatorId === 'string' && body.linkedMediatorId.trim()
          ? body.linkedMediatorId.trim()
          : null;
      const linkedMediatorName =
        typeof body.linkedMediatorName === 'string' && body.linkedMediatorName.trim()
          ? body.linkedMediatorName.trim()
          : null;
      const isActive = typeof body.isActive === 'boolean' ? body.isActive : true;

      if (name.length < 2) {
        res.status(400).json({ error: 'Receiver name is required (min 2 chars).' });
        return;
      }

      const existing = body.id
        ? await prisma.vineReceiver.findUnique({ where: { id: body.id.trim() } })
        : await prisma.vineReceiver.findFirst({
          where: { name: { equals: name, mode: 'insensitive' } },
        });

      if (!existing && pin.length < 3) {
        res.status(400).json({ error: 'PIN is required (min 3 characters).' });
        return;
      }

      if (pin) {
        const pinOwner = await prisma.vineReceiver.findUnique({
          where: { pin },
          select: { id: true, name: true },
        });
        if (pinOwner && pinOwner.id !== existing?.id) {
          res.status(409).json({
            error: `PIN is already assigned to ${pinOwner.name}.`,
          });
          return;
        }
      }

      const saved = existing
        ? await prisma.vineReceiver.update({
          where: { id: existing.id },
          data: {
            name,
            ...(pin ? { pin } : {}),
            linkedMediatorId,
            linkedMediatorName,
            isActive,
          },
          select: VINE_RECEIVER_PUBLIC_SELECT,
        })
        : await prisma.vineReceiver.create({
          data: {
            name,
            pin,
            linkedMediatorId,
            linkedMediatorName,
            isActive,
          },
          select: VINE_RECEIVER_PUBLIC_SELECT,
        });

      res.status(existing ? 200 : 201).json({
        ok: true,
        receiver: { ...saved, createdAt: saved.createdAt.toISOString() },
      });
    } catch (err) {
      console.error('Vine upsert receiver error:', err);
      res.status(500).json({ error: 'Failed to save Vine receiver.' });
    }
  },
);

router.patch(
  '/receivers/:id/pin',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const newPin =
        typeof (req.body as { pin?: unknown })?.pin === 'string'
          ? (req.body as { pin: string }).pin.trim()
          : '';
      if (newPin.length < 3) {
        res.status(400).json({ error: 'New PIN must be at least 3 characters.' });
        return;
      }
      const existing = await prisma.vineReceiver.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!existing) {
        res.status(404).json({ error: 'Receiver not found.' });
        return;
      }
      const collision = await prisma.vineReceiver.findUnique({
        where: { pin: newPin },
        select: { id: true, name: true },
      });
      if (collision && collision.id !== id) {
        res.status(409).json({
          error: `PIN is already assigned to ${collision.name}.`,
        });
        return;
      }
      const updated = await prisma.vineReceiver.update({
        where: { id },
        data: { pin: newPin },
        select: VINE_RECEIVER_PUBLIC_SELECT,
      });
      res.json({
        ok: true,
        receiver: { ...updated, createdAt: updated.createdAt.toISOString() },
      });
    } catch (err) {
      console.error('Vine reset receiver PIN error:', err);
      res.status(500).json({ error: 'Failed to reset receiver PIN.' });
    }
  },
);

router.delete(
  '/receivers/:id',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const existing = await prisma.vineReceiver.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!existing) {
        res.status(404).json({ error: 'Receiver not found.' });
        return;
      }
      const updated = await prisma.vineReceiver.update({
        where: { id },
        data: { isActive: false },
        select: VINE_RECEIVER_PUBLIC_SELECT,
      });
      res.json({
        ok: true,
        receiver: { ...updated, createdAt: updated.createdAt.toISOString() },
      });
    } catch (err) {
      console.error('Vine disable receiver error:', err);
      res.status(500).json({ error: 'Failed to disable receiver.' });
    }
  },
);

// ---------------------------------------------------------------------
// 1. POST /api/vine-hub/inbound-email
// ---------------------------------------------------------------------

router.post(
  '/inbound-email',
  requireInboundSecret,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const result = await processInboundVineEmail(
        (req.body ?? {}) as InboundVineEmailInput,
      );
      res.status(200).json(result);
    } catch (err) {
      console.error('Vine inbound-email error:', err);
      res.status(500).json({ error: 'Failed to process inbound Vine email.' });
    }
  },
);

// ---------------------------------------------------------------------
// 1b. POST /api/vine-hub/resend-webhook (Svix-verified raw payload)
// ---------------------------------------------------------------------

router.post(
  '/resend-webhook',
  express.raw({ type: '*/*', limit: '2mb' }),
  async (req: Request, res: Response): Promise<void> => {
    const webhookSecret = (process.env.RESEND_WEBHOOK_SECRET ?? '').trim();
    if (!webhookSecret) {
      console.error('RESEND_WEBHOOK_SECRET is not configured.');
      res.status(503).json({ error: 'Resend webhook secret is not configured.' });
      return;
    }

    const svixId = getHeaderString(req, 'svix-id');
    const svixTimestamp = getHeaderString(req, 'svix-timestamp');
    const svixSignature = getHeaderString(req, 'svix-signature');
    const rawPayload = Buffer.isBuffer(req.body)
      ? req.body.toString('utf8')
      : typeof req.body === 'string'
        ? req.body
        : '';

    if (!rawPayload || !svixId || !svixTimestamp || !svixSignature) {
      res.status(400).json({ error: 'Invalid webhook signature' });
      return;
    }

    const resendClient = new Resend(process.env.RESEND_API_KEY?.trim() || undefined);

    let event: {
      type?: string;
      data?: {
        email_id?: string;
        to?: string[] | string;
        from?: string;
        subject?: string;
      };
    };

    try {
      event = resendClient.webhooks.verify({
        payload: rawPayload,
        headers: {
          id: svixId,
          timestamp: svixTimestamp,
          signature: svixSignature,
        },
        webhookSecret,
      }) as typeof event;
    } catch {
      res.status(400).json({ error: 'Invalid webhook signature' });
      return;
    }

    if (event?.type !== 'email.received') {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }

    const eventData = event.data ?? {};
    const emailId =
      typeof eventData.email_id === 'string' ? eventData.email_id.trim() : '';
    if (!emailId) {
      console.error('Vine Resend webhook missing email_id.');
      res.status(200).json({ ok: true, skipped: true });
      return;
    }

    const apiKey = (process.env.RESEND_API_KEY ?? '').trim();
    if (!apiKey) {
      console.error('RESEND_API_KEY is missing; cannot fetch received email content.');
      res.status(200).json({ ok: true, skipped: true });
      return;
    }

    try {
      const { data: emailContent, error: fetchError } =
        await resendClient.emails.receiving.get(emailId);
      if (fetchError || !emailContent) {
        console.error('Resend receiving.get failed:', fetchError ?? 'Empty response');
        res.status(200).json({ ok: true, skipped: true });
        return;
      }

      const toCandidates = [
        ...(Array.isArray(emailContent.to) ? emailContent.to : []),
        ...(Array.isArray(emailContent.received_for)
          ? emailContent.received_for
          : []),
        ...(Array.isArray(eventData.to)
          ? eventData.to
          : typeof eventData.to === 'string'
            ? [eventData.to]
            : []),
      ];

      await processInboundVineEmail({
        to: toCandidates,
        from: emailContent.from ?? eventData.from ?? '',
        subject: emailContent.subject ?? eventData.subject ?? '',
        html: emailContent.html ?? '',
        text: emailContent.text ?? '',
      });

      res.status(200).json({ ok: true });
    } catch (err) {
      console.error('Vine Resend webhook processing error:', err);
      // Return 200 to avoid endless Resend retries on transient parse/fetch failures
      res.status(200).json({ ok: true });
    }
  },
);

// ---------------------------------------------------------------------
// 1b. POST /api/vine-hub/upload-image (Admin JWT or Admin PIN)
// ---------------------------------------------------------------------

router.post(
  '/upload-image',
  requireVineAdminOrAdminJwt,
  (req: Request, res: Response, next: NextFunction): void => {
    vineImageUpload.single('image')(req, res, (err: unknown) => {
      if (err) {
        const code = (err as { code?: string })?.code;
        const status = code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        const msg =
          code === 'LIMIT_FILE_SIZE'
            ? 'Image must be 2 MB or smaller.'
            : err instanceof Error
              ? err.message
              : 'Invalid image upload.';
        res.status(status).json({ error: msg });
        return;
      }
      next();
    });
  },
  async (req: Request, res: Response): Promise<void> => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Image file is required.' });
        return;
      }
      const mime = (file.mimetype || '').toLowerCase().trim();
      if (!ALLOWED_VINE_IMAGE_MIMES.has(mime)) {
        res.status(400).json({ error: 'Only JPG, PNG, or WebP images are allowed.' });
        return;
      }
      if (file.size > MAX_STORAGE_UPLOAD_BYTES) {
        res.status(413).json({ error: 'Image must be 2 MB or smaller.' });
        return;
      }
      const url = await uploadImageToSupabase(file, 'products');
      res.json({ url, imageUrl: url });
    } catch (err) {
      const status = (err as { status?: number })?.status ?? 500;
      console.error('Vine upload-image error:', err);
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Image upload failed.',
      });
    }
  },
);

// ---------------------------------------------------------------------
// 1b. GET /api/vine-hub/extension/expected (EXT_API_KEY or Admin JWT/PIN)
//     Returns pending EXPECTED orders so the extension can safely refresh
//     delivery status / ETA / tracking / shipTo for orders older than 20 days.
// ---------------------------------------------------------------------

router.get(
  '/extension/expected',
  requireManualItemAuth,
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const rows = await prisma.vineExpected.findMany({
        where: {
          status: 'EXPECTED',
          orderNumber: { not: null },
        },
        select: {
          orderNumber: true,
          status: true,
          trackingId: true,
          expectedDelivery: true,
          expectedDate: true,
          orderDate: true,
          shipToName: true,
          productTitle: true,
          description: true,
          rawEmailSnippet: true,
          bundledItemsJson: true,
          isNirmalAddress: true,
        },
        orderBy: { createdAt: 'asc' },
      });

      const items = rows
        .filter((r) => Boolean(r.orderNumber && r.orderNumber.trim()))
        .map((r) => ({
          orderNumber: r.orderNumber!.trim(),
          asin: extractFirstAsinFromRow(r),
          status: 'EXPECTED',
          trackingId: r.trackingId ?? null,
          expectedDelivery: r.expectedDelivery ?? r.expectedDate ?? null,
          orderDate: r.orderDate ?? null,
          shipToName: r.shipToName ?? null,
          isNirmalAddress: Boolean(r.isNirmalAddress),
        }));

      res.status(200).json({
        ok: true,
        count: items.length,
        items,
      });
    } catch (err) {
      console.error('Vine extension/expected error:', err);
      res.status(500).json({ ok: false, error: 'Failed to load expected orders.' });
    }
  },
);

// ---------------------------------------------------------------------
// 1c. POST /api/vine-hub/manual-item (Admin JWT or Admin PIN)
//     PRIMARY entry point: Admin manually adds expected parcel + trackingId
// ---------------------------------------------------------------------

router.post(
  '/manual-item',
  requireManualItemAuth,
  parseOptionalVineImage,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const body = (req.body ?? {}) as {
        productTitle?: unknown;
        trackingId?: unknown;
        productImageUrl?: unknown;
        category?: unknown;
        pricingMode?: unknown;
        sellingPrice?: unknown;
        mrp?: unknown;
        available?: unknown;
        description?: unknown;
        expectedDate?: unknown;
        expectedDelivery?: unknown;
        deliveryStatus?: unknown;
        isDelivered?: unknown;
        updateOnly?: unknown;
        suppressNirmalAlert?: unknown;
        asin?: unknown;
        sourceAccount?: unknown;
        sourceAccountDisplay?: unknown;
        orderPlacedAt?: unknown;
        shipToName?: unknown;
        shipToAddress?: unknown;
        sharedBoxOrder?: unknown;
        orderDate?: unknown;
        isVine?: unknown;
        totalAmount?: unknown;
        orderTotal?: unknown;
        bundleItems?: unknown;
        ordersInPackage?: unknown;
        packageOrderNumbers?: unknown;
        note?: unknown;
        orderNumber?: unknown;
        status?: unknown;
      };

      const isExtensionRequest = Boolean(req.header('x-api-key')?.trim());
      const rawIncomingStatus =
        typeof body.status === 'string' ? body.status.trim().toUpperCase() : '';
      if (
        rawIncomingStatus &&
        rawIncomingStatus !== 'EXPECTED' &&
        (isExtensionRequest || PROTECTED_VINE_STATUSES.has(rawIncomingStatus))
      ) {
        console.warn(
          `[vine-sync-guard] existing=UNKNOWN incoming=${rawIncomingStatus} order=${typeof body.orderNumber === 'string' ? body.orderNumber.trim() : 'UNKNOWN'} action=REJECT_STATUS_TRANSITION`,
        );
        res.status(400).json({
          ok: false,
          code: 'INVALID_STATUS_TRANSITION',
          error: 'Sync endpoint cannot change order status to RECEIVED, SENT, or COMPLETED.',
        });
        return;
      }

      const providedOrderNoRaw =
        typeof body.orderNumber === 'string' && body.orderNumber.trim()
          ? body.orderNumber.trim().slice(0, 64)
          : null;
      const isAmazonOrderNo = Boolean(
        providedOrderNoRaw && /^\d{3}-\d{7}-\d{7}$/.test(providedOrderNoRaw),
      );
      const rawProductTitle =
        typeof body.productTitle === 'string'
          ? body.productTitle.trim()
          : '';
      if (!rawProductTitle) {
        res.status(400).json({ error: 'Product name is required.' });
        return;
      }
      if (isExtensionRequest && !providedOrderNoRaw) {
        res.status(400).json({
          ok: false,
          code: 'SKIPPED_AMBIGUOUS',
          error: 'orderNumber is required for extension sync.',
        });
        return;
      }
      const sanitizedTitle = sanitizeIncomingParcelTitle(
        rawProductTitle,
        isAmazonOrderNo,
      );
      if (
        (isExtensionRequest || isAmazonOrderNo) &&
        (!sanitizedTitle || isPlaceholderParcelTitle(sanitizedTitle))
      ) {
        res.status(400).json({
          error: 'Placeholder "Amazon Order Parcel" titles are not allowed from sync.',
        });
        return;
      }
      const productTitle = sanitizedTitle || 'Amazon Order Parcel';

      const rawTrackingId =
        typeof body.trackingId === 'string'
          ? body.trackingId.trim().toUpperCase().slice(0, 80)
          : '';
      let trackingId: string | null = null;
      if (rawTrackingId) {
        const validated = normalizeAndValidateTrackingId(
          rawTrackingId,
          providedOrderNoRaw,
        );
        if (!validated) {
          console.warn(
            `[vine-tracking-conflict] source=manual-item order=${providedOrderNoRaw || 'NONE'} existing=NONE incoming=${rawTrackingId} action=REJECT_INVALID_TRACKING_ID`,
          );
          res.status(400).json({
            ok: false,
            code: 'INVALID_TRACKING_ID',
            error: `Invalid tracking ID format ("${rawTrackingId}").`,
          });
          return;
        }
        trackingId = validated;
      }

      const isVineOrZeroTotal =
        body.isVine === true ||
        parseOptionalZeroTotal(body.totalAmount) ||
        parseOptionalZeroTotal(body.orderTotal) ||
        (body.sellingPrice !== undefined && parseOptionalZeroTotal(body.sellingPrice));

      const rawPricingMode =
        typeof body.pricingMode === 'string' &&
        body.pricingMode.trim().toUpperCase() === 'FIXED'
          ? 'FIXED'
          : 'REQUEST';
      const rawSelling = Number(body.sellingPrice);
      const rawMrp = Number(body.mrp);
      const rawAvailable = Number(body.available);
      const sellingPrice =
        Number.isFinite(rawSelling) && rawSelling > 0 ? rawSelling : null;
      const pricingMode =
        isVineOrZeroTotal && !sellingPrice ? 'REQUEST' : rawPricingMode;
      const mrp = Number.isFinite(rawMrp) && rawMrp > 0 ? rawMrp : null;
      const available =
        Number.isFinite(rawAvailable) && rawAvailable >= 1
          ? Math.floor(rawAvailable)
          : 1;

      if (pricingMode === 'FIXED' && (!sellingPrice || sellingPrice <= 0)) {
        res.status(400).json({
          error: 'Selling price (> 0) is required for Direct Buy mode.',
        });
        return;
      }

      const category =
        typeof body.category === 'string' && body.category.trim()
          ? body.category.trim().slice(0, 80)
          : 'Other';
      const description =
        typeof body.description === 'string' && body.description.trim()
          ? body.description.trim().slice(0, 2000)
          : null;
      let productImageUrl = sanitizeImageUrl(body.productImageUrl);
      if (req.file) {
        const uploadedUrl = await uploadImageToSupabase(req.file, 'products');
        productImageUrl = sanitizeImageUrl(uploadedUrl) ?? uploadedUrl;
      }
      const deliveryStatus =
        typeof body.deliveryStatus === 'string' && body.deliveryStatus.trim()
          ? body.deliveryStatus.trim().toUpperCase().slice(0, 40)
          : null;
      const isUpdateOnly = body.updateOnly === true;
      const suppressNirmalAlert = body.suppressNirmalAlert === true || isUpdateOnly;
      const { sourceAccount, sourceAccountDisplay } = normalizeSourceAccountInput(
        body.sourceAccount,
        body.sourceAccountDisplay,
      );
      const orderPlacedAt = parseOrderPlacedAtInput(
        body.orderPlacedAt,
        typeof body.orderDate === 'string' ? body.orderDate : null,
      );
      const incomingIsDelivered =
        body.isDelivered === true ||
        isOrderDelivered(deliveryStatus, sanitizeExpectedDate(body.expectedDelivery) ?? sanitizeExpectedDate(body.expectedDate), null);
      const incomingAsin =
        typeof body.asin === 'string' && /^[A-Z0-9]{10}$/i.test(body.asin.trim())
          ? body.asin.trim().toUpperCase()
          : null;
      const statusFallbackEta = formatDeliveryStatusFallback(deliveryStatus);
      const expectedDate = sanitizeExpectedDate(body.expectedDate) ?? statusFallbackEta;
      const expectedDelivery =
        sanitizeExpectedDate(body.expectedDelivery) ?? expectedDate;
      const shipToName =
        typeof body.shipToName === 'string' && body.shipToName.trim()
          ? body.shipToName.trim().slice(0, 120)
          : null;
      const shipToAddress =
        typeof body.shipToAddress === 'string' && body.shipToAddress.trim()
          ? body.shipToAddress.trim().slice(0, 240)
          : null;
      const isSharedBoxPayload = body.sharedBoxOrder === true;
      const rawOrderDate =
        typeof body.orderDate === 'string' && body.orderDate.trim()
          ? body.orderDate.trim().slice(0, 64)
          : null;
      const parsedOrderDateUtc = parseParcelOrderDateUtc(rawOrderDate);
      // Missing or relative/unparseable dates fallback gracefully to today so sync never drops orders.
      const orderDate =
        parsedOrderDateUtc !== null
          ? rawOrderDate
          : new Date().toISOString().slice(0, 10);
      if (
        !isUpdateOnly &&
        (isExtensionRequest || isAmazonOrderNo) &&
        !isVineOrZeroTotal &&
        parsedOrderDateUtc !== null &&
        parsedOrderDateUtc < VINE_ORDER_CUTOFF_UTC
      ) {
        res.status(200).json({
          ok: true,
          skipped: true,
          reason: 'Order placed before 23 December 2026.',
        });
        return;
      }
      const note =
        typeof body.note === 'string' && body.note.trim()
          ? body.note.trim().slice(0, 240)
          : null;
      const incomingDetect = detectNirmalRecipient(shipToName, shipToAddress, null);
      const incomingIsNirmal = incomingDetect.isNirmal;
      console.info(
        `[vine-nirmal-detect] order=${providedOrderNoRaw || 'AUTO'} isNirmal=${incomingIsNirmal} reason=${incomingDetect.reason}`,
      );
      const providedOrderNo = providedOrderNoRaw;
      const incomingBundleList = dedupeBundledItems(
        normalizeIncomingBundleItems(
          body.bundleItems,
          providedOrderNo,
          orderDate,
          (isExtensionRequest || isAmazonOrderNo) && !isVineOrZeroTotal,
        ),
      );
      const rawOrdersInPackage = Number(body.ordersInPackage);
      const packageOrderNumbers = Array.isArray(body.packageOrderNumbers)
        ? Array.from(
            new Set(
              body.packageOrderNumbers
                .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
                .map((x) => x.trim().slice(0, 64)),
            ),
          )
        : [];
      const hasPackageBundleEvidence =
        Number.isFinite(rawOrdersInPackage) &&
        rawOrdersInPackage > 1 &&
        packageOrderNumbers.length >= 2 &&
        Boolean(
          providedOrderNo &&
            packageOrderNumbers.some(
              (o) => o.toLowerCase() === providedOrderNo.toLowerCase(),
            ),
        );
      const packageIncludesOrder = (orderNo: string | null | undefined): boolean => {
        if (!hasPackageBundleEvidence || !orderNo) return false;
        const target = orderNo.trim().toLowerCase();
        return packageOrderNumbers.some((o) => o.toLowerCase() === target);
      };
      const explicitMultiBundle =
        hasPackageBundleEvidence && incomingBundleList.length > 1;

      const applyExtraBundleItems = (
        baseOwner: {
          orderNumber: string | null;
          productTitle: string;
          productImageUrl: string | null;
          available?: number | null;
          orderDate?: string | null;
          expectedDate: string | null;
          bundleCount?: number | null;
          bundledItemsJson?: string | null;
          linkedOrderNumbers?: string | null;
        },
        firstIncoming: BundledParcelItem,
        eta: string | null,
      ) => {
        let merged = buildMergedBundleData(
          baseOwner,
          firstIncoming,
          eta,
          explicitMultiBundle,
        );
        for (const extra of incomingBundleList) {
          merged = buildMergedBundleData(
            {
              ...baseOwner,
              productImageUrl: merged.productImageUrl,
              orderDate: merged.orderDate,
              expectedDate: merged.expectedDate,
              bundleCount: merged.bundleCount,
              bundledItemsJson: merged.bundledItemsJson,
              linkedOrderNumbers: merged.linkedOrderNumbers,
              available: merged.available,
            },
            extra,
            eta,
            explicitMultiBundle,
          );
        }
        return merged;
      };

      // Upsert by orderNumber when provided (never overwrite lifecycle status, never update updatedAt on no-op)
      if (providedOrderNo) {
        let existingByOrder = await prisma.vineExpected.findUnique({
          where: { orderNumber: providedOrderNo },
          select: VINE_EXPECTED_SELECT,
        });
        // Prevent re-listing an Amazon order already merged inside another row's linkedOrderNumbers (e.g. MANUAL-B7999C)
        if (!existingByOrder && isAmazonOrderNo) {
          const bundledCandidates = await prisma.vineExpected.findMany({
            where: { linkedOrderNumbers: { contains: providedOrderNo } },
            select: VINE_EXPECTED_SELECT,
            take: 10,
          });
          const matchOwner = bundledCandidates.find((c) =>
            (c.linkedOrderNumbers ?? '')
              .split(',')
              .map((s) => s.trim().toLowerCase())
              .includes(providedOrderNo.toLowerCase()),
          );
          if (matchOwner) {
            res.status(200).json({
              ok: true,
              updated: false,
              unchanged: true,
              alreadyBundled: true,
              item: serializeExpected(matchOwner),
            });
            return;
          }
        }
        if (existingByOrder) {
          const isProtectedStatus = PROTECTED_VINE_STATUSES.has(
            existingByOrder.status,
          );
          if (isUpdateOnly) {
            if (existingByOrder.status !== 'EXPECTED') {
              console.info(
                `[vine-sync-guard] existing=${existingByOrder.status} incoming order=${providedOrderNo} action=SKIP_STATUS_PROTECTED`,
              );
              res.status(200).json({
                ok: true,
                updated: false,
                unchanged: true,
                skipped: true,
                reason: `Order status is ${existingByOrder.status} (updateOnly requires EXPECTED).`,
                item: serializeExpected(existingByOrder),
              });
              return;
            }
            const storedAsin = extractFirstAsinFromRow(existingByOrder);
            if (incomingAsin && storedAsin && incomingAsin !== storedAsin) {
              console.info(
                `[vine-sync-guard] existing=${existingByOrder.status} incoming order=${providedOrderNo} action=SKIP_ASIN_MISMATCH`,
              );
              res.status(200).json({
                ok: true,
                updated: false,
                unchanged: true,
                skipped: true,
                reason: 'ASIN mismatch for existing EXPECTED order.',
                item: serializeExpected(existingByOrder),
              });
              return;
            }
          }

          let nextTrackingId = existingByOrder.trackingId;
          let trackingSkipped = false;
          let trackingConflict = false;
          const existingTrackingTrimmed = (existingByOrder.trackingId ?? '').trim();
          const existingTrackingIsWeak =
            Boolean(existingTrackingTrimmed) &&
            isLikelyShortAmazonToken(existingTrackingTrimmed);

          if (
            !trackingId &&
            isAmazonOrderNo &&
            existingByOrder.status === 'EXPECTED' &&
            existingTrackingIsWeak
          ) {
            nextTrackingId = null;
          }
          if (
            trackingId &&
            existingTrackingTrimmed &&
            !existingTrackingIsWeak &&
            trackingId.toLowerCase() !== existingTrackingTrimmed.toLowerCase()
          ) {
            // Strict no-overwrite conflict guard: keep existing non-empty valid trackingId!
            console.warn(
              `[vine-tracking-conflict] source=manual-item order=${providedOrderNo} existing=${existingTrackingTrimmed} incoming=${trackingId} status=${existingByOrder.status} action=KEEP_EXISTING`,
            );
            trackingSkipped = true;
            trackingConflict = true;
          } else if (
            trackingId &&
            (!existingTrackingTrimmed || existingTrackingIsWeak)
          ) {
            const owner = await prisma.vineExpected.findFirst({
              where: {
                trackingId: { equals: trackingId, mode: 'insensitive' },
                NOT: { id: existingByOrder.id },
              },
              select: VINE_EXPECTED_SELECT,
            });
            if (owner) {
              const ownerIsManual = /^MANUAL-/i.test(owner.orderNumber ?? '');
              const sameProduct = areTitlesSimilar(owner.productTitle, productTitle);
              const canCrossOrderBundle =
                hasPackageBundleEvidence && packageIncludesOrder(owner.orderNumber);
              // Never delete/merge when existing row is protected OR already holds a valid trackingId
              const canMergeStub =
                existingByOrder.status === 'EXPECTED' &&
                !isProtectedStatus &&
                (!existingTrackingTrimmed || existingTrackingIsWeak) &&
                (sameProduct || ownerIsManual || canCrossOrderBundle);
              if (canMergeStub) {
                const incomingTitle = !isPlaceholderParcelTitle(productTitle)
                  ? productTitle
                  : existingByOrder.productTitle;
                const incomingBundleItem: BundledParcelItem = {
                  orderNumber: providedOrderNo,
                  productTitle: incomingTitle,
                  productImageUrl:
                    productImageUrl || existingByOrder.productImageUrl || null,
                  available:
                    Number.isFinite(rawAvailable) && rawAvailable >= 1
                      ? Math.floor(rawAvailable)
                      : existingByOrder.available ?? 1,
                  orderDate: orderDate || existingByOrder.orderDate || null,
                };
                const mergedData = applyExtraBundleItems(
                  owner,
                  incomingBundleItem,
                  expectedDate ?? existingByOrder.expectedDate,
                );
                const mergedOwner = await prisma.$transaction(async (tx) => {
                  const del = await tx.vineExpected.deleteMany({
                    where: { id: existingByOrder.id, status: 'EXPECTED' },
                  });
                  if (del.count === 0) return null;
                  return tx.vineExpected.update({
                    where: { id: owner.id },
                    data: mergedData,
                    select: VINE_EXPECTED_SELECT,
                  });
                });
                if (mergedOwner) {
                  res.status(200).json({
                    ok: true,
                    updated: true,
                    bundled: true,
                    stubMerged: true,
                    trackingSkipped: false,
                    item: serializeExpected(mergedOwner),
                  });
                  return;
                }
              }

              // Multi-order in one box: distinct Amazon orders sharing a physical box keep
              // the shared trackingId without modifying the other order's trackingId.
              if (isSharedBoxPayload || (isAmazonOrderNo && !ownerIsManual && !sameProduct)) {
                nextTrackingId = trackingId;
              } else {
                console.warn(
                  `[vine-tracking-conflict] source=manual-item order=${providedOrderNo} ownerOrder=${owner.orderNumber} incoming=${trackingId} status=${existingByOrder.status} action=SKIP_TRACKING`,
                );
                trackingSkipped = true;
                trackingConflict = true;
              }
            } else {
              nextTrackingId = trackingId;
            }
          }

          const existingTitleIsBad = isRawHtmlOrCssTitle(existingByOrder.productTitle);
          const nextTitle = existingTitleIsBad
            ? productTitle || 'Amazon Order Parcel'
            : isPlaceholderParcelTitle(productTitle) &&
                !isPlaceholderParcelTitle(existingByOrder.productTitle)
              ? existingByOrder.productTitle
              : productTitle || existingByOrder.productTitle;

          const extraBundlePatch =
            incomingBundleList.length > 1
              ? applyExtraBundleItems(
                  existingByOrder,
                  {
                    orderNumber: providedOrderNo,
                    productTitle: nextTitle,
                    productImageUrl:
                      productImageUrl || existingByOrder.productImageUrl || null,
                    available:
                      Number.isFinite(rawAvailable) && rawAvailable >= 1
                        ? Math.floor(rawAvailable)
                        : existingByOrder.available ?? 1,
                    orderDate: orderDate || existingByOrder.orderDate || null,
                  },
                  expectedDate,
                )
              : null;

          const nextImageUrl =
            extraBundlePatch?.productImageUrl ||
            productImageUrl ||
            existingByOrder.productImageUrl;
          // Preserve bundled quantity unless bundle patch recomputed it
          const nextAvailable =
            extraBundlePatch?.available ??
            (existingByOrder.bundleCount > 1
              ? existingByOrder.available
              : Number.isFinite(rawAvailable) && rawAvailable >= 1
                ? Math.floor(rawAvailable)
                : existingByOrder.available);
          const nextExpectedDate = pickBetterEta(
            expectedDate,
            existingByOrder.expectedDate,
          );
          const nextExpectedDelivery =
            pickBetterEta(expectedDelivery, existingByOrder.expectedDelivery) ||
            expectedDelivery ||
            existingByOrder.expectedDelivery ||
            nextExpectedDate;
          const nextShipToName = shipToName || existingByOrder.shipToName;
          const nextShipToAddress = shipToAddress || existingByOrder.shipToAddress;
          const nextIsNirmal = isProtectedStatus
            ? Boolean(existingByOrder.isNirmalAddress)
            : shipToName || shipToAddress
              ? incomingIsNirmal
              : Boolean(existingByOrder.isNirmalAddress);
          const nextOrderDate = orderDate || existingByOrder.orderDate;
          const nextRecipient = note || existingByOrder.recipient;

          // Build minimal diff so no-op syncs never write DB or bump updatedAt.
          // Status-protected statuses (RECEIVED / SENT / COMPLETED / HANDED_OVER)
          // only fill missing safe display metadata; lifecycle, receiver, title, qty,
          // and existing non-empty trackingId are strictly immutable via sync.
          const updateData: Record<string, unknown> = {};
          if (isProtectedStatus) {
            if (!existingByOrder.productImageUrl && nextImageUrl) {
              updateData.productImageUrl = nextImageUrl;
            }
            if (!existingByOrder.expectedDate && nextExpectedDate) {
              updateData.expectedDate = nextExpectedDate;
            }
            if (!existingByOrder.expectedDelivery && nextExpectedDelivery) {
              updateData.expectedDelivery = nextExpectedDelivery;
            }
            if (!existingByOrder.shipToName && nextShipToName) {
              updateData.shipToName = nextShipToName;
            }
            if (!existingByOrder.shipToAddress && nextShipToAddress) {
              updateData.shipToAddress = nextShipToAddress;
            }
            if (!existingByOrder.trackingId && nextTrackingId) {
              updateData.trackingId = nextTrackingId;
            }
            if (!existingByOrder.sourceAccount && sourceAccount) {
              updateData.sourceAccount = sourceAccount;
              updateData.sourceAccountDisplay = sourceAccountDisplay;
            }
            if (!existingByOrder.orderPlacedAt && orderPlacedAt) {
              updateData.orderPlacedAt = orderPlacedAt;
            }
            if (!existingByOrder.asin && incomingAsin) {
              updateData.asin = incomingAsin;
            }
            if (!existingByOrder.deliveryStatus && deliveryStatus) {
              updateData.deliveryStatus = deliveryStatus;
            }
          } else {
            if (!existingByOrder.sourceAccount && sourceAccount) {
              updateData.sourceAccount = sourceAccount;
              updateData.sourceAccountDisplay = sourceAccountDisplay;
            }
            if (!existingByOrder.orderPlacedAt && orderPlacedAt) {
              updateData.orderPlacedAt = orderPlacedAt;
            }
            if (!existingByOrder.asin && incomingAsin) {
              updateData.asin = incomingAsin;
            }
            if (deliveryStatus && deliveryStatus !== existingByOrder.deliveryStatus) {
              updateData.deliveryStatus = deliveryStatus;
            }
            if (!isUpdateOnly && nextTitle !== existingByOrder.productTitle) {
              updateData.productTitle = nextTitle;
            }
            if (!isUpdateOnly && (nextImageUrl ?? null) !== (existingByOrder.productImageUrl ?? null)) {
              updateData.productImageUrl = nextImageUrl;
            }
            if (!isUpdateOnly && nextAvailable !== existingByOrder.available) {
              updateData.available = nextAvailable;
            }
            if ((nextExpectedDate ?? null) !== (existingByOrder.expectedDate ?? null)) {
              updateData.expectedDate = nextExpectedDate;
            }
            if ((nextExpectedDelivery ?? null) !== (existingByOrder.expectedDelivery ?? null)) {
              updateData.expectedDelivery = nextExpectedDelivery;
            }
            if ((nextShipToName ?? null) !== (existingByOrder.shipToName ?? null)) {
              updateData.shipToName = nextShipToName;
            }
            if ((nextShipToAddress ?? null) !== (existingByOrder.shipToAddress ?? null)) {
              updateData.shipToAddress = nextShipToAddress;
            }
            if (nextIsNirmal !== Boolean(existingByOrder.isNirmalAddress)) {
              updateData.isNirmalAddress = nextIsNirmal;
            }
            if (!isUpdateOnly && orderDate && (nextOrderDate ?? null) !== (existingByOrder.orderDate ?? null)) {
              updateData.orderDate = nextOrderDate;
            }
            if (!isUpdateOnly && extraBundlePatch) {
              if (extraBundlePatch.bundleCount !== existingByOrder.bundleCount) {
                updateData.bundleCount = extraBundlePatch.bundleCount;
              }
              if (
                (extraBundlePatch.bundledItemsJson ?? null) !==
                (existingByOrder.bundledItemsJson ?? null)
              ) {
                updateData.bundledItemsJson = extraBundlePatch.bundledItemsJson;
              }
              if (
                (extraBundlePatch.linkedOrderNumbers ?? null) !==
                (existingByOrder.linkedOrderNumbers ?? null)
              ) {
                updateData.linkedOrderNumbers = extraBundlePatch.linkedOrderNumbers;
              }
            }
            if ((nextTrackingId ?? null) !== (existingByOrder.trackingId ?? null)) {
              updateData.trackingId = nextTrackingId;
            }
            if (!isUpdateOnly && note && (nextRecipient ?? null) !== (existingByOrder.recipient ?? null)) {
              updateData.recipient = nextRecipient;
            }
          }

          if (Object.keys(updateData).length === 0) {
            console.info(
              `[vine-sync-guard] existing=${existingByOrder.status} incoming order=${providedOrderNo} action=${isProtectedStatus ? 'SKIP_STATUS_PROTECTED' : 'SKIP_NO_CHANGE'}`,
            );
            res.status(200).json({
              ok: true,
              updated: false,
              unchanged: true,
              trackingSkipped,
              ...(trackingConflict ? { trackingConflict: true } : {}),
              item: serializeExpected(existingByOrder),
            });
            return;
          }

          const updated = await prisma.vineExpected.update({
            where: { id: existingByOrder.id },
            data: updateData,
            select: VINE_EXPECTED_SELECT,
          });
          console.info(
            `[vine-sync-guard] existing=${existingByOrder.status} incoming order=${providedOrderNo} action=UPDATE_SAFE fields=${Object.keys(updateData).join(',')}`,
          );

          // Never re-alert an already-flagged Nirmal order on resync/metadata refresh,
          // and never trigger WhatsApp alerts on protected rows or old-order updateOnly refreshes.
          if (
            !suppressNirmalAlert &&
            !isProtectedStatus &&
            !existingByOrder.isNirmalAddress &&
            updated.isNirmalAddress &&
            updated.status === 'EXPECTED' &&
            !updated.nirmalNotifiedAt
          ) {
            if (
              incomingIsDelivered ||
              isOrderDelivered(deliveryStatus, updated.expectedDelivery || updated.expectedDate, null)
            ) {
              await prisma.vineExpected.updateMany({
                where: { id: updated.id, nirmalNotifiedAt: null },
                data: { nirmalNotifiedAt: new Date() },
              });
              console.info(`[vine-nirmal-skip-delivered] order=${updated.orderNumber || updated.id} source=manual-upsert`);
            } else {
              void notifyNirmalBoxOrParcels([updated.id]).catch((err) => {
                console.warn('[vine-nirmal] manual-item upsert notify error:', err instanceof Error ? err.message : err);
              });
            }
          }

          res.status(200).json({
            ok: true,
            updated: true,
            trackingSkipped,
            ...(trackingConflict ? { trackingConflict: true } : {}),
            ...(isUpdateOnly ? { updateOnly: true } : {}),
            ...(deliveryStatus ? { deliveryStatus } : {}),
            item: serializeExpected(updated),
          });
          return;
        }
      }

      if (isUpdateOnly) {
        res.status(200).json({
          ok: true,
          updated: false,
          skipped: true,
          reason: 'Old order not found in Vine Hub (updateOnly never creates rows).',
        });
        return;
      }

      // Create path: prevent cross-order auto-bundling without explicit package-bundle evidence!
      let createTrackingId = trackingId;
      let createTrackingSkipped = false;
      let collisionOwnerOrderNumber: string | null = null;
      if (trackingId) {
        const owner = await prisma.vineExpected.findFirst({
          where: { trackingId: { equals: trackingId, mode: 'insensitive' } },
          select: VINE_EXPECTED_SELECT,
        });
        if (owner) {
          if (providedOrderNo) {
            const ownerIsManual = /^MANUAL-/i.test(owner.orderNumber ?? '');
            const sameProduct = areTitlesSimilar(owner.productTitle, productTitle);
            const canCrossOrderBundle =
              hasPackageBundleEvidence && packageIncludesOrder(owner.orderNumber);

            // Multi-order in one box: allow distinct Amazon orders sharing one physical trackingId
            // instead of falsely merging or clearing trackingId (trackingId is non-unique with @@index).
            if (isSharedBoxPayload || (isAmazonOrderNo && !ownerIsManual && !sameProduct)) {
              createTrackingId = trackingId;
              createTrackingSkipped = false;
            } else if (sameProduct || ownerIsManual || canCrossOrderBundle) {
              const incomingBundleItem: BundledParcelItem = {
                orderNumber: providedOrderNo,
                productTitle,
                productImageUrl,
                available,
                orderDate,
              };
              const mergedData = applyExtraBundleItems(
                owner,
                incomingBundleItem,
                expectedDate,
              );
              const mergeChanged =
                mergedData.bundleCount !== owner.bundleCount ||
                (mergedData.bundledItemsJson ?? null) !== (owner.bundledItemsJson ?? null) ||
                (mergedData.linkedOrderNumbers ?? null) !== (owner.linkedOrderNumbers ?? null) ||
                mergedData.available !== owner.available ||
                (mergedData.expectedDate ?? null) !== (owner.expectedDate ?? null) ||
                (mergedData.productImageUrl ?? null) !== (owner.productImageUrl ?? null) ||
                (mergedData.orderDate ?? null) !== (owner.orderDate ?? null);
              if (!mergeChanged) {
                res.status(200).json({
                  ok: true,
                  updated: false,
                  unchanged: true,
                  bundled: mergedData.bundleCount > 1,
                  trackingSkipped: false,
                  item: serializeExpected(owner),
                });
                return;
              }
              const mergedOwner = await prisma.vineExpected.update({
                where: { id: owner.id },
                data: mergedData,
                select: VINE_EXPECTED_SELECT,
              });
              res.status(200).json({
                ok: true,
                updated: true,
                bundled: mergedOwner.bundleCount > 1,
                trackingSkipped: false,
                item: serializeExpected(mergedOwner),
              });
              return;
            } else {
              // Fallback safety: keep as separate row with trackingId: null if neither shared-box nor bundle-merge matched.
              console.warn(
                `Vine manual-item create: trackingId "${trackingId}" already belongs to "${owner.orderNumber}" without package-bundle evidence; creating "${providedOrderNo}" separately with trackingId=null.`,
              );
              createTrackingId = null;
              createTrackingSkipped = true;
              collisionOwnerOrderNumber = owner.orderNumber;
            }
          } else {
            res.status(409).json({
              error: `Tracking ID "${trackingId}" already exists.`,
            });
            return;
          }
        }
      }

      const createBundlePatch =
        explicitMultiBundle && incomingBundleList.length > 1
          ? applyExtraBundleItems(
              {
                orderNumber: providedOrderNo || '',
                productTitle,
                productImageUrl,
                available,
                orderDate,
                expectedDate,
                bundledItemsJson: null,
              },
              {
                orderNumber: providedOrderNo || '',
                productTitle,
                productImageUrl,
                available,
                orderDate,
              },
              expectedDate,
            )
          : null;

      const createSkipDelivered =
        incomingIsNirmal &&
        (incomingIsDelivered || isOrderDelivered(deliveryStatus, expectedDelivery || expectedDate, null));
      console.info(
        `[vine-sync-guard] existing=NONE incoming order=${providedOrderNo || 'AUTO'} action=CREATE`,
      );
      const created = await prisma.vineExpected.create({
        data: {
          memberCode: null,
          assignedToName: null,
          assignedToType: null,
          orderNumber: providedOrderNo || generateManualOrderNumber(),
          asin: incomingAsin,
          sourceAccount,
          sourceAccountDisplay,
          orderPlacedAt,
          deliveryStatus,
          productTitle,
          productImageUrl: createBundlePatch?.productImageUrl ?? productImageUrl,
          category,
          pricingMode,
          sellingPrice,
          mrp,
          available: createBundlePatch?.available ?? available,
          description,
          trackingId: createTrackingId,
          expectedDate,
          expectedDelivery,
          orderDate,
          bundleCount: createBundlePatch?.bundleCount ?? 1,
          bundledItemsJson: createBundlePatch?.bundledItemsJson ?? null,
          linkedOrderNumbers: createBundlePatch?.linkedOrderNumbers ?? null,
          recipient: note,
          shipToName,
          shipToAddress,
          isNirmalAddress: incomingIsNirmal,
          ...(createSkipDelivered ? { nirmalNotifiedAt: new Date() } : {}),
          manualEntry: true,
          status: 'EXPECTED',
        },
        select: VINE_EXPECTED_SELECT,
      });

      if (createSkipDelivered) {
        console.info(`[vine-nirmal-skip-delivered] order=${created.orderNumber || created.id} source=manual-create`);
      } else if (!suppressNirmalAlert && created.isNirmalAddress && created.status === 'EXPECTED' && !created.nirmalNotifiedAt) {
        void notifyNirmalParcelOnce(created.id).catch((err) => {
          console.warn('[vine-nirmal] manual-item create notify error:', err instanceof Error ? err.message : err);
        });
      }

      res.status(201).json({
        ok: true,
        updated: false,
        bundled: Boolean(createBundlePatch && createBundlePatch.bundleCount > 1),
        trackingSkipped: createTrackingSkipped,
        ...(collisionOwnerOrderNumber ? { collisionOwnerOrderNumber } : {}),
        item: serializeExpected(created),
      });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'P2002') {
        try {
          const dupOrderNo =
            typeof req.body?.orderNumber === 'string'
              ? req.body.orderNumber.trim()
              : '';
          const dupTracking =
            typeof req.body?.trackingId === 'string'
              ? req.body.trackingId.trim().toUpperCase()
              : '';
          const existing =
            (dupOrderNo
              ? await prisma.vineExpected.findFirst({
                  where: { orderNumber: { equals: dupOrderNo, mode: 'insensitive' } },
                  select: VINE_EXPECTED_SELECT,
                })
              : null) ??
            (dupTracking
              ? await prisma.vineExpected.findFirst({
                  where: { trackingId: { equals: dupTracking, mode: 'insensitive' } },
                  select: VINE_EXPECTED_SELECT,
                })
              : null);
          if (existing) {
            res.status(200).json({
              ok: true,
              updated: false,
              duplicate: true,
              item: serializeExpected(existing),
            });
            return;
          }
        } catch (lookupErr) {
          console.error('Vine manual-item duplicate lookup error:', lookupErr);
        }
        res.status(200).json({
          ok: true,
          updated: false,
          duplicate: true,
          message: 'Order already synced.',
        });
        return;
      }
      console.error('Vine manual-item error:', err);
      res.status(500).json({ ok: false, error: 'Failed to add manual parcel.' });
    }
  },
);

// ---------------------------------------------------------------------
// 1d. POST /api/vine-hub/manual-bulk (Admin JWT or Admin PIN)
//     Line format: Product Name | TrackingID | ExpectedDate(optional)
// ---------------------------------------------------------------------

router.post(
  '/manual-bulk',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const rawText =
        typeof (req.body as { text?: unknown })?.text === 'string'
          ? (req.body as { text: string }).text
          : '';
      const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 200);

      if (lines.length === 0) {
        res.status(400).json({ error: 'Paste at least one parcel line.' });
        return;
      }

      let created = 0;
      let skipped = 0;
      const errors: string[] = [];
      const createdItems: ReturnType<typeof serializeExpected>[] = [];

      for (let i = 0; i < lines.length; i++) {
        const lineNo = i + 1;
        const line = lines[i];
        const parts = (line.includes('|') ? line.split('|') : line.split('\t')).map(
          (p) => p.trim(),
        );
        const productTitle = (parts[0] ?? '').slice(0, 300);
        const trackingId = (parts[1] ?? '').toUpperCase().slice(0, 80);
        const expectedDate = (parts[2] ?? '').slice(0, 48) || null;

        if (!productTitle || !trackingId) {
          errors.push(
            `Line ${lineNo}: expected "Product Name | TrackingID | ExpectedDate(optional)".`,
          );
          continue;
        }

        const existing = await prisma.vineExpected.findFirst({
          where: { trackingId: { equals: trackingId, mode: 'insensitive' } },
          select: { id: true },
        });
        if (existing) {
          skipped += 1;
          continue;
        }

        try {
          const row = await prisma.vineExpected.create({
            data: {
              memberCode: null,
              assignedToName: null,
              assignedToType: null,
              orderNumber: generateManualOrderNumber(),
              productTitle,
              trackingId,
              expectedDate,
              manualEntry: true,
              status: 'EXPECTED',
            },
            select: VINE_EXPECTED_SELECT,
          });
          created += 1;
          createdItems.push(serializeExpected(row));
        } catch (err) {
          const errCode = (err as { code?: string })?.code;
          if (errCode === 'P2002') {
            skipped += 1;
          } else {
            errors.push(`Line ${lineNo}: failed to save "${trackingId}".`);
          }
        }
      }

      res.json({ created, skipped, errors, items: createdItems });
    } catch (err) {
      console.error('Vine manual-bulk error:', err);
      res.status(500).json({ error: 'Failed to process bulk import.' });
    }
  },
);

// ---------------------------------------------------------------------
// 2. GET /api/vine-hub/expected (Receiver PIN)
// ---------------------------------------------------------------------

router.get(
  '/expected',
  requireReceiverPin,
  async (req: VineRequest, res: Response): Promise<void> => {
    try {
      const { limit, skip } = parsePagination(req.query);
      const myName = (req.vineReceiver?.name ?? '').trim();
      const rawStatus =
        typeof req.query.status === 'string'
          ? req.query.status.trim().toUpperCase()
          : '';
      const validStatus =
        rawStatus === 'EXPECTED' ||
          rawStatus === 'RECEIVED' ||
          rawStatus === 'SENT' ||
          rawStatus === 'COMPLETED' ||
          rawStatus === 'HANDED_OVER'
          ? rawStatus
          : undefined;
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

      const where: Record<string, unknown> = {
        status: { not: 'MERGED_DUPLICATE' },
      };
      if (validStatus === 'EXPECTED') {
        // Shared pool: ALL unclaimed EXPECTED parcels visible to every receiver
        where.status = 'EXPECTED';
      } else if (validStatus === 'RECEIVED') {
        where.status = 'RECEIVED';
        if (myName && myName !== 'Receiver') {
          where.receivedByReceiverName = { equals: myName, mode: 'insensitive' };
        }
      } else if (validStatus === 'SENT') {
        where.status = 'SENT';
        if (myName && myName !== 'Receiver') {
          where.sentByReceiverName = { equals: myName, mode: 'insensitive' };
        }
      } else if (validStatus === 'COMPLETED') {
        where.status = { in: ['COMPLETED', 'HANDED_OVER'] };
        if (myName && myName !== 'Receiver') {
          where.receivedByReceiverName = { equals: myName, mode: 'insensitive' };
        }
      }
      if (q) {
        where.OR = [
          { productTitle: { contains: q, mode: 'insensitive' } },
          { trackingId: { contains: q, mode: 'insensitive' } },
          { orderNumber: { contains: q, mode: 'insensitive' } },
        ];
      }

      const pendingCountWhere: Record<string, unknown> = { status: 'EXPECTED' };
      const receivedCountWhere: Record<string, unknown> = { status: 'RECEIVED' };
      const sentCountWhere: Record<string, unknown> = { status: 'SENT' };
      const completedCountWhere: Record<string, unknown> = {
        status: { in: ['COMPLETED', 'HANDED_OVER'] },
      };
      if (myName && myName !== 'Receiver') {
        receivedCountWhere.receivedByReceiverName = {
          equals: myName,
          mode: 'insensitive',
        };
        sentCountWhere.sentByReceiverName = {
          equals: myName,
          mode: 'insensitive',
        };
        completedCountWhere.receivedByReceiverName = {
          equals: myName,
          mode: 'insensitive',
        };
      }

      const rawSort = String(req.query.sort ?? '').trim().toLowerCase();
      const orderBy =
        validStatus === 'RECEIVED' && rawSort !== 'orderplacedat'
          ? [{ receivedAt: 'desc' as const }, ...LEDGER_ORDER_BY]
          : validStatus === 'SENT' && rawSort !== 'orderplacedat'
            ? [{ sentAt: 'desc' as const }, ...LEDGER_ORDER_BY]
            : rawSort === 'receivedat'
              ? [{ receivedAt: 'desc' as const }, ...LEDGER_ORDER_BY]
              : LEDGER_ORDER_BY;

      const includeToday =
        String(req.query.receivedToday ?? req.query.includeToday ?? '').trim() === '1' ||
        String(req.query.receivedToday ?? req.query.includeToday ?? '').toLowerCase() === 'true';

      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const todayWhere: Record<string, unknown> = {
        status: { in: ['RECEIVED', 'SENT', 'COMPLETED', 'HANDED_OVER'] },
        receivedAt: { gte: startOfToday },
      };
      if (myName && myName !== 'Receiver') {
        todayWhere.receivedByReceiverName = {
          equals: myName,
          mode: 'insensitive',
        };
      }

      if (includeToday) {
        const todayRows = await prisma.vineExpected.findMany({
          where: todayWhere,
          select: VINE_EXPECTED_SELECT,
          orderBy: [{ receivedAt: 'desc' }],
          take: Math.min(20, limit),
        });
        res.json({
          items: todayRows.map(serializeExpected),
          total: todayRows.length,
          hasMore: false,
          counters: {
            toReceive: 0,
            sharedPending: 0,
            received: 0,
            myReceived: 0,
            sentPending: 0,
            mySent: 0,
            completed: 0,
            receivedToday: todayRows.length,
          },
        });
        return;
      }

      const [rows, total, toReceive, received, sentPending, completedCount, receivedToday] =
        await Promise.all([
          prisma.vineExpected.findMany({
            where,
            select: VINE_EXPECTED_SELECT,
            orderBy,
            take: limit,
            skip,
          }),
          prisma.vineExpected.count({ where }),
          prisma.vineExpected.count({ where: pendingCountWhere }),
          prisma.vineExpected.count({ where: receivedCountWhere }),
          prisma.vineExpected.count({ where: sentCountWhere }),
          prisma.vineExpected.count({ where: completedCountWhere }),
          prisma.vineExpected.count({ where: todayWhere }),
        ]);

      res.json({
        items: rows.map(serializeExpected),
        total,
        hasMore: skip + rows.length < total,
        counters: {
          toReceive,
          sharedPending: toReceive,
          received,
          myReceived: received,
          sentPending,
          mySent: sentPending,
          completed: completedCount,
          receivedToday,
        },
      });
    } catch (err) {
      console.error('Vine expected list error:', err);
      res.status(500).json({ error: 'Failed to load expected Vine parcels.' });
    }
  },
);

// ---------------------------------------------------------------------
// In-Memory LRU Scan Session Store (10m TTL, max 500 sessions)
// ---------------------------------------------------------------------

const SCAN_SESSION_TTL_MS = 10 * 60 * 1000;
const SCAN_SESSION_MAX = 500;

interface VineScanSession {
  id: string;
  tokens: Set<string>;
  last4Digits: Set<string>;
  orderNumbers: Set<string>;
  rawCodes: string[];
  updatedAt: number;
}

const scanSessions = new Map<string, VineScanSession>();

function sweepExpiredScanSessions(now = Date.now()): void {
  for (const [key, session] of scanSessions.entries()) {
    if (now - session.updatedAt > SCAN_SESSION_TTL_MS) {
      scanSessions.delete(key);
    }
  }
}

function getOrCreateScanSession(rawSessionId?: string): VineScanSession {
  const now = Date.now();
  sweepExpiredScanSessions(now);

  const cleanId =
    typeof rawSessionId === 'string' && rawSessionId.trim()
      ? rawSessionId.trim().slice(0, 80)
      : '';

  if (cleanId) {
    const existing = scanSessions.get(cleanId);
    if (existing && now - existing.updatedAt <= SCAN_SESSION_TTL_MS) {
      existing.updatedAt = now;
      scanSessions.delete(cleanId);
      scanSessions.set(cleanId, existing);
      return existing;
    }
  }

  const id = cleanId || crypto.randomUUID();
  const session: VineScanSession = {
    id,
    tokens: new Set<string>(),
    last4Digits: new Set<string>(),
    orderNumbers: new Set<string>(),
    rawCodes: [],
    updatedAt: now,
  };
  scanSessions.set(id, session);
  if (scanSessions.size > SCAN_SESSION_MAX) {
    const oldestKey = scanSessions.keys().next().value;
    if (oldestKey !== undefined) scanSessions.delete(oldestKey);
  }
  return session;
}

// ---------------------------------------------------------------------
// 3. POST /api/vine-hub/scan-match (Receiver PIN + session token union)
// ---------------------------------------------------------------------

const VINE_SCAN_SELECT = {
  ...VINE_EXPECTED_SELECT,
  qrPayload: true,
  rawEmailSnippet: true,
} as const;

router.post(
  '/scan-match',
  requireReceiverPin,
  async (req: VineRequest, res: Response): Promise<void> => {
    try {
      const body = (req.body ?? {}) as { code?: unknown; sessionId?: unknown };
      const rawCode = typeof body.code === 'string' ? body.code.trim() : '';
      const rawSessionId =
        typeof body.sessionId === 'string' ? body.sessionId.trim() : '';

      if (!rawCode) {
        res.status(400).json({ error: 'Scan code is required.' });
        return;
      }

      sweepExpiredScanSessions();

      const upperCode = rawCode.toUpperCase();
      const pin = getHeaderString(req, 'x-vine-receiver-pin');
      const dedupeKey = `${pin}:${rawSessionId || 'nosess'}:${upperCode}`;
      const cached = getScanCache(dedupeKey);
      if (cached !== undefined) {
        res.json(cached);
        return;
      }

      const session = getOrCreateScanSession(rawSessionId || undefined);
      const parsed = extractScanTokens(rawCode);
      if (!session.rawCodes.includes(rawCode) && session.rawCodes.length < 40) {
        session.rawCodes.push(rawCode);
      }
      if (parsed.orderNumber) {
        session.orderNumbers.add(parsed.orderNumber.toLowerCase());
      }
      for (const tok of parsed.tokens) {
        session.tokens.add(tok.toLowerCase());
      }
      for (const d4 of parsed.last4Digits) {
        session.last4Digits.add(d4);
      }

      const allItems = await prisma.vineExpected.findMany({
        where: {
          status: {
            in: ['EXPECTED', 'RECEIVED', 'SENT', 'COMPLETED', 'HANDED_OVER'],
          },
        },
        select: VINE_SCAN_SELECT,
        orderBy: [{ createdAt: 'asc' }],
        take: 300,
      });

      const tokensLower = Array.from(session.tokens);
      const orderNumbersLower = Array.from(session.orderNumbers);
      const last4List = Array.from(session.last4Digits);
      const combinedCompact = session.rawCodes
        .map((c) => c.replace(/\s+/g, '').toLowerCase())
        .join('|');
      const combinedNorm = session.rawCodes
        .map((c) => c.toLowerCase())
        .join(' | ');
      const upperCompact = upperCode.replace(/\s+/g, '');

      const scored: Array<{
        item: (typeof allItems)[number];
        score: number;
        matchedBy: string;
      }> = [];

      for (const item of allItems) {
        const trackUpper = (item.trackingId ?? '').trim().toUpperCase();
        const trackCompact = trackUpper.replace(/\s+/g, '');
        const trackLower = trackUpper.toLowerCase();
        const ordLower = (item.orderNumber ?? '').toLowerCase();
        const ordDigits = (item.orderNumber ?? '').replace(/\D/g, '');
        const last4 = ordDigits.slice(-4);
        const amwbLower = (item.amwb ?? '').trim().toLowerCase();
        const shipLower = (item.shipmentId ?? '').trim().toLowerCase();
        const sellerRefs = extractStoredRefTokens(item);
        const recipientLower = (item.recipient ?? '').trim().toLowerCase();
        const pincodeHits = recipientLower.match(/\b[1-9]\d{5}\b/g) ?? [];

        let score = 0;
        let matchedBy = 'TRACKING_TOKEN';

        // Primary Priority a: Exact Tracking ID (case-insensitive)
        if (
          trackUpper &&
          (upperCode === trackUpper ||
            upperCompact === trackCompact ||
            tokensLower.includes(trackLower))
        ) {
          score = 120;
          matchedBy = 'TRACKING_ID';
        }

        // Primary Priority b: Contains / ends-with Tracking ID or token match
        if (
          score < 105 &&
          trackCompact.length >= 4 &&
          (upperCompact.includes(trackCompact) ||
            upperCompact.endsWith(trackCompact) ||
            combinedCompact.includes(trackCompact) ||
            tokensLower.some(
              (tok) =>
                tok.length >= 5 &&
                (trackLower.includes(tok) || tok.includes(trackLower)),
            ))
        ) {
          score = 105;
          matchedBy = 'TRACKING_TOKEN';
        }

        // Legacy fallback c: Order Number / AMWB / Shipment ID / Seller Ref / Last4 / Pincode
        if (
          score === 0 &&
          ordLower &&
          !ordLower.startsWith('manual-') &&
          (orderNumbersLower.includes(ordLower) ||
            combinedNorm.includes(ordLower) ||
            (ordDigits.length >= 15 && combinedCompact.includes(ordDigits)))
        ) {
          score = 90;
          matchedBy = 'ORDER';
        }
        if (
          score === 0 &&
          amwbLower &&
          (tokensLower.includes(amwbLower) || combinedCompact.includes(amwbLower))
        ) {
          score = 88;
          matchedBy = 'AMWB';
        }
        if (
          score === 0 &&
          shipLower &&
          (tokensLower.includes(shipLower) || combinedNorm.includes(shipLower))
        ) {
          score = 85;
          matchedBy = 'SHIPMENT';
        }
        if (
          score === 0 &&
          sellerRefs.length > 0 &&
          sellerRefs.some(
            (ref) => tokensLower.includes(ref) || combinedNorm.includes(ref),
          )
        ) {
          score = 82;
          matchedBy = 'SELLER_REF';
        }
        if (
          score === 0 &&
          last4.length === 4 &&
          !ordLower.startsWith('manual-') &&
          last4List.includes(last4)
        ) {
          score = 60;
          matchedBy = 'ORDER_LAST4';
        }
        if (score === 0 && recipientLower && pincodeHits.length > 0) {
          const pinMatched = pincodeHits.some((pinCode) =>
            tokensLower.includes(pinCode) || combinedCompact.includes(pinCode),
          );
          const cityTokenMatched =
            pinMatched &&
            tokensLower.some(
              (tok) =>
                tok.length >= 4 &&
                !/^\d+$/.test(tok) &&
                recipientLower.includes(tok),
            );
          if (pinMatched && (cityTokenMatched || tokensLower.length >= 2)) {
            score = 45;
            matchedBy = 'PINCODE_MATCH';
          }
        }

        if (score > 0) {
          // Prefer EXPECTED parcels over already-received ones on ties
          const adjusted = item.status === 'EXPECTED' ? score + 5 : score;
          scored.push({ item, score: adjusted, matchedBy });
        }
      }

      scored.sort((a, b) => b.score - a.score);

      const pendingExpected = sortByExpectedDateAsc(
        allItems.filter((i) => i.status === 'EXPECTED'),
      );
      const tokensCount = session.tokens.size;

      if (scored.length > 0) {
        const bestScore = scored[0].score;
        const tiedBest = scored.filter((s) => s.score === bestScore);

        if (tiedBest.length === 1) {
          const best = tiedBest[0].item;
          const matchedBy = scored[0].matchedBy;

          // Already received / sent / completed -> report cleanly without modifying
          if (best.status !== 'EXPECTED') {
            const alreadyPayload = {
              matched: true,
              alreadyReceived: true,
              receivedAt: best.receivedAt?.toISOString() ?? null,
              receivedByReceiverName: best.receivedByReceiverName ?? null,
              assignedToName: best.assignedToName ?? null,
              sessionId: session.id,
              tokensCount,
              matchedBy,
              item: serializeExpected(best),
              candidates: [],
            };
            res.json(alreadyPayload);
            return;
          }

          // EXPECTED match -> DO NOT auto-receive; return item for popup "OK, Received"
          const matchPayload = {
            matched: true,
            alreadyReceived: false,
            sessionId: session.id,
            tokensCount,
            matchedBy,
            item: serializeExpected(best),
            candidates: [],
          };
          setScanCache(dedupeKey, matchPayload);
          res.json(matchPayload);
          return;
        }

        // Multiple tied matches -> let receiver pick (do not auto-receive wrong parcel)
        const topCandidates = sortByExpectedDateAsc(
          tiedBest.map((s) => s.item),
        ).slice(0, 5);
        const tiedPayload = {
          matched: true,
          autoReceive: false,
          alreadyReceived: false,
          sessionId: session.id,
          tokensCount,
          matchedBy: scored[0].matchedBy,
          item: serializeExpected(topCandidates[0]),
          candidates: topCandidates.map(serializeExpected),
        };
        setScanCache(dedupeKey, tiedPayload);
        res.json(tiedPayload);
        return;
      }

      const missPayload = {
        matched: false,
        sessionId: session.id,
        tokensCount,
        matchedBy: null,
        candidates: pendingExpected.slice(0, 10).map(serializeExpected),
        singleCandidate:
          pendingExpected.length === 1
            ? serializeExpected(pendingExpected[0])
            : null,
      };
      setScanCache(dedupeKey, missPayload);
      res.json(missPayload);
    } catch (err) {
      console.error('Vine scan-match error:', err);
      res.status(500).json({ error: 'Failed to match scanned label.' });
    }
  },
);

router.post(
  '/scan-session/reset',
  requireReceiverPin,
  (req: Request, res: Response): void => {
    const rawSessionId =
      typeof (req.body as { sessionId?: unknown })?.sessionId === 'string'
        ? (req.body as { sessionId: string }).sessionId.trim()
        : '';
    if (rawSessionId) {
      scanSessions.delete(rawSessionId);
    }
    res.json({ ok: true });
  },
);

// ---------------------------------------------------------------------
// 4. POST /api/vine-hub/receive/:id (Receiver PIN, idempotent)
// ---------------------------------------------------------------------

router.post(
  '/receive/:id',
  requireReceiverPin,
  async (req: VineRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const body = (req.body ?? {}) as {
        scanCode?: string;
        receivedBy?: string;
        notes?: string;
      };
      const attr = resolveReceiverAttribution(req);
      const actorName =
        attr.receiverName !== 'Receiver'
          ? attr.receiverName
          : typeof body.receivedBy === 'string' && body.receivedBy.trim()
            ? body.receivedBy.trim().slice(0, 80)
            : attr.receiverName;

      const existing = await prisma.vineExpected.findUnique({
        where: { id },
        select: VINE_EXPECTED_SELECT,
      });
      if (!existing) {
        res.status(404).json({ error: 'Expected parcel not found.' });
        return;
      }

      // Idempotent if already marked RECEIVED by this same receiver
      if (existing.status === 'RECEIVED') {
        if (
          existing.receivedByReceiverName &&
          existing.receivedByReceiverName.toLowerCase() !== actorName.toLowerCase()
        ) {
          res.status(409).json({
            error: `Already claimed by ${existing.receivedByReceiverName}.`,
            item: serializeExpected(existing),
          });
          return;
        }
        res.json(serializeExpected(existing));
        return;
      }
      if (existing.status !== 'EXPECTED') {
        res.status(400).json({
          error: `Parcel cannot be marked received from status ${existing.status}.`,
        });
        return;
      }

      const now = new Date();
      const claimResult = await prisma.$transaction(async (tx) => {
        // Atomic first-scan claim prevents two receivers claiming simultaneously
        const claimed = await tx.vineExpected.updateMany({
          where: { id: existing.id, status: 'EXPECTED' },
          data: {
            status: 'RECEIVED',
            receivedAt: now,
            receivedByReceiverId: attr.receiverId,
            receivedByReceiverName: actorName,
          },
        });
        if (claimed.count === 0) {
          const current = await tx.vineExpected.findUnique({
            where: { id: existing.id },
            select: VINE_EXPECTED_SELECT,
          });
          return { didClaim: false, row: current };
        }
        const row = await tx.vineExpected.findUnique({
          where: { id: existing.id },
          select: VINE_EXPECTED_SELECT,
        });
        if (!row) return { didClaim: false, row: null };
        await tx.vineReceivedLog.create({
          data: {
            expectedId: row.id,
            orderNumber: row.orderNumber,
            memberCode: row.memberCode,
            sourceAccount: row.sourceAccount ?? null,
            shipToName: row.shipToName ?? null,
            orderPlacedAt: row.orderPlacedAt ?? null,
            productTitle: row.productTitle,
            productImageUrl: row.productImageUrl,
            receivedBy: actorName,
            receiverId: attr.receiverId,
            receiverName: actorName,
            receivedAt: now,
            isUnknown: false,
            scanCode:
              typeof body.scanCode === 'string' && body.scanCode.trim()
                ? body.scanCode.trim().slice(0, 200)
                : row.trackingId || null,
            notes:
              typeof body.notes === 'string' && body.notes.trim()
                ? body.notes.trim().slice(0, 300)
                : null,
          },
        });
        return { didClaim: true, row };
      });

      if (!claimResult.didClaim || !claimResult.row) {
        const holder = claimResult.row?.receivedByReceiverName || 'another receiver';
        res.status(409).json({
          error: `Already claimed by ${holder}.`,
          item: claimResult.row ? serializeExpected(claimResult.row) : undefined,
        });
        return;
      }

      let updated = claimResult.row;

      // If linked to an existing Fixed Store product, do NOT create a duplicate Product.
      // Otherwise auto-publish a new Fixed Store Product using the parcel's extended fields.
      // Never leak trackingId / assignedToName / orderNumber into Product.
      // Failures here are logged silently so receiving is never blocked.
      const autoPublishEnabled =
        (process.env.VINE_AUTO_PUBLISH_ON_RECEIVE ?? 'true').trim().toLowerCase() !== 'false';
      if (updated.linkedProductId) {
        try {
          updated = await prisma.vineExpected.update({
            where: { id: updated.id },
            data: {
              publishedProductId: updated.publishedProductId || updated.linkedProductId,
              publishedAt: updated.publishedAt || new Date(),
              autoPublished: true,
            },
            select: VINE_EXPECTED_SELECT,
          });
        } catch (linkErr) {
          console.error('Vine link auto-publish update failed:', linkErr);
        }
      } else if (autoPublishEnabled && !updated.publishedProductId) {
        try {
          const isDirectFixed =
            (updated.pricingMode ?? 'REQUEST').toUpperCase() === 'FIXED' &&
            (updated.sellingPrice ?? 0) > 0;
          const offerPrice = isDirectFixed ? Number(updated.sellingPrice) : 0;
          const actualPrice = isDirectFixed
            ? Number(updated.mrp && updated.mrp > 0 ? updated.mrp : offerPrice)
            : 0;
          const stock =
            updated.available && updated.available >= 1
              ? Math.floor(updated.available)
              : 1;

          const product = await prisma.product.create({
            data: {
              catalogType: 'FIXED',
              pricingMode: isDirectFixed ? 'FIXED' : 'REQUEST',
              name: updated.productTitle,
              imageUrl: updated.productImageUrl || '',
              description: updated.description || null,
              category: updated.category || 'Other',
              available: stock,
              status: 'active',
              isVisible: true,
              brandId: null,
              actualPrice,
              offerPrice,
              dealFee: 0,
              sellerCommission: 0,
              sellerDealAmount: 0,
              adminProfit: 0,
              adminEarningType: 'COMMISSION',
              dealModel: 'COMMISSION',
              dealType: 'rating',
              dealCategory: 'STANDARD',
              dealEndsAt: null,
              reviewInstructions: '',
              sourcePlatform: '',
              sourceUrl: '',
            },
            select: { id: true },
          });
          updated = await prisma.vineExpected.update({
            where: { id: updated.id },
            data: {
              publishedProductId: product.id,
              publishedAt: new Date(),
              autoPublished: true,
            },
            select: VINE_EXPECTED_SELECT,
          });
        } catch (pubErr) {
          console.error('Vine auto-publish on receive failed:', pubErr);
        }
      }

      res.json(serializeExpected(updated));
    } catch (err) {
      console.error('Vine receive error:', err);
      res.status(500).json({ error: 'Failed to mark parcel received.' });
    }
  },
);

// ---------------------------------------------------------------------
// 5a. POST /api/vine-hub/mark-sent/:id (Receiver or Admin PIN)
//     Moves RECEIVED -> SENT (pending Admin approval); auto-hides Fixed product
// ---------------------------------------------------------------------

router.post(
  '/mark-sent/:id',
  requireReceiverOrAdminPin,
  async (req: VineRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const body = (req.body ?? {}) as {
        sentBy?: string;
        sentToName?: string;
        sentToPhone?: string;
        sentToMemberCode?: string;
        note?: string;
      };

      const existing = await prisma.vineExpected.findUnique({
        where: { id },
        select: VINE_EXPECTED_SELECT,
      });
      if (!existing) {
        res.status(404).json({ error: 'Parcel not found.' });
        return;
      }

      // Idempotent if already marked SENT
      if (existing.status === 'SENT') {
        res.json(serializeExpected(existing));
        return;
      }
      if (existing.status !== 'RECEIVED') {
        res.status(400).json({
          error: 'Only received parcels can be marked Sent / Gone.',
        });
        return;
      }

      const isAdminCaller = Boolean(req.isVineAdmin);
      const attr = isAdminCaller
        ? { receiverId: null as string | null, receiverName: 'Admin' }
        : resolveReceiverAttribution(req);
      const sentBy =
        !isAdminCaller && attr.receiverName !== 'Receiver'
          ? attr.receiverName
          : (typeof body.sentBy === 'string' && body.sentBy.trim()
            ? body.sentBy.trim().slice(0, 80)
            : getHeaderString(req, 'x-vine-actor').slice(0, 80)) ||
          attr.receiverName;

      // Only the current holder (or Admin override) may mark Sent / Gone
      if (
        !isAdminCaller &&
        existing.receivedByReceiverName &&
        attr.receiverName &&
        attr.receiverName !== 'Receiver' &&
        existing.receivedByReceiverName.toLowerCase() !== attr.receiverName.toLowerCase()
      ) {
        res.status(403).json({
          error: `Only ${existing.receivedByReceiverName} (current holder) or Admin can mark this sent.`,
        });
        return;
      }

      const sentToMemberCode = normalizeMemberCode(body.sentToMemberCode);
      const sentToName =
        typeof body.sentToName === 'string' && body.sentToName.trim()
          ? body.sentToName.trim().slice(0, 120)
          : 'Gone';
      const sentToPhone =
        typeof body.sentToPhone === 'string' && body.sentToPhone.trim()
          ? body.sentToPhone.trim().slice(0, 24)
          : null;
      const now = new Date();

      const updated = await prisma.$transaction(async (tx) => {
        // Auto-hide from Fixed Store if previously published; keep publishedProductId for traceability
        if (existing.publishedProductId) {
          await tx.product.updateMany({
            where: { id: existing.publishedProductId },
            data: { isVisible: false },
          });
        }
        const row = await tx.vineExpected.update({
          where: { id: existing.id },
          data: {
            status: 'SENT',
            sentAt: now,
            sentBy,
            sentByReceiverId: attr.receiverId,
            sentByReceiverName: sentBy,
            sentToName,
            sentToPhone,
            sentToMemberCode,
          },
          select: VINE_EXPECTED_SELECT,
        });
        if (typeof body.note === 'string' && body.note.trim()) {
          await tx.vineReceivedLog.create({
            data: {
              expectedId: row.id,
              orderNumber: row.orderNumber,
              memberCode: row.memberCode,
              productTitle: row.productTitle,
              productImageUrl: row.productImageUrl,
              receivedBy: sentBy,
              receiverId: attr.receiverId,
              receiverName: sentBy,
              receivedAt: now,
              isUnknown: false,
              notes: `Marked Sent: ${body.note.trim().slice(0, 280)}`,
            },
          });
        }
        return row;
      });

      res.json(serializeExpected(updated));
    } catch (err) {
      console.error('Vine mark-sent error:', err);
      res.status(500).json({ error: 'Failed to mark parcel Sent / Gone.' });
    }
  },
);

// ---------------------------------------------------------------------
// 5b. POST /api/vine-hub/approve-sent/:id (Admin PIN)
//     Moves SENT -> COMPLETED
// ---------------------------------------------------------------------

router.post(
  '/approve-sent/:id',
  requireVineAdminOrAdminJwt,
  async (req: VineRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const body = (req.body ?? {}) as { approvedBy?: string };

      const existing = await prisma.vineExpected.findUnique({
        where: { id },
        select: VINE_EXPECTED_SELECT,
      });
      if (!existing) {
        res.status(404).json({ error: 'Parcel not found.' });
        return;
      }
      if (existing.status === 'COMPLETED') {
        res.json(serializeExpected(existing));
        return;
      }
      if (existing.status !== 'SENT') {
        res.status(400).json({
          error: 'Only Sent parcels awaiting approval can be approved.',
        });
        return;
      }

      const now = new Date();
      const approvedBy =
        typeof body.approvedBy === 'string' && body.approvedBy.trim()
          ? body.approvedBy.trim().slice(0, 80)
          : req.user?.name || 'Admin';

      const updated = await prisma.vineExpected.update({
        where: { id: existing.id },
        data: {
          status: 'COMPLETED',
          approvedAt: now,
          approvedBy,
          handedOverAt: existing.sentAt ?? now,
        },
        select: VINE_EXPECTED_SELECT,
      });

      res.json(serializeExpected(updated));
    } catch (err) {
      console.error('Vine approve-sent error:', err);
      res.status(500).json({ error: 'Failed to approve sent parcel.' });
    }
  },
);

// ---------------------------------------------------------------------
// 5c. POST /api/vine-hub/reject-sent/:id (Admin PIN)
//     Reverts SENT -> RECEIVED and logs rejection reason
// ---------------------------------------------------------------------

router.post(
  '/reject-sent/:id',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const body = (req.body ?? {}) as { reason?: string; note?: string };

      const existing = await prisma.vineExpected.findUnique({
        where: { id },
        select: VINE_EXPECTED_SELECT,
      });
      if (!existing) {
        res.status(404).json({ error: 'Parcel not found.' });
        return;
      }
      if (existing.status !== 'SENT') {
        res.status(400).json({
          error: 'Only Sent parcels awaiting approval can be reverted.',
        });
        return;
      }

      const reason =
        typeof body.reason === 'string' && body.reason.trim()
          ? body.reason.trim().slice(0, 300)
          : typeof body.note === 'string' && body.note.trim()
            ? body.note.trim().slice(0, 300)
            : 'Reverted by Admin';

      const updated = await prisma.$transaction(async (tx) => {
        const row = await tx.vineExpected.update({
          where: { id: existing.id },
          data: {
            status: 'RECEIVED',
            sentAt: null,
            sentBy: null,
            sentToName: null,
            sentToPhone: null,
            sentToMemberCode: null,
            approvedAt: null,
            approvedBy: null,
            handedOverAt: null,
          },
          select: VINE_EXPECTED_SELECT,
        });
        await tx.vineReceivedLog.create({
          data: {
            expectedId: row.id,
            orderNumber: row.orderNumber,
            memberCode: row.memberCode,
            sourceAccount: row.sourceAccount ?? null,
            shipToName: row.shipToName ?? null,
            orderPlacedAt: row.orderPlacedAt ?? null,
            productTitle: row.productTitle,
            productImageUrl: row.productImageUrl,
            receivedBy: 'Admin',
            receivedAt: new Date(),
            isUnknown: false,
            notes: `Sent rejected/reverted: ${reason}`,
          },
        });
        return row;
      });

      res.json(serializeExpected(updated));
    } catch (err) {
      console.error('Vine reject-sent error:', err);
      res.status(500).json({ error: 'Failed to revert sent parcel.' });
    }
  },
);

// ---------------------------------------------------------------------
// 5d. POST /api/vine-hub/handover/:id (Legacy Admin PIN handover)
// ---------------------------------------------------------------------

router.post(
  '/handover/:id',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const existing = await prisma.vineExpected.findUnique({
        where: { id },
        select: VINE_EXPECTED_SELECT,
      });
      if (!existing) {
        res.status(404).json({ error: 'Parcel not found.' });
        return;
      }
      if (existing.status === 'HANDED_OVER') {
        res.json(serializeExpected(existing));
        return;
      }
      if (existing.status !== 'RECEIVED') {
        res.status(400).json({
          error: 'Only received parcels can be marked handed over.',
        });
        return;
      }

      const updated = await prisma.vineExpected.update({
        where: { id: existing.id },
        data: { status: 'HANDED_OVER', handedOverAt: new Date() },
        select: VINE_EXPECTED_SELECT,
      });
      res.json(serializeExpected(updated));
    } catch (err) {
      console.error('Vine handover error:', err);
      res.status(500).json({ error: 'Failed to mark parcel handed over.' });
    }
  },
);

// ---------------------------------------------------------------------
// 6. POST /api/vine-hub/unknown (Receiver PIN)
// ---------------------------------------------------------------------

router.post(
  '/unknown',
  requireReceiverPin,
  async (req: VineRequest, res: Response): Promise<void> => {
    try {
      const body = (req.body ?? {}) as {
        note?: string;
        memberCode?: string;
        scanCode?: string;
      };
      const attr = resolveReceiverAttribution(req);
      const memberCode = normalizeMemberCode(body.memberCode);
      const scanCode =
        typeof body.scanCode === 'string' && body.scanCode.trim()
          ? body.scanCode.trim().slice(0, 200)
          : null;
      const notes =
        typeof body.note === 'string' && body.note.trim()
          ? body.note.trim().slice(0, 500)
          : null;

      const created = await prisma.vineReceivedLog.create({
        data: {
          memberCode,
          scanCode,
          notes,
          isUnknown: true,
          receivedBy: attr.receiverName,
          receiverId: attr.receiverId,
          receiverName: attr.receiverName,
        },
        select: VINE_LOG_SELECT,
      });

      res.status(201).json({ ok: true, log: created });
    } catch (err) {
      console.error('Vine unknown tray error:', err);
      res.status(500).json({ error: 'Failed to save unknown parcel.' });
    }
  },
);

// ---------------------------------------------------------------------
// 7. GET /api/vine-hub/list (Admin PIN)
// ---------------------------------------------------------------------

router.get(
  '/list',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { limit, skip } = parsePagination(req.query);
      const holderFilter =
        typeof req.query.holder === 'string'
          ? req.query.holder.trim()
          : '';
      const rawStatus =
        typeof req.query.status === 'string'
          ? req.query.status.trim().toUpperCase()
          : '';
      const validStatus =
        rawStatus === 'EXPECTED' ||
          rawStatus === 'RECEIVED' ||
          rawStatus === 'SENT' ||
          rawStatus === 'COMPLETED' ||
          rawStatus === 'HANDED_OVER'
          ? rawStatus
          : undefined;
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

      const where: Record<string, unknown> = {
        status: { not: 'MERGED_DUPLICATE' },
      };
      if (holderFilter) {
        where.receivedByReceiverName = { equals: holderFilter, mode: 'insensitive' };
      }
      if (validStatus === 'COMPLETED') {
        where.status = { in: ['COMPLETED', 'HANDED_OVER'] };
      } else if (validStatus) {
        where.status = validStatus;
      }
      if (q) {
        where.OR = [
          { orderNumber: { contains: q, mode: 'insensitive' } },
          { productTitle: { contains: q, mode: 'insensitive' } },
          { receivedByReceiverName: { contains: q, mode: 'insensitive' } },
          { amwb: { contains: q, mode: 'insensitive' } },
          { trackingId: { contains: q, mode: 'insensitive' } },
          { shipmentId: { contains: q, mode: 'insensitive' } },
          { sentToName: { contains: q, mode: 'insensitive' } },
        ];
      }

      const sourceAcctFilter = String(req.query.sourceAccount ?? '').trim().toLowerCase();
      if (sourceAcctFilter && ['rajat', 'vikas', 'satyendra'].includes(sourceAcctFilter)) {
        where.sourceAccount = sourceAcctFilter;
      }
      const listSort = String(req.query.sort ?? '').trim().toLowerCase();
      const listOrderBy =
        listSort === 'receivedat'
          ? [{ receivedAt: 'desc' as const }, ...LEDGER_ORDER_BY]
          : LEDGER_ORDER_BY;
      const [
        rows,
        total,
        inDelivery,
        receivedAtHub,
        sentPendingApproval,
        completed,
        unknownCount,
        unknownLogs,
        receiversList,
        publishedRows,
      ] = await Promise.all([
        prisma.vineExpected.findMany({
          where,
          select: VINE_EXPECTED_SELECT,
          orderBy: listOrderBy,
          take: limit,
          skip,
        }),
        prisma.vineExpected.count({ where }),
        prisma.vineExpected.count({ where: { status: 'EXPECTED' } }),
        prisma.vineExpected.count({ where: { status: 'RECEIVED' } }),
        prisma.vineExpected.count({ where: { status: 'SENT' } }),
        prisma.vineExpected.count({
          where: { status: { in: ['COMPLETED', 'HANDED_OVER'] } },
        }),
        prisma.vineReceivedLog.count({ where: { isUnknown: true } }),
        prisma.vineReceivedLog.findMany({
          where: { isUnknown: true },
          select: VINE_LOG_SELECT,
          orderBy: { receivedAt: 'desc' },
          take: 50,
        }),
        prisma.vineReceiver.findMany({
          select: {
            id: true,
            name: true,
            linkedMediatorId: true,
            linkedMediatorName: true,
          },
        }),
        prisma.vineExpected.findMany({
          where: { publishedProductId: { not: null } },
          select: { publishedProductId: true },
        }),
      ]);

      const receiverMap = new Map(receiversList.map((r) => [r.id, r]));
      const items = rows.map((row) => {
        const serialized = serializeExpected(row);
        const recInfo = row.receivedByReceiverId
          ? receiverMap.get(row.receivedByReceiverId)
          : undefined;
        const sentInfo = row.sentByReceiverId
          ? receiverMap.get(row.sentByReceiverId)
          : undefined;
        const linkedMediatorId =
          sentInfo?.linkedMediatorId ?? recInfo?.linkedMediatorId ?? null;
        const linkedMediatorName =
          sentInfo?.linkedMediatorName ?? recInfo?.linkedMediatorName ?? null;
        return {
          ...serialized,
          receivedByLinkedMediatorId: recInfo?.linkedMediatorId ?? null,
          receivedByLinkedMediatorName: recInfo?.linkedMediatorName ?? null,
          sentByLinkedMediatorId: sentInfo?.linkedMediatorId ?? null,
          sentByLinkedMediatorName: sentInfo?.linkedMediatorName ?? null,
          linkedMediatorId,
          linkedMediatorName,
        };
      });
      const publishedProductIds = Array.from(
        new Set(
          publishedRows
            .map((r) => r.publishedProductId)
            .filter((id): id is string => Boolean(id)),
        ),
      );
      const holderSet = new Set<string>();
      for (const r of receiversList) {
        if (r.name?.trim()) holderSet.add(r.name.trim());
      }
      for (const item of items) {
        if (item.receivedByReceiverName?.trim()) {
          holderSet.add(item.receivedByReceiverName.trim());
        }
      }
      const holders = Array.from(holderSet).sort((a, b) => a.localeCompare(b));
      res.json({
        items,
        total,
        hasMore: skip + items.length < total,
        publishedProductIds,
        holders,
        counters: {
          pending: inDelivery,
          inDelivery,
          received: receivedAtHub,
          receivedAtHub,
          sentPendingApproval,
          completed,
          handedOver: completed,
          unknown: unknownCount,
        },
        grouped: {
          inDelivery: items.filter((i) => i.status === 'EXPECTED'),
          receivedAtHub: items.filter((i) => i.status === 'RECEIVED'),
          sentPendingApproval: items.filter((i) => i.status === 'SENT'),
          completed: items.filter(
            (i) => i.status === 'COMPLETED' || i.status === 'HANDED_OVER',
          ),
          handedOver: items.filter(
            (i) => i.status === 'COMPLETED' || i.status === 'HANDED_OVER',
          ),
        },
        unknownLogs: unknownLogs.map((l) => ({
          ...l,
          receivedAt: l.receivedAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Vine admin list error:', err);
      res.status(500).json({ error: 'Failed to load Vine Hub records.' });
    }
  },
);

// ---------------------------------------------------------------------
// 7b. GET /api/vine-hub/by-person (Admin JWT or Admin PIN)
//     Grouped summary per assigned/holding person
// ---------------------------------------------------------------------

router.get(
  '/by-person',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const nameFilter =
        typeof req.query.name === 'string'
          ? req.query.name.trim().toLowerCase()
          : '';

      const [rows, receivers] = await Promise.all([
        prisma.vineExpected.findMany({
          select: VINE_EXPECTED_SELECT,
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
          take: 500,
        }),
        prisma.vineReceiver.findMany({
          where: { isActive: true },
          select: { id: true, name: true, linkedMediatorName: true },
          orderBy: { name: 'asc' },
        }),
      ]);

      interface PersonBucket {
        name: string;
        pending: number;
        receivedHeld: number;
        sentPending: number;
        completed: number;
        items: ReturnType<typeof serializeExpected>[];
      }

      const buckets = new Map<string, PersonBucket>();
      const getBucket = (displayName: string): PersonBucket => {
        const clean = displayName.trim() || 'Unassigned';
        const key = clean.toLowerCase();
        const existing = buckets.get(key);
        if (existing) return existing;
        const created: PersonBucket = {
          name: clean,
          pending: 0,
          receivedHeld: 0,
          sentPending: 0,
          completed: 0,
          items: [],
        };
        buckets.set(key, created);
        return created;
      };

      for (const r of receivers) {
        if (r.name?.trim()) getBucket(r.name);
      }

      const unclaimedItems: ReturnType<typeof serializeExpected>[] = [];

      for (const row of rows) {
        const serialized = serializeExpected(row);
        if (row.status === 'EXPECTED') {
          unclaimedItems.push(serialized);
          continue;
        }
        const holderName = row.receivedByReceiverName?.trim() || 'Unknown Holder';
        const bucket = getBucket(holderName);
        if (row.status === 'RECEIVED') bucket.receivedHeld += 1;
        else if (row.status === 'SENT') bucket.sentPending += 1;
        else bucket.completed += 1;
        bucket.items.push(serialized);
      }

      let people = Array.from(buckets.values()).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      if (nameFilter) {
        people = people.filter((p) => p.name.toLowerCase() === nameFilter);
      }

      res.json({
        unclaimed: {
          count: unclaimedItems.length,
          items: unclaimedItems,
        },
        people,
      });
    } catch (err) {
      console.error('Vine by-person error:', err);
      res.status(500).json({ error: 'Failed to load per-person Vine summary.' });
    }
  },
);

// Helper: Admin manually converts an unknown tray log into VineExpected
router.post(
  '/unknown/:logId/assign',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const logId = String(req.params.logId ?? '').trim();
      const body = (req.body ?? {}) as {
        assignedToName?: string;
        memberCode?: string;
        orderNumber?: string;
        trackingId?: string;
        productTitle?: string;
        amwb?: string;
        markReceived?: boolean;
      };

      const assignedToName = (body.assignedToName ?? '').trim().slice(0, 80);
      const rawTrackingId = (body.trackingId ?? '').trim().toUpperCase();
      const orderNumber =
        (body.orderNumber ?? '').trim() || generateManualOrderNumber();
      const productTitle = (body.productTitle ?? '').trim();
      if (!productTitle) {
        res.status(400).json({ error: 'Product Title is required.' });
        return;
      }

      const log = await prisma.vineReceivedLog.findUnique({
        where: { id: logId },
        select: VINE_LOG_SELECT,
      });
      if (!log || !log.isUnknown) {
        res.status(404).json({ error: 'Unknown log entry not found.' });
        return;
      }

      const trackingId =
        rawTrackingId || (log.scanCode ? log.scanCode.trim().toUpperCase().slice(0, 80) : null);

      if (trackingId) {
        const dup = await prisma.vineExpected.findFirst({
          where: { trackingId: { equals: trackingId, mode: 'insensitive' } },
          select: { id: true },
        });
        if (dup) {
          res.status(409).json({
            error: `Tracking ID "${trackingId}" already exists.`,
          });
          return;
        }
      }

      const status = body.markReceived ? 'RECEIVED' : 'EXPECTED';
      const now = new Date();
      const saved = await prisma.$transaction(async (tx) => {
        const expected = await tx.vineExpected.upsert({
          where: { orderNumber },
          update: {
            assignedToName: assignedToName || undefined,
            productTitle,
            trackingId: trackingId || undefined,
            amwb: (body.amwb ?? '').trim() || undefined,
          },
          create: {
            memberCode: null,
            assignedToName: assignedToName || log.receiverName || 'Unassigned',
            assignedToType: 'PERSON',
            orderNumber,
            productTitle,
            trackingId,
            amwb: (body.amwb ?? '').trim() || null,
            qrPayload: log.scanCode,
            manualEntry: true,
            status,
            receivedAt: status === 'RECEIVED' ? now : null,
          },
          select: VINE_EXPECTED_SELECT,
        });
        await tx.vineReceivedLog.update({
          where: { id: log.id },
          data: {
            isUnknown: false,
            expectedId: expected.id,
            orderNumber: expected.orderNumber,
            memberCode: expected.memberCode,
            productTitle: expected.productTitle,
          },
        });
        return expected;
      });

      res.json({ ok: true, item: serializeExpected(saved) });
    } catch (err) {
      console.error('Vine assign unknown error:', err);
      res.status(500).json({ error: 'Failed to assign unknown parcel.' });
    }
  },
);

// ---------------------------------------------------------------------
// 10. DELETE /api/vine-hub/item/:id (Admin PIN, requires confirm=true)
// ---------------------------------------------------------------------

router.delete(
  '/item/:id',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const body = (req.body ?? {}) as {
        confirm?: unknown;
        hideProduct?: unknown;
        deleteProduct?: unknown;
      };
      const isConfirmed =
        body.confirm === true ||
        String(req.query.confirm ?? '').toLowerCase() === 'true';
      if (!isConfirmed) {
        res.status(400).json({
          error: 'Explicit confirmation (confirm=true) is required to delete.',
        });
        return;
      }

      const shouldHideProduct =
        body.hideProduct === true ||
        body.deleteProduct === true ||
        String(req.query.hideProduct ?? '').toLowerCase() === 'true' ||
        String(req.query.deleteProduct ?? '').toLowerCase() === 'true';

      const existing = await prisma.vineExpected.findUnique({
        where: { id },
        select: { id: true, publishedProductId: true },
      });
      if (!existing) {
        res.status(404).json({ error: 'Vine item not found.' });
        return;
      }

      await prisma.$transaction(async (tx) => {
        // Soft-hide ShopVault Product only — never hard-delete to protect order history
        if (shouldHideProduct && existing.publishedProductId) {
          await tx.product.updateMany({
            where: { id: existing.publishedProductId },
            data: { isVisible: false },
          });
        }
        await tx.vineReceivedLog.deleteMany({
          where: { expectedId: existing.id },
        });
        await tx.vineExpected.delete({ where: { id: existing.id } });
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Vine delete item error:', err);
      res.status(500).json({ error: 'Failed to delete Vine item.' });
    }
  },
);

// ---------------------------------------------------------------------
// 11. DELETE /api/vine-hub/log/:id (Admin PIN, requires confirm=true)
// ---------------------------------------------------------------------

router.delete(
  '/log/:id',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const body = (req.body ?? {}) as { confirm?: unknown };
      const isConfirmed =
        body.confirm === true ||
        String(req.query.confirm ?? '').toLowerCase() === 'true';
      if (!isConfirmed) {
        res.status(400).json({
          error: 'Explicit confirmation (confirm=true) is required to delete.',
        });
        return;
      }

      const log = await prisma.vineReceivedLog.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!log) {
        res.status(404).json({ error: 'Log entry not found.' });
        return;
      }
      await prisma.vineReceivedLog.delete({ where: { id: log.id } });
      res.json({ ok: true });
    } catch (err) {
      console.error('Vine delete log error:', err);
      res.status(500).json({ error: 'Failed to delete log entry.' });
    }
  },
);

// Helper: Admin deletes an unknown tray log (legacy alias)
router.delete(
  '/unknown/:logId',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const logId = String(req.params.logId ?? '').trim();
      const log = await prisma.vineReceivedLog.findUnique({
        where: { id: logId },
        select: { id: true, isUnknown: true },
      });
      if (!log || !log.isUnknown) {
        res.status(404).json({ error: 'Unknown log entry not found.' });
        return;
      }
      await prisma.vineReceivedLog.delete({ where: { id: log.id } });
      res.json({ ok: true });
    } catch (err) {
      console.error('Vine delete unknown error:', err);
      res.status(500).json({ error: 'Failed to delete unknown log entry.' });
    }
  },
);

// ---------------------------------------------------------------------
// 8. POST /api/vine-hub/publish/:id (Admin PIN, RECEIVED-only, idempotent)
// ---------------------------------------------------------------------

router.post(
  '/publish/:id',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const existing = await prisma.vineExpected.findUnique({
        where: { id },
        select: VINE_EXPECTED_SELECT,
      });
      if (!existing) {
        res.status(404).json({ error: 'Parcel not found.' });
        return;
      }
      if (existing.status !== 'RECEIVED') {
        res.status(400).json({ error: 'Only received items can be published' });
        return;
      }
      if (existing.publishedProductId) {
        res.json({ ok: true, productId: existing.publishedProductId });
        return;
      }
      if (existing.linkedProductId) {
        await prisma.vineExpected.update({
          where: { id: existing.id },
          data: {
            publishedProductId: existing.linkedProductId,
            publishedAt: new Date(),
          },
        });
        res.json({ ok: true, productId: existing.linkedProductId });
        return;
      }

      const isDirectFixed =
        (existing.pricingMode ?? 'REQUEST').toUpperCase() === 'FIXED' &&
        (existing.sellingPrice ?? 0) > 0;
      const offerPrice = isDirectFixed ? Number(existing.sellingPrice) : 0;
      const actualPrice = isDirectFixed
        ? Number(existing.mrp && existing.mrp > 0 ? existing.mrp : offerPrice)
        : 0;
      const stock =
        existing.available && existing.available >= 1
          ? Math.floor(existing.available)
          : 1;

      const published = await prisma.$transaction(async (tx) => {
        const product = await tx.product.create({
          data: {
            catalogType: 'FIXED',
            pricingMode: isDirectFixed ? 'FIXED' : 'REQUEST',
            name: existing.productTitle,
            imageUrl: existing.productImageUrl || '',
            description: existing.description || null,
            category: existing.category || 'Other',
            available: stock,
            status: 'active',
            isVisible: true,
            brandId: null,
            actualPrice,
            offerPrice,
            dealFee: 0,
            sellerCommission: 0,
            sellerDealAmount: 0,
            adminProfit: 0,
            adminEarningType: 'COMMISSION',
            dealModel: 'COMMISSION',
            dealType: 'rating',
            dealCategory: 'STANDARD',
            dealEndsAt: null,
            reviewInstructions: '',
            sourcePlatform: '',
            sourceUrl: '',
          },
          select: { id: true },
        });

        await tx.vineExpected.update({
          where: { id: existing.id },
          data: {
            publishedProductId: product.id,
            publishedAt: new Date(),
          },
        });

        return product.id;
      });

      res.json({ ok: true, productId: published });
    } catch (err) {
      console.error('Vine publish error:', err);
      res.status(500).json({ error: 'Failed to publish to Fixed Store.' });
    }
  },
);

// ---------------------------------------------------------------------
// 9. POST /api/vine-hub/unpublish/:id (Admin PIN)
// ---------------------------------------------------------------------

router.post(
  '/unpublish/:id',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const existing = await prisma.vineExpected.findUnique({
        where: { id },
        select: VINE_EXPECTED_SELECT,
      });
      if (!existing) {
        res.status(404).json({ error: 'Parcel not found.' });
        return;
      }

      await prisma.$transaction(async (tx) => {
        if (existing.publishedProductId) {
          await tx.product.updateMany({
            where: { id: existing.publishedProductId },
            data: { isVisible: false },
          });
        }
        await tx.vineExpected.update({
          where: { id: existing.id },
          data: { publishedProductId: null, publishedAt: null },
        });
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Vine unpublish error:', err);
      res.status(500).json({ error: 'Failed to unpublish product.' });
    }
  },
);

// ---------------------------------------------------------------------
// 12. GET /api/vine-hub/fixed-store-products (Admin JWT or Admin PIN)
//     Lists all catalogType="FIXED" products + any linked Vine tracking
// ---------------------------------------------------------------------

router.get(
  '/fixed-store-products',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { limit, skip } = parsePagination(req.query);
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const filter =
        typeof req.query.filter === 'string'
          ? req.query.filter.trim().toLowerCase()
          : 'all';

      const where: Record<string, unknown> = { catalogType: 'FIXED' };
      if (filter === 'active') where.isVisible = true;
      else if (filter === 'hidden') where.isVisible = false;
      if (q) {
        where.OR = [
          { name: { contains: q, mode: 'insensitive' } },
          { category: { contains: q, mode: 'insensitive' } },
        ];
      }

      const [products, vineLinks] = await Promise.all([
        prisma.product.findMany({
          where,
          select: {
            id: true,
            name: true,
            imageUrl: true,
            category: true,
            pricingMode: true,
            offerPrice: true,
            actualPrice: true,
            available: true,
            isVisible: true,
            status: true,
            description: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
          take: 500,
        }),
        prisma.vineExpected.findMany({
          where: {
            OR: [
              { linkedProductId: { not: null } },
              { publishedProductId: { not: null } },
            ],
          },
          select: {
            id: true,
            linkedProductId: true,
            publishedProductId: true,
            trackingId: true,
            status: true,
            receivedByReceiverName: true,
            receivedAt: true,
            updatedAt: true,
          },
          orderBy: [{ updatedAt: 'desc' }],
        }),
      ]);

      const linkMap = new Map<
        string,
        {
          id: string;
          trackingId: string | null;
          status: string;
          receivedByReceiverName: string | null;
          receivedAt: string | null;
        }
      >();
      for (const link of vineLinks) {
        const entry = {
          id: link.id,
          trackingId: link.trackingId,
          status: link.status,
          receivedByReceiverName: link.receivedByReceiverName,
          receivedAt: link.receivedAt?.toISOString() ?? null,
        };
        if (link.linkedProductId && !linkMap.has(link.linkedProductId)) {
          linkMap.set(link.linkedProductId, entry);
        }
        if (link.publishedProductId && !linkMap.has(link.publishedProductId)) {
          linkMap.set(link.publishedProductId, entry);
        }
      }

      let enriched = products.map((p) => ({
        ...p,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
        vineLink: linkMap.get(p.id) ?? null,
      }));

      if (filter === 'linked') {
        enriched = enriched.filter((p) => p.vineLink !== null);
      } else if (filter === 'unlinked') {
        enriched = enriched.filter((p) => p.vineLink === null);
      }

      const total = enriched.length;
      const paged = enriched.slice(skip, skip + limit);
      res.json({
        items: paged,
        total,
        hasMore: skip + paged.length < total,
      });
    } catch (err) {
      console.error('Vine fixed-store-products error:', err);
      res.status(500).json({ error: 'Failed to load Fixed Store products.' });
    }
  },
);

// ---------------------------------------------------------------------
// 13. POST /api/vine-hub/link-tracking (Admin JWT or Admin PIN)
//     Attach a unique tracking ID to an existing FIXED product
// ---------------------------------------------------------------------

router.post(
  '/link-tracking',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const body = (req.body ?? {}) as {
        productId?: unknown;
        trackingId?: unknown;
        expectedDate?: unknown;
        expectedDelivery?: unknown;
        deliveryStatus?: unknown;
        isDelivered?: unknown;
        updateOnly?: unknown;
        suppressNirmalAlert?: unknown;
        asin?: unknown;
        sourceAccount?: unknown;
        sourceAccountDisplay?: unknown;
        orderPlacedAt?: unknown;
        shipToName?: unknown;
        shipToAddress?: unknown;
      };
      const rawTrackingId =
        typeof body.trackingId === 'string'
          ? body.trackingId.trim().toUpperCase().slice(0, 80)
          : '';
      const productId =
        typeof body.productId === 'string' ? body.productId.trim() : '';
      const deliveryStatus =
        typeof body.deliveryStatus === 'string' && body.deliveryStatus.trim()
          ? body.deliveryStatus.trim().toUpperCase().slice(0, 40)
          : null;
      const isUpdateOnly = body.updateOnly === true;
      const suppressNirmalAlert = body.suppressNirmalAlert === true || isUpdateOnly;
      const incomingIsDelivered =
        body.isDelivered === true ||
        isOrderDelivered(deliveryStatus, sanitizeExpectedDate(body.expectedDelivery) ?? sanitizeExpectedDate(body.expectedDate), null);
      const incomingAsin =
        typeof body.asin === 'string' && /^[A-Z0-9]{10}$/i.test(body.asin.trim())
          ? body.asin.trim().toUpperCase()
          : null;
      const statusFallbackEta = formatDeliveryStatusFallback(deliveryStatus);
      const expectedDate = sanitizeExpectedDate(body.expectedDate) ?? statusFallbackEta;
      const expectedDelivery =
        sanitizeExpectedDate(body.expectedDelivery) ?? expectedDate;
      const shipToName =
        typeof body.shipToName === 'string' && body.shipToName.trim()
          ? body.shipToName.trim().slice(0, 120)
          : null;
      const shipToAddress =
        typeof body.shipToAddress === 'string' && body.shipToAddress.trim()
          ? body.shipToAddress.trim().slice(0, 240)
          : null;
      const linkDetect = detectNirmalRecipient(shipToName, shipToAddress, null);
      const linkIsNirmal = linkDetect.isNirmal;
      console.info(
        `[vine-nirmal-detect] order=LINK:${productId} isNirmal=${linkIsNirmal} reason=${linkDetect.reason}`,
      );

      if (!productId) {
        res.status(400).json({ error: 'productId is required.' });
        return;
      }
      if (!rawTrackingId) {
        res.status(400).json({ error: 'Tracking ID / Barcode is required.' });
        return;
      }
      const trackingId = normalizeAndValidateTrackingId(rawTrackingId);
      if (!trackingId) {
        console.warn(
          `[vine-tracking-conflict] source=link-tracking productId=${productId} existing=NONE incoming=${rawTrackingId} action=REJECT_INVALID_TRACKING_ID`,
        );
        res.status(400).json({
          ok: false,
          code: 'INVALID_TRACKING_ID',
          error: `Invalid tracking ID format ("${rawTrackingId}").`,
        });
        return;
      }

      const product = await prisma.product.findUnique({
        where: { id: productId },
        select: {
          id: true,
          name: true,
          imageUrl: true,
          category: true,
          catalogType: true,
          pricingMode: true,
          offerPrice: true,
          actualPrice: true,
          available: true,
          description: true,
        },
      });
      if (!product || product.catalogType !== 'FIXED') {
        res.status(404).json({ error: 'Fixed Store product not found.' });
        return;
      }

      const existing = await prisma.vineExpected.findFirst({
        where: {
          trackingId: { equals: trackingId, mode: 'insensitive' },
          linkedProductId: product.id,
        },
        select: { id: true, trackingId: true },
      });
      if (existing) {
        res.status(409).json({
          error: `Tracking ID "${trackingId}" is already linked to this product.`,
        });
        return;
      }

      console.info(
        `[vine-sync-guard] source=link-tracking existing=NONE productId=${product.id} action=CREATE`,
      );
      const linkAcct = normalizeSourceAccountInput(body.sourceAccount, body.sourceAccountDisplay);
      const linkOrderPlacedAt = parseOrderPlacedAtInput(body.orderPlacedAt, null);
      const created = await prisma.vineExpected.create({
        data: {
          memberCode: null,
          assignedToName: null,
          assignedToType: null,
          orderNumber: generateManualOrderNumber(),
          asin: incomingAsin,
          sourceAccount: linkAcct.sourceAccount,
          sourceAccountDisplay: linkAcct.sourceAccountDisplay,
          orderPlacedAt: linkOrderPlacedAt,
          deliveryStatus,
          linkedProductId: product.id,
          trackingId,
          productTitle: product.name,
          productImageUrl: product.imageUrl || null,
          category: product.category || 'Other',
          pricingMode: product.pricingMode || 'REQUEST',
          sellingPrice: product.offerPrice || product.actualPrice || null,
          mrp: product.actualPrice || null,
          available: product.available || 1,
          description: product.description || null,
          expectedDate,
          expectedDelivery,
          shipToName,
          shipToAddress,
          isNirmalAddress: linkIsNirmal,
          manualEntry: true,
          status: 'EXPECTED',
        },
        select: VINE_EXPECTED_SELECT,
      });

      if (created.isNirmalAddress && created.status === 'EXPECTED') {
        if (isOrderDelivered(deliveryStatus, expectedDelivery || expectedDate, null)) {
          await prisma.vineExpected.updateMany({
            where: { id: created.id, nirmalNotifiedAt: null },
            data: { nirmalNotifiedAt: new Date() },
          });
          console.info(`[vine-nirmal-skip-delivered] order=${created.orderNumber || created.id} source=link-tracking`);
        } else {
          void notifyNirmalParcelOnce(created.id).catch((err) => {
            console.warn('[vine-nirmal] link-tracking notify error:', err instanceof Error ? err.message : err);
          });
        }
      }

      res.status(201).json({ ok: true, item: serializeExpected(created) });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'P2002') {
        res.status(409).json({ error: 'Tracking ID already exists.' });
        return;
      }
      console.error('Vine link-tracking error:', err);
      res.status(500).json({ error: 'Failed to link tracking ID.' });
    }
  },
);

// ---------------------------------------------------------------------
// 14. POST /api/vine-hub/mark-fixed-sold (Admin JWT or Admin PIN)
// ---------------------------------------------------------------------

router.post(
  '/mark-fixed-sold',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const body = (req.body ?? {}) as {
        productId?: unknown;
        productName?: unknown;
        amount?: unknown;
        buyerName?: unknown;
        buyerPhone?: unknown;
        quantity?: unknown;
        soldAt?: unknown;
        note?: unknown;
      };

      const productId =
        typeof body.productId === 'string' && body.productId.trim()
          ? body.productId.trim()
          : null;
      let productName =
        typeof body.productName === 'string'
          ? body.productName.trim().slice(0, 300)
          : '';
      const amount = Number(body.amount);
      const buyerName =
        typeof body.buyerName === 'string'
          ? body.buyerName.trim().slice(0, 120)
          : '';
      const buyerPhone =
        typeof body.buyerPhone === 'string' && body.buyerPhone.trim()
          ? body.buyerPhone.trim().slice(0, 24)
          : null;
      const rawQty = Number(body.quantity);
      const quantity =
        Number.isFinite(rawQty) && rawQty >= 1 ? Math.floor(rawQty) : 1;
      const note =
        typeof body.note === 'string' && body.note.trim()
          ? body.note.trim().slice(0, 500)
          : null;

      if (!Number.isFinite(amount) || amount <= 0) {
        res.status(400).json({ error: 'Sale amount (> 0) is required.' });
        return;
      }
      if (!buyerName) {
        res.status(400).json({ error: 'Buyer name is required.' });
        return;
      }

      if (productId && !productName) {
        const prod = await prisma.product.findUnique({
          where: { id: productId },
          select: { name: true },
        });
        if (prod) productName = prod.name;
      }
      if (!productName) {
        res.status(400).json({ error: 'Product name is required.' });
        return;
      }

      let soldAt = new Date();
      if (typeof body.soldAt === 'string' && body.soldAt.trim()) {
        const parsed = new Date(body.soldAt);
        if (!Number.isNaN(parsed.getTime())) soldAt = parsed;
      }

      const sale = await prisma.vineFixedSale.create({
        data: {
          productId,
          productName,
          quantity,
          amount,
          buyerName,
          buyerPhone,
          soldAt,
          note,
        },
      });

      // Optionally decrement Product.available only if enough stock exists
      if (productId) {
        try {
          const prod = await prisma.product.findUnique({
            where: { id: productId },
            select: { available: true },
          });
          if (prod && prod.available >= quantity) {
            await prisma.product.update({
              where: { id: productId },
              data: { available: { decrement: quantity } },
            });
          }
        } catch (stockErr) {
          console.error('Vine sale stock decrement skipped:', stockErr);
        }
      }

      res.status(201).json({
        ok: true,
        sale: {
          ...sale,
          soldAt: sale.soldAt.toISOString(),
          createdAt: sale.createdAt.toISOString(),
        },
      });
    } catch (err) {
      console.error('Vine mark-fixed-sold error:', err);
      res.status(500).json({ error: 'Failed to record sale.' });
    }
  },
);

// ---------------------------------------------------------------------
// 15. GET /api/vine-hub/fixed-sales (Admin JWT or Admin PIN)
//     Combines manual VineFixedSale + read-only DirectOrder for FIXED products
// ---------------------------------------------------------------------

router.get(
  '/fixed-sales',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { limit, skip } = parsePagination(req.query);
      const q =
        typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const startDateRaw =
        typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
      const endDateRaw =
        typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';

      const startMs = startDateRaw
        ? new Date(`${startDateRaw}T00:00:00`).getTime()
        : null;
      const endMs = endDateRaw
        ? new Date(`${endDateRaw}T23:59:59.999`).getTime()
        : null;

      const [manualSales, directOrders] = await Promise.all([
        prisma.vineFixedSale.findMany({
          orderBy: [{ soldAt: 'desc' }, { createdAt: 'desc' }],
          take: 500,
        }),
        prisma.directOrder.findMany({
          where: { product: { catalogType: 'FIXED' } },
          select: {
            id: true,
            orderNumber: true,
            productId: true,
            customerName: true,
            phone: true,
            quantity: true,
            totalAmount: true,
            status: true,
            note: true,
            createdAt: true,
            product: { select: { name: true } },
          },
          orderBy: [{ createdAt: 'desc' }],
          take: 500,
        }),
      ]);

      interface UnifiedSaleRow {
        id: string;
        source: 'MANUAL' | 'DIRECT_ORDER';
        soldAt: string;
        productId: string | null;
        productName: string;
        buyerName: string;
        buyerPhone: string | null;
        quantity: number;
        amount: number;
        status: string;
        note: string | null;
      }

      const unified: UnifiedSaleRow[] = [
        ...manualSales.map((s) => ({
          id: s.id,
          source: 'MANUAL' as const,
          soldAt: s.soldAt.toISOString(),
          productId: s.productId,
          productName: s.productName,
          buyerName: s.buyerName,
          buyerPhone: s.buyerPhone,
          quantity: s.quantity,
          amount: s.amount,
          status: 'SOLD',
          note: s.note,
        })),
        ...directOrders.map((o) => ({
          id: o.id,
          source: 'DIRECT_ORDER' as const,
          soldAt: o.createdAt.toISOString(),
          productId: o.productId,
          productName: o.product?.name || o.orderNumber,
          buyerName: o.customerName,
          buyerPhone: o.phone,
          quantity: o.quantity,
          amount: o.totalAmount,
          status: o.status,
          note: o.note || `Order ${o.orderNumber}`,
        })),
      ];

      const filtered = unified.filter((row) => {
        const ms = new Date(row.soldAt).getTime();
        if (startMs !== null && Number.isFinite(startMs) && ms < startMs) return false;
        if (endMs !== null && Number.isFinite(endMs) && ms > endMs) return false;
        if (q) {
          const hay = `${row.productName} ${row.buyerName} ${row.buyerPhone ?? ''} ${row.note ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      filtered.sort(
        (a, b) => new Date(b.soldAt).getTime() - new Date(a.soldAt).getTime(),
      );

      let manualTotal = 0;
      let ordersTotal = 0;
      for (const row of filtered) {
        if (row.source === 'MANUAL') manualTotal += row.amount;
        else ordersTotal += row.amount;
      }

      const paged = filtered.slice(skip, skip + limit);
      res.json({
        items: paged,
        total: filtered.length,
        hasMore: skip + paged.length < filtered.length,
        totals: {
          manualTotal,
          ordersTotal,
          grandTotal: manualTotal + ordersTotal,
        },
      });
    } catch (err) {
      console.error('Vine fixed-sales error:', err);
      res.status(500).json({ error: 'Failed to load Fixed Store sales.' });
    }
  },
);

// ---------------------------------------------------------------------
// 16. PATCH /api/vine-hub/expected/:id (Admin JWT or Admin PIN)
//     Edit VineExpected fields without touching lifecycle status/links
// ---------------------------------------------------------------------

router.patch(
  '/expected/:id',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      if (!id) {
        res.status(400).json({ error: 'Parcel ID is required.' });
        return;
      }

      const existing = await prisma.vineExpected.findUnique({
        where: { id },
        select: VINE_EXPECTED_SELECT,
      });
      if (!existing) {
        res.status(404).json({ error: 'Parcel not found.' });
        return;
      }

      const body = (req.body ?? {}) as {
        productTitle?: unknown;
        productImageUrl?: unknown;
        trackingId?: unknown;
        expectedDate?: unknown;
        expectedDelivery?: unknown;
        deliveryStatus?: unknown;
        isDelivered?: unknown;
        updateOnly?: unknown;
        suppressNirmalAlert?: unknown;
        asin?: unknown;
        sourceAccount?: unknown;
        sourceAccountDisplay?: unknown;
        orderPlacedAt?: unknown;
        shipToName?: unknown;
        shipToAddress?: unknown;
        sharedBoxOrder?: unknown;
        orderDate?: unknown;
        available?: unknown;
        category?: unknown;
        pricingMode?: unknown;
        sellingPrice?: unknown;
        mrp?: unknown;
        description?: unknown;
        recipient?: unknown;
        note?: unknown;
      };

      const data: Record<string, unknown> = {};

      if ('productTitle' in body) {
        const title =
          typeof body.productTitle === 'string'
            ? body.productTitle.trim().slice(0, 300)
            : '';
        if (!title) {
          res.status(400).json({ error: 'Product name cannot be empty.' });
          return;
        }
        data.productTitle = title;
      }

      if ('productImageUrl' in body) {
        if (
          body.productImageUrl === null ||
          (typeof body.productImageUrl === 'string' && !body.productImageUrl.trim())
        ) {
          data.productImageUrl = null;
        } else {
          const clean = sanitizeImageUrl(body.productImageUrl);
          if (!clean) {
            res.status(400).json({ error: 'Enter a valid http(s) image URL.' });
            return;
          }
          data.productImageUrl = clean;
        }
      }

      if ('trackingId' in body) {
        const raw =
          typeof body.trackingId === 'string'
            ? body.trackingId.trim().toUpperCase().slice(0, 80)
            : '';
        const nextTracking = raw || null;
        if (
          nextTracking &&
          nextTracking.toLowerCase() !== (existing.trackingId ?? '').toLowerCase()
        ) {
          const owner = await prisma.vineExpected.findFirst({
            where: {
              trackingId: { equals: nextTracking, mode: 'insensitive' },
              NOT: { id: existing.id },
            },
            select: { id: true, orderNumber: true },
          });
          if (owner) {
            res.status(409).json({
              error: `Tracking ID "${nextTracking}" already belongs to order "${owner.orderNumber}".`,
            });
            return;
          }
        }
        data.trackingId = nextTracking;
      }

      if ('expectedDate' in body) {
        data.expectedDate =
          typeof body.expectedDate === 'string' && body.expectedDate.trim()
            ? body.expectedDate.trim().slice(0, 48)
            : null;
      }

      if ('orderDate' in body) {
        data.orderDate =
          typeof body.orderDate === 'string' && body.orderDate.trim()
            ? body.orderDate.trim().slice(0, 64)
            : null;
      }

      if ('available' in body) {
        const qty = Number(body.available);
        if (!Number.isFinite(qty) || qty < 1) {
          res.status(400).json({ error: 'Quantity / stock must be at least 1.' });
          return;
        }
        data.available = Math.floor(qty);
      }

      if ('category' in body) {
        data.category =
          typeof body.category === 'string' && body.category.trim()
            ? body.category.trim().slice(0, 80)
            : 'Other';
      }

      if ('pricingMode' in body) {
        const mode =
          typeof body.pricingMode === 'string' &&
          body.pricingMode.trim().toUpperCase() === 'FIXED'
            ? 'FIXED'
            : 'REQUEST';
        data.pricingMode = mode;
      }

      if ('sellingPrice' in body) {
        const sp = Number(body.sellingPrice);
        data.sellingPrice =
          body.sellingPrice === null || body.sellingPrice === ''
            ? null
            : Number.isFinite(sp) && sp > 0
              ? sp
              : null;
      }

      if ('mrp' in body) {
        const mrpVal = Number(body.mrp);
        data.mrp =
          body.mrp === null || body.mrp === ''
            ? null
            : Number.isFinite(mrpVal) && mrpVal > 0
              ? mrpVal
              : null;
      }

      const effectiveMode = String(data.pricingMode ?? existing.pricingMode ?? 'REQUEST');
      const effectiveSelling =
        'sellingPrice' in data ? (data.sellingPrice as number | null) : existing.sellingPrice;
      if (effectiveMode === 'FIXED' && (!effectiveSelling || effectiveSelling <= 0)) {
        res.status(400).json({
          error: 'Selling price (> 0) is required for Direct Buy mode.',
        });
        return;
      }

      if ('description' in body) {
        data.description =
          typeof body.description === 'string' && body.description.trim()
            ? body.description.trim().slice(0, 2000)
            : null;
      }

      if ('recipient' in body || 'note' in body) {
        const rawNote = 'recipient' in body ? body.recipient : body.note;
        data.recipient =
          typeof rawNote === 'string' && rawNote.trim()
            ? rawNote.trim().slice(0, 240)
            : null;
      }

      const updated = await prisma.vineExpected.update({
        where: { id: existing.id },
        data,
        select: VINE_EXPECTED_SELECT,
      });

      res.json({ ok: true, item: serializeExpected(updated) });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'P2002') {
        res.status(409).json({ error: 'Tracking ID already exists.' });
        return;
      }
      console.error('Vine expected update error:', err);
      res.status(500).json({ error: 'Failed to update parcel.' });
    }
  },
);

// ---------------------------------------------------------------------
// POST /api/vine-hub/expected/:id/unbundle (Admin JWT or Admin PIN ONLY)
// Safely splits a wrongly bundled EXPECTED parcel into separate rows
// ---------------------------------------------------------------------

router.post(
  '/expected/:id/unbundle',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    const id = String(req.params.id ?? '').trim();
    const clearOwnerTracking = req.body?.clearTracking !== false;
    if (!id) {
      res.status(400).json({ error: 'Parcel id is required.' });
      return;
    }
    try {
      const existing = await prisma.vineExpected.findUnique({
        where: { id },
        select: VINE_EXPECTED_SELECT,
      });
      if (!existing) {
        res.status(404).json({ error: 'Parcel not found.' });
        return;
      }
      if (existing.status !== 'EXPECTED') {
        res.status(409).json({
          error: 'Only EXPECTED bundled parcels can be unbundled.',
        });
        return;
      }
      const items = parseBundledItems(existing.bundledItemsJson);
      if ((existing.bundleCount ?? 1) <= 1 || items.length < 2) {
        res.status(400).json({
          error: 'Parcel does not have multiple bundled items to split.',
        });
        return;
      }

      const [first, ...rest] = items;
      const result = await prisma.$transaction(async (tx) => {
        const ownerUpdated = await tx.vineExpected.update({
          where: { id: existing.id },
          data: {
            orderNumber: first.orderNumber || existing.orderNumber,
            productTitle: first.productTitle || existing.productTitle,
            productImageUrl: first.productImageUrl || existing.productImageUrl,
            available: first.available && first.available >= 1 ? Math.floor(first.available) : 1,
            orderDate: first.orderDate || existing.orderDate,
            trackingId: clearOwnerTracking ? null : existing.trackingId,
            bundleCount: 1,
            bundledItemsJson: null,
            linkedOrderNumbers: null,
          },
          select: VINE_EXPECTED_SELECT,
        });

        const createdRows = [];
        for (const extra of rest) {
          const extraOrderNo = extra.orderNumber?.trim() || generateManualOrderNumber();
          const alreadyExists = await tx.vineExpected.findUnique({
            where: { orderNumber: extraOrderNo },
            select: { id: true },
          });
          if (alreadyExists) continue;
          const row = await tx.vineExpected.create({
            data: {
              memberCode: null,
              assignedToName: null,
              assignedToType: null,
              orderNumber: extraOrderNo,
              productTitle: extra.productTitle,
              productImageUrl: extra.productImageUrl || null,
              category: existing.category || 'Other',
              pricingMode: existing.pricingMode || 'REQUEST',
              sellingPrice: existing.sellingPrice ?? null,
              mrp: existing.mrp ?? null,
              available: extra.available && extra.available >= 1 ? Math.floor(extra.available) : 1,
              description: existing.description ?? null,
              trackingId: null,
              expectedDate: null,
              orderDate: extra.orderDate || existing.orderDate,
              bundleCount: 1,
              bundledItemsJson: null,
              linkedOrderNumbers: null,
              manualEntry: true,
              status: 'EXPECTED',
            },
            select: VINE_EXPECTED_SELECT,
          });
          createdRows.push(row);
        }
        return { ownerUpdated, createdRows };
      });

      res.json({
        ok: true,
        items: [result.ownerUpdated, ...result.createdRows].map(serializeExpected),
      });
    } catch (err) {
      console.error('Vine expected unbundle error:', err);
      res.status(500).json({ error: 'Failed to unbundle parcel.' });
    }
  },
);

// Router-scoped JSON error handler (prevents Express HTML error pages on parse/upload errors)
router.use(
  (
    err: unknown,
    _req: Request,
    res: Response,
    _next: NextFunction,
  ): void => {
    if (res.headersSent) return;
    if (
      err instanceof SyntaxError ||
      (typeof err === 'object' &&
        err !== null &&
        'type' in err &&
        (err as { type?: unknown }).type === 'entity.parse.failed')
    ) {
      res.status(400).json({ error: 'Invalid request body' });
      return;
    }
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? (err as { code?: unknown }).code
        : undefined;
    if (code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'Image must be 2 MB or smaller.' });
      return;
    }
    const status =
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 400;
    const msg =
      err instanceof Error && err.message
        ? err.message
        : 'Invalid request body';
    res.status(status).json({ error: msg });
  },
);

// ---------------------------------------------------------------------
// 16. Receiver-wise PDF JSON Data & Nirmal WhatsApp Alert/Report APIs
// ---------------------------------------------------------------------

// ---------------------------------------------------------------------
// 17. GET /api/vine-hub/ledger (Admin JWT or Admin PIN)
//     Full spreadsheet ledger across Rajat / Vikas / Satyendra ordered by orderPlacedAt DESC
// ---------------------------------------------------------------------

router.get(
  '/ledger',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
      const rawLimit = parseInt(String(req.query.limit ?? '50'), 10) || 50;
      const limit = Math.min(200, Math.max(1, rawLimit));
      const skip = (page - 1) * limit;

      const sourceAccountRaw = String(req.query.sourceAccount ?? 'all').trim().toLowerCase();
      const rawStatus = String(req.query.status ?? 'ALL').trim().toUpperCase();
      const receiverFilter = String(req.query.receiver ?? '').trim();
      const shipToSearch = String(req.query.shipToSearch ?? '').trim();
      const fromDate = String(req.query.fromDate ?? '').trim();
      const toDate = String(req.query.toDate ?? '').trim();
      const q = String(req.query.q ?? '').trim();
      const sort = String(req.query.sort ?? 'orderPlacedAt').trim().toLowerCase();

      const where: Record<string, unknown> = {
        status: { not: 'MERGED_DUPLICATE' },
      };
      if (['rajat', 'vikas', 'satyendra'].includes(sourceAccountRaw)) {
        where.sourceAccount = sourceAccountRaw;
      }
      if (rawStatus === 'COMPLETED') {
        where.status = { in: ['COMPLETED', 'HANDED_OVER'] };
      } else if (['EXPECTED', 'RECEIVED', 'SENT'].includes(rawStatus)) {
        where.status = rawStatus;
      }
      const andClauses: Array<Record<string, unknown>> = [];
      if (receiverFilter && receiverFilter.toLowerCase() !== 'all') {
        andClauses.push({
          OR: [
            { receivedByReceiverName: { equals: receiverFilter, mode: 'insensitive' } },
            { sentByReceiverName: { equals: receiverFilter, mode: 'insensitive' } },
          ],
        });
      }
      if (shipToSearch) {
        andClauses.push({
          OR: [
            { shipToName: { contains: shipToSearch, mode: 'insensitive' } },
            { shipToAddress: { contains: shipToSearch, mode: 'insensitive' } },
          ],
        });
      }
      if (q) {
        andClauses.push({
          OR: [
            { orderNumber: { contains: q, mode: 'insensitive' } },
            { asin: { contains: q, mode: 'insensitive' } },
            { productTitle: { contains: q, mode: 'insensitive' } },
            { trackingId: { contains: q, mode: 'insensitive' } },
            { shipToName: { contains: q, mode: 'insensitive' } },
            { shipToAddress: { contains: q, mode: 'insensitive' } },
            { sourceAccountDisplay: { contains: q, mode: 'insensitive' } },
          ],
        });
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
        const range: Record<string, Date> = {};
        if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
          range.gte = new Date(`${fromDate}T00:00:00.000Z`);
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
          range.lte = new Date(`${toDate}T23:59:59.999Z`);
        }
        andClauses.push({
          OR: [
            { orderPlacedAt: range },
            { AND: [{ orderPlacedAt: null }, { createdAt: range }] },
          ],
        });
      }
      if (andClauses.length > 0) {
        where.AND = andClauses;
      }

      const orderBy =
        sort === 'receivedat'
          ? [{ receivedAt: { sort: 'desc' as const, nulls: 'last' as const } }, ...LEDGER_ORDER_BY]
          : LEDGER_ORDER_BY;

      const [rows, total, allSummaryRows] = await Promise.all([
        prisma.vineExpected.findMany({
          where,
          select: VINE_EXPECTED_SELECT,
          orderBy,
          take: limit,
          skip,
        }),
        prisma.vineExpected.count({ where }),
        prisma.vineExpected.findMany({
          where: { status: { not: 'MERGED_DUPLICATE' } },
          select: { sourceAccount: true, status: true },
        }),
      ]);

      const byAccount = { rajat: 0, vikas: 0, satyendra: 0, unassigned: 0 };
      const byStatus = { EXPECTED: 0, RECEIVED: 0, SENT: 0, COMPLETED: 0 };
      for (const r of allSummaryRows) {
        const acc = String(r.sourceAccount ?? '').toLowerCase();
        if (acc === 'rajat') byAccount.rajat += 1;
        else if (acc === 'vikas') byAccount.vikas += 1;
        else if (acc === 'satyendra') byAccount.satyendra += 1;
        else byAccount.unassigned += 1;

        const st = String(r.status ?? '').toUpperCase();
        if (st === 'EXPECTED') byStatus.EXPECTED += 1;
        else if (st === 'RECEIVED') byStatus.RECEIVED += 1;
        else if (st === 'SENT') byStatus.SENT += 1;
        else if (st === 'COMPLETED' || st === 'HANDED_OVER') byStatus.COMPLETED += 1;
      }

      const totalPages = Math.max(1, Math.ceil(total / limit));
      res.json({
        ok: true,
        page,
        limit,
        total,
        totalPages,
        hasMore: skip + rows.length < total,
        summary: {
          total: allSummaryRows.length,
          byAccount,
          byStatus,
          pending: byStatus.EXPECTED,
          received: byStatus.RECEIVED,
          sent: byStatus.SENT,
          completed: byStatus.COMPLETED,
        },
        items: rows.map(serializeExpected),
      });
    } catch (err) {
      console.error('Vine ledger error:', err);
      res.status(500).json({ ok: false, error: 'Failed to load Vine ledger.' });
    }
  },
);

router.get(
  '/receiver-pdf',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      await ensureDefaultVineReceivers();
      const rawReceiver =
        typeof req.query.receiver === 'string' ? req.query.receiver.trim() : 'all';
      const rawStatus =
        typeof req.query.status === 'string'
          ? req.query.status.trim().toUpperCase()
          : 'ALL';
      const rawFrom =
        typeof req.query.from === 'string' ? req.query.from.trim() : '';
      const rawTo =
        typeof req.query.to === 'string' ? req.query.to.trim() : '';

      const where: Record<string, unknown> = {
        status: { not: 'MERGED_DUPLICATE' },
      };
      if (rawStatus && rawStatus !== 'ALL') {
        if (rawStatus === 'COMPLETED') {
          where.status = { in: ['COMPLETED', 'HANDED_OVER'] };
        } else if (['EXPECTED', 'RECEIVED', 'SENT'].includes(rawStatus)) {
          where.status = rawStatus;
        }
      }

      const createdFilter: Record<string, Date> = {};
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawFrom)) {
        createdFilter.gte = new Date(`${rawFrom}T00:00:00.000Z`);
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawTo)) {
        createdFilter.lte = new Date(`${rawTo}T23:59:59.999Z`);
      }
      if (Object.keys(createdFilter).length > 0) {
        where.createdAt = createdFilter;
      }

      let receiverLabel = 'All Receivers';
      const receivers = await prisma.vineReceiver.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      });

      if (rawReceiver.toUpperCase() === 'NIRMAL_ADDRESS') {
        where.isNirmalAddress = true;
        receiverLabel = 'Nirmal Address';
      } else if (rawReceiver && rawReceiver.toLowerCase() !== 'all') {
        const matched = receivers.find(
          (r) =>
            r.id === rawReceiver ||
            r.name.toLowerCase() === rawReceiver.toLowerCase(),
        );
        const matchName = matched?.name || rawReceiver;
        receiverLabel = matchName;
        const orConds: Array<Record<string, unknown>> = [
          ...(matched ? [{ receivedByReceiverId: matched.id }, { sentByReceiverId: matched.id }] : []),
          { receivedByReceiverName: { equals: matchName, mode: 'insensitive' } },
          { sentByReceiverName: { equals: matchName, mode: 'insensitive' } },
          { assignedToName: { equals: matchName, mode: 'insensitive' } },
        ];
        if (/nirmal/i.test(matchName)) {
          orConds.push({ isNirmalAddress: true });
        }
        where.OR = orConds;
      }

      const [rows, allForSummary] = await Promise.all([
        prisma.vineExpected.findMany({
          where,
          orderBy: LEDGER_ORDER_BY,
          select: VINE_EXPECTED_SELECT,
          take: 500,
        }),
        prisma.vineExpected.findMany({
          where: { status: { not: 'MERGED_DUPLICATE' } },
          select: {
            status: true,
            isNirmalAddress: true,
            receivedByReceiverId: true,
            receivedByReceiverName: true,
            sentByReceiverId: true,
            sentByReceiverName: true,
            assignedToName: true,
          },
          take: 2000,
        }),
      ]);

      const countStats = (subset: typeof allForSummary) => {
        let received = 0;
        let sent = 0;
        let held = 0;
        let pending = 0;
        for (const r of subset) {
          const st = String(r.status || '').toUpperCase();
          if (st === 'EXPECTED') pending += 1;
          else if (st === 'RECEIVED') {
            received += 1;
            held += 1;
          } else if (st === 'SENT' || st === 'COMPLETED' || st === 'HANDED_OVER') {
            received += 1;
            sent += 1;
          }
        }
        return { total: subset.length, received, sent, held, pending };
      };

      const nirmalSummary = {
        key: 'NIRMAL_ADDRESS',
        name: 'Nirmal Address',
        ...countStats(allForSummary.filter((r) => r.isNirmalAddress)),
      };
      const receiversSummary = [
        nirmalSummary,
        ...receivers.map((rcv) => {
          const lower = rcv.name.toLowerCase();
          const subset = allForSummary.filter(
            (r) =>
              r.receivedByReceiverId === rcv.id ||
              r.sentByReceiverId === rcv.id ||
              (r.receivedByReceiverName || '').toLowerCase() === lower ||
              (r.sentByReceiverName || '').toLowerCase() === lower ||
              (r.assignedToName || '').toLowerCase() === lower ||
              (/nirmal/i.test(rcv.name) && r.isNirmalAddress),
          );
          return { key: rcv.id, name: rcv.name, ...countStats(subset) };
        }),
      ];

      const summary = countStats(
        rows.map((r) => ({
          status: r.status,
          isNirmalAddress: Boolean(r.isNirmalAddress),
          receivedByReceiverId: r.receivedByReceiverId,
          receivedByReceiverName: r.receivedByReceiverName,
          sentByReceiverId: r.sentByReceiverId,
          sentByReceiverName: r.sentByReceiverName,
          assignedToName: r.assignedToName,
        })),
      );

      res.json({
        ok: true,
        receiverLabel,
        dateRangeLabel:
          rawFrom || rawTo ? `${rawFrom || 'Start'} to ${rawTo || 'Today'}` : 'All Dates',
        statusFilter: rawStatus,
        generatedAt: new Date().toISOString(),
        summary,
        receiversSummary,
        items: rows.map(serializeExpected),
      });
    } catch (err) {
      console.error('Vine receiver-pdf error:', err);
      res.status(500).json({ error: 'Failed to load receiver report data.' });
    }
  },
);

router.get(
  '/nirmal/status',
  requireVineAdminOrAdminJwt,
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const status = await getNirmalAdminStatus();
      res.json({ ok: true, ...status });
    } catch (err) {
      console.error('Vine nirmal status error:', err);
      res.status(500).json({ error: 'Failed to load Nirmal report status.' });
    }
  },
);

router.post(
  '/nirmal/send-unreceived-reminder',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const force = (req.body as { force?: boolean } | undefined)?.force === true;
      const result = await processNirmalUnreceivedReminders({ force });
      res.json(result);
    } catch (err) {
      console.error('Vine nirmal 10d reminder error:', err);
      res.status(500).json({ ok: false, error: 'Failed to send unreceived reminder.' });
    }
  },
);

router.post(
  '/nirmal/set-number',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const rawPhone =
        typeof (req.body as { phone?: unknown })?.phone === 'string'
          ? (req.body as { phone: string }).phone
          : '';
      const result = await setNirmalWhatsappNumber(rawPhone);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Vine nirmal set-number error:', err);
      res.status(500).json({ ok: false, error: 'Failed to save Nirmal WhatsApp number.' });
    }
  },
);

router.post(
  '/nirmal/send-weekly-report',
  requireVineAdminOrAdminJwt,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const force = (req.body as { force?: boolean } | undefined)?.force === true;
      const result = await sendNirmalWeeklyReport({ force });
      res.json(result);
    } catch (err) {
      console.error('Vine nirmal weekly report error:', err);
      res.status(500).json({ ok: false, error: 'Failed to send Nirmal weekly report.' });
    }
  },
);

export default router;
