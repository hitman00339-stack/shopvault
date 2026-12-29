import { prisma } from '../../prisma';
import {
  buildWhatsappClickToChatUrl,
  extractJoinCodeFromMessage,
  generateWhatsappVerifyCode,
} from '../../utils/referral/codes';
import { hmacSha256 } from '../../utils/referral/crypto';
import { phonesMatchByLast10 } from '../../utils/referral/phone';
import { logReferralAdminAudit, logReferralStatusHistory } from './auditService';
import { transitionReferralRecord } from './stateMachine';

const VERIFY_CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function getWhatsappWebhookStatus() {
  const verifyTokenConfigured = Boolean(
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim(),
  );
  const appSecretConfigured = Boolean(process.env.WHATSAPP_APP_SECRET?.trim());
  return {
    configured: verifyTokenConfigured,
    verifyTokenConfigured,
    appSecretConfigured,
    label: verifyTokenConfigured
      ? 'WhatsApp webhook configured'
      : 'WhatsApp webhook not configured — manual admin contact verification available',
  };
}

/**
 * Generates or reuses a unique single-use WhatsApp verification code (e.g. QTR-82941).
 * NEVER describes this as "Channel Membership Verified" — it verifies sender contact only.
 */
export async function ensureParticipantWhatsappCode(participantId: string) {
  const participant = await prisma.referralParticipant.findUnique({
    where: { id: participantId },
    include: {
      campaign: {
        select: {
          whatsappVerifyNumber: true,
          whatsappChannelUrl: true,
        },
      },
    },
  });
  if (!participant) {
    const err = new Error('Participant not found.');
    (err as Error & { status?: number }).status = 404;
    throw err;
  }

  const now = Date.now();
  const hasValidExisting =
    participant.whatsappVerifyCode &&
    !participant.whatsappVerifyCodeUsedAt &&
    (!participant.whatsappVerifyCodeExpiresAt ||
      participant.whatsappVerifyCodeExpiresAt.getTime() > now);

  let code = participant.whatsappVerifyCode;
  let expiresAt = participant.whatsappVerifyCodeExpiresAt;

  if (!hasValidExisting && !participant.contactVerifiedAt) {
    expiresAt = new Date(now + VERIFY_CODE_TTL_MS);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = generateWhatsappVerifyCode();
      const collision = await prisma.referralParticipant.findUnique({
        where: { whatsappVerifyCode: candidate },
        select: { id: true },
      });
      if (!collision) {
        code = candidate;
        await prisma.referralParticipant.update({
          where: { id: participant.id },
          data: {
            whatsappVerifyCode: candidate,
            whatsappVerifyCodeExpiresAt: expiresAt,
            whatsappVerifyCodeUsedAt: null,
          },
        });
        break;
      }
    }
  }

  return {
    code,
    expiresAt: expiresAt?.toISOString() ?? null,
    contactVerifiedAt: participant.contactVerifiedAt?.toISOString() ?? null,
    contactVerifiedMethod: participant.contactVerifiedMethod ?? null,
    whatsappChannelUrl: participant.campaign.whatsappChannelUrl ?? null,
    clickToChatUrl: buildWhatsappClickToChatUrl(
      participant.campaign.whatsappVerifyNumber,
      code,
    ),
    prefilledMessage: code ? `JOIN ${code}` : null,
  };
}

/**
 * Processes an incoming WhatsApp Cloud API message.
 * Matches:
 * 1) code exists, unused, unexpired
 * 2) sender phone matches participant's registered normalized phone (last 10 digits)
 * 3) marks CONTACT_VERIFIED (NOT Channel Membership Verified) + writes audit history.
 */
