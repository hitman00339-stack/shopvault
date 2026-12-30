import { Router, type Response } from 'express';
import { prisma } from '../../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
} from '../../middleware/auth';
import { logReferralAdminAudit } from '../../services/referral/auditService';
import { getOtpProviderStatus } from '../../services/referral/otpProvider';
import { approveOrRejectRewardClaim } from '../../services/referral/rewardService';
import { transitionReferralRecord, type ReferralState } from '../../services/referral/stateMachine';
import {
  getWhatsappWebhookStatus,
  manualVerifyParticipantContact,
} from '../../services/referral/whatsappService';
import { parsePaginationParams } from '../../utils/pagination';
import { maskEmail, maskPhone } from '../../utils/referral/phone';

const router = Router();

router.use('/admin', authenticate, requireRole('admin'));

function getErrStatus(err: unknown, fallback = 500): number {
  if (err && typeof err === 'object' && 'status' in err) {
    const s = (err as { status?: unknown }).status;
    if (typeof s === 'number' && s >= 400 && s < 600) return s;
  }
  return fallback;
}

function cleanStr(val: unknown, maxLen = 500): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

// GET /api/referral/v1/admin/overview
router.get('/admin/overview', async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const [
      campaignsCount,
      activeCampaignsCount,
      participantsCount,
      contactVerifiedCount,
      referralsCount,
      fraudReviewCount,
      eligibleCount,
      pendingClaimsCount,
    ] = await Promise.all([
      prisma.referralCampaign.count(),
      prisma.referralCampaign.count({ where: { status: 'ACTIVE' } }),
      prisma.referralParticipant.count(),
      prisma.referralParticipant.count({ where: { contactVerifiedAt: { not: null } } }),
      prisma.referralRecord.count(),
      prisma.referralRecord.count({ where: { state: 'FRAUD_REVIEW' } }),
      prisma.referralRecord.count({
        where: {
          state: { not: 'FRAUD_REJECTED' },
          OR: [
            { contactVerifiedAt: { not: null } },
            { state: { in: ['CONTACT_VERIFIED', 'ELIGIBLE', 'REWARD_APPROVED', 'REWARD_DISPATCHED', 'REWARD_DELIVERED'] } },
          ],
        },
      }),
      prisma.referralRewardClaim.count({ where: { status: 'PENDING_APPROVAL' } }),
    ]);

    res.status(200).json({
      metrics: {
        campaigns: campaignsCount,
        activeCampaigns: activeCampaignsCount,
        participants: participantsCount,
        contactVerified: contactVerifiedCount,
        referrals: referralsCount,
        fraudReviewQueue: fraudReviewCount,
        eligibleReferrals: eligibleCount,
        pendingRewardClaims: pendingClaimsCount,
      },
      otpProvider: getOtpProviderStatus(),
      whatsappWebhook: getWhatsappWebhookStatus(),
    });
  } catch (err) {
    console.error('Referral admin overview error:', err);
    res.status(500).json({ error: 'Failed to load referral overview.' });
  }
});

// GET /api/referral/v1/admin/campaigns
router.get('/admin/campaigns', async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const campaigns = await prisma.referralCampaign.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        products: { orderBy: { sortOrder: 'asc' } },
        rewards: { orderBy: { requiredEligible: 'asc' } },
        _count: {
          select: {
            participants: true,
            records: true,
            rewardClaims: true,
          },
        },
      },
    });
    res.status(200).json({ campaigns });
  } catch (err) {
    console.error('Referral admin GET campaigns error:', err);
    res.status(500).json({ error: 'Failed to load campaigns.' });
  }
});

