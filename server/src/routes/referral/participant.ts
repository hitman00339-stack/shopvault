import { Router, type Response } from 'express';
import { prisma } from '../../prisma';
import {
  requireReferralSession,
  type ReferralAuthenticatedRequest,
} from '../../middleware/referral/sessionAuth';
import { logReferralStatusHistory } from '../../services/referral/auditService';
import { transitionReferralRecord } from '../../services/referral/stateMachine';
import {
  ensureParticipantWhatsappCode,
  getWhatsappWebhookStatus,
} from '../../services/referral/whatsappService';
import { maskParticipantName, maskPhone } from '../../utils/referral/phone';
import { parsePaginationParams } from '../../utils/pagination';

const router = Router();

const ELIGIBLE_STATES = new Set([
  'CONTACT_VERIFIED',
  'ELIGIBLE',
  'REWARD_APPROVED',
  'REWARD_DISPATCHED',
  'REWARD_DELIVERED',
]);

function mapParticipantSafeStatus(state: string): {
  label: string;
  tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger';
} {
  switch (state) {
    case 'REWARD_DELIVERED':
      return { label: 'Reward Delivered', tone: 'success' };
    case 'REWARD_DISPATCHED':
      return { label: 'Reward Dispatched', tone: 'success' };
    case 'REWARD_APPROVED':
      return { label: 'Reward Approved', tone: 'success' };
    case 'ELIGIBLE':
      return { label: 'Eligible', tone: 'success' };
    case 'RETENTION_VERIFIED':
      return { label: 'Retention Complete', tone: 'info' };
    case 'MEMBERSHIP_VERIFIED':
      return { label: 'Manually Verified', tone: 'info' };
    case 'RETENTION_PENDING':
      return { label: 'In Retention Review', tone: 'info' };
    case 'CONTACT_VERIFIED':
      return { label: 'Contact Verified', tone: 'info' };
    case 'JOIN_CLAIMED':
      return { label: 'Join Claimed', tone: 'warning' };
    case 'OTP_VERIFIED':
      return { label: 'OTP Verified', tone: 'warning' };
    case 'FRAUD_REVIEW':
      return { label: 'Under Review', tone: 'warning' };
    case 'FRAUD_PASSED':
      return { label: 'Review Passed', tone: 'info' };
    case 'FRAUD_REJECTED':
      return { label: 'Not Eligible', tone: 'danger' };
    default:
      return { label: 'Pending', tone: 'neutral' };
  }
}