export async function processIncomingWhatsappMessage(params: {
  fromPhone: string;
  textBody: string;
  messageId: string;
}) {
  const code = extractJoinCodeFromMessage(params.textBody);
  if (!code) {
    return { matched: false, reason: 'no-code' as const };
  }

  const participant = await prisma.referralParticipant.findUnique({
    where: { whatsappVerifyCode: code },
    include: {
      campaign: { select: { id: true, retentionDays: true } },
    },
  });

  if (!participant) {
    return { matched: false, reason: 'code-not-found' as const };
  }

  if (participant.whatsappVerifyCodeUsedAt || participant.contactVerifiedAt) {
    return { matched: false, reason: 'code-already-used' as const };
  }

  if (
    participant.whatsappVerifyCodeExpiresAt &&
    participant.whatsappVerifyCodeExpiresAt.getTime() <= Date.now()
  ) {
    return { matched: false, reason: 'code-expired' as const };
  }

  if (!phonesMatchByLast10(params.fromPhone, participant.normalizedPhone)) {
    return { matched: false, reason: 'phone-mismatch' as const };
  }

  const senderHash = hmacSha256(
    params.fromPhone.replace(/\D/g, '').slice(-10),
    'wa-sender',
  );
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.referralParticipant.updateMany({
      where: {
        id: participant.id,
        whatsappVerifyCodeUsedAt: null,
        contactVerifiedAt: null,
      },
      data: {
        status: 'CONTACT_VERIFIED',
        whatsappVerifyCodeUsedAt: now,
        contactVerifiedAt: now,
        contactVerifiedMethod: 'WHATSAPP_WEBHOOK',
        whatsappWebhookMessageId: params.messageId.slice(0, 128),
        whatsappSenderHash: senderHash,
      },
    });
    if (claimed.count !== 1) return;

    await logReferralStatusHistory(tx, {
      campaignId: participant.campaignId,
      participantId: participant.id,
      fromState: participant.status,
      toState: 'CONTACT_VERIFIED',
      actorType: 'WHATSAPP_WEBHOOK',
      actorId: params.messageId.slice(0, 128),
      note: 'Contact Verified via WhatsApp unique code webhook (not channel membership verification).',
    });

    const referral = await tx.referralRecord.findUnique({
      where: {
        campaignId_referredParticipantId: {
          campaignId: participant.campaignId,
          referredParticipantId: participant.id,
        },
      },
    });
    if (
      referral &&
      !['FRAUD_REJECTED', 'REWARD_APPROVED', 'REWARD_DISPATCHED', 'REWARD_DELIVERED'].includes(
        referral.state,
      )
    ) {
      const retentionEndsAt = new Date(
        now.getTime() + participant.campaign.retentionDays * 24 * 60 * 60 * 1000,
      );
      await transitionReferralRecord(tx, {
        referralId: referral.id,
        toState: 'CONTACT_VERIFIED',
        actorType: 'WHATSAPP_WEBHOOK',
        actorId: params.messageId.slice(0, 128),
        note: 'Contact Verified via WhatsApp unique code webhook.',
        extraData: {
          contactVerifiedMethod: 'WHATSAPP_WEBHOOK',
          whatsappWebhookMessageId: params.messageId.slice(0, 128),
          whatsappSenderHash: senderHash,
          retentionEndsAt: referral.retentionEndsAt ?? retentionEndsAt,
        },
      });
    }
  });

  return { matched: true, participantId: participant.id };
}

/**
 * Manual admin Contact Verification fallback when WhatsApp webhook isn't configured yet.
 * Requires mandatory note and writes immutable admin audit log.
 */
export async function manualVerifyParticipantContact(params: {
  participantId: string;
  adminUserId: string;
  adminEmail?: string | null;
  note: string;
}) {
  const cleanNote = params.note.trim();
  if (cleanNote.length < 3) {
    const err = new Error('Admin verification note is required (min 3 characters).');
    (err as Error & { status?: number }).status = 400;
    throw err;
  }

  return prisma.$transaction(async (tx) => {
    const participant = await tx.referralParticipant.findUnique({
      where: { id: params.participantId },
      include: { campaign: { select: { retentionDays: true } } },
    });
    if (!participant) {
      const err = new Error('Participant not found.');
      (err as Error & { status?: number }).status = 404;
      throw err;
    }

    const now = new Date();
    await tx.referralParticipant.update({
      where: { id: participant.id },
      data: {
        status: 'CONTACT_VERIFIED',
        whatsappVerifyCodeUsedAt: participant.whatsappVerifyCodeUsedAt ?? now,
        contactVerifiedAt: participant.contactVerifiedAt ?? now,
        contactVerifiedMethod: 'ADMIN_MANUAL',
      },
    });

    await logReferralStatusHistory(tx, {
      campaignId: participant.campaignId,
      participantId: participant.id,
      fromState: participant.status,
      toState: 'CONTACT_VERIFIED',
      actorType: 'ADMIN',
      actorId: params.adminUserId,
      note: `Admin manual Contact Verified: ${cleanNote}`,
    });

    const referral = await tx.referralRecord.findUnique({
      where: {
        campaignId_referredParticipantId: {
          campaignId: participant.campaignId,
          referredParticipantId: participant.id,
        },
      },
    });
    if (
      referral &&
      !['FRAUD_REJECTED', 'REWARD_APPROVED', 'REWARD_DISPATCHED', 'REWARD_DELIVERED'].includes(
        referral.state,
      )
    ) {
      const retentionEndsAt = new Date(
        now.getTime() + participant.campaign.retentionDays * 24 * 60 * 60 * 1000,
      );
      await transitionReferralRecord(tx, {
        referralId: referral.id,
        toState: 'CONTACT_VERIFIED',
        actorType: 'ADMIN',
        actorId: params.adminUserId,
        note: `Admin manual Contact Verified: ${cleanNote}`,
        extraData: {
          contactVerifiedMethod: 'ADMIN_MANUAL',
          retentionEndsAt: referral.retentionEndsAt ?? retentionEndsAt,
        },
      });
    }

    await logReferralAdminAudit(tx, {
      campaignId: participant.campaignId,
      adminUserId: params.adminUserId,
      adminEmail: params.adminEmail,
      action: 'CONTACT_VERIFY_MANUAL',
      entityType: 'ReferralParticipant',
      entityId: participant.id,
      summary: `Marked Contact Verified manually for ${participant.fullName}. Note: ${cleanNote}`,
    });

    return { ok: true, participantId: participant.id, contactVerifiedAt: now.toISOString() };
  });
}