// POST /api/referral/v1/admin/campaigns (create or update)
router.post('/admin/campaigns', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = cleanStr(body.title, 160);
    const rawSlug = cleanStr(body.slug, 80)?.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    if (!title || !rawSlug) {
      res.status(400).json({ error: 'Campaign title and slug are required.' });
      return;
    }

    const allowedStatuses = ['DRAFT', 'ACTIVE', 'PAUSED', 'CLOSED'];
    const statusRaw = cleanStr(body.status, 16)?.toUpperCase() || 'ACTIVE';
    const status = allowedStatuses.includes(statusRaw) ? statusRaw : 'ACTIVE';
    const targetReferrals = Math.max(1, Math.min(1000, Number(body.targetReferrals) || 20));
    const retentionDays = Math.max(0, Math.min(90, Number(body.retentionDays) || 7));
    const maxWinners =
      body.maxWinners !== undefined && body.maxWinners !== null && body.maxWinners !== ''
        ? Math.max(1, Number(body.maxWinners) || 1)
        : null;

    const existingId = cleanStr(body.id, 80);
    const payload = {
      slug: rawSlug,
      title,
      heroHeadline: cleanStr(body.heroHeadline, 120) || 'INVITE 20. WIN REWARDS.',
      heroSubtitle:
        cleanStr(body.heroSubtitle, 400) ||
        'Invite genuine friends, complete WhatsApp code verification, and each verified friend counts immediately.',
      description: cleanStr(body.description, 4000) || '',
      rulesText: cleanStr(body.rulesText, 8000) || '',
      faqJson: Array.isArray(body.faq) ? body.faq : undefined,
      privacyText: cleanStr(body.privacyText, 8000) || '',
      supportContact: cleanStr(body.supportContact, 200),
      status,
      targetReferrals,
      retentionDays,
      maxWinners,
      whatsappChannelUrl: cleanStr(body.whatsappChannelUrl, 500),
      whatsappVerifyNumber: cleanStr(body.whatsappVerifyNumber, 32),
      fraudConfigJson:
        body.fraudConfigJson && typeof body.fraudConfigJson === 'object'
          ? (body.fraudConfigJson as object)
          : undefined,
      startsAt:
        typeof body.startsAt === 'string' && body.startsAt.trim()
          ? new Date(body.startsAt)
          : null,
      endsAt:
        typeof body.endsAt === 'string' && body.endsAt.trim()
          ? new Date(body.endsAt)
          : null,
    };

    const saved = existingId
      ? await prisma.referralCampaign.update({ where: { id: existingId }, data: payload })
      : await prisma.referralCampaign.create({
          data: {
            ...payload,
            createdByAdminId: req.user!.userId,
          },
        });

    await logReferralAdminAudit(prisma, {
      campaignId: saved.id,
      adminUserId: req.user!.userId,
      adminEmail: req.user!.email,
      action: existingId ? 'CAMPAIGN_UPDATED' : 'CAMPAIGN_CREATED',
      entityType: 'ReferralCampaign',
      entityId: saved.id,
      summary: `${existingId ? 'Updated' : 'Created'} campaign "${saved.title}" (${saved.status}, target ${saved.targetReferrals}, retention ${saved.retentionDays}d).`,
    });

    res.status(existingId ? 200 : 201).json({ campaign: saved });
  } catch (err) {
    console.error('Referral admin POST campaigns error:', err);
    res.status(500).json({ error: 'Failed to save campaign. Ensure slug is unique.' });
  }
});

