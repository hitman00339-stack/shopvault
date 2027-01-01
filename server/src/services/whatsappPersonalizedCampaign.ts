import { prisma } from '../prisma';
import { isApprovedMediator } from '../utils/mediators';
import { isWithinOnboardingHoursIST } from './referral/whatsappOnboarding';
import {
  sendWhatsAppImageOrText,
  sendWhatsAppText,
} from './referral/whatsappSender';

export type PersonalizedAudience = 'USERS' | 'MEDIATORS' | 'BOTH' | 'SELECTED';
export type PersonalizedCampaignStatus =
  | 'DRAFT'
  | 'READY'
  | 'SENDING'
  | 'SENT'
  | 'PARTIAL'
  | 'FAILED';
export type PersonalizedItemStatus =
  | 'PENDING'
  | 'SENT'
  | 'FAILED'
  | 'SKIPPED_HUMAN_ACTIVE'
  | 'SKIPPED_NO_PHONE'
  | 'SKIPPED_QUIET_HOURS'
  | 'SKIPPED_OPT_OUT';

export const PERSONALIZED_BATCH_SIZE = 20;
export const DEFAULT_BATCH_DELAY_MS = 300;
export const MAX_TEMPLATE_TEXT_LEN = 1000;
export const MAX_SELECTED_RECIPIENTS = 500;

export interface PersonalizedRecipient {
  userId: string;
  name: string;
  role: 'USER' | 'MEDIATOR';
  rawPhone: string;
  normalizedPhone: string;
  key10: string;
  hasValidPhone: boolean;
}

export interface AudienceResolutionResult {
  recipients: PersonalizedRecipient[];
  audienceCounts: {
    users: number;
    mediators: number;
  };
  sendableCount: number;
  skippedNoPhoneCount: number;
}

export interface RenderUserInput {
  name?: string | null;
  phone?: string | null;
}

/**
 * Normalizes a phone string for outbound WhatsApp delivery and WhatsappChatState lookup.
 * Supports 10-digit Indian mobiles, +91 numbers, and 10..15 digit E.164 numbers.
 */
export function normalizeRecipientPhone(rawPhone: string | null | undefined): {
  normalizedPhone: string;
  key10: string;
} {
  let digits = String(rawPhone ?? '').replace(/\D/g, '');
  if (!digits) return { normalizedPhone: '', key10: '' };
  digits = digits.replace(/^0+/, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return { normalizedPhone: `91${digits}`, key10: digits };
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    return { normalizedPhone: digits, key10: digits.slice(2) };
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return { normalizedPhone: digits, key10: digits.slice(-10) };
  }
  return { normalizedPhone: '', key10: '' };
}

export function maskPhoneNumber(phone: string | null | undefined): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < 4) return 'No phone';
  return `******${digits.slice(-4)}`;
}

export function getPhoneLast4(phone: string | null | undefined): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : '----';
}

export function isPersonalizedQuietHoursEnabled(): boolean {
  const raw = String(process.env.WHATSAPP_PERSONALIZED_QUIET_HOURS ?? 'true')
    .trim()
    .toLowerCase();
  return raw !== 'false' && raw !== '0';
}

export function normalizeAudience(raw: unknown): PersonalizedAudience {
  const upper = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (upper === 'USERS' || upper === 'MEDIATORS' || upper === 'BOTH' || upper === 'SELECTED') {
    return upper;
  }
  throw new Error('Invalid audience. Use USERS, MEDIATORS, BOTH, or SELECTED.');
}

/**
 * Replaces {{name}}, {{first_name}}, and {{phone_last4}} placeholders safely
 * for WhatsApp delivery. Falls back to "Friend" when name is empty.
 */
