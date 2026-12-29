import type { Prisma, PrismaClient } from '@prisma/client';

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface FraudConfig {
  deviceClusterWeight: number;
  velocityWeight: number;
  ipRepeatWeight: number;
  proxyHeaderWeight: number;
  otpVerifiedCredit: number;
  reviewThreshold: number;
  holdThreshold: number;
  investigationThreshold: number;
  velocityWindowMin: number;
  velocityMaxPerHour: number;
}

export const DEFAULT_FRAUD_CONFIG: FraudConfig = {
  deviceClusterWeight: 35,
  velocityWeight: 25,
  ipRepeatWeight: 15,
  proxyHeaderWeight: 10,
  otpVerifiedCredit: -10,
  reviewThreshold: 20,
  holdThreshold: 50,
  investigationThreshold: 80,
  velocityWindowMin: 60,
  velocityMaxPerHour: 5,
};

export function resolveFraudConfig(raw: unknown): FraudConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_FRAUD_CONFIG;
  const obj = raw as Partial<Record<keyof FraudConfig, unknown>>;
  const num = (key: keyof FraudConfig, fallback: number): number => {
    const v = Number(obj[key]);
    return Number.isFinite(v) ? v : fallback;
  };
  return {
    deviceClusterWeight: num('deviceClusterWeight', DEFAULT_FRAUD_CONFIG.deviceClusterWeight),
    velocityWeight: num('velocityWeight', DEFAULT_FRAUD_CONFIG.velocityWeight),
    ipRepeatWeight: num('ipRepeatWeight', DEFAULT_FRAUD_CONFIG.ipRepeatWeight),
    proxyHeaderWeight: num('proxyHeaderWeight', DEFAULT_FRAUD_CONFIG.proxyHeaderWeight),
    otpVerifiedCredit: num('otpVerifiedCredit', DEFAULT_FRAUD_CONFIG.otpVerifiedCredit),
    reviewThreshold: num('reviewThreshold', DEFAULT_FRAUD_CONFIG.reviewThreshold),
    holdThreshold: num('holdThreshold', DEFAULT_FRAUD_CONFIG.holdThreshold),
    investigationThreshold: num('investigationThreshold', DEFAULT_FRAUD_CONFIG.investigationThreshold),
    velocityWindowMin: Math.max(10, num('velocityWindowMin', DEFAULT_FRAUD_CONFIG.velocityWindowMin)),
    velocityMaxPerHour: Math.max(2, num('velocityMaxPerHour', DEFAULT_FRAUD_CONFIG.velocityMaxPerHour)),
  };
}

export type FraudCategory = 'NORMAL' | 'REVIEW' | 'HOLD' | 'INVESTIGATION';

export function categorizeFraudScore(
  score: number,
  cfg: FraudConfig = DEFAULT_FRAUD_CONFIG,
): FraudCategory {
  if (score >= cfg.investigationThreshold) return 'INVESTIGATION';
  if (score >= cfg.holdThreshold) return 'HOLD';
  if (score >= cfg.reviewThreshold) return 'REVIEW';
  return 'NORMAL';
}

/**
 * Multi-signal, privacy-conscious fraud scoring.
 * IMPORTANT: shared IP / device (hostel/college/mobile carrier NAT) creates
 * review flags ONLY — never auto-rejection. Weights are NEVER sent to participants.
 */
export async function evaluateReferralFraud(
  db: DbClient,
  params: {
    campaignId: string;
    referralId: string;
    referrerParticipantId: string;
    referredParticipantId: string;
    deviceRiskHash: string | null;
    ipHash: string | null;
    proxySuspect: boolean;
    otpVerified: boolean;
    fraudConfigJson?: unknown;
  },
) {
  const cfg = resolveFraudConfig(params.fraudConfigJson);
  let score = 0;
  const flags: Array<{
    signalCode: string;
    weight: number;
    summary: string;
    metaJson?: Prisma.InputJsonValue;
  }> = [];

  if (params.deviceRiskHash) {
    const otherDeviceCount = await db.referralDeviceRiskSignal.count({
      where: {
        deviceRiskHash: params.deviceRiskHash,
        participant: {
          campaignId: params.campaignId,
          id: { not: params.referredParticipantId },
        },
      },
    });
    if (otherDeviceCount >= 1) {
      score += cfg.deviceClusterWeight;
      flags.push({
        signalCode: 'DEVICE_CLUSTER',
        weight: cfg.deviceClusterWeight,
        summary: `Device signal shared with ${otherDeviceCount} other participant(s) (review only; may be shared phone/family).`,
        metaJson: { otherDeviceCount },
      });
    }
  }

  const windowStart = new Date(Date.now() - cfg.velocityWindowMin * 60 * 1000);
  const recentReferrerCount = await db.referralRecord.count({
    where: {
      campaignId: params.campaignId,
      referrerParticipantId: params.referrerParticipantId,
      createdAt: { gte: windowStart },
    },
  });
  if (recentReferrerCount > cfg.velocityMaxPerHour) {
    score += cfg.velocityWeight;
    flags.push({
      signalCode: 'VELOCITY_SPIKE',
      weight: cfg.velocityWeight,
      summary: `${recentReferrerCount} referrals created in last ${cfg.velocityWindowMin} min.`,
      metaJson: { recentReferrerCount, windowMin: cfg.velocityWindowMin },
    });
  }

  if (params.ipHash) {
    const otherIpParticipants = await db.referralParticipant.count({
      where: {
        campaignId: params.campaignId,
        signupIpHash: params.ipHash,
        id: { not: params.referredParticipantId },
      },
    });
    if (otherIpParticipants >= 2) {
      score += cfg.ipRepeatWeight;
      flags.push({
        signalCode: 'IP_REPEAT',
        weight: cfg.ipRepeatWeight,
        summary: `Signup IP hash seen on ${otherIpParticipants} other participant(s) (review only; carrier NAT/Wi-Fi may be shared).`,
        metaJson: { otherIpParticipants },
      });
    }
  }

  if (params.proxySuspect) {
    score += cfg.proxyHeaderWeight;
    flags.push({
      signalCode: 'PROXY_HEADER',
      weight: cfg.proxyHeaderWeight,
      summary: 'Multiple proxy/VPN forwarding headers detected.',
    });
  }

  if (params.otpVerified) {
    score += cfg.otpVerifiedCredit;
  }

  score = Math.max(0, Math.min(100, score));
  const category = categorizeFraudScore(score, cfg);

  if (flags.length > 0) {
    await db.referralFraudFlag.createMany({
      data: flags.map((f) => ({
        campaignId: params.campaignId,
        participantId: params.referredParticipantId,
        referralId: params.referralId,
        signalCode: f.signalCode,
        weight: f.weight,
        summary: f.summary,
        metaJson: f.metaJson,
      })),
    });
  }

  await db.referralRecord.update({
    where: { id: params.referralId },
    data: {
      fraudScore: score,
      fraudCategory: category,
      fraudCheckedAt: new Date(),
    },
  });

  return { score, category, flagCount: flags.length };
}