// DELETE /api/referral/v1/admin/campaigns/:id
// Safely handles onDelete: Restrict relations (ReferralRecord.referralCode, ReferralRewardClaim.reward)
// inside prisma.$transaction. Blocks deletion with 409 when participant/referral data exists unless ?force=true.
router.delete('/admin/campaigns/:id', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const campaignId = String(req.params.id ?? '').trim();
    if (!campaignId) {
      res.status(400).json({ error: 'Campaign ID is required.' });
      return;
    }

    const force = String(req.query.force ?? '').trim().toLowerCase() === 'true';

    const campaign = await prisma.referralCampaign.findUnique({
      where: { id: campaignId },
      include: {
        _count: {
          select: {
            participants: true,
            records: true,
            rewardClaims: true,
            rewards: true,
            products: true,
          },
        },
      },
    });

    if (!campaign) {
      res.status(404).json({ ok: false, deleted: false, error: 'Campaign not found.' });
      return;
    }

    const counts = campaign._count;
    const hasParticipantData =
      counts.participants > 0 || counts.records > 0 || counts.rewardClaims > 0;

    if (hasParticipantData && !force) {
      res.status(409).json({
        ok: false,
        deleted: false,
        code: 'CAMPAIGN_HAS_DATA',
        error:
          'This campaign has existing participants, referrals, or reward claims. Pause or Close it instead, or confirm force delete to remove all campaign referral records.',
        counts,
      });
      return;
    }

    await prisma.$transaction(async (tx) => {
      // Clear reward deliveries & claims first (ReferralRewardClaim.reward is onDelete: Restrict)
      await tx.referralRewardDelivery.deleteMany({
        where: { claim: { campaignId } },
      });
      await tx.referralRewardClaim.deleteMany({ where: { campaignId } });
      await tx.referralReward.deleteMany({ where: { campaignId } });
      await tx.referralCampaignProduct.deleteMany({ where: { campaignId } });

      // Clear fraud reviews, flags, history, and referral records (ReferralRecord.referralCode is onDelete: Restrict)
      await tx.referralFraudReview.deleteMany({
        where: { referral: { campaignId } },
      });
      await tx.referralFraudFlag.deleteMany({ where: { campaignId } });
      await tx.referralStatusHistory.deleteMany({ where: { campaignId } });
      await tx.referralRecord.deleteMany({ where: { campaignId } });

      // Clear visits, codes, OTPs, participant telemetry, sessions, and participants
      await tx.referralVisit.deleteMany({ where: { campaignId } });
      await tx.referralCode.deleteMany({ where: { campaignId } });
      await tx.referralOtpVerification.deleteMany({ where: { campaignId } });
      await tx.referralDeviceRiskSignal.deleteMany({
        where: { participant: { campaignId } },
      });
      await tx.referralIpRiskEvent.deleteMany({
        where: { participant: { campaignId } },
      });
      await tx.referralSession.deleteMany({
        where: { participant: { campaignId } },
      });
      await tx.referralParticipant.deleteMany({ where: { campaignId } });

      // Preserve immutable audit record with campaignId: null (ReferralAdminAuditLog is onDelete: SetNull)
      await logReferralAdminAudit(tx, {
        campaignId: null,
        adminUserId: req.user!.userId,
        adminEmail: req.user!.email,
        action: hasParticipantData ? 'CAMPAIGN_FORCE_DELETED' : 'CAMPAIGN_DELETED',
        entityType: 'ReferralCampaign',
        entityId: campaignId,
        summary: `Deleted campaign "${campaign.title}" (slug: ${campaign.slug}, forced: ${hasParticipantData && force}, participants: ${counts.participants}, referrals: ${counts.records}, claims: ${counts.rewardClaims}).`,
      });

      await tx.referralCampaign.delete({ where: { id: campaignId } });
    });

    res.status(200).json({
      ok: true,
      deleted: true,
      id: campaignId,
      forced: Boolean(hasParticipantData && force),
      message:
        hasParticipantData && force
          ? `Campaign "${campaign.title}" and all its referral records were permanently deleted.`
          : `Campaign "${campaign.title}" deleted successfully.`,
    });
  } catch (err) {
    console.error('Referral admin DELETE campaign error:', err);
    res.status(500).json({ error: 'Failed to delete campaign.' });
  }
});

// POST /api/referral/v1/admin/campaigns/:id/products
router.post('/admin/campaigns/:id/products', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const campaignId = String(req.params.id ?? '').trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = cleanStr(body.title, 160);
    if (!campaignId || !title) {
      res.status(400).json({ error: 'Campaign ID and product title are required.' });
      return;
    }

    const created = await prisma.referralCampaignProduct.create({
      data: {
        campaignId,
        title,
        description: cleanStr(body.description, 1000),
        imageUrl: cleanStr(body.imageUrl, 500),
        stock: Math.max(0, Number(body.stock) || 0),
        sortOrder: Math.max(0, Number(body.sortOrder) || 0),
        isActive: body.isActive !== false,
      },
    });

    await logReferralAdminAudit(prisma, {
      campaignId,
      adminUserId: req.user!.userId,
      adminEmail: req.user!.email,
      action: 'CAMPAIGN_PRODUCT_ADDED',
      entityType: 'ReferralCampaignProduct',
      entityId: created.id,
      summary: `Added campaign reward product "${created.title}".`,
    });

    res.status(201).json({ product: created });
  } catch (err) {
    console.error('Referral admin add product error:', err);
    res.status(500).json({ error: 'Failed to add campaign product.' });
  }
});