// Protected participant endpoints require isolated referral session token
router.get('/dashboard', requireReferralSession, async (req: ReferralAuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const auth = req.referralAuth!;
    const [participant, campaign, codeRow, referrals, claims] = await Promise.all([
      prisma.referralParticipant.findUnique({
        where: { id: auth.participantId },
        select: {
          id: true,
          fullName: true,
          phoneLast4: true,
          status: true,
          otpVerifiedAt: true,
          joinClaimedAt: true,
          contactVerifiedAt: true,
          contactVerifiedMethod: true,
          createdAt: true,
        },
      }),
      prisma.referralCampaign.findUnique({
        where: { id: auth.campaignId },
        select: {
          id: true,
          slug: true,
          title: true,
          targetReferrals: true,
          retentionDays: true,
          status: true,
          whatsappChannelUrl: true,
          rewards: {
            where: { isActive: true },
            orderBy: { requiredEligible: 'asc' },
            select: {
              id: true,
              title: true,
              description: true,
              imageUrl: true,
              requiredEligible: true,
              stock: true,
            },
          },
        },
      }),
      prisma.referralCode.findFirst({
        where: { participantId: auth.participantId, isActive: true },
        select: { id: true, code: true, shareCount: true },
      }),
      prisma.referralRecord.findMany({
        where: { campaignId: auth.campaignId, referrerParticipantId: auth.participantId },
        select: { state: true, otpVerifiedAt: true, joinClaimedAt: true, contactVerifiedAt: true },
      }),
      prisma.referralRewardClaim.findMany({
        where: { campaignId: auth.campaignId, participantId: auth.participantId },
        include: {
          reward: { select: { id: true, title: true, description: true, imageUrl: true, requiredEligible: true } },
          delivery: {
            select: {
              status: true,
              courierName: true,
              trackingNumber: true,
              trackingUrl: true,
              dispatchedAt: true,
              deliveredAt: true,
            },
          },
        },
      }),
    ]);

    if (!participant || !campaign) {
      res.status(404).json({ error: 'Participant profile not found.' });
      return;
    }

    const visits = codeRow
      ? await prisma.referralVisit.count({
          where: { campaignId: auth.campaignId, referralCodeId: codeRow.id },
        })
      : 0;

    let otpVerifiedCount = 0;
    let joinClaimsCount = 0;
    let contactVerifiedCount = 0;
    let eligibleCount = 0;
    let rejectedCount = 0;
    let pendingCount = 0;

    for (const r of referrals) {
      if (r.otpVerifiedAt) otpVerifiedCount += 1;
      if (r.joinClaimedAt) joinClaimsCount += 1;
      if (r.contactVerifiedAt) contactVerifiedCount += 1;
      if (r.state === 'FRAUD_REJECTED') {
        rejectedCount += 1;
      } else if (r.contactVerifiedAt || ELIGIBLE_STATES.has(r.state)) {
        eligibleCount += 1;
      } else {
        pendingCount += 1;
      }
    }

    const whatsapp = await ensureParticipantWhatsappCode(participant.id);
    const waStatus = getWhatsappWebhookStatus();

    const target = Math.max(1, campaign.targetReferrals);
    res.status(200).json({
      participant: {
        id: participant.id,
        fullName: participant.fullName,
        phoneLast4: participant.phoneLast4,
        status: participant.status,
        otpVerifiedAt: participant.otpVerifiedAt?.toISOString() ?? null,
        joinClaimedAt: participant.joinClaimedAt?.toISOString() ?? null,
        contactVerifiedAt: participant.contactVerifiedAt?.toISOString() ?? null,
        contactVerifiedMethod: participant.contactVerifiedMethod ?? null,
        joinedAt: participant.createdAt.toISOString(),
      },
      campaign: {
        id: campaign.id,
        slug: campaign.slug,
        title: campaign.title,
        targetReferrals: target,
        retentionDays: campaign.retentionDays,
        status: campaign.status,
        whatsappChannelUrl: campaign.whatsappChannelUrl,
      },
      referralCode: codeRow?.code ?? null,
      shareCount: codeRow?.shareCount ?? 0,
      whatsapp: {
        ...whatsapp,
        webhookConfigured: waStatus.configured,
      },
      stats: {
        visits,
        registrations: referrals.length,
        otpVerified: otpVerifiedCount,
        joinClaims: joinClaimsCount,
        contactVerified: contactVerifiedCount,
        pending: pendingCount,
        eligible: eligibleCount,
        rejected: rejectedCount,
        target,
        remaining: Math.max(0, target - eligibleCount),
      },
      rewards: campaign.rewards,
      claims: claims.map((c) => ({
        id: c.id,
        rewardId: c.rewardId,
        status: c.status,
        eligibleCountSnap: c.eligibleCountSnap,
        reward: c.reward,
        delivery: c.delivery
          ? {
              status: c.delivery.status,
              courierName: c.delivery.courierName,
              trackingNumber: c.delivery.trackingNumber,
              trackingUrl: c.delivery.trackingUrl,
              dispatchedAt: c.delivery.dispatchedAt?.toISOString() ?? null,
              deliveredAt: c.delivery.deliveredAt?.toISOString() ?? null,
            }
          : null,
      })),
    });
  } catch (err) {
    console.error('Referral GET /dashboard error:', err);
    res.status(500).json({ error: 'Unable to load referral dashboard.' });
  }
});

// GET /api/referral/v1/my-referrals (strictly masked identities — never full phones or fraud weights!)
router.get('/my-referrals', requireReferralSession, async (req: ReferralAuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const auth = req.referralAuth!;
    const { take, skip } = parsePaginationParams(
      req.query as Record<string, unknown>,
      25,
      100,
    );

    const [total, rows] = await Promise.all([
      prisma.referralRecord.count({
        where: { campaignId: auth.campaignId, referrerParticipantId: auth.participantId },
      }),
      prisma.referralRecord.findMany({
        where: { campaignId: auth.campaignId, referrerParticipantId: auth.participantId },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        select: {
          id: true,
          state: true,
          rejectionReason: true,
          createdAt: true,
          contactVerifiedAt: true,
          retentionEndsAt: true,
          eligibleAt: true,
          referred: {
            select: {
              fullName: true,
              normalizedPhone: true,
            },
          },
        },
      }),
    ]);

    res.status(200).json({
      total,
      hasMore: skip + rows.length < total,
      items: rows.map((r) => {
        const badge = mapParticipantSafeStatus(r.state);
        return {
          id: r.id,
          maskedName: maskParticipantName(r.referred.fullName),
          maskedPhone: maskPhone(r.referred.normalizedPhone),
          status: r.state,
          statusLabel: badge.label,
          statusTone: badge.tone,
          reason: r.state === 'FRAUD_REJECTED' ? r.rejectionReason || 'Did not meet eligibility rules.' : null,
          contactVerifiedAt: r.contactVerifiedAt?.toISOString() ?? null,
          retentionEndsAt: r.retentionEndsAt?.toISOString() ?? null,
          eligibleAt: r.eligibleAt?.toISOString() ?? null,
          createdAt: r.createdAt.toISOString(),
        };
      }),
    });
  } catch (err) {
    console.error('Referral GET /my-referrals error:', err);
    res.status(500).json({ error: 'Unable to load referrals.' });
  }
});

