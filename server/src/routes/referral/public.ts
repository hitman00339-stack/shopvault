import { Router, type Request, type Response } from 'express';
import { prisma } from '../../prisma';
import { createReferralRateLimiter } from '../../middleware/referral/rateLimit';
import {
  generateOpaqueToken,
  hashDeviceSignal,
  hmacSha256,
  sha256Hex,
  timingSafeEqualHex,
} from '../../utils/referral/crypto';
import { extractIpRiskContext } from '../../utils/referral/ip';
import { getPhoneLast4, normalizePhone } from '../../utils/referral/phone';
import {
  createUniqueReferralCode,
  finalizeAttributionForParticipant,
  getActiveCampaign,
  recordReferralVisit,
} from '../../services/referral/attributionService';
import { logReferralStatusHistory } from '../../services/referral/auditService';
import { getOtpProviderStatus } from '../../services/referral/otpProvider';
import {
  issueReferralOtp,
  verifyReferralOtpCode,
} from '../../services/referral/otpService';
import {
  ensureParticipantWhatsappCode,
  getWhatsappWebhookStatus,
} from '../../services/referral/whatsappService';

const router = Router();

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const visitLimiter = createReferralRateLimiter({
  name: 'rf-visit',
  windowMs: 60 * 1000,
  max: 40,
});

const otpSendLimiter = createReferralRateLimiter({
  name: 'rf-otp-send',
  windowMs: 10 * 60 * 1000,
  max: 8,
  message: 'Too many OTP requests from this network. Please wait a few minutes.',
});

const authLimiter = createReferralRateLimiter({
  name: 'rf-auth',
  windowMs: 10 * 60 * 1000,
  max: 20,
});

function buildOtpProof(verificationId: string, campaignId: string, normalizedPhone: string): string {
  return hmacSha256(`${verificationId}:${campaignId}:${normalizedPhone}`, 'otp-proof');
}

function getOptionalString(val: unknown, maxLen = 200): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

function extractDeviceSignal(req: Request, body: Record<string, unknown>) {
  const rawId = getOptionalString(body.deviceRiskId, 128);
  const userAgent = String(req.headers['user-agent'] ?? '').slice(0, 240);
  const platformHint = getOptionalString(body.platformHint, 64);
  const localeHint = getOptionalString(body.localeHint, 32);
  const screenBucket = getOptionalString(body.screenBucket, 32);
  const tzOffsetMin =
    typeof body.tzOffsetMin === 'number' && Number.isFinite(body.tzOffsetMin)
      ? Math.max(-900, Math.min(900, Math.round(body.tzOffsetMin)))
      : null;

  const deviceRiskHash = rawId
    ? hashDeviceSignal(rawId)
    : userAgent
      ? hashDeviceSignal(`ua:${userAgent}:${platformHint ?? ''}:${screenBucket ?? ''}`)
      : null;

  return {
    deviceRiskHash,
    userAgentHash: userAgent ? hashDeviceSignal(`uah:${userAgent}`) : null,
    platformHint,
    localeHint,
    screenBucket,
    tzOffsetMin,
  };
}

function getErrorStatus(err: unknown, fallback = 500): number {
  if (err && typeof err === 'object' && 'status' in err) {
    const s = (err as { status?: unknown }).status;
    if (typeof s === 'number' && s >= 400 && s < 600) return s;
  }
  return fallback;
}

// GET /api/referral/v1/campaign
router.get('/campaign', async (req: Request, res: Response): Promise<void> => {
  try {
    const slug = typeof req.query.slug === 'string' ? req.query.slug : undefined;
    const campaign = await getActiveCampaign(slug);
    const otpStatus = getOtpProviderStatus();
    const whatsappStatus = getWhatsappWebhookStatus();

    if (!campaign) {
      res.status(200).json({
        campaign: null,
        otpProvider: otpStatus,
        whatsappWebhook: {
          configured: whatsappStatus.configured,
          label: whatsappStatus.label,
        },
      });
      return;
    }

    // Never expose fraudConfigJson or internal admin fields publicly
    res.status(200).json({
      campaign: {
        id: campaign.id,
        slug: campaign.slug,
        title: campaign.title,
        heroHeadline: campaign.heroHeadline,
        heroSubtitle: campaign.heroSubtitle,
        description: campaign.description,
        rulesText: campaign.rulesText,
        faq: Array.isArray(campaign.faqJson) ? campaign.faqJson : [],
        privacyText: campaign.privacyText,
        supportContact: campaign.supportContact,
        status: campaign.status,
        targetReferrals: campaign.targetReferrals,
        retentionDays: campaign.retentionDays,
        maxWinners: campaign.maxWinners,
        whatsappChannelUrl: campaign.whatsappChannelUrl,
        whatsappVerifyNumberConfigured: Boolean(campaign.whatsappVerifyNumber?.trim()),
        startsAt: campaign.startsAt?.toISOString() ?? null,
        endsAt: campaign.endsAt?.toISOString() ?? null,
        products: campaign.products.map((p) => ({
          id: p.id,
          title: p.title,
          description: p.description,
          imageUrl: p.imageUrl,
          stock: p.stock,
        })),
        rewards: campaign.rewards.map((r) => ({
          id: r.id,
          title: r.title,
          description: r.description,
          imageUrl: r.imageUrl,
          requiredEligible: r.requiredEligible,
          stock: r.stock,
        })),
      },
      otpProvider: otpStatus,
      whatsappWebhook: {
        configured: whatsappStatus.configured,
        label: whatsappStatus.label,
      },
    });
  } catch (err) {
    console.error('Referral GET /campaign error:', err);
    res.status(500).json({ error: 'Unable to load referral campaign.' });
  }
});