// POST /api/referral/v1/admin/campaigns/:id/rewards
router.post('/admin/campaigns/:id/rewards', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const campaignId = String(req.params.id ?? '').trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = cleanStr(body.title, 160);
    if (!campaignId || !title) {
      res.status(400).json({ error: 'Campaign ID and reward title are required.' });
      return;
    }

    const created = await prisma.referralReward.create({
      data: {
        campaignId,
        campaignProductId: cleanStr(body.campaignProductId, 80),
        title,
        description: cleanStr(body.description, 1000),
        imageUrl: cleanStr(body.imageUrl, 500),
        requiredEligible: Math.max(1, Number(body.requiredEligible) || 20),
        stock: Math.max(0, Number(body.stock) || 0),
        isActive: body.isActive !== false,
      },
    });

    await logReferralAdminAudit(prisma, {
      campaignId,
      adminUserId: req.user!.userId,
      adminEmail: req.user!.email,
      action: 'REWARD_CREATED',
      entityType: 'ReferralReward',
      entityId: created.id,
      summary: `Created reward "${created.title}" (requires ${created.requiredEligible} eligible).`,
    });

    res.status(201).json({ reward: created });
  } catch (err) {
    console.error('Referral admin add reward error:', err);
    res.status(500).json({ error: 'Failed to add reward.' });
  }
});

// GET /api/referral/v1/admin/participants
router.get('/admin/participants', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { take, skip } = parsePaginationParams(
      req.query as Record<string, unknown>,
      25,
      100,
    );
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
    const campaignId = typeof req.query.campaignId === 'string' ? req.query.campaignId.trim() : '';

    const where: Record<string, unknown> = {};
    if (campaignId) where.campaignId = campaignId;
    if (status) where.status = status;
    if (q) {
      where.OR = [
        { fullName: { contains: q, mode: 'insensitive' } },
        { phoneLast4: { contains: q } },
        { whatsappVerifyCode: { contains: q.toUpperCase() } },
        { referralCodes: { some: { code: { contains: q.toUpperCase() } } } },
      ];
    }

    const [total, rows] = await Promise.all([
      prisma.referralParticipant.count({ where }),
      prisma.referralParticipant.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          referralCodes: { select: { code: true, shareCount: true }, take: 1 },
          _count: {
            select: {
              referralsGiven: true,
              fraudFlags: true,
              rewardClaims: true,
            },
          },
        },
      }),
    ]);

    res.status(200).json({
      total,
      hasMore: skip + rows.length < total,
      items: rows.map((p) => ({
        id: p.id,
        campaignId: p.campaignId,
        fullName: p.fullName,
        maskedPhone: maskPhone(p.normalizedPhone),
        maskedEmail: maskEmail(p.email),
        status: p.status,
        referralCode: p.referralCodes[0]?.code ?? null,
        shareCount: p.referralCodes[0]?.shareCount ?? 0,
        whatsappVerifyCode: p.whatsappVerifyCode,
        otpVerifiedAt: p.otpVerifiedAt?.toISOString() ?? null,
        joinClaimedAt: p.joinClaimedAt?.toISOString() ?? null,
        contactVerifiedAt: p.contactVerifiedAt?.toISOString() ?? null,
        contactVerifiedMethod: p.contactVerifiedMethod,
        isSuspended: p.isSuspended,
        suspendReason: p.suspendReason,
        referralsGivenCount: p._count.referralsGiven,
        fraudFlagsCount: p._count.fraudFlags,
        rewardClaimsCount: p._count.rewardClaims,
        createdAt: p.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error('Referral admin GET participants error:', err);
    res.status(500).json({ error: 'Failed to load participants.' });
  }
});

// PATCH /api/referral/v1/admin/participants/:id/suspend
router.patch('/admin/participants/:id/suspend', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id ?? '').trim();
    const body = (req.body ?? {}) as { suspended?: boolean; reason?: string };
    const suspended = body.suspended !== false;
    const reason = cleanStr(body.reason, 300) || (suspended ? 'Suspended by admin' : null);

    const updated = await prisma.referralParticipant.update({
      where: { id },
      data: { isSuspended: suspended, suspendReason: suspended ? reason : null },
      select: { id: true, campaignId: true, fullName: true, isSuspended: true },
    });

    if (suspended) {
      await prisma.referralSession.updateMany({
        where: { participantId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await logReferralAdminAudit(prisma, {
      campaignId: updated.campaignId,
      adminUserId: req.user!.userId,
      adminEmail: req.user!.email,
      action: suspended ? 'PARTICIPANT_SUSPENDED' : 'PARTICIPANT_UNSUSPENDED',
      entityType: 'ReferralParticipant',
      entityId: updated.id,
      summary: `${suspended ? 'Suspended' : 'Restored'} participant ${updated.fullName}.${reason ? ` Reason: ${reason}` : ''}`,
    });

    res.status(200).json({ ok: true, participant: updated });
  } catch (err) {
    console.error('Referral admin suspend error:', err);
    res.status(500).json({ error: 'Failed to update suspension status.' });
  }
});

// POST /api/referral/v1/admin/participants/:id/contact-verify (manual fallback)
router.post('/admin/participants/:id/contact-verify', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const participantId = String(req.params.id ?? '').trim();
    const note = cleanStr((req.body as { note?: unknown })?.note, 400) || '';
    const result = await manualVerifyParticipantContact({
      participantId,
      adminUserId: req.user!.userId,
      adminEmail: req.user!.email,
      note,
    });
    res.status(200).json(result);
  } catch (err) {
    const status = getErrStatus(err, 500);
    const msg = status < 500 && err instanceof Error ? err.message : 'Manual contact verification failed.';
    res.status(status).json({ error: msg });
  }
});

// GET /api/referral/v1/admin/referrals
router.get('/admin/referrals', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { take, skip } = parsePaginationParams(req.query as Record<string, unknown>, 25, 100);
    const state = typeof req.query.state === 'string' ? req.query.state.trim().toUpperCase() : '';
    const campaignId = typeof req.query.campaignId === 'string' ? req.query.campaignId.trim() : '';

    const where: Record<string, unknown> = {};
    if (state) where.state = state;
    if (campaignId) where.campaignId = campaignId;

    const [total, rows] = await Promise.all([
      prisma.referralRecord.count({ where }),
      prisma.referralRecord.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          referrer: { select: { id: true, fullName: true, phoneLast4: true } },
          referred: { select: { id: true, fullName: true, phoneLast4: true, contactVerifiedAt: true } },
          referralCode: { select: { code: true } },
          fraudFlags: { where: { isResolved: false }, select: { id: true, signalCode: true, weight: true, summary: true } },
        },
      }),
    ]);

    res.status(200).json({ total, hasMore: skip + rows.length < total, items: rows });
  } catch (err) {
    console.error('Referral admin GET referrals error:', err);
    res.status(500).json({ error: 'Failed to load referrals.' });
  }
});