// GET /api/referral/v1/reward-status
router.get('/reward-status', requireReferralSession, async (req: ReferralAuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const auth = req.referralAuth!;
    const [campaign, eligibleCount, claims] = await Promise.all([
      prisma.referralCampaign.findUnique({
        where: { id: auth.campaignId },
        select: {
          targetReferrals: true,
          rewards: {
            where: { isActive: true },
            orderBy: { requiredEligible: 'asc' },
          },
        },
      }),
      prisma.referralRecord.count({
        where: {
          campaignId: auth.campaignId,
          referrerParticipantId: auth.participantId,
          state: { not: 'FRAUD_REJECTED' },
          OR: [
            { contactVerifiedAt: { not: null } },
            { state: { in: Array.from(ELIGIBLE_STATES) } },
          ],
        },
      }),
      prisma.referralRewardClaim.findMany({
        where: { campaignId: auth.campaignId, participantId: auth.participantId },
        include: {
          reward: true,
          delivery: true,
        },
      }),
    ]);

    res.status(200).json({
      eligibleCount,
      targetReferrals: campaign?.targetReferrals ?? 20,
      rewards: (campaign?.rewards ?? []).map((rw) => ({
        id: rw.id,
        title: rw.title,
        description: rw.description,
        imageUrl: rw.imageUrl,
        requiredEligible: rw.requiredEligible,
        stock: rw.stock,
        unlocked: eligibleCount >= rw.requiredEligible,
      })),
      claims: claims.map((c) => ({
        id: c.id,
        rewardId: c.rewardId,
        rewardTitle: c.reward.title,
        status: c.status,
        eligibleCountSnap: c.eligibleCountSnap,
        delivery: c.delivery
          ? {
              status: c.delivery.status,
              courierName: c.delivery.courierName,
              trackingNumber: c.delivery.trackingNumber,
              trackingUrl: c.delivery.trackingUrl,
              dispatchedAt: c.delivery.dispatchedAt?.toISOString() ?? null,
              deliveredAt: c.delivery.deliveredAt?.toISOString() ?? null,
            }
          : null,
      })),
    });
  } catch (err) {
    console.error('Referral GET /reward-status error:', err);
    res.status(500).json({ error: 'Unable to load reward status.' });
  }
});

// POST /api/referral/v1/claim-channel-join (honest state: JOIN_CLAIMED, NOT membership verified)
router.post('/claim-channel-join', requireReferralSession, async (req: ReferralAuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const auth = req.referralAuth!;
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      const participant = await tx.referralParticipant.findUnique({
        where: { id: auth.participantId },
        select: { id: true, campaignId: true, status: true, joinClaimedAt: true },
      });
      if (!participant) return;

      if (!participant.joinClaimedAt) {
        await tx.referralParticipant.update({
          where: { id: participant.id },
          data: { joinClaimedAt: now },
        });
        await logReferralStatusHistory(tx, {
          campaignId: participant.campaignId,
          participantId: participant.id,
          fromState: participant.status,
          toState: 'JOIN_CLAIMED',
          actorType: 'PARTICIPANT',
          actorId: participant.id,
          note: 'Participant reported clicking WhatsApp Channel join (not verified membership).',
        });
      }

      const referral = await tx.referralRecord.findUnique({
        where: {
          campaignId_referredParticipantId: {
            campaignId: participant.campaignId,
            referredParticipantId: participant.id,
          },
        },
        select: { id: true, state: true },
      });
      if (referral && referral.state === 'OTP_VERIFIED') {
        await transitionReferralRecord(tx, {
          referralId: referral.id,
          toState: 'JOIN_CLAIMED',
          actorType: 'PARTICIPANT',
          actorId: participant.id,
          note: 'Participant claimed WhatsApp Channel join (awaiting unique-code Contact Verification).',
        });
      }
    });

    const whatsapp = await ensureParticipantWhatsappCode(auth.participantId);
    res.status(200).json({ ok: true, whatsapp });
  } catch (err) {
    console.error('Referral POST /claim-channel-join error:', err);
    res.status(500).json({ error: 'Unable to record channel join claim.' });
  }
});

// POST /api/referral/v1/referral/share
router.post('/referral/share', requireReferralSession, async (req: ReferralAuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const auth = req.referralAuth!;
    const updated = await prisma.referralCode.updateMany({
      where: { participantId: auth.participantId, isActive: true },
      data: { shareCount: { increment: 1 } },
    });
    res.status(200).json({ ok: true, updated: updated.count });
  } catch (err) {
    console.error('Referral POST /referral/share error:', err);
    res.status(500).json({ error: 'Unable to record share event.' });
  }
});

// POST /api/referral/v1/logout
router.post('/logout', requireReferralSession, async (req: ReferralAuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const auth = req.referralAuth!;
    await prisma.referralSession.update({
      where: { id: auth.sessionId },
      data: { revokedAt: new Date() },
    });
    res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Referral POST /logout error:', err);
    res.status(500).json({ error: 'Unable to sign out.' });
  }
});

export default router;
