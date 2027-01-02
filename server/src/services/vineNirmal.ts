import { prisma } from '../prisma';
import { getPublicAppUrl } from '../utils/appUrl';
import { resolveAbsoluteAssetUrl } from '../utils/productImage';
import { normalizePhone, maskPhone } from '../utils/referral/phone';
import {
  sendWhatsAppImageOrText,
  sendWhatsAppText,
} from './referral/whatsappSender';

export const NIRMAL_WEEKLY_RECEIVER_KEY = 'NIRMAL_ADDRESS';
const NIRMAL_MATCH_RE = /\b(?:nirmal|ritik\s+nirmal)\b/i;
void NIRMAL_MATCH_RE;
const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const SAME_BOX_GROUP_WINDOW_MS = 90 * 1000;

export function normalizeNirmalWhatsappPhone(raw: string | null | undefined): string | null {
  const norm = normalizePhone(raw);
  if (norm) return norm.replace(/^\+/, '');
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return digits;
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return digits;
  }
  return null;
}

const NIRMAL_PLACE_SUFFIX_RE =
  /\bnirmal\s+(?:nagar|colony|chowk|road|marg|street|lane|market|bazaar|bazar|pur|puram|vihar|enclave|sector|ward|city|town|district|building|apartment|apartments|tower|residency|heights|plaza|complex|hospital|clinic|school|college|temple|mandir|chauraha|circle|square|point|park|garden|farms?|hotel|dhaba|store|shop|traders|enterprise|enterprises)\b/gi;

const NIRMAL_PLACE_PREFIX_RE =
  /\b(?:near|opp\.?|opposite|behind|beside|next\s+to|at\s+post|landmark|via)\s+(?:[a-z]+\s+){0,2}nirmal\b/gi;

function matchesNirmalNameText(raw: string | null | undefined): boolean {
  const clean = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || !/\bnirmal\b/i.test(clean)) return false;
  const scrubbed = clean
    .replace(NIRMAL_PLACE_SUFFIX_RE, ' ')
    .replace(NIRMAL_PLACE_PREFIX_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!scrubbed) return false;
  return /\britik\s+nirmal\b/i.test(scrubbed) || /\bnirmal\b/i.test(scrubbed);
}

/**
 * Field-scoped Nirmal recipient detection.
 * Evaluates ONLY shipToName (primary), shipToAddress (secondary, place/landmark-scrubbed),
 * and explicit recipientName (parsed from "Ship to:" line — never notes, titles, descriptions,
 * trackingId, orderNumber, asin, or raw email snippet body).
 */
export function detectNirmalRecipient(
  shipToName?: string | null,
  shipToAddress?: string | null,
  recipientName?: string | null,
): { isNirmal: boolean; reason: 'shipToName' | 'shipToAddress' | 'recipientName' | 'none' } {
  if (matchesNirmalNameText(shipToName)) {
    return { isNirmal: true, reason: 'shipToName' };
  }
  if (matchesNirmalNameText(shipToAddress)) {
    return { isNirmal: true, reason: 'shipToAddress' };
  }
  if (matchesNirmalNameText(recipientName)) {
    return { isNirmal: true, reason: 'recipientName' };
  }
  return { isNirmal: false, reason: 'none' };
}

export function isNirmalRecipient(
  shipToName?: string | null,
  shipToAddress?: string | null,
  recipientName?: string | null,
): boolean {
  return detectNirmalRecipient(shipToName, shipToAddress, recipientName).isNirmal;
}

/**
 * Returns true when an order is already Delivered (e.g. "Delivered 18 December",
 * "Delivered on ...", deliveryStatus="Delivered").
 * Returns false for future arrival / negated phrases ("Arriving 16 January",
 * "Out for delivery", "Will be delivered ...", "Not delivered").
 */
