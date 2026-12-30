import type { Prisma, PrismaClient } from '@prisma/client';
import { logReferralStatusHistory, type ReferralActorType } from './auditService';

type DbClient = PrismaClient | Prisma.TransactionClient;

export type ReferralState =
  | 'VISIT_RECORDED'
  | 'REGISTRATION_STARTED'
  | 'OTP_VERIFIED'
  | 'JOIN_CLAIMED'
  | 'CONTACT_VERIFIED'
  | 'FRAUD_REVIEW'
  | 'FRAUD_PASSED'
  | 'FRAUD_REJECTED'
  | 'RETENTION_PENDING'
  | 'MEMBERSHIP_VERIFIED'
  | 'RETENTION_VERIFIED'
  | 'ELIGIBLE'
  | 'REWARD_APPROVED'
  | 'REWARD_DISPATCHED'
  | 'REWARD_DELIVERED';

/**
 * Strict backend-controlled transition table.
 * MEMBERSHIP_VERIFIED is ONLY reachable via manual admin review or future
 * official independent evidence — never from clicks, IPs, or screenshots.
 */
const ALLOWED_TRANSITIONS: Record<ReferralState, readonly ReferralState[]> = {
  VISIT_RECORDED: ['REGISTRATION_STARTED'],
  REGISTRATION_STARTED: ['OTP_VERIFIED', 'CONTACT_VERIFIED', 'ELIGIBLE', 'FRAUD_REVIEW', 'FRAUD_REJECTED'],
  OTP_VERIFIED: ['JOIN_CLAIMED', 'CONTACT_VERIFIED', 'ELIGIBLE', 'FRAUD_REVIEW', 'FRAUD_REJECTED'],
  JOIN_CLAIMED: ['CONTACT_VERIFIED', 'ELIGIBLE', 'FRAUD_REVIEW', 'FRAUD_PASSED', 'FRAUD_REJECTED'],
  CONTACT_VERIFIED: ['ELIGIBLE', 'FRAUD_REVIEW', 'FRAUD_PASSED', 'FRAUD_REJECTED', 'RETENTION_PENDING', 'MEMBERSHIP_VERIFIED'],
  FRAUD_REVIEW: ['FRAUD_PASSED', 'FRAUD_REJECTED', 'CONTACT_VERIFIED', 'ELIGIBLE', 'MEMBERSHIP_VERIFIED', 'RETENTION_PENDING'],
  FRAUD_PASSED: ['RETENTION_PENDING', 'MEMBERSHIP_VERIFIED', 'RETENTION_VERIFIED', 'ELIGIBLE', 'FRAUD_REJECTED'],
  FRAUD_REJECTED: ['FRAUD_REVIEW'],
  RETENTION_PENDING: ['MEMBERSHIP_VERIFIED', 'RETENTION_VERIFIED', 'FRAUD_REVIEW', 'FRAUD_REJECTED'],
  MEMBERSHIP_VERIFIED: ['RETENTION_PENDING', 'RETENTION_VERIFIED', 'ELIGIBLE', 'FRAUD_REVIEW', 'FRAUD_REJECTED'],
  RETENTION_VERIFIED: ['ELIGIBLE', 'FRAUD_REVIEW', 'FRAUD_REJECTED'],
  ELIGIBLE: ['REWARD_APPROVED', 'FRAUD_REVIEW', 'FRAUD_REJECTED'],
  REWARD_APPROVED: ['REWARD_DISPATCHED', 'FRAUD_REVIEW'],
  REWARD_DISPATCHED: ['REWARD_DELIVERED'],
  REWARD_DELIVERED: [],
};

export function canTransitionReferralState(
  fromState: string,
  toState: ReferralState,
): boolean {
  const allowed = ALLOWED_TRANSITIONS[fromState as ReferralState];
  if (!allowed) return false;
  return allowed.includes(toState);
}

export class InvalidReferralTransitionError extends Error {
  status = 409;
  constructor(fromState: string, toState: string) {
    super(`Invalid referral state transition: ${fromState} -> ${toState}`);
    this.name = 'InvalidReferralTransitionError';
  }
}

export async function transitionReferralRecord(
  db: DbClient,
  params: {
    referralId: string;
    toState: ReferralState;
    actorType: ReferralActorType;
    actorId?: string | null;
    note?: string | null;
    extraData?: Prisma.ReferralRecordUpdateInput;
    metaJson?: Prisma.InputJsonValue;
  },
) {
  const current = await db.referralRecord.findUnique({
    where: { id: params.referralId },
    select: { id: true, campaignId: true, referredParticipantId: true, state: true },
  });

  if (!current) {
    const err = new Error('Referral record not found.');
    (err as Error & { status?: number }).status = 404;
    throw err;
  }

  if (current.state === params.toState) {
    return current;
  }

  if (!canTransitionReferralState(current.state, params.toState)) {
    throw new InvalidReferralTransitionError(current.state, params.toState);
  }

  const now = new Date();
  const timestampPatch: Prisma.ReferralRecordUpdateInput = {};
  switch (params.toState) {
    case 'OTP_VERIFIED':
      timestampPatch.otpVerifiedAt = now;
      break;
    case 'JOIN_CLAIMED':
      timestampPatch.joinClaimedAt = now;
      break;
    case 'CONTACT_VERIFIED':
      timestampPatch.contactVerifiedAt = now;
      break;
    case 'FRAUD_PASSED':
      timestampPatch.fraudCheckedAt = now;
      break;
    case 'MEMBERSHIP_VERIFIED':
      timestampPatch.membershipVerifiedAt = now;
      break;
    case 'RETENTION_VERIFIED':
      timestampPatch.retentionVerifiedAt = now;
      break;
    case 'ELIGIBLE':
      timestampPatch.eligibleAt = now;
      break;
    case 'REWARD_APPROVED':
      timestampPatch.rewardApprovedAt = now;
      break;
    case 'REWARD_DISPATCHED':
      timestampPatch.rewardDispatchedAt = now;
      break;
    case 'REWARD_DELIVERED':
      timestampPatch.rewardDeliveredAt = now;
      break;
    default:
      break;
  }

  const updated = await db.referralRecord.update({
    where: { id: current.id },
    data: {
      state: params.toState,
      ...timestampPatch,
      ...(params.extraData ?? {}),
    },
  });

  await logReferralStatusHistory(db, {
    campaignId: current.campaignId,
    participantId: current.referredParticipantId,
    referralId: current.id,
    fromState: current.state,
    toState: params.toState,
    actorType: params.actorType,
    actorId: params.actorId ?? null,
    note: params.note ?? null,
    metaJson: params.metaJson,
  });

  return updated;
}
