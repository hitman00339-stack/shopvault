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
const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function isNirmalRecipient(
  shipToName?: string | null,
  shipToAddress?: string | null,
  recipient?: string | null,
): boolean {
  const candidates = [shipToName, shipToAddress, recipient];
  for (const val of candidates) {
    const clean = String(val ?? '').trim();
    if (clean && NIRMAL_MATCH_RE.test(clean)) {
      return true;
    }
  }
  return false;
}

function normalizeWhatsappTarget(raw: string | null | undefined): string | null {
  const norm = normalizePhone(raw);
  if (norm) return norm.replace(/^\+/, '');
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.length === 10 ? `91${digits}` : digits;
  }
  return null;
}

export async function getNirmalWhatsappNumber(): Promise<string | null> {
  try {
    const receivers = await prisma.vineReceiver.findMany({
      where: {
        name: { contains: 'nirmal', mode: 'insensitive' },
        isActive: true,
      },
      select: { linkedMediatorId: true, linkedMediatorName: true },
      take: 5,
    });
    for (const r of receivers) {
      if (r.linkedMediatorId) {
        const linkedUser = await prisma.user.findUnique({
          where: { id: r.linkedMediatorId },
          select: { phone: true },
        });
        const phone = normalizeWhatsappTarget(linkedUser?.phone);
        if (phone) return phone;
      }
    }

    const userMatch = await prisma.user.findFirst({
      where: {
        name: { contains: 'nirmal', mode: 'insensitive' },
        phone: { not: null },
      },
      select: { phone: true },
    });
    const userPhone = normalizeWhatsappTarget(userMatch?.phone);
    if (userPhone) return userPhone;
  } catch (err) {
    console.warn('[vine-nirmal] lookup phone failed:', err instanceof Error ? err.message : err);
  }

  return normalizeWhatsappTarget(process.env.NIRMAL_WHATSAPP_NUMBER);
}

export function getIsoWeekKey(date = new Date()): string {
  // Shift to IST calendar date before computing ISO 8601 week key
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
  const hour = ist.getUTCHours(); // 10..11 AM IST window
  return day === 1 && hour >= 10 && hour <= 11;
}

function sanitizeWaLine(value: string | null | undefined, maxLen = 80): string {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export async function notifyNirmalParcelOnce(expectedId: string): Promise<{
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  sentTo?: string;
}> {
  if (!expectedId) return { ok: false, reason: 'missing_id' };
  const row = await prisma.vineExpected.findUnique({
    where: { id: expectedId },
    select: {
      id: true,
      orderNumber: true,
      productTitle: true,
      productImageUrl: true,
      trackingId: true,
      expectedDelivery: true,
      expectedDate: true,
      status: true,
      isNirmalAddress: true,
      nirmalNotifiedAt: true,
    },
  });
  if (!row) return { ok: false, reason: 'not_found' };
  if (!row.isNirmalAddress || row.status !== 'EXPECTED') {
    return { ok: true, skipped: true, reason: 'not_eligible' };
  }
  if (row.nirmalNotifiedAt) {
    return { ok: true, skipped: true, reason: 'already_notified' };
  }

  const phone = await getNirmalWhatsappNumber();
  if (!phone) {
    console.info(`[vine-nirmal] notify skipped order=${row.orderNumber || row.id} (no_phone)`);
    return { ok: false, skipped: true, reason: 'no_phone' };
  }

  const claimAt = new Date();
  const claim = await prisma.vineExpected.updateMany({
    where: { id: row.id, nirmalNotifiedAt: null },
    data: { nirmalNotifiedAt: claimAt },
  });
  if (claim.count === 0) {
    return { ok: true, skipped: true, reason: 'already_notified' };
  }

  const expectedLabel =
    sanitizeWaLine(row.expectedDelivery || row.expectedDate, 48) || 'Not available';
  const caption = [
    '📦 *New Parcel for Nirmal Address — ShopVault*',
    '',
    `• *Product:* ${sanitizeWaLine(row.productTitle, 100) || 'Vine Parcel'}`,
    `• *Order No:* ${sanitizeWaLine(row.orderNumber, 40) || '—'}`,
    `• *Tracking ID:* ${sanitizeWaLine(row.trackingId, 40) || 'Pending'}`,
    `• *Expected Delivery:* ${expectedLabel}`,
    '• *Status:* In Delivery — awaiting receipt',
    '',
    'Please receive/hold this parcel and mark it in Vine Receiver.',
    `${getPublicAppUrl()}/vine-scan-receiver`,
  ].join('\n');

  const absImage = row.productImageUrl
    ? resolveAbsoluteAssetUrl(row.productImageUrl)
    : '';
  const sendRes = await sendWhatsAppImageOrText(
    phone,
    /^https:\/\//i.test(absImage) ? absImage : null,
    caption,
  );

  if (!sendRes.ok) {
    if (sendRes.timelocked) {
      await prisma.vineExpected.updateMany({
        where: { id: row.id, nirmalNotifiedAt: claimAt },
        data: { nirmalNotifiedAt: null },
      });
    }
    console.warn(
      `[vine-nirmal] notify failed order=${row.orderNumber || row.id}: ${sendRes.error || 'send_failed'}`,
    );
    return {
      ok: false,
      reason: sendRes.timelocked ? 'timelocked' : 'send_failed',
      sentTo: maskPhone(`+${phone}`),
    };
  }

  return { ok: true, sentTo: maskPhone(`+${phone}`) };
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

  const phone = await getNirmalWhatsappNumber();
  if (!phone) {
    console.info(`[vine-nirmal] 10d reminder skipped count=${rows.length} (no_phone)`);
    return { ok: false, skipped: true, reason: 'no_phone', count: rows.length };
  }

  const lines = rows.slice(0, 12).map((r) => {
    const title = sanitizeWaLine(r.productTitle, 44) || 'Parcel';
    const orderNo = sanitizeWaLine(r.orderNumber, 28) || '—';
    const trk = sanitizeWaLine(r.trackingId, 28) || 'Pending';
    const eta = sanitizeWaLine(r.expectedDelivery || r.expectedDate, 24) || '—';
    return `• ${title} | Order #${orderNo} | Tracking: ${trk} | Expected: ${eta}`;
  });
  const extraCount = rows.length - lines.length;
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
    return {
      ok: false,
      reason: sendRes.timelocked ? 'timelocked' : sendRes.error || 'send_failed',
      count: rows.length,
      sentTo: maskPhone(`+${phone}`),
    };
  }

  await prisma.vineExpected.updateMany({
    where: { id: { in: rows.map((r) => r.id) } },
    data: { nirmalReminderSentAt: now },
  });

  return { ok: true, count: rows.length, sentTo: maskPhone(`+${phone}`) };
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
    where: { isNirmalAddress: true },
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
  const phone = await getNirmalWhatsappNumber();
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
  const [phone, lastLog, pending10DayCount, stats] = await Promise.all([
    getNirmalWhatsappNumber(),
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
    configured: Boolean(phone),
    phoneMasked: phone ? maskPhone(`+${phone}`) : null,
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
