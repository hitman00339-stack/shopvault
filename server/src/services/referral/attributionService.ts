import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../../prisma';
import { generateReferralCode } from '../../utils/referral/codes';
import {
  generateOpaqueToken,
  signAttributionToken,
  verifyAttributionToken,
} from '../../utils/referral/crypto';
import { logReferralStatusHistory } from './auditService';
import { evaluateReferralFraud } from './fraudService';
import { transitionReferralRecord } from './stateMachine';

type DbClient = PrismaClient | Prisma.TransactionClient;

const ATTRIBUTION_TTL_SEC = 7 * 24 * 60 * 60;

export async function getActiveCampaign(slug?: string | null) {
  if (slug && slug.trim()) {
    return prisma.referralCampaign.findUnique({
      where: { slug: slug.trim().toLowerCase() },
      include: {
        products: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
        },
        rewards: {
          where: { isActive: true },
          orderBy: { requiredEligible: 'asc' },
        },
      },
    });
  }

  return prisma.referralCampaign.findFirst({
    where: { status: 'ACTIVE' },
    orderBy: { createdAt: 'desc' },
    include: {
      products: {
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
      },
      rewards: {
        where: { isActive: true },
        orderBy: { requiredEligible: 'asc' },
      },
    },
  });
}

export async function createUniqueReferralCode(
  db: DbClient,
  campaignId: string,
  participantId: string,
  fullName: string,
) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const candidate = generateReferralCode(fullName);
    const exists = await db.referralCode.findUnique({
      where: { code: candidate },
      select: { id: true },
    });
    if (!exists) {
      return db.referralCode.create({
        data: {
          campaignId,
          participantId,
          code: candidate,
        },
      });
    }
  }
  const fallback = `RF${generateOpaqueToken(6).replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6)}`;
  return db.referralCode.create({
    data: { campaignId, participantId, code: fallback },
  });
}

export async function recordReferralVisit(params: {
  code: string;
  ipHash: string;
  deviceRiskHash: string | null;
  userAgentHash: string | null;
  referrerHeader: string | null;
}) {
  const cleanCode = params.code.trim().toUpperCase();
  const codeRow = await prisma.referralCode.findUnique({
    where: { code: cleanCode },
    include: {
      campaign: {
        select: { id: true, slug: true, title: true, status: true, startsAt: true, endsAt: true },
      },
      participant: {
        select: { id: true, fullName: true, isSuspended: true },
      },
    },
  });

  if (!codeRow || !codeRow.isActive || codeRow.participant.isSuspended) {
    const err = new Error('Referral link is invalid or inactive.');
    (err as Error & { status?: number }).status = 404;
    throw err;
  }

  const now = Date.now();
  if (
    codeRow.campaign.status !== 'ACTIVE' ||
    (codeRow.campaign.startsAt && codeRow.campaign.startsAt.getTime() > now) ||
    (codeRow.campaign.endsAt && codeRow.campaign.endsAt.getTime() < now)
  ) {
    const err = new Error('This referral campaign is not currently active.');
    (err as Error & { status?: number }).status = 400;
    throw err;
  }

  const jti = generateOpaqueToken(18);
  const expiresAt = new Date(now + ATTRIBUTION_TTL_SEC * 1000);

  await prisma.$transaction([
    prisma.referralVisit.create({
      data: {
        campaignId: codeRow.campaignId,
        referralCodeId: codeRow.id,
        attributionTokenId: jti,
        ipHash: params.ipHash,
        deviceRiskHash: params.deviceRiskHash,
        userAgentHash: params.userAgentHash,
        referrerHeader: params.referrerHeader?.slice(0, 240) ?? null,
        expiresAt,
      },
    }),
    prisma.referralIpRiskEvent.create({
      data: {
        ipHash: params.ipHash,
        eventType: 'VISIT',
      },
    }),
  ]);

  const attributionToken = signAttributionToken(
    {
      jti,
      cid: codeRow.campaignId,
      rcid: codeRow.id,
      code: codeRow.code,
      rpid: codeRow.participantId,
    },
    ATTRIBUTION_TTL_SEC,
  );

  return {
    attributionToken,
    code: codeRow.code,
    campaign: {
      id: codeRow.campaign.id,
      slug: codeRow.campaign.slug,
      title: codeRow.campaign.title,
    },
    referrerFirstName: codeRow.participant.fullName.trim().split(/\s+/)[0] || 'Member',
    expiresAt: expiresAt.toISOString(),
  };
}

