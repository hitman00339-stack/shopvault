import { prisma } from '../../prisma';
import { getPublicAppUrl } from '../../utils/appUrl';
import { isSellerWhatsappNumber } from '../../utils/sellerPhone';
import { sendWhatsAppText } from './whatsappSender';

export type OnboardingSource =
  | 'WA_INBOUND'
  | 'REFERRAL_REGISTER'
  | 'USER_SIGNUP'
  | 'ORDER'
  | 'DIRECT_ORDER'
  | 'SUPPORT'
  | 'MANUAL';

export type OnboardingStatus =
  | 'PENDING'
  | 'SENT'
  | 'SKIPPED_EXISTING'
  | 'SKIPPED_SELLER'
  | 'SKIPPED_QUIET_HOURS'
  | 'FAILED';

export interface SendOnboardingOptions {
  /** Admin-only override to retry or re-send an already skipped/sent row. */
  force?: boolean;
  /** Admin-only override to bypass quiet hours window. */
  skipQuietHours?: boolean;
  /** Admin-only override when explicitly re-sending to a number in lists. */
  ignoreExistingLists?: boolean;
  /** Optional clock override for deterministic unit tests. */
  now?: Date;
}

export interface SendOnboardingResult {
  sent: boolean;
  status: OnboardingStatus | 'INVALID_PHONE' | 'IN_FLIGHT' | 'COOLDOWN';
  phone: string;
  recordId?: string;
  reason?: string;
  error?: string;
}

const FAILED_RETRY_COOLDOWN_MS = 15 * 60 * 1000;
const inFlightPhones = new Set<string>();
const failedRetryAfter = new Map<string, number>();

function cleanTargetPhoneForSend(rawPhone: string): string {
  return String(rawPhone ?? '')
    .trim()
    .replace(/@(?:c\.us|s\.whatsapp\.net)$/i, '');
}

/**
 * Normalizes a phone number strictly to its last 10 digits for dedupe.
 * - Rejects privacy @lid IDs.
 * - Strips non-digits, leading 0s, and leading 91 when total digits is 12.
 * - Returns '' when invalid or too short.
 */
export function normalizeOnboardingPhone(raw: string | null | undefined): string {
  const str = String(raw ?? '').trim();
  if (!str) return '';
  if (/@lid$/i.test(str)) return '';
  let digits = str.replace(/@(?:c\.us|s\.whatsapp\.net)$/i, '').replace(/\D/g, '');
  if (!digits) return '';
  digits = digits.replace(/^0+/, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  if (digits.length < 10 || digits.length > 15) return '';
  return digits.slice(-10);
}

export function maskOnboardingPhone(phone: string | null | undefined): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `******${digits.slice(-4)}`;
}

export function isOnboardingQuietHoursEnabled(): boolean {
  const raw = String(process.env.WHATSAPP_ONBOARDING_QUIET_HOURS ?? 'true')
    .trim()
    .toLowerCase();
  return raw !== 'false' && raw !== '0';
}

export function getIstHour(date = new Date()): number {
  const istHourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    hour12: false,
  }).format(date);
  return Number(istHourStr) % 24;
}

/**
 * Returns true when IST hour is within 09:00..20:59 inclusive (9–20).
 */
export function isWithinOnboardingHoursIST(date = new Date()): boolean {
  const istHour = getIstHour(date);
  return istHour >= 9 && istHour <= 20;
}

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

/**
 * Resolves the WhatsApp Channel URL dynamically:
 * WHATSAPP_CHANNEL_URL -> REFERRAL_WHATSAPP_CHANNEL_URL -> active ReferralCampaign.whatsappChannelUrl.
 * Never hardcodes a domain or channel invite link.
 */
