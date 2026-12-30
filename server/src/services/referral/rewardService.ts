import { prisma } from '../../prisma';
import { logReferralAdminAudit } from './auditService';

const ELIGIBLE_STATES = [
  'CONTACT_VERIFIED',
  'ELIGIBLE',
  'REWARD_APPROVED',
  'REWARD_DISPATCHED',
  'REWARD_DELIVERED',
];

export async function getParticipantEligibleCount(
  campaignId: string,
  participantId: string,
): Promise<number> {
  return prisma.referralRecord.count({
    where: {
      campaignId,
      referrerParticipantId: participantId,
      state: { not: 'FRAUD_REJECTED' },
      OR: [
        { contactVerifiedAt: { not: null } },
        { state: { in: ELIGIBLE_STATES } },
      ],
    },
  });
}

export async function approveOrRejectRewardClaim(params: {
  campaignId: string;
  rewardId: string;
  participantId: string;
  decision: 'APPROVE' | 'REJECT';
  adminUserId: string;
  adminEmail?: string | null;
  note?: string | null;
}) {
  return prisma.$transaction(async (tx) => {
    const reward = await tx.referralReward.findUnique({
      where: { id: params.rewardId },
    });
    if (!reward || reward.campaignId !== params.campaignId) {
      const err = new Error('Reward not found for this campaign.');
      (err as Error & { status?: number }).status = 404;
      throw err;
    }

    const eligibleCount = await tx.referralRecord.count({
      where: {
        campaignId: params.campaignId,
        referrerParticipantId: params.participantId,
        state: { not: 'FRAUD_REJECTED' },
        OR: [
          { contactVerifiedAt: { not: null } },
          { state: { in: ELIGIBLE_STATES } },
        ],
      },
    });

    if (params.decision === 'APPROVE' && eligibleCount < reward.requiredEligible) {
      const err = new Error(
        `Participant has ${eligibleCount} / ${reward.requiredEligible} eligible referrals.`,
      );
      (err as Error & { status?: number }).status = 400;
      throw err;
    }

    const existing = await tx.referralRewardClaim.findUnique({
      where: {
        campaignId_participantId_rewardId: {
          campaignId: params.campaignId,
          participantId: params.participantId,
          rewardId: params.rewardId,
        },
      },
    });

    if (params.decision === 'APPROVE' && (!existing || existing.status !== 'APPROVED')) {
      if (reward.stock <= 0) {
        const err = new Error('Reward stock is exhausted.');
        (err as Error & { status?: number }).status = 409;
        throw err;
      }
      await tx.referralReward.update({
        where: { id: reward.id },
        data: { stock: { decrement: 1 } },
      });
    }

    const nextStatus = params.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const now = new Date();
    const claim = existing
      ? await tx.referralRewardClaim.update({
          where: { id: existing.id },
          data: {
            status: nextStatus,
            eligibleCountSnap: eligibleCount,
            approvedByAdminId: params.decision === 'APPROVE' ? params.adminUserId : null,
            approvedAt: params.decision === 'APPROVE' ? now : null,
            rejectedReason: params.decision === 'REJECT' ? params.note?.trim() || 'Rejected by admin' : null,
            adminNote: params.note?.trim() || null,
          },
        })
      : await tx.referralRewardClaim.create({
          data: {
            campaignId: params.campaignId,
            rewardId: params.rewardId,
            participantId: params.participantId,
            eligibleCountSnap: eligibleCount,
            status: nextStatus,
            approvedByAdminId: params.decision === 'APPROVE' ? params.adminUserId : null,
            approvedAt: params.decision === 'APPROVE' ? now : null,
            rejectedReason: params.decision === 'REJECT' ? params.note?.trim() || 'Rejected by admin' : null,
            adminNote: params.note?.trim() || null,
          },
        });

    await logReferralAdminAudit(tx, {
      campaignId: params.campaignId,
      adminUserId: params.adminUserId,
      adminEmail: params.adminEmail,
      action: params.decision === 'APPROVE' ? 'REWARD_APPROVED' : 'REWARD_REJECTED',
      entityType: 'ReferralRewardClaim',
      entityId: claim.id,
      summary: `${params.decision === 'APPROVE' ? 'Approved' : 'Rejected'} reward "${reward.title}" (${eligibleCount}/${reward.requiredEligible} eligible).`,
    });

    return claim;
  });
}