// POST /api/referral/v1/referral/track
router.post('/referral/track', visitLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const code = getOptionalString(body.code, 24);
    if (!code) {
      res.status(400).json({ error: 'Referral code is required.' });
      return;
    }

    const { ipHash } = extractIpRiskContext(req);
    const device = extractDeviceSignal(req, body);
    const referrerHeader = getOptionalString(
      typeof req.headers.referer === 'string' ? req.headers.referer : null,
      240,
    );

    const tracked = await recordReferralVisit({
      code,
      ipHash,
      deviceRiskHash: device.deviceRiskHash,
      userAgentHash: device.userAgentHash,
      referrerHeader,
    });

    res.status(200).json(tracked);
  } catch (err) {
    const status = getErrorStatus(err, 500);
    const msg =
      status < 500 && err instanceof Error
        ? err.message
        : 'Could not track referral link.';
    res.status(status).json({ error: msg });
  }
});

// POST /api/referral/v1/send-otp
router.post('/send-otp', otpSendLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const normalizedPhone = normalizePhone(
      typeof body.phone === 'string' ? body.phone : null,
    );
    if (!normalizedPhone) {
      res.status(400).json({ error: 'Enter a valid mobile number (e.g. 10-digit Indian mobile).' });
      return;
    }

    const purposeRaw = getOptionalString(body.purpose, 16)?.toUpperCase();
    const purpose: 'REGISTER' | 'LOGIN' = purposeRaw === 'LOGIN' ? 'LOGIN' : 'REGISTER';

    const campaignSlug = getOptionalString(body.campaignSlug, 80);
    const campaign = await getActiveCampaign(campaignSlug);
    if (!campaign || campaign.status !== 'ACTIVE') {
      res.status(400).json({ error: 'No active referral campaign is currently accepting registrations.' });
      return;
    }

    let email = getOptionalString(body.email, 160)?.toLowerCase() ?? null;
    if (email && !isValidEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }

    const existing = await prisma.referralParticipant.findUnique({
      where: {
        campaignId_normalizedPhone: {
          campaignId: campaign.id,
          normalizedPhone,
        },
      },
      select: { id: true, email: true, isSuspended: true },
    });

    if (purpose === 'REGISTER' && existing) {
      res.status(409).json({
        error: 'This phone number is already registered for this campaign. Please sign in instead.',
        code: 'DUPLICATE_PHONE',
      });
      return;
    }
    if (purpose === 'LOGIN') {
      if (!existing) {
        res.status(404).json({ error: 'No participant found with this mobile number.' });
        return;
      }
      if (existing.isSuspended) {
        res.status(403).json({ error: 'This referral account is suspended.' });
        return;
      }
      if (!email && existing.email) {
        email = existing.email;
      }
    }

    const { ipHash, proxySuspect } = extractIpRiskContext(req);
    await prisma.referralIpRiskEvent.create({
      data: {
        participantId: existing?.id ?? null,
        ipHash,
        eventType: 'OTP_SEND',
        proxySuspect,
      },
    });

    const result = await issueReferralOtp({
      campaignId: campaign.id,
      normalizedPhone,
      email,
      purpose,
      ipHash,
      participantId: existing?.id ?? null,
    });

    res.status(200).json({
      ok: true,
      campaignId: campaign.id,
      ...result,
    });
  } catch (err) {
    const status = getErrorStatus(err, 500);
    if (status === 429 && err && typeof err === 'object' && 'retryAfterSec' in err) {
      const retryAfter = (err as { retryAfterSec?: number }).retryAfterSec;
      if (retryAfter) res.setHeader('Retry-After', String(retryAfter));
    }
    const msg =
      status < 500 && err instanceof Error
        ? err.message
        : 'Unable to send OTP right now.';
    if (status >= 500) console.error('Referral send-otp error:', err);
    res.status(status).json({ error: msg });
  }
});