/**
 * Concurrency-safe first-valid-registration attribution.
 * Self-referral is strictly rejected; immutable after creation.
 */
export async function finalizeAttributionForParticipant(
  db: DbClient,
  params: {
    campaignId: string;
    referredParticipantId: string;
    attributionToken?: string | null;
    referralCodeFallback?: string | null;
    deviceRiskHash: string | null;
    ipHash: string | null;
    proxySuspect: boolean;
    otpVerified: boolean;
    fraudConfigJson?: unknown;
  },
) {
  const existing = await db.referralRecord.findUnique({
    where: {
      campaignId_referredParticipantId: {
        campaignId: params.campaignId,
        referredParticipantId: params.referredParticipantId,
      },
    },
  });
  if (existing) {
    return existing; // Immutable: first valid registration owns attribution
  }

  let referralCodeId: string | null = null;
  let referrerParticipantId: string | null = null;
  let visitJti: string | null = null;

  if (params.attributionToken) {
    const payload = verifyAttributionToken(params.attributionToken);
    if (payload && payload.cid === params.campaignId) {
      referralCodeId = payload.rcid;
      referrerParticipantId = payload.rpid;
      visitJti = payload.jti;
    }
  }

  if (!referralCodeId && params.referralCodeFallback?.trim()) {
    const codeRow = await db.referralCode.findUnique({
      where: { code: params.referralCodeFallback.trim().toUpperCase() },
      select: { id: true, campaignId: true, participantId: true, isActive: true },
    });
    if (codeRow && codeRow.isActive && codeRow.campaignId === params.campaignId) {
      referralCodeId = codeRow.id;
      referrerParticipantId = codeRow.participantId;
    }
  }

  if (!referralCodeId || !referrerParticipantId) {
    return null;
  }

  // Block self-referral strictly
  if (referrerParticipantId === params.referredParticipantId) {
    await db.referralFraudFlag.create({
      data: {
        campaignId: params.campaignId,
        participantId: params.referredParticipantId,
        signalCode: 'SELF_REFERRAL',
        weight: 100,
        summary: 'Self-referral attempt blocked automatically.',
      },
    });
    return null;
  }

  const created = await db.referralRecord.create({
    data: {
      campaignId: params.campaignId,
      referralCodeId,
      referrerParticipantId,
      referredParticipantId: params.referredParticipantId,
      state: 'REGISTRATION_STARTED',
    },
  });

  if (visitJti) {
    await db.referralVisit.updateMany({
      where: { attributionTokenId: visitJti, consumedAt: null },
      data: { consumedAt: new Date() },
    });
  }

  await logReferralStatusHistory(db, {
    campaignId: params.campaignId,
    participantId: params.referredParticipantId,
    referralId: created.id,
    fromState: 'VISIT_RECORDED',
    toState: 'REGISTRATION_STARTED',
    actorType: 'SYSTEM',
    note: 'Attribution locked to first valid registration.',
  });

  if (params.otpVerified) {
    await transitionReferralRecord(db, {
      referralId: created.id,
      toState: 'OTP_VERIFIED',
      actorType: 'SYSTEM',
      note: 'Participant OTP verified at registration.',
    });
  }

  const fraudResult = await evaluateReferralFraud(db, {
    campaignId: params.campaignId,
    referralId: created.id,
    referrerParticipantId,
    referredParticipantId: params.referredParticipantId,
    deviceRiskHash: params.deviceRiskHash,
    ipHash: params.ipHash,
    proxySuspect: params.proxySuspect,
    otpVerified: params.otpVerified,
    fraudConfigJson: params.fraudConfigJson,
  });

  if (fraudResult.category === 'HOLD' || fraudResult.category === 'INVESTIGATION') {
    await transitionReferralRecord(db, {
      referralId: created.id,
      toState: 'FRAUD_REVIEW',
      actorType: 'SYSTEM',
      note: `Queued for admin fraud review (${fraudResult.category}, score ${fraudResult.score}).`,
    });
  }

  return created;
}