export function renderPersonalizedText(
  template: string,
  user: RenderUserInput,
): string {
  const fullName = String(user.name ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const safeName = fullName || 'Friend';
  const firstName = safeName.split(' ')[0] || 'Friend';
  const digits = String(user.phone ?? '').replace(/\D/g, '');
  const phoneLast4 = digits.length >= 4 ? digits.slice(-4) : '';

  const rendered = String(template ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\{\{\s*first_name\s*\}\}/gi, firstName)
    .replace(/\{\{\s*phone_last4\s*\}\}/gi, phoneLast4)
    .replace(/\{\{\s*name\s*\}\}/gi, safeName)
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (rendered.length <= MAX_TEMPLATE_TEXT_LEN) return rendered;
  return `${rendered.slice(0, MAX_TEMPLATE_TEXT_LEN - 1).trimEnd()}…`;
}

function sanitizeImageUrl(raw: unknown): string | null {
  const clean = String(raw ?? '').trim();
  if (!clean) return null;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function sanitizeErrorMessage(err: unknown): string {
  const raw =
    err instanceof Error ? err.message : String(err ?? 'Unknown send error');
  return raw
    .replace(/(bearer\s+)[a-zA-Z0-9._-]+/gi, '$1[redacted]')
    .replace(/(api[_-]?key[=:\s]+)[a-zA-Z0-9._-]+/gi, '$1[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

/**
 * Resolves eligible campaign recipients strictly from the User table:
 * - USERS: role USER (case-insensitive)
 * - MEDIATORS: role MEDIATOR AND mediatorStatus APPROVED (case-insensitive)
 * - BOTH: union of USERS and APPROVED MEDIATORS
 * - SELECTED: explicit userIds (excludes ADMIN role)
 * Deduplicates valid phone numbers by last 10 digits to prevent duplicate sends.
 */
export async function resolveCampaignAudience(params: {
  audience: PersonalizedAudience;
  selectedUserIds?: string[];
}): Promise<AudienceResolutionResult> {
  const selectedIds = Array.isArray(params.selectedUserIds)
    ? Array.from(
        new Set(
          params.selectedUserIds
            .map((id) => String(id ?? '').trim())
            .filter(Boolean),
        ),
      ).slice(0, MAX_SELECTED_RECIPIENTS)
    : [];

  if (params.audience === 'SELECTED' && selectedIds.length === 0) {
    return {
      recipients: [],
      audienceCounts: { users: 0, mediators: 0 },
      sendableCount: 0,
      skippedNoPhoneCount: 0,
    };
  }

  const where =
    params.audience === 'USERS'
      ? { role: { in: ['user', 'USER'] } }
      : params.audience === 'MEDIATORS'
        ? {
            role: { in: ['mediator', 'MEDIATOR'] },
            mediatorStatus: { in: ['approved', 'APPROVED'] },
          }
        : params.audience === 'BOTH'
          ? {
              OR: [
                { role: { in: ['user', 'USER'] } },
                {
                  role: { in: ['mediator', 'MEDIATOR'] },
                  mediatorStatus: { in: ['approved', 'APPROVED'] },
                },
              ],
            }
          : {
              id: { in: selectedIds },
              role: { notIn: ['admin', 'ADMIN'] },
            };

  const rows = await prisma.user.findMany({
    where,
    select: {
      id: true,
      name: true,
      role: true,
      mediatorStatus: true,
      phone: true,
    },
    orderBy: [{ role: 'asc' }, { name: 'asc' }],
  });

  const recipients: PersonalizedRecipient[] = [];
  const seenKeys = new Set<string>();
  let usersCount = 0;
  let mediatorsCount = 0;
  let sendableCount = 0;
  let skippedNoPhoneCount = 0;

  for (const row of rows) {
    const roleUpper = String(row.role ?? '').trim().toUpperCase();
    if (roleUpper === 'ADMIN') continue;

    if (roleUpper === 'MEDIATOR') {
      if (!isApprovedMediator({ role: row.role, mediatorStatus: row.mediatorStatus })) {
        continue;
      }
    } else if (roleUpper !== 'USER') {
      continue;
    }

    const mappedRole: 'USER' | 'MEDIATOR' =
      roleUpper === 'MEDIATOR' ? 'MEDIATOR' : 'USER';
    const rawPhone = String(row.phone ?? '').trim();
    const { normalizedPhone, key10 } = normalizeRecipientPhone(rawPhone);
    const hasValidPhone = Boolean(normalizedPhone && key10);

    if (hasValidPhone && seenKeys.has(key10)) {
      continue;
    }
    if (hasValidPhone) {
      seenKeys.add(key10);
      sendableCount += 1;
    } else {
      skippedNoPhoneCount += 1;
    }

    if (mappedRole === 'MEDIATOR') mediatorsCount += 1;
    else usersCount += 1;

    recipients.push({
      userId: row.id,
      name: String(row.name ?? '').trim() || 'Friend',
      role: mappedRole,
      rawPhone,
      normalizedPhone,
      key10,
      hasValidPhone,
    });
  }

  return {
    recipients,
    audienceCounts: {
      users: usersCount,
      mediators: mediatorsCount,
    },
    sendableCount,
    skippedNoPhoneCount,
  };
}

/**
 * Searchable list of eligible recipients (Users + Approved Mediators only, masked phone)
 * for Admin's Selected audience multi-select picker.
 */
export async function listEligibleRecipients(params: {
  q?: string;
  role?: string;
  take?: number;
}) {
  const query = String(params.q ?? '').trim();
  const roleFilter = String(params.role ?? '').trim().toUpperCase();
  const take = Math.min(Math.max(1, params.take ?? 100), 200);

  const roleClause =
    roleFilter === 'USER'
      ? { role: { in: ['user', 'USER'] } }
      : roleFilter === 'MEDIATOR'
        ? {
            role: { in: ['mediator', 'MEDIATOR'] },
            mediatorStatus: { in: ['approved', 'APPROVED'] },
          }
        : {
            OR: [
              { role: { in: ['user', 'USER'] } },
              {
                role: { in: ['mediator', 'MEDIATOR'] },
                mediatorStatus: { in: ['approved', 'APPROVED'] },
              },
            ],
          };

  const rows = await prisma.user.findMany({
    where: {
      ...roleClause,
      ...(query
        ? {
            AND: [
              {
                OR: [
                  { name: { contains: query, mode: 'insensitive' as const } },
                  { email: { contains: query, mode: 'insensitive' as const } },
                  { phone: { contains: query } },
                ],
              },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      name: true,
      role: true,
      mediatorStatus: true,
      phone: true,
    },
    orderBy: [{ name: 'asc' }],
    take,
  });

  return rows
    .filter((row) => {
      const roleUpper = String(row.role ?? '').trim().toUpperCase();
      if (roleUpper === 'MEDIATOR') {
        return isApprovedMediator({ role: row.role, mediatorStatus: row.mediatorStatus });
      }
      return roleUpper === 'USER';
    })
    .map((row) => {
      const { normalizedPhone } = normalizeRecipientPhone(row.phone);
      return {
        id: row.id,
        name: String(row.name ?? '').trim() || 'Friend',
        role: (String(row.role ?? '').trim().toUpperCase() === 'MEDIATOR'
          ? 'MEDIATOR'
          : 'USER') as 'USER' | 'MEDIATOR',
        phoneMasked: maskPhoneNumber(row.phone),
        hasValidPhone: Boolean(normalizedPhone),
      };
    });
}

export async function previewPersonalizedCampaign(params: {
  audience: PersonalizedAudience;
  templateText: string;
  imageUrl?: string | null;
  selectedUserIds?: string[];
}) {
  const resolved = await resolveCampaignAudience({
    audience: params.audience,
    selectedUserIds: params.selectedUserIds,
  });

  const sampleSource = resolved.recipients.filter((r) => r.hasValidPhone).slice(0, 5);
  const sampleFallback =
    sampleSource.length > 0 ? sampleSource : resolved.recipients.slice(0, 5);

  const sampleRendered = sampleFallback.map((r) => ({
    name: r.name,
    role: r.role,
    phoneMasked: maskPhoneNumber(r.rawPhone),
    renderedText: renderPersonalizedText(params.templateText, {
      name: r.name,
      phone: r.rawPhone,
    }),
  }));

  return {
    totalCount: resolved.recipients.length,
    sendableCount: resolved.sendableCount,
    skippedNoPhoneCount: resolved.skippedNoPhoneCount,
    audienceCounts: resolved.audienceCounts,
    sampleRendered,
    imageUrl: sanitizeImageUrl(params.imageUrl),
  };
}

export async function createPersonalizedCampaign(params: {
  title: string;
  audience: PersonalizedAudience;
  templateText: string;
  imageUrl?: string | null;
  selectedUserIds?: string[];
  createdBy?: string | null;
}) {
  const title = String(params.title ?? '').trim().slice(0, 120);
  const templateText = String(params.templateText ?? '').trim();
  if (!title) {
    throw new Error('Campaign title is required.');
  }
  if (!templateText) {
    throw new Error('Message template text is required.');
  }
  if (templateText.length > MAX_TEMPLATE_TEXT_LEN) {
    throw new Error(`Template text must be ${MAX_TEMPLATE_TEXT_LEN} characters or fewer.`);
  }

  const resolved = await resolveCampaignAudience({
    audience: params.audience,
    selectedUserIds: params.selectedUserIds,
  });

  if (resolved.recipients.length === 0) {
    throw new Error('No eligible recipients found for the selected audience.');
  }

  const cleanImageUrl = sanitizeImageUrl(params.imageUrl);

  const campaign = await prisma.whatsappPersonalizedCampaign.create({
    data: {
      title,
      audience: params.audience,
      templateText,
      imageUrl: cleanImageUrl,
      status: 'DRAFT',
      totalCount: resolved.recipients.length,
      sentCount: 0,
      failedCount: 0,
      skippedCount: resolved.skippedNoPhoneCount,
      createdBy: params.createdBy ?? null,
    },
  });

  await prisma.whatsappPersonalizedCampaignItem.createMany({
    data: resolved.recipients.map((r) => ({
      campaignId: campaign.id,
      userId: r.userId,
      name: r.name,
      role: r.role,
      phone: r.rawPhone,
      normalizedPhone: r.normalizedPhone,
      status: r.hasValidPhone ? 'PENDING' : 'SKIPPED_NO_PHONE',
      error: r.hasValidPhone ? null : 'Missing or invalid phone number',
    })),
  });

  return {
    campaign,
    audienceCounts: resolved.audienceCounts,
    sendableCount: resolved.sendableCount,
    skippedNoPhoneCount: resolved.skippedNoPhoneCount,
  };
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function deriveCampaignStatus(counts: {
  total: number;
  pending: number;
  sent: number;
  failed: number;
  skipped: number;
}): PersonalizedCampaignStatus {
  if (counts.total === 0) return 'DRAFT';
  if (counts.pending > 0) return 'SENDING';
  if (counts.sent > 0 && counts.failed === 0 && counts.skipped === 0) return 'SENT';
  if (counts.sent === 0 && counts.failed > 0 && counts.skipped === 0) return 'FAILED';
  if (counts.sent === 0 && counts.failed > 0) return 'FAILED';
  return 'PARTIAL';
}

export async function recomputeCampaignCounters(campaignId: string) {
  const rows = await prisma.whatsappPersonalizedCampaignItem.findMany({
    where: { campaignId },
    select: { status: true },
  });
  let sentCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  let pendingCount = 0;
  for (const r of rows) {
    if (r.status === 'SENT') sentCount += 1;
    else if (r.status === 'FAILED') failedCount += 1;
    else if (r.status === 'PENDING') pendingCount += 1;
    else if (r.status.startsWith('SKIPPED_')) skippedCount += 1;
  }
  const totalCount = rows.length;
  const status = deriveCampaignStatus({
    total: totalCount,
    pending: pendingCount,
    sent: sentCount,
    failed: failedCount,
    skipped: skippedCount,
  });

  const updated = await prisma.whatsappPersonalizedCampaign.update({
    where: { id: campaignId },
    data: {
      totalCount,
      sentCount,
      failedCount,
      skippedCount,
      status,
      ...(pendingCount === 0 && (sentCount > 0 || failedCount > 0 || skippedCount > 0)
        ? { sentAt: new Date() }
        : {}),
    },
  });

  return updated;
}

export interface SendCampaignOptions {
  onlyFailed?: boolean;
  skipQuietHours?: boolean;
  batchDelayMs?: number;
  now?: Date;
}

/**
 * Sends PENDING (or FAILED when onlyFailed=true) items in batches of 20.
 * Idempotent: never resends items already marked SENT.
 * Respects WhatsappChatState.humanActiveUntil / botPaused and IST quiet hours.
 */
export async function sendPersonalizedCampaign(
  campaignId: string,
  options: SendCampaignOptions = {},
) {
  const campaign = await prisma.whatsappPersonalizedCampaign.findUnique({
    where: { id: campaignId },
  });
  if (!campaign) {
    throw new Error('Campaign not found.');
  }

  const targetStatuses = options.onlyFailed ? ['FAILED'] : ['PENDING'];
  const items = await prisma.whatsappPersonalizedCampaignItem.findMany({
    where: {
      campaignId,
      status: { in: targetStatuses },
    },
    orderBy: [{ role: 'asc' }, { name: 'asc' }],
  });

  if (items.length === 0) {
    const updated = await recomputeCampaignCounters(campaignId);
    return {
      campaign: updated,
      processedCount: 0,
      sentDelta: 0,
      failedDelta: 0,
      skippedDelta: 0,
    };
  }

  await prisma.whatsappPersonalizedCampaign.update({
    where: { id: campaignId },
    data: { status: 'SENDING' },
  });

  const delayMs =
    typeof options.batchDelayMs === 'number'
      ? Math.max(0, options.batchDelayMs)
      : DEFAULT_BATCH_DELAY_MS;
  const now = options.now ?? new Date();
  const quietHoursBlocked =
    !options.skipQuietHours &&
    isPersonalizedQuietHoursEnabled() &&
    !isWithinOnboardingHoursIST(now);

  let processedCount = 0;
  let sentDelta = 0;
  let failedDelta = 0;
  let skippedDelta = 0;

  for (let i = 0; i < items.length; i += PERSONALIZED_BATCH_SIZE) {
    const batch = items.slice(i, i + PERSONALIZED_BATCH_SIZE);

    const keys10 = Array.from(
      new Set(
        batch
          .map((item) => normalizeRecipientPhone(item.normalizedPhone || item.phone).key10)
          .filter(Boolean),
      ),
    );
    const chatStates =
      keys10.length > 0
        ? await prisma.whatsappChatState.findMany({
            where: { phone: { in: keys10 } },
            select: { phone: true, humanActiveUntil: true, botPaused: true },
          })
        : [];
    const chatStateMap = new Map(chatStates.map((s) => [s.phone, s]));

    for (const item of batch) {
      if (item.status === 'SENT') continue;
      processedCount += 1;
      const phoneLast4 = getPhoneLast4(item.normalizedPhone || item.phone);
      const { normalizedPhone, key10 } = normalizeRecipientPhone(
        item.normalizedPhone || item.phone,
      );

      if (!normalizedPhone || !key10) {
        await prisma.whatsappPersonalizedCampaignItem.update({
          where: { id: item.id },
          data: {
            status: 'SKIPPED_NO_PHONE',
            error: 'Missing or invalid phone number',
          },
        });
        skippedDelta += 1;
        console.log(
          `[wa-personalized] campaign=${campaignId} phoneLast4=${phoneLast4} status=SKIPPED_NO_PHONE`,
        );
        continue;
      }

      const state = chatStateMap.get(key10);
      if (
        state &&
        (state.botPaused ||
          (state.humanActiveUntil && state.humanActiveUntil.getTime() > now.getTime()))
      ) {
        await prisma.whatsappPersonalizedCampaignItem.update({
          where: { id: item.id },
          data: {
            status: 'SKIPPED_HUMAN_ACTIVE',
            error: state.botPaused
              ? 'Bot paused for this contact'
              : 'Human takeover cooldown active',
          },
        });
        skippedDelta += 1;
        console.log(
          `[wa-personalized] campaign=${campaignId} phoneLast4=${phoneLast4} status=SKIPPED_HUMAN_ACTIVE`,
        );
        continue;
      }

      if (quietHoursBlocked) {
        await prisma.whatsappPersonalizedCampaignItem.update({
          where: { id: item.id },
          data: {
            status: 'SKIPPED_QUIET_HOURS',
            error: 'Outside allowed IST hours (09:00–20:59)',
          },
        });
        skippedDelta += 1;
        console.log(
          `[wa-personalized] campaign=${campaignId} phoneLast4=${phoneLast4} status=SKIPPED_QUIET_HOURS`,
        );
        continue;
      }

      const renderedText = renderPersonalizedText(campaign.templateText, {
        name: item.name,
        phone: normalizedPhone,
      });

      try {
        const res = campaign.imageUrl
          ? await sendWhatsAppImageOrText(
              normalizedPhone,
              campaign.imageUrl,
              renderedText,
            )
          : await sendWhatsAppText(normalizedPhone, renderedText);

        if (res.ok) {
          await prisma.whatsappPersonalizedCampaignItem.update({
            where: { id: item.id },
            data: {
              status: 'SENT',
              error: null,
              sentAt: new Date(),
            },
          });
          sentDelta += 1;
          console.log(
            `[wa-personalized] campaign=${campaignId} phoneLast4=${phoneLast4} status=SENT`,
          );
        } else {
          const safeErr = sanitizeErrorMessage(res.error || 'Provider rejected send');
          await prisma.whatsappPersonalizedCampaignItem.update({
            where: { id: item.id },
            data: {
              status: 'FAILED',
              error: safeErr,
            },
          });
          failedDelta += 1;
          console.log(
            `[wa-personalized] campaign=${campaignId} phoneLast4=${phoneLast4} status=FAILED`,
          );
        }
      } catch (err) {
        const safeErr = sanitizeErrorMessage(err);
        await prisma.whatsappPersonalizedCampaignItem.update({
          where: { id: item.id },
          data: {
            status: 'FAILED',
            error: safeErr,
          },
        });
        failedDelta += 1;
        console.log(
          `[wa-personalized] campaign=${campaignId} phoneLast4=${phoneLast4} status=FAILED`,
        );
      }
    }

    await recomputeCampaignCounters(campaignId);
    if (i + PERSONALIZED_BATCH_SIZE < items.length) {
      await sleep(delayMs);
    }
  }

  const finalCampaign = await recomputeCampaignCounters(campaignId);
  return {
    campaign: finalCampaign,
    processedCount,
    sentDelta,
    failedDelta,
    skippedDelta,
  };
}