export function isOrderDelivered(
  deliveryStatus?: string | null,
  expectedDelivery?: string | null,
  rawText?: string | null,
): boolean {
  const ds = String(deliveryStatus ?? '').trim().toLowerCase();
  if (ds === 'delivered') return true;
  if (
    ds.includes('arriving') ||
    ds.includes('out for delivery') ||
    ds.includes('out_for_delivery') ||
    ds.includes('in transit') ||
    ds.includes('shipped') ||
    ds.includes('preparing') ||
    ds.includes('ordered')
  ) {
    return false;
  }

  const checkText = (input: string | null | undefined): boolean => {
    const t = String(input ?? '').replace(/\s+/g, ' ').trim();
    if (!t) return false;
    if (!/\bdelivered\b/i.test(t)) return false;
    // Exclude future/negated phrases
    if (/\b(?:not|never|un)\s*delivered\b/i.test(t)) return false;
    if (/\b(?:will\s+be|to\s+be|expected\s+to\s+be)\s+delivered\b/i.test(t)) return false;
    if (/^\s*arriving\b/i.test(t) && !/\bdelivered\b\s+(?:on\s+)?\d/i.test(t)) return false;
    return true;
  };

  if (checkText(expectedDelivery)) return true;
  if (checkText(deliveryStatus)) return true;
  if (checkText(rawText)) return true;
  return false;
}

export type NirmalPhoneResolution = {
  phone: string | null;
  source: 'env' | 'receiver' | 'linked_user' | 'user_name' | 'none';
};

export async function resolveNirmalWhatsappNumber(): Promise<NirmalPhoneResolution> {
  // 1. Highest priority: env NIRMAL_WHATSAPP_NUMBER
  const envPhone = normalizeNirmalWhatsappPhone(process.env.NIRMAL_WHATSAPP_NUMBER);
  if (envPhone) {
    return { phone: envPhone, source: 'env' };
  }

  try {
    // 2. VineReceiver row matching '%nirmal%' (whatsappPhone, then linkedMediatorId -> User.phone)
    const receivers = await prisma.vineReceiver.findMany({
      where: {
        name: { contains: 'nirmal', mode: 'insensitive' },
        isActive: true,
      },
      select: {
        whatsappPhone: true,
        linkedMediatorId: true,
      },
      take: 5,
    });
    for (const r of receivers) {
      const rcvPhone = normalizeNirmalWhatsappPhone(r.whatsappPhone);
      if (rcvPhone) {
        return { phone: rcvPhone, source: 'receiver' };
      }
      if (r.linkedMediatorId) {
        const linkedUser = await prisma.user.findUnique({
          where: { id: r.linkedMediatorId },
          select: { phone: true },
        });
        const linkedPhone = normalizeNirmalWhatsappPhone(linkedUser?.phone);
        if (linkedPhone) {
          return { phone: linkedPhone, source: 'linked_user' };
        }
      }
    }

    // 3. User table fallback where name matches Nirmal / Ritik Nirmal with phone
    const userMatch = await prisma.user.findFirst({
      where: {
        name: { contains: 'nirmal', mode: 'insensitive' },
        phone: { not: null },
      },
      select: { phone: true },
    });
    const userPhone = normalizeNirmalWhatsappPhone(userMatch?.phone);
    if (userPhone) {
      return { phone: userPhone, source: 'user_name' };
    }
  } catch (err) {
    console.warn('[vine-nirmal] lookup phone failed:', err instanceof Error ? err.message : err);
  }

  return { phone: null, source: 'none' };
}

export async function getNirmalWhatsappNumber(): Promise<string | null> {
  const res = await resolveNirmalWhatsappNumber();
  return res.phone;
}

export async function setNirmalWhatsappNumber(rawPhone: string): Promise<{
  ok: boolean;
  phone?: string;
  phoneMasked?: string;
  receiverId?: string;
  envOverrides?: boolean;
  error?: string;
}> {
  const normalized = normalizeNirmalWhatsappPhone(rawPhone);
  if (!normalized) {
    return {
      ok: false,
      error: 'Enter a valid 10-digit Indian mobile number or E.164 WhatsApp number.',
    };
  }

  const receiver = await prisma.vineReceiver.findFirst({
    where: { name: { contains: 'nirmal', mode: 'insensitive' } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true },
  });
  if (!receiver) {
    return {
      ok: false,
      error: 'No Nirmal receiver record found. Create a receiver named "Nirmal" first.',
    };
  }

  await prisma.vineReceiver.update({
    where: { id: receiver.id },
    data: { whatsappPhone: normalized },
  });

  const envPhone = normalizeNirmalWhatsappPhone(process.env.NIRMAL_WHATSAPP_NUMBER);
  return {
    ok: true,
    phone: normalized,
    phoneMasked: maskPhone(`+${normalized}`),
    receiverId: receiver.id,
    envOverrides: Boolean(envPhone && envPhone !== normalized),
  };
}