// POST /api/referral/v1/verify-otp
router.post('/verify-otp', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const normalizedPhone = normalizePhone(
      typeof body.phone === 'string' ? body.phone : null,
    );
    const otp = getOptionalString(body.otp, 10);
    if (!normalizedPhone || !otp) {
      res.status(400).json({ error: 'Phone number and 6-digit OTP are required.' });
      return;
    }

    const purposeRaw = getOptionalString(body.purpose, 16)?.toUpperCase();
    const purpose: 'REGISTER' | 'LOGIN' = purposeRaw === 'LOGIN' ? 'LOGIN' : 'REGISTER';
    const campaignSlug = getOptionalString(body.campaignSlug, 80);
    const campaign = await getActiveCampaign(campaignSlug);
    if (!campaign) {
      res.status(400).json({ error: 'Campaign not found.' });
      return;
    }

    const verified = await verifyReferralOtpCode({
      campaignId: campaign.id,
      normalizedPhone,
      otp,
      purpose,
    });

    if (purpose === 'LOGIN') {
      const participant = await prisma.referralParticipant.findUnique({
        where: {
          campaignId_normalizedPhone: {
            campaignId: campaign.id,
            normalizedPhone,
          },
        },
      });
      if (!participant || participant.isSuspended) {
        res.status(403).json({ error: 'Account not available for sign-in.' });
        return;
      }

      const rawSessionToken = generateOpaqueToken(32);
      const { ipHash } = extractIpRiskContext(req);
      const device = extractDeviceSignal(req, body);

      await prisma.referralSession.create({
        data: {
          participantId: participant.id,
          tokenHash: sha256Hex(rawSessionToken),
          ipHash,
          userAgentHash: device.userAgentHash,
          expiresAt: new Date(Date.now() + SESSION_TTL_MS),
        },
      });

      const wa = await ensureParticipantWhatsappCode(participant.id);
      const codeRow = await prisma.referralCode.findFirst({
        where: { participantId: participant.id, isActive: true },
        select: { code: true },
      });

      res.status(200).json({
        ok: true,
        purpose: 'LOGIN',
        sessionToken: rawSessionToken,
        participant: {
          id: participant.id,
          fullName: participant.fullName,
          phoneLast4: participant.phoneLast4,
          status: participant.status,
          referralCode: codeRow?.code ?? null,
          whatsapp: wa,
        },
      });
      return;
    }

    const proof = buildOtpProof(verified.id, campaign.id, normalizedPhone);
    res.status(200).json({
      ok: true,
      purpose: 'REGISTER',
      verificationId: verified.id,
      otpProof: proof,
      channel: verified.targetChannel,
    });
  } catch (err) {
    const status = getErrorStatus(err, 500);
    const msg =
      status < 500 && err instanceof Error
        ? err.message
        : 'Could not verify OTP.';
    if (status >= 500) console.error('Referral verify-otp error:', err);
    res.status(status).json({ error: msg });
  }
});