// GET /api/referral/v1/admin/fraud
router.get('/admin/fraud', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { take, skip } = parsePaginationParams(req.query as Record<string, unknown>, 25, 100);
    const category = typeof req.query.category === 'string' ? req.query.category.trim().toUpperCase() : '';

    const where: Record<string, unknown> = category
      ? { fraudCategory: category }
      : {
          OR: [
            { state: 'FRAUD_REVIEW' },
            { fraudScore: { gte: 20 } },
            { fraudFlags: { some: { isResolved: false } } },
          ],
        };

    const [total, rows] = await Promise.all([
      prisma.referralRecord.count({ where }),
      prisma.referralRecord.findMany({
        where,
        orderBy: [{ fraudScore: 'desc' }, { createdAt: 'asc' }],
        skip,
        take,
        include: {
          referrer: { select: { id: true, fullName: true, phoneLast4: true } },
          referred: { select: { id: true, fullName: true, phoneLast4: true, status: true, deviceRiskHash: true, signupIpHash: true } },
          fraudFlags: { orderBy: { createdAt: 'desc' } },
          fraudReviews: { orderBy: { createdAt: 'desc' }, take: 5 },
          statusHistories: { orderBy: { createdAt: 'desc' }, take: 8 },
        },
      }),
    ]);

    res.status(200).json({ total, hasMore: skip + rows.length < total, items: rows });
  } catch (err) {
    console.error('Referral admin GET fraud error:', err);
    res.status(500).json({ error: 'Failed to load fraud queue.' });
  }
});

