import { prisma } from '../../prisma';
import {
  generateSixDigitOtp,
  hashDestination,
  hashOtpCode,
  timingSafeEqualHex,
} from '../../utils/referral/crypto';
import { selectReferralOtpProviders } from './otpProvider';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_PER_HOUR_PHONE = 5;
const OTP_MAX_ATTEMPTS = 5;

export async function issueReferralOtp(params: {
  campaignId: string;
  normalizedPhone: string;
  email?: string | null;
  purpose: 'REGISTER' | 'LOGIN';
  ipHash: string;
  participantId?: string | null;
}) {
  const now = Date.now();
  const oneHourAgo = new Date(now - 60 * 60 * 1000);

  const recentPhoneOtps = await prisma.referralOtpVerification.findMany({
    where: {
      campaignId: params.campaignId,
      normalizedPhone: params.normalizedPhone,
      createdAt: { gte: oneHourAgo },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, createdAt: true },
    take: 10,
  });

  if (recentPhoneOtps.length >= OTP_MAX_PER_HOUR_PHONE) {
    const err = new Error('OTP hourly limit reached for this phone number. Try again later.');
    (err as Error & { status?: number }).status = 429;
    throw err;
  }

  const latest = recentPhoneOtps[0];
  if (latest && now - latest.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil(
      (OTP_RESEND_COOLDOWN_MS - (now - latest.createdAt.getTime())) / 1000,
    );
    const err = new Error(`Please wait ${waitSec}s before requesting another OTP.`);
    (err as Error & { status?: number; retryAfterSec?: number }).status = 429;
    (err as Error & { retryAfterSec?: number }).retryAfterSec = waitSec;
    throw err;
  }

  const providers = selectReferralOtpProviders({ email: params.email });
  const otp = generateSixDigitOtp();
  let sendResult: Awaited<ReturnType<(typeof providers)[number]['sendOtp']>> | null =
    null;
  let lastError: unknown = null;

  for (const provider of providers) {
    try {
      sendResult = await provider.sendOtp({
        normalizedPhone: params.normalizedPhone,
        email: params.email,
        otp,
      });
      if (sendResult.delivered) break;
    } catch (err) {
      lastError = err;
      // Do not log OTP or provider API key; fall through to next configured channel (e.g. Resend email)
    }
  }

  if (!sendResult || !sendResult.delivered) {
    throw lastError instanceof Error
      ? lastError
      : new Error('Unable to deliver OTP via any configured channel.');
  }

  const destinationRaw =
    sendResult.channel === 'EMAIL_RESEND'
      ? (params.email ?? '').trim().toLowerCase()
      : params.normalizedPhone;

  const record = await prisma.referralOtpVerification.create({
    data: {
      campaignId: params.campaignId,
      participantId: params.participantId ?? null,
      normalizedPhone: params.normalizedPhone,
      targetChannel: sendResult.channel,
      destinationHash: hashDestination(destinationRaw),
      codeHash: hashOtpCode(params.campaignId, params.normalizedPhone, otp),
      purpose: params.purpose,
      maxAttempts: OTP_MAX_ATTEMPTS,
      ipHash: params.ipHash,
      expiresAt: new Date(now + OTP_TTL_MS),
    },
    select: { id: true, targetChannel: true, expiresAt: true },
  });

  // Never log OTP plaintext
  return {
    verificationId: record.id,
    channel: record.targetChannel,
    expiresAt: record.expiresAt.toISOString(),
    cooldownSec: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
    ...(sendResult.devCode ? { devOtp: sendResult.devCode } : {}),
  };
}

export async function verifyReferralOtpCode(params: {
  campaignId: string;
  normalizedPhone: string;
  otp: string;
  purpose: 'REGISTER' | 'LOGIN';
}) {
  const cleanOtp = params.otp.trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    const err = new Error('OTP must be a 6-digit number.');
    (err as Error & { status?: number }).status = 400;
    throw err;
  }

  const latest = await prisma.referralOtpVerification.findFirst({
    where: {
      campaignId: params.campaignId,
      normalizedPhone: params.normalizedPhone,
      purpose: params.purpose,
      consumedAt: null,
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!latest) {
    const err = new Error('No active OTP found. Please request a new code.');
    (err as Error & { status?: number }).status = 400;
    throw err;
  }

  if (latest.expiresAt.getTime() <= Date.now()) {
    const err = new Error('OTP has expired. Please request a new code.');
    (err as Error & { status?: number }).status = 400;
    throw err;
  }

  if (latest.attempts >= latest.maxAttempts) {
    const err = new Error('Maximum OTP attempts reached. Please request a new code.');
    (err as Error & { status?: number }).status = 429;
    throw err;
  }

  const expectedHash = hashOtpCode(
    params.campaignId,
    params.normalizedPhone,
    cleanOtp,
  );
  const valid = timingSafeEqualHex(latest.codeHash, expectedHash);

  if (!valid) {
    await prisma.referralOtpVerification.update({
      where: { id: latest.id },
      data: { attempts: { increment: 1 } },
    });
    const remaining = Math.max(0, latest.maxAttempts - (latest.attempts + 1));
    const err = new Error(
      remaining > 0
        ? `Invalid OTP. ${remaining} attempt(s) remaining.`
        : 'Invalid OTP. Maximum attempts reached. Please request a new code.',
    );
    (err as Error & { status?: number }).status = 400;
    throw err;
  }

  const now = new Date();
  const updated = await prisma.referralOtpVerification.updateMany({
    where: {
      id: latest.id,
      consumedAt: null,
    },
    data: {
      verifiedAt: now,
      consumedAt: now,
      attempts: { increment: 1 },
    },
  });

  if (updated.count !== 1) {
    const err = new Error('OTP has already been used. Please request a new code.');
    (err as Error & { status?: number }).status = 409;
    throw err;
  }

  return latest;
}