export async function resolveOnboardingChannelUrl(): Promise<string> {
  const envUrl =
    isValidHttpUrl(process.env.WHATSAPP_CHANNEL_URL) ||
    isValidHttpUrl(process.env.REFERRAL_WHATSAPP_CHANNEL_URL);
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

export function buildOnboardingMessage(channelUrl?: string | null): string {
  const publicAppUrl = getPublicAppUrl();
  const cleanChannelUrl = isValidHttpUrl(channelUrl);
  return [
    '👋 Welcome to ShopVault!',
    '',
    'We have live deals & offers on Amazon/Flipkart review & rating deals.',
    '',
    '🛍️ Browse All Deals:',
    publicAppUrl,
    ...(cleanChannelUrl
      ? ['', '📢 Join our WhatsApp Channel:', cleanChannelUrl]
      : []),
    '',
    '💬 Reply HI for help menu.',
  ].join('\n');
}

async function checkExistingListMembership(normalizedPhone: string): Promise<{
  inList: boolean;
  reason?: 'referral_participant' | 'broadcast_subscriber' | 'onboarded_contact';
}> {
  const last4 = normalizedPhone.slice(-4);

  const [existingOnboarded, refMatches, subMatches] = await Promise.all([
    prisma.whatsappOnboardedContact.findUnique({
      where: { phone: normalizedPhone },
      select: { id: true, status: true, messageSent: true },
    }),
    prisma.referralParticipant.findMany({
      where: {
        OR: [
          { normalizedPhone: { endsWith: normalizedPhone } },
          { phoneLast4: last4 },
        ],
      },
      select: { normalizedPhone: true },
      take: 50,
    }),
    prisma.whatsappBroadcastSubscriber.findMany({
      where: {
        OR: [
          { phone: { endsWith: normalizedPhone } },
          { phone: { endsWith: last4 } },
        ],
      },
      select: { phone: true },
      take: 50,
    }),
  ]);

  if (existingOnboarded) {
    return { inList: true, reason: 'onboarded_contact' };
  }
  if (
    refMatches.some((r) => normalizeOnboardingPhone(r.normalizedPhone) === normalizedPhone)
  ) {
    return { inList: true, reason: 'referral_participant' };
  }
  if (subMatches.some((s) => normalizeOnboardingPhone(s.phone) === normalizedPhone)) {
    return { inList: true, reason: 'broadcast_subscriber' };
  }
  return { inList: false };
}

/**
 * Returns true if the normalized (or raw) phone already exists in ANY of:
 * - ReferralParticipant
 * - WhatsappBroadcastSubscriber (active or any)
 * - WhatsappOnboardedContact
 */
export async function isPhoneInExistingLists(rawOrNormalizedPhone: string): Promise<boolean> {
  const normalizedPhone = normalizeOnboardingPhone(rawOrNormalizedPhone);
  if (!normalizedPhone) return false;
  const result = await checkExistingListMembership(normalizedPhone);
  return result.inList;
}

async function isInReferralOrBroadcastLists(normalizedPhone: string): Promise<{
  inList: boolean;
  reason?: 'referral_participant' | 'broadcast_subscriber';
}> {
  const last4 = normalizedPhone.slice(-4);
  const [refMatches, subMatches] = await Promise.all([
    prisma.referralParticipant.findMany({
      where: {
        OR: [
          { normalizedPhone: { endsWith: normalizedPhone } },
          { phoneLast4: last4 },
        ],
      },
      select: { normalizedPhone: true },
      take: 50,
    }),
    prisma.whatsappBroadcastSubscriber.findMany({
      where: {
        OR: [
          { phone: { endsWith: normalizedPhone } },
          { phone: { endsWith: last4 } },
        ],
      },
      select: { phone: true },
      take: 50,
    }),
  ]);

  if (
    refMatches.some((r) => normalizeOnboardingPhone(r.normalizedPhone) === normalizedPhone)
  ) {
    return { inList: true, reason: 'referral_participant' };
  }
  if (subMatches.some((s) => normalizeOnboardingPhone(s.phone) === normalizedPhone)) {
    return { inList: true, reason: 'broadcast_subscriber' };
  }
  return { inList: false };
}

function logOnboarding(
  phone: string,
  source: OnboardingSource,
  status: string,
  extra?: Record<string, unknown>,
): void {
  console.info('[wa-onboarding]', {
    phoneLast4: phone.slice(-4) || '????',
    source,
    status,
    ...(extra ?? {}),
  });
}

/**
 * Safely sends the one-time ShopVault WhatsApp onboarding message to a brand-new number.
 * - Strictly dedupes by normalized last 10 digits across ReferralParticipant,
 *   WhatsappBroadcastSubscriber, and WhatsappOnboardedContact.
 * - Respects IST quiet hours (09:00..20:59 allowed) when WHATSAPP_ONBOARDING_QUIET_HOURS !== 'false'.
 * - Never throws into caller routes.
 */
export async function sendOnboardingOnce(
  rawPhone: string | null | undefined,
  source: OnboardingSource,
  options: SendOnboardingOptions = {},
): Promise<SendOnboardingResult> {
  const normalizedPhone = normalizeOnboardingPhone(rawPhone);
  if (!normalizedPhone) {
    return {
      sent: false,
      status: 'INVALID_PHONE',
      phone: '',
      reason: 'invalid-or-lid-phone',
    };
  }

  // Sellers receive ONLY transactional verified order details and manual ledgers — never onboarding.
  if (await isSellerWhatsappNumber(normalizedPhone)) {
    console.info('[wa-seller-silent-ignore]', {
      phoneLast4: normalizedPhone.slice(-4),
      context: 'onboarding',
    });
    return {
      sent: false,
      status: 'SKIPPED_SELLER',
      phone: normalizedPhone,
      reason: 'seller-whatsapp-number',
    };
  }

  if (inFlightPhones.has(normalizedPhone)) {
    return {
      sent: false,
      status: 'IN_FLIGHT',
      phone: normalizedPhone,
      reason: 'concurrent-onboarding',
    };
  }

  const now = options.now ?? new Date();
  const safeRawPhone = String(rawPhone ?? '').trim().slice(0, 40) || null;
  const force = options.force === true;

  inFlightPhones.add(normalizedPhone);
  try {
    // Respect human takeover / bot pause cooldown so onboarding never interrupts live human chats
    if (!force) {
      try {
        const chatState = await prisma.whatsappChatState.findUnique({
          where: { phone: normalizedPhone },
          select: { botPaused: true, humanActiveUntil: true },
        });
        if (
          chatState &&
          (chatState.botPaused ||
            (chatState.humanActiveUntil && chatState.humanActiveUntil.getTime() > now.getTime()))
        ) {
          logOnboarding(normalizedPhone, source, 'SKIPPED_EXISTING', {
            reason: chatState.botPaused ? 'bot-paused' : 'human-active',
          });
          return {
            sent: false,
            status: 'SKIPPED_EXISTING',
            phone: normalizedPhone,
            reason: chatState.botPaused ? 'bot-paused' : 'human-active',
          };
        }
      } catch {
        // Fail open if chat state table is unavailable in mocked environments
      }
    }

    const existing = await prisma.whatsappOnboardedContact.findUnique({
      where: { phone: normalizedPhone },
    });

    if (!force && existing) {
      if (existing.messageSent || existing.status === 'SENT') {
        return {
          sent: false,
          status: 'SKIPPED_EXISTING',
          phone: normalizedPhone,
          recordId: existing.id,
          reason: 'already-sent',
        };
      }
      if (existing.status === 'SKIPPED_EXISTING') {
        return {
          sent: false,
          status: 'SKIPPED_EXISTING',
          phone: normalizedPhone,
          recordId: existing.id,
          reason: 'already-skipped-existing',
        };
      }
      const retryUntil = failedRetryAfter.get(normalizedPhone) ?? 0;
      if (existing.status === 'FAILED' && retryUntil > now.getTime()) {
        return {
          sent: false,
          status: 'COOLDOWN',
          phone: normalizedPhone,
          recordId: existing.id,
          reason: 'failed-retry-cooldown',
        };
      }
    }

    if (!(force && options.ignoreExistingLists)) {
      const listCheck = await isInReferralOrBroadcastLists(normalizedPhone);
      if (listCheck.inList) {
        const record = await prisma.whatsappOnboardedContact.upsert({
          where: { phone: normalizedPhone },
          create: {
            phone: normalizedPhone,
            rawPhone: safeRawPhone,
            source,
            messageSent: false,
            status: 'SKIPPED_EXISTING',
            error: listCheck.reason ?? 'existing-list',
          },
          update: {
            status: existing?.messageSent ? existing.status : 'SKIPPED_EXISTING',
            error: existing?.messageSent ? existing.error : (listCheck.reason ?? 'existing-list'),
          },
        });
        if (!existing || existing.status !== 'SKIPPED_EXISTING') {
          logOnboarding(normalizedPhone, source, 'SKIPPED_EXISTING', {
            reason: listCheck.reason,
          });
        }
        return {
          sent: false,
          status: 'SKIPPED_EXISTING',
          phone: normalizedPhone,
          recordId: record.id,
          reason: listCheck.reason,
        };
      }
    }

    // Quiet hours guard (default enabled; 09:00..20:59 IST allowed)
    if (
      isOnboardingQuietHoursEnabled() &&
      !options.skipQuietHours &&
      !isWithinOnboardingHoursIST(now)
    ) {
      const record = await prisma.whatsappOnboardedContact.upsert({
        where: { phone: normalizedPhone },
        create: {
          phone: normalizedPhone,
          rawPhone: safeRawPhone,
          source,
          messageSent: false,
          status: 'SKIPPED_QUIET_HOURS',
          error: 'Outside 09:00-20:59 IST window',
        },
        update: {
          status: 'SKIPPED_QUIET_HOURS',
          error: 'Outside 09:00-20:59 IST window',
        },
      });
      logOnboarding(normalizedPhone, source, 'SKIPPED_QUIET_HOURS');
      return {
        sent: false,
        status: 'SKIPPED_QUIET_HOURS',
        phone: normalizedPhone,
        recordId: record.id,
        reason: 'quiet-hours',
      };
    }

    const pendingRecord = await prisma.whatsappOnboardedContact.upsert({
      where: { phone: normalizedPhone },
      create: {
        phone: normalizedPhone,
        rawPhone: safeRawPhone,
        source,
        messageSent: false,
        status: 'PENDING',
      },
      update: {
        rawPhone: safeRawPhone || existing?.rawPhone || null,
        status: 'PENDING',
        error: null,
      },
    });

    const channelUrl = await resolveOnboardingChannelUrl();
    const message = buildOnboardingMessage(channelUrl);
    const targetPhone = cleanTargetPhoneForSend(safeRawPhone || normalizedPhone) || normalizedPhone;

    const sendRes = await sendWhatsAppText(targetPhone, message);
    if (sendRes.ok) {
      failedRetryAfter.delete(normalizedPhone);
      await prisma.whatsappOnboardedContact.update({
        where: { id: pendingRecord.id },
        data: {
          messageSent: true,
          sentAt: now,
          status: 'SENT',
          error: null,
        },
      });
      logOnboarding(normalizedPhone, source, 'SENT');
      return {
        sent: true,
        status: 'SENT',
        phone: normalizedPhone,
        recordId: pendingRecord.id,
      };
    }

    const errMsg = sendRes.timelocked
      ? 'timelocked'
      : String(sendRes.error || 'send-failed').slice(0, 240);
    failedRetryAfter.set(normalizedPhone, now.getTime() + FAILED_RETRY_COOLDOWN_MS);
    await prisma.whatsappOnboardedContact.update({
      where: { id: pendingRecord.id },
      data: {
        messageSent: false,
        status: 'FAILED',
        error: errMsg,
      },
    });
    logOnboarding(normalizedPhone, source, 'FAILED', { reason: errMsg.slice(0, 60) });
    return {
      sent: false,
      status: 'FAILED',
      phone: normalizedPhone,
      recordId: pendingRecord.id,
      error: errMsg,
    };
  } catch (err) {
    const safeErr = err instanceof Error ? err.message.slice(0, 120) : 'unknown';
    logOnboarding(normalizedPhone, source, 'FAILED', { reason: safeErr });
    return {
      sent: false,
      status: 'FAILED',
      phone: normalizedPhone,
      error: safeErr,
    };
  } finally {
    inFlightPhones.delete(normalizedPhone);
  }
}

export function __resetOnboardingRuntimeStateForTests(): void {
  inFlightPhones.clear();
  failedRetryAfter.clear();
}