// POST /api/referral/v1/admin/fraud/review
router.post('/admin/fraud/review', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const referralId = cleanStr(body.referralId, 80);
    const decision = cleanStr(body.decision, 40)?.toUpperCase();
    const note = cleanStr(body.note, 500);

    const allowedDecisions: Record<string, ReferralState> = {
      APPROVE: 'FRAUD_PASSED',
      REJECT: 'FRAUD_REJECTED',
      REQUEST_VERIFICATION: 'FRAUD_REVIEW',
      CONTACT_VERIFY_MANUAL: 'CONTACT_VERIFIED',
      MEMBERSHIP_VERIFY_MANUAL: 'MEMBERSHIP_VERIFIED',
      RETENTION_VERIFY_MANUAL: 'RETENTION_VERIFIED',
      MARK_ELIGIBLE: 'ELIGIBLE',
    };

    if (!referralId || !decision || !allowedDecisions[decision] || !note || note.length < 3) {
      res.status(400).json({
        error: 'referralId, valid decision, and admin note (min 3 chars) are required.',
      });
      return;
    }

    const targetState = allowedDecisions[decision];
    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.referralRecord.findUnique({
        where: { id: referralId },
      });
      if (!current) {
        const err = new Error('Referral record not found.');
        (err as Error & { status?: number }).status = 404;
        throw err;
      }

      const nextScore =
        typeof body.newScore === 'number' && Number.isFinite(body.newScore)
          ? Math.max(0, Math.min(100, Math.round(body.newScore)))
          : current.fraudScore;

      const transitioned = await transitionReferralRecord(tx, {
        referralId,
        toState: targetState,
        actorType: 'ADMIN',
        actorId: req.user!.userId,
        note,
        extraData: {
          fraudScore: nextScore,
          ...(decision === 'REJECT' ? { rejectionReason: note } : {}),
          ...(decision === 'CONTACT_VERIFY_MANUAL' ? { contactVerifiedMethod: 'ADMIN_MANUAL' } : {}),
        },
      });

      if (decision === 'APPROVE' || decision === 'REJECT' || decision === 'MARK_ELIGIBLE') {
        await tx.referralFraudFlag.updateMany({
          where: { referralId, isResolved: false },
          data: { isResolved: true },
        });
      }

      await tx.referralFraudReview.create({
        data: {
          referralId,
          adminUserId: req.user!.userId,
          adminEmail: req.user!.email,
          decision,
          previousScore: current.fraudScore,
          newScore: nextScore,
          previousState: current.state,
          newState: targetState,
          note,
        },
      });

      await logReferralAdminAudit(tx, {
        campaignId: current.campaignId,
        adminUserId: req.user!.userId,
        adminEmail: req.user!.email,
        action: `FRAUD_REVIEW_${decision}`,
        entityType: 'ReferralRecord',
        entityId: referralId,
        summary: `${decision}: ${current.state} -> ${targetState}. Note: ${note}`,
      });

      return transitioned;
    });

    res.status(200).json({ ok: true, referral: updated });
  } catch (err) {
    const status = getErrStatus(err, 500);
    const msg = status < 500 && err instanceof Error ? err.message : 'Fraud review update failed.';
    res.status(status).json({ error: msg });
  }
});

// GET /api/referral/v1/admin/rewards
router.get('/admin/rewards', async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const [rewards, claims] = await Promise.all([
      prisma.referralReward.findMany({
        orderBy: { createdAt: 'desc' },
        include: { campaign: { select: { id: true, title: true, targetReferrals: true } } },
      }),
      prisma.referralRewardClaim.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          reward: { select: { id: true, title: true, requiredEligible: true } },
          participant: { select: { id: true, fullName: true, phoneLast4: true } },
          delivery: true,
        },
      }),
    ]);

    res.status(200).json({ rewards, claims });
  } catch (err) {
    console.error('Referral admin GET rewards error:', err);
    res.status(500).json({ error: 'Failed to load rewards.' });
  }
});

// POST /api/referral/v1/admin/rewards/approve
router.post('/admin/rewards/approve', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const campaignId = cleanStr(body.campaignId, 80);
    const rewardId = cleanStr(body.rewardId, 80);
    const participantId = cleanStr(body.participantId, 80);
    const decision = cleanStr(body.decision, 16)?.toUpperCase() === 'REJECT' ? 'REJECT' : 'APPROVE';
    const note = cleanStr(body.note, 400);

    if (!campaignId || !rewardId || !participantId) {
      res.status(400).json({ error: 'campaignId, rewardId, and participantId are required.' });
      return;
    }

    const claim = await approveOrRejectRewardClaim({
      campaignId,
      rewardId,
      participantId,
      decision,
      adminUserId: req.user!.userId,
      adminEmail: req.user!.email,
      note,
    });

    res.status(200).json({ ok: true, claim });
  } catch (err) {
    const status = getErrStatus(err, 500);
    const msg = status < 500 && err instanceof Error ? err.message : 'Reward approval failed.';
    res.status(status).json({ error: msg });
  }
});