export function getIsoWeekKey(date = new Date()): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const utc = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function isNirmalWeeklyWindowIST(date = new Date()): boolean {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const day = ist.getUTCDay(); // 1 = Monday
  const hour = ist.getUTCHours(); // 10..11 AM IST
  return day === 1 && hour >= 10 && hour <= 11;
}

function sanitizeWaLine(value: string | null | undefined, maxLen = 80): string {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

type NirmalAlertRow = {
  id: string;
  orderNumber: string | null;
  productTitle: string;
  productImageUrl: string | null;
  available: number | null;
  trackingId: string | null;
  expectedDelivery: string | null;
  expectedDate: string | null;
  rawEmailSnippet: string | null;
  status: string;
  isNirmalAddress: boolean;
  nirmalNotifiedAt: Date | null;
  createdAt: Date;
};

const NIRMAL_ALERT_SELECT = {
  id: true,
  orderNumber: true,
  productTitle: true,
  productImageUrl: true,
  available: true,
  trackingId: true,
  expectedDelivery: true,
  expectedDate: true,
  rawEmailSnippet: true,
  status: true,
  isNirmalAddress: true,
  nirmalNotifiedAt: true,
  createdAt: true,
} as const;

/**
 * Atomic single-or-grouped Nirmal WhatsApp notification.
 * - If multiple unnotified EXPECTED Nirmal orders share the same trackingId (either passed together
 *   or created within the 90s box-sync window), sends ONE grouped message listing every item.
 * - Claims nirmalNotifiedAt atomically via updateMany before sending so concurrent requests never double-send.
 * - Reverts nirmalNotifiedAt to null if WhatsApp send fails (timelock/network) so a later retry can send once.
 */
export async function notifyNirmalBoxOrParcels(expectedIds: string[]): Promise<{
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  count?: number;
  sentTo?: string;
}> {
  const uniqueIds = Array.from(new Set(expectedIds.filter(Boolean)));
  if (uniqueIds.length === 0) return { ok: true, skipped: true, reason: 'empty' };

  const initialRows = await prisma.vineExpected.findMany({
    where: {
      id: { in: uniqueIds },
      isNirmalAddress: true,
      status: 'EXPECTED',
      nirmalNotifiedAt: null,
    },
    select: NIRMAL_ALERT_SELECT,
    orderBy: { createdAt: 'asc' },
  });

  if (initialRows.length === 0) {
    return { ok: true, skipped: true, reason: 'already_notified' };
  }

  // Pull any sibling unnotified Nirmal orders sharing the same trackingId within the 90s window
  const trackingIds = Array.from(
    new Set(
      initialRows
        .map((r) => String(r.trackingId ?? '').trim())
        .filter((t) => t.length > 0),
    ),
  );
  const allRowsMap = new Map<string, NirmalAlertRow>();
  for (const r of initialRows) allRowsMap.set(r.id, r);

  if (trackingIds.length > 0) {
    const oldestTime = Math.min(...initialRows.map((r) => r.createdAt.getTime()));
    const windowStart = new Date(oldestTime - SAME_BOX_GROUP_WINDOW_MS);
    const siblings = await prisma.vineExpected.findMany({
      where: {
        trackingId: { in: trackingIds },
        isNirmalAddress: true,
        status: 'EXPECTED',
        nirmalNotifiedAt: null,
        createdAt: { gte: windowStart },
      },
      select: NIRMAL_ALERT_SELECT,
      orderBy: { createdAt: 'asc' },
    });
    for (const s of siblings) allRowsMap.set(s.id, s);
  }

  const allCandidateRows = Array.from(allRowsMap.values());
  const deliveredRows: NirmalAlertRow[] = [];
  const candidateRows: NirmalAlertRow[] = [];
  for (const row of allCandidateRows) {
    if (isOrderDelivered(null, row.expectedDelivery || row.expectedDate, row.rawEmailSnippet)) {
      deliveredRows.push(row);
    } else {
      candidateRows.push(row);
    }
  }
  if (deliveredRows.length > 0) {
    const skippedAt = new Date();
    const deliveredIds = deliveredRows.map((r) => r.id);
    await prisma.vineExpected.updateMany({
      where: { id: { in: deliveredIds }, nirmalNotifiedAt: null },
      data: { nirmalNotifiedAt: skippedAt },
    });
    for (const r of deliveredRows) {
      console.info(
        `[vine-nirmal-skip-delivered] order=${r.orderNumber || r.id} expected="${sanitizeWaLine(r.expectedDelivery || r.expectedDate, 48)}"`,
      );
    }
  }
  if (candidateRows.length === 0) {
    return { ok: true, skipped: true, reason: 'skipped_delivered', count: 0 };
  }

  const { phone } = await resolveNirmalWhatsappNumber();
  if (!phone) {
    console.info(
      `[vine-nirmal] notify skipped count=${candidateRows.length} (no_phone)`,
    );
    return { ok: false, skipped: true, reason: 'no_phone', count: 0 };
  }

  // Group strictly by trackingId (orders without trackingId are sent singly)
  const groups = new Map<string, NirmalAlertRow[]>();
  for (const row of candidateRows) {
    const trkKey = row.trackingId ? `TRK:${row.trackingId.toUpperCase()}` : `ID:${row.id}`;
    if (!groups.has(trkKey)) groups.set(trkKey, []);
    groups.get(trkKey)!.push(row);
  }

  let totalSent = 0;
  let lastError: string | undefined;
  const masked = maskPhone(`+${phone}`);

  for (const groupRows of groups.values()) {
    const claimAt = new Date();
    const groupIds = groupRows.map((r) => r.id);

    // Atomic claim: ONLY proceed for rows we actually flipped from null -> claimAt
    const claimedIds: string[] = [];
    if (groupRows.length === 1) {
      const claim = await prisma.vineExpected.updateMany({
        where: {
          id: groupIds[0],
          nirmalNotifiedAt: null,
          isNirmalAddress: true,
          status: 'EXPECTED',
        },
        data: { nirmalNotifiedAt: claimAt },
      });
      if (claim.count === 1) claimedIds.push(groupIds[0]);
    } else {
      const claim = await prisma.vineExpected.updateMany({
        where: {
          id: { in: groupIds },
          nirmalNotifiedAt: null,
          isNirmalAddress: true,
          status: 'EXPECTED',
        },
        data: { nirmalNotifiedAt: claimAt },
      });
      if (claim.count === 0) continue;
      // Read back the exact rows stamped with our claimAt timestamp (prevents concurrent race overlap!)
      const mine = await prisma.vineExpected.findMany({
        where: { id: { in: groupIds }, nirmalNotifiedAt: claimAt },
        select: { id: true },
      });
      for (const m of mine) claimedIds.push(m.id);
    }

    if (claimedIds.length === 0) continue;

    const claimedSet = new Set(claimedIds);
    const itemsToSend = groupRows.filter((r) => claimedSet.has(r.id));
    const first = itemsToSend[0];
    const expectedLabel =
      sanitizeWaLine(first.expectedDelivery || first.expectedDate, 48) ||
      'Not available';
    const trackingLabel = sanitizeWaLine(first.trackingId, 40) || 'Pending';
    const statusLabel = /out\s+for\s+delivery/i.test(expectedLabel)
      ? 'Out for delivery — awaiting receipt'
      : 'In Transit — awaiting receipt';

    let caption: string;
    if (itemsToSend.length === 1) {
      caption = [
        '📦 *New Parcel for Nirmal Address — ShopVault*',
        '',
        `• *Product:* ${sanitizeWaLine(first.productTitle, 100) || 'Vine Parcel'}`,
        `• *Order No:* ${sanitizeWaLine(first.orderNumber, 40) || '—'}`,
        `• *Tracking ID:* ${trackingLabel}`,
        `• *Expected Delivery:* ${expectedLabel}`,
        `• *Status:* ${statusLabel}`,
        '',
        'Please receive/hold this parcel and mark it in Vine Receiver.',
        `${getPublicAppUrl()}/vine-scan-receiver`,
      ].join('\n');
    } else {
      const itemLines = itemsToSend.slice(0, 12).map((it) => {
        const qty = Math.max(1, Math.floor(Number(it.available) || 1));
        return `• ${sanitizeWaLine(it.productTitle, 64) || 'Vine Parcel'} — Order #${sanitizeWaLine(it.orderNumber, 28) || '—'} — Qty ${qty}`;
      });
      const extra = itemsToSend.length - itemLines.length;
      caption = [
        '📦 *New Parcel Box for Nirmal Address — ShopVault*',
        `• *Tracking ID:* ${trackingLabel}`,
        `• *Expected Delivery:* ${expectedLabel}`,
        `• *Status:* ${statusLabel}`,
        '',
        '📦 *Items in this box:*',
        ...itemLines,
        ...(extra > 0 ? [`• ...and ${extra} more item(s)`] : []),
        '',
        'Please receive/hold this parcel box and mark all items in Vine Receiver.',
        `${getPublicAppUrl()}/vine-scan-receiver`,
      ].join('\n');
    }

    const firstImg = itemsToSend.find((it) => it.productImageUrl)?.productImageUrl;
    const absImage = firstImg ? resolveAbsoluteAssetUrl(firstImg) : '';
    const sendRes = await sendWhatsAppImageOrText(
      phone,
      /^https:\/\//i.test(absImage) ? absImage : null,
      caption,
    );

    if (!sendRes.ok) {
      // Revert atomic claim on ANY send failure (timelock/network) so a later retry can send once
      await prisma.vineExpected.updateMany({
        where: { id: { in: claimedIds }, nirmalNotifiedAt: claimAt },
        data: { nirmalNotifiedAt: null },
      });
      lastError = sendRes.timelocked ? 'timelocked' : sendRes.error || 'send_failed';
      console.warn(
        `[vine-nirmal] alert failed ids=${claimedIds.join(',')}: ${lastError}`,
      );
      continue;
    }

    totalSent += claimedIds.length;
  }

  if (totalSent === 0 && lastError) {
    return { ok: false, reason: lastError, count: 0, sentTo: masked };
  }
  if (totalSent === 0) {
    return { ok: true, skipped: true, reason: 'already_notified', count: 0 };
  }
  return { ok: true, count: totalSent, sentTo: masked };
}

export async function notifyNirmalParcelOnce(expectedId: string) {
  return notifyNirmalBoxOrParcels([expectedId]);
}

export async function processNirmalUnreceivedReminders(options?: {
  force?: boolean;
  now?: Date;
}): Promise<{
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  count: number;
  sentTo?: string;
}> {
  const now = options?.now ?? new Date();
  const cutoff = new Date(now.getTime() - TEN_DAYS_MS);
  const rows = await prisma.vineExpected.findMany({
    where: {
      isNirmalAddress: true,
      status: 'EXPECTED',
      createdAt: { lte: cutoff },
      ...(options?.force ? {} : { nirmalReminderSentAt: null }),
    },
    select: {
      id: true,
      productTitle: true,
      orderNumber: true,
      trackingId: true,
      expectedDelivery: true,
      expectedDate: true,
    },
    orderBy: { createdAt: 'asc' },
    take: 25,
  });

  if (rows.length === 0) {
    return { ok: true, skipped: true, reason: 'none_overdue', count: 0 };
  }

  const { phone } = await resolveNirmalWhatsappNumber();
  if (!phone) {
    console.info(`[vine-nirmal] 10d reminder skipped count=${rows.length} (no_phone)`);
    return { ok: false, skipped: true, reason: 'no_phone', count: rows.length };
  }

  // Atomic claim before send (unless force=true) to guarantee zero duplicate reminders under concurrent cron ticks
  const claimAt = now;
  const candidateIds = rows.map((r) => r.id);
  let claimedRows = rows;
  if (!options?.force) {
    const claim = await prisma.vineExpected.updateMany({
      where: {
        id: { in: candidateIds },
        isNirmalAddress: true,
        status: 'EXPECTED',
        nirmalReminderSentAt: null,
      },
      data: { nirmalReminderSentAt: claimAt },
    });
    if (claim.count === 0) {
      return { ok: true, skipped: true, reason: 'already_reminded', count: 0 };
    }
    const mine = await prisma.vineExpected.findMany({
      where: { id: { in: candidateIds }, nirmalReminderSentAt: claimAt },
      select: { id: true },
    });
    const mineSet = new Set(mine.map((m) => m.id));
    claimedRows = rows.filter((r) => mineSet.has(r.id));
    if (claimedRows.length === 0) {
      return { ok: true, skipped: true, reason: 'already_reminded', count: 0 };
    }
  }

  const lines = claimedRows.slice(0, 12).map((r) => {
    const title = sanitizeWaLine(r.productTitle, 44) || 'Parcel';
    const orderNo = sanitizeWaLine(r.orderNumber, 28) || '—';
    const trk = sanitizeWaLine(r.trackingId, 28) || 'Pending';
    const eta = sanitizeWaLine(r.expectedDelivery || r.expectedDate, 24) || '—';
    return `• ${title} | Order #${orderNo} | Tracking: ${trk} | Expected: ${eta}`;
  });
  const extraCount = claimedRows.length - lines.length;
  const message = [
    '⚠️ *निर्मल जी, ये पार्सल्स अभी तक रिसीव नहीं हुए हैं (10 दिन से ज़्यादा):*',
    '',
    ...lines,
    ...(extraCount > 0 ? [`• ...और ${extraCount} अन्य पार्सल्स`] : []),
    '',
    'कृपया इन्हें जल्दी रिसीव करें। अगर कोई समस्या है तो एडमिन से बात करें। 🙏',
    `${getPublicAppUrl()}/vine-scan-receiver`,
  ].join('\n');

  const sendRes = await sendWhatsAppText(phone, message);
  if (!sendRes.ok) {
    // Revert atomic claim so a later run retries cleanly
    if (!options?.force) {
      await prisma.vineExpected.updateMany({
        where: { id: { in: claimedRows.map((r) => r.id) }, nirmalReminderSentAt: claimAt },
        data: { nirmalReminderSentAt: null },
      });
    }
    return {
      ok: false,
      reason: sendRes.timelocked ? 'timelocked' : sendRes.error || 'send_failed',
      count: claimedRows.length,
      sentTo: maskPhone(`+${phone}`),
    };
  }

  if (options?.force) {
    await prisma.vineExpected.updateMany({
      where: { id: { in: claimedRows.map((r) => r.id) } },
      data: { nirmalReminderSentAt: claimAt },
    });
  }

  return { ok: true, count: claimedRows.length, sentTo: maskPhone(`+${phone}`) };
}

export interface NirmalWeeklyStats {
  weekKey: string;
  totalAssigned: number;
  receivedCount: number;
  sentCount: number;
  currentlyHeld: number;
  pendingUnreceived: number;
  weekAdded: number;
}

export async function computeNirmalWeeklyStats(now = new Date()): Promise<NirmalWeeklyStats> {
  const weekAgo = new Date(now.getTime() - SEVEN_DAYS_MS);
  const rows = await prisma.vineExpected.findMany({
    where: {
      isNirmalAddress: true,
      status: { not: 'MERGED_DUPLICATE' },
    },
    select: { status: true, createdAt: true },
  });

  let receivedCount = 0;
  let sentCount = 0;
  let currentlyHeld = 0;
  let pendingUnreceived = 0;
  let weekAdded = 0;

  for (const r of rows) {
    const st = String(r.status || '').toUpperCase();
    if (st === 'EXPECTED') {
      pendingUnreceived += 1;
    } else if (st === 'RECEIVED') {
      receivedCount += 1;
      currentlyHeld += 1;
    } else if (st === 'SENT' || st === 'COMPLETED' || st === 'HANDED_OVER') {
      receivedCount += 1;
      sentCount += 1;
    }
    if (r.createdAt >= weekAgo) {
      weekAdded += 1;
    }
  }

  return {
    weekKey: getIsoWeekKey(now),
    totalAssigned: rows.length,
    receivedCount,
    sentCount,
    currentlyHeld,
    pendingUnreceived,
    weekAdded,
  };
}

export async function sendNirmalWeeklyReport(options?: {
  force?: boolean;
  weekKey?: string;
  now?: Date;
}): Promise<{
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  weekKey: string;
  stats?: NirmalWeeklyStats;
  sentTo?: string;
}> {
  const now = options?.now ?? new Date();
  const weekKey = options?.weekKey || getIsoWeekKey(now);

  if (!options?.force) {
    const existing = await prisma.vineWeeklyReportLog.findUnique({
      where: {
        receiverKey_weekKey: {
          receiverKey: NIRMAL_WEEKLY_RECEIVER_KEY,
          weekKey,
        },
      },
      select: { id: true, sentAt: true },
    });
    if (existing) {
      return { ok: true, skipped: true, reason: 'already_sent', weekKey };
    }
  }

  const stats = await computeNirmalWeeklyStats(now);
  const { phone } = await resolveNirmalWhatsappNumber();
  if (!phone) {
    return { ok: false, skipped: true, reason: 'no_phone', weekKey, stats };
  }

  const message = [
    '📦 *ShopVault Weekly Parcel Report — Nirmal Address*',
    `Week: ${weekKey}`,
    '',
    `• *Total Parcels:* ${stats.totalAssigned}`,
    `• *Received by you:* ${stats.receivedCount}`,
    `• *Sent / Handed Over:* ${stats.sentCount}`,
    `• *Currently Held (received, not sent):* ${stats.currentlyHeld}`,
    `• *Not Received Yet (Pending):* ${stats.pendingUnreceived}`,
    '',
    'कृपया पेंडिंग पार्सल्स जल्दी रिसीव करें। किसी भी दिक्कत के लिए एडमिन से संपर्क करें। 🙏',
    `${getPublicAppUrl()}/vine-scan-receiver`,
  ].join('\n');

  const sendRes = await sendWhatsAppText(phone, message);
  if (!sendRes.ok) {
    return {
      ok: false,
      reason: sendRes.timelocked ? 'timelocked' : sendRes.error || 'send_failed',
      weekKey,
      stats,
      sentTo: maskPhone(`+${phone}`),
    };
  }

  await prisma.vineWeeklyReportLog.upsert({
    where: {
      receiverKey_weekKey: {
        receiverKey: NIRMAL_WEEKLY_RECEIVER_KEY,
        weekKey,
      },
    },
    create: {
      receiverKey: NIRMAL_WEEKLY_RECEIVER_KEY,
      weekKey,
      payload: stats as unknown as object,
      sentAt: now,
    },
    update: {
      payload: stats as unknown as object,
      sentAt: now,
    },
  });

  return { ok: true, weekKey, stats, sentTo: maskPhone(`+${phone}`) };
}

export async function getNirmalAdminStatus() {
  const now = new Date();
  const cutoff = new Date(now.getTime() - TEN_DAYS_MS);
  const [resolved, lastLog, pending10DayCount, stats] = await Promise.all([
    resolveNirmalWhatsappNumber(),
    prisma.vineWeeklyReportLog.findFirst({
      where: { receiverKey: NIRMAL_WEEKLY_RECEIVER_KEY },
      orderBy: { sentAt: 'desc' },
    }),
    prisma.vineExpected.count({
      where: {
        isNirmalAddress: true,
        status: 'EXPECTED',
        createdAt: { lte: cutoff },
      },
    }),
    computeNirmalWeeklyStats(now),
  ]);

  return {
    configured: Boolean(resolved.phone),
    phoneMasked: resolved.phone ? maskPhone(`+${resolved.phone}`) : null,
    phoneDigits: resolved.phone || null,
    phoneSource: resolved.source,
    lastWeeklyReport: lastLog
      ? {
          weekKey: lastLog.weekKey,
          sentAt: lastLog.sentAt.toISOString(),
          payload: lastLog.payload,
        }
      : null,
    pending10DayCount,
    stats,
  };
}