// POST /api/referral/v1/register
router.post('/register', authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fullName = getOptionalString(body.fullName, 120);
    const normalizedPhone = normalizePhone(
      typeof body.phone === 'string' ? body.phone : null,
    );
    const email = getOptionalString(body.email, 160)?.toLowerCase() ?? null;
    const consentAccepted = body.consentAccepted === true;
    const verificationId = getOptionalString(body.verificationId, 80);
    const otpProof = getOptionalString(body.otpProof, 128);
    const attributionToken = getOptionalString(body.attributionToken, 1024);
    const referralCodeFallback = getOptionalString(body.referralCode, 24);
    const campaignSlug = getOptionalString(body.campaignSlug, 80);

    if (!fullName || fullName.length < 2) {
      res.status(400).json({ error: 'Please enter your full name.' });
      return;
    }
    if (!normalizedPhone) {
      res.status(400).json({ error: 'Please enter a valid mobile number.' });
      return;
    }
    if (email && !isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!consentAccepted) {
      res.status(400).json({ error: 'You must accept the campaign rules and privacy notice.' });
      return;
    }
    if (!verificationId || !otpProof) {
      res.status(400).json({ error: 'Please verify your OTP before completing registration.' });
      return;
    }

    const campaign = await getActiveCampaign(campaignSlug);
    if (!campaign || campaign.status !== 'ACTIVE') {
      res.status(400).json({ error: 'No active referral campaign found.' });
      return;
    }

    const expectedProof = buildOtpProof(verificationId, campaign.id, normalizedPhone);
    if (!timingSafeEqualHex(otpProof, expectedProof)) {
      res.status(401).json({ error: 'Invalid OTP verification proof. Please verify again.' });
      return;
    }

    const { ipHash, proxySuspect } = extractIpRiskContext(req);
    const device = extractDeviceSignal(req, body);
    const rawSessionToken = generateOpaqueToken(32);
    const now = new Date();

    const created = await prisma.$transaction(async (tx) => {
      const otpRow = await tx.referralOtpVerification.findUnique({
        where: { id: verificationId },
      });
      if (
        !otpRow ||
        otpRow.campaignId !== campaign.id ||
        otpRow.normalizedPhone !== normalizedPhone ||
        otpRow.purpose !== 'REGISTER' ||
        !otpRow.verifiedAt ||
        otpRow.expiresAt.getTime() <= now.getTime() ||
        otpRow.participantId !== null
      ) {
        const err = new Error('OTP verification has expired or was already used.');
        (err as Error & { status?: number }).status = 409;
        throw err;
      }

      const duplicate = await tx.referralParticipant.findUnique({
        where: {
          campaignId_normalizedPhone: {
            campaignId: campaign.id,
            normalizedPhone,
          },
        },
        select: { id: true },
      });
      if (duplicate) {
        const err = new Error('This phone number is already registered for this campaign.');
        (err as Error & { status?: number }).status = 409;
        throw err;
      }

      const participant = await tx.referralParticipant.create({
        data: {
          campaignId: campaign.id,
          fullName,
          normalizedPhone,
          phoneLast4: getPhoneLast4(normalizedPhone),
          email,
          status: 'OTP_VERIFIED',
          otpVerifiedAt: otpRow.verifiedAt,
          deviceRiskHash: device.deviceRiskHash,
          signupIpHash: ipHash,
          consentAcceptedAt: now,
          consentVersion: 'v1',
        },
      });

      await tx.referralOtpVerification.update({
        where: { id: otpRow.id },
        data: { participantId: participant.id },
      });

      if (device.deviceRiskHash) {
        await tx.referralDeviceRiskSignal.create({
          data: {
            participantId: participant.id,
            deviceRiskHash: device.deviceRiskHash,
            platformHint: device.platformHint,
            localeHint: device.localeHint,
            tzOffsetMin: device.tzOffsetMin,
            screenBucket: device.screenBucket,
          },
        });
      }

      await tx.referralIpRiskEvent.create({
        data: {
          participantId: participant.id,
          ipHash,
          eventType: 'REGISTER',
          proxySuspect,
        },
      });

      const codeRow = await createUniqueReferralCode(
        tx,
        campaign.id,
        participant.id,
        fullName,
      );

      await logReferralStatusHistory(tx, {
        campaignId: campaign.id,
        participantId: participant.id,
        fromState: 'REGISTRATION_STARTED',
        toState: 'OTP_VERIFIED',
        actorType: 'PARTICIPANT',
        actorId: participant.id,
        note: `Registered via ${otpRow.targetChannel} OTP.`,
      });

      await finalizeAttributionForParticipant(tx, {
        campaignId: campaign.id,
        referredParticipantId: participant.id,
        attributionToken,
        referralCodeFallback,
        deviceRiskHash: device.deviceRiskHash,
        ipHash,
        proxySuspect,
        otpVerified: true,
        fraudConfigJson: campaign.fraudConfigJson,
      });

      await tx.referralSession.create({
        data: {
          participantId: participant.id,
          tokenHash: sha256Hex(rawSessionToken),
          ipHash,
          userAgentHash: device.userAgentHash,
          expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
        },
      });

      return { participant, code: codeRow.code };
    });

    const whatsapp = await ensureParticipantWhatsappCode(created.participant.id);

    res.status(201).json({
      ok: true,
      sessionToken: rawSessionToken,
      participant: {
        id: created.participant.id,
        fullName: created.participant.fullName,
        phoneLast4: created.participant.phoneLast4,
        status: created.participant.status,
        referralCode: created.code,
        whatsapp,
      },
    });
  } catch (err) {
    const status = getErrorStatus(err, 500);
    const msg =
      status < 500 && err instanceof Error
        ? err.message
        : 'Registration could not be completed.';
    if (status >= 500) console.error('Referral register error:', err);
    res.status(status).json({ error: msg });
  }
});

export default router;