// POST /api/referral/v1/admin/rewards/dispatch (requires APPROVED claim; never auto-dispatches)
router.post('/admin/rewards/dispatch', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const claimId = cleanStr(body.claimId, 80);
    const statusRaw = cleanStr(body.status, 24)?.toUpperCase();
    const deliveryStatus = statusRaw === 'DELIVERED' ? 'DELIVERED' : 'DISPATCHED';

    if (!claimId) {
      res.status(400).json({ error: 'claimId is required.' });
      return;
    }

    const result = await prisma.$transaction(async (tx) => {
      const claim = await tx.referralRewardClaim.findUnique({
        where: { id: claimId },
        include: { reward: { select: { title: true } } },
      });
      if (!claim) {
        const err = new Error('Reward claim not found.');
        (err as Error & { status?: number }).status = 404;
        throw err;
      }
      if (!['APPROVED', 'DISPATCHED', 'DELIVERED'].includes(claim.status)) {
        const err = new Error('Manual admin approval is required before dispatching a reward.');
        (err as Error & { status?: number }).status = 400;
        throw err;
      }

      const now = new Date();
      const delivery = await tx.referralRewardDelivery.upsert({
        where: { claimId },
        create: {
          claimId,
          recipientName: cleanStr(body.recipientName, 120),
          shippingAddr: cleanStr(body.shippingAddr, 500),
          courierName: cleanStr(body.courierName, 120),
          trackingNumber: cleanStr(body.trackingNumber, 120),
          trackingUrl: cleanStr(body.trackingUrl, 400),
          status: deliveryStatus,
          dispatchedAt: deliveryStatus === 'DISPATCHED' || deliveryStatus === 'DELIVERED' ? now : null,
          deliveredAt: deliveryStatus === 'DELIVERED' ? now : null,
          notes: cleanStr(body.notes, 400),
          updatedByAdminId: req.user!.userId,
        },
        update: {
          ...(body.recipientName !== undefined ? { recipientName: cleanStr(body.recipientName, 120) } : {}),
          ...(body.shippingAddr !== undefined ? { shippingAddr: cleanStr(body.shippingAddr, 500) } : {}),
          ...(body.courierName !== undefined ? { courierName: cleanStr(body.courierName, 120) } : {}),
          ...(body.trackingNumber !== undefined ? { trackingNumber: cleanStr(body.trackingNumber, 120) } : {}),
          ...(body.trackingUrl !== undefined ? { trackingUrl: cleanStr(body.trackingUrl, 400) } : {}),
          status: deliveryStatus,
          ...(deliveryStatus === 'DISPATCHED' ? { dispatchedAt: now } : {}),
          ...(deliveryStatus === 'DELIVERED' ? { deliveredAt: now } : {}),
          ...(body.notes !== undefined ? { notes: cleanStr(body.notes, 400) } : {}),
          updatedByAdminId: req.user!.userId,
        },
      });

      await tx.referralRewardClaim.update({
        where: { id: claimId },
        data: { status: deliveryStatus },
      });

      await logReferralAdminAudit(tx, {
        campaignId: claim.campaignId,
        adminUserId: req.user!.userId,
        adminEmail: req.user!.email,
        action: `REWARD_${deliveryStatus}`,
        entityType: 'ReferralRewardClaim',
        entityId: claimId,
        summary: `Marked reward "${claim.reward.title}" ${deliveryStatus}. Courier: ${delivery.courierName ?? 'N/A'}`,
      });

      return delivery;
    });

    res.status(200).json({ ok: true, delivery: result });
  } catch (err) {
    const status = getErrStatus(err, 500);
    const msg = status < 500 && err instanceof Error ? err.message : 'Reward dispatch update failed.';
    res.status(status).json({ error: msg });
  }
});

// GET /api/referral/v1/admin/audit-logs
router.get('/admin/audit-logs', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { take, skip } = parsePaginationParams(req.query as Record<string, unknown>, 40, 100);
    const [total, items] = await Promise.all([
      prisma.referralAdminAuditLog.count(),
      prisma.referralAdminAuditLog.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
    ]);
    res.status(200).json({ total, hasMore: skip + items.length < total, items });
  } catch (err) {
    console.error('Referral admin audit logs error:', err);
    res.status(500).json({ error: 'Failed to load audit logs.' });
  }
});

export default router;
