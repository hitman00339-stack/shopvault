import crypto from 'crypto';
import { Router, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  signSignupVerificationToken,
  signToken,
  verifySignupVerificationToken,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { sendWhatsAppText } from '../services/referral/whatsappSender';
import { sendOnboardingOnce } from '../services/referral/whatsappOnboarding';
import { sendEmailOtp } from '../utils/mailer';
import { getLast10Digits, normalizePhone } from '../utils/referral/phone';
import { sendVoiceOtp } from '../utils/voiceOtp';

const router = Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_WHATSAPP_TTL_MS = 5 * 60 * 1000;
const OTP_LEGACY_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
const OTP_HOURLY_WINDOW_MS = 60 * 60 * 1000;
const OTP_MAX_SENDS_PER_HOUR = 5;
const OTP_MAX_VERIFY_ATTEMPTS = 5;
const MAX_OTP_MAP_SIZE = 10_000;

const ephemeralOtpSecret = crypto.randomBytes(32).toString('hex');
const otpCooldowns = new Map<string, number>();
const otpHourlyBuckets = new Map<string, number[]>();
const otpVerifyAttempts = new Map<string, number>();

const otpPruneTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, expiresAt] of otpCooldowns.entries()) {
    if (expiresAt <= now) otpCooldowns.delete(key);
  }
  for (const [key, timestamps] of otpHourlyBuckets.entries()) {
    const fresh = timestamps.filter((t) => now - t < OTP_HOURLY_WINDOW_MS);
    if (fresh.length === 0) otpHourlyBuckets.delete(key);
    else otpHourlyBuckets.set(key, fresh);
  }
}, 5 * 60 * 1000);
otpPruneTimer.unref?.();

function getOtpHashSecret(): string {
  return (
    process.env.OTP_HASH_SECRET?.trim() ||
    process.env.JWT_SECRET?.trim() ||
    ephemeralOtpSecret
  );
}

export function hashAuthOtp(email: string, otp: string): string {
  return crypto
    .createHmac('sha256', getOtpHashSecret())
    .update(`auth-otp:${email.trim().toLowerCase()}:${otp.trim()}`)
    .digest('hex');
}

export function verifyAuthOtpHash(
  email: string,
  candidateOtp: string,
  storedHash: string,
): boolean {
  const expected = hashAuthOtp(email, candidateOtp);
  try {
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(storedHash, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function setBounded<V>(map: Map<string, V>, key: string, value: V): void {
  if (map.size >= MAX_OTP_MAP_SIZE) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function checkOtpSendLimits(keys: string[]): { retryAfterSec?: number; hourlyExceeded?: boolean } {
  const now = Date.now();
  for (const key of keys) {
    const cooldownEnd = otpCooldowns.get(key);
    if (cooldownEnd && cooldownEnd > now) {
      return { retryAfterSec: Math.max(1, Math.ceil((cooldownEnd - now) / 1000)) };
    }
    const recent = (otpHourlyBuckets.get(key) ?? []).filter(
      (t) => now - t < OTP_HOURLY_WINDOW_MS,
    );
    if (recent.length >= OTP_MAX_SENDS_PER_HOUR) {
      return { hourlyExceeded: true };
    }
  }
  return {};
}

function recordOtpSend(keys: string[]): void {
  const now = Date.now();
  for (const key of keys) {
    setBounded(otpCooldowns, key, now + OTP_RESEND_COOLDOWN_MS);
    const recent = (otpHourlyBuckets.get(key) ?? []).filter(
      (t) => now - t < OTP_HOURLY_WINDOW_MS,
    );
    recent.push(now);
    setBounded(otpHourlyBuckets, key, recent);
  }
}

function formatUserResponse(user: {
  id: string;
  name: string;
  email: string;
  role: string;
  mediatorStatus: string | null;
  trustScore: number;
  phone: string | null;
  isVerified: boolean;
  bankName: string | null;
  accountNumber: string | null;
  ifscCode: string | null;
  upiId: string | null;
  joinedAt: Date;
}) {
  const normalizedRole = user.role.toLowerCase() as 'user' | 'mediator' | 'admin';
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: normalizedRole,
    mediatorStatus: user.mediatorStatus,
    mediatorId: normalizedRole === 'mediator' ? user.id : undefined,
    trustScore: user.trustScore,
    phone: user.phone ?? undefined,
    isVerified: user.isVerified,
    bankName: user.bankName ?? undefined,
    accountNumber: user.accountNumber ?? undefined,
    ifscCode: user.ifscCode ?? undefined,
    upiId: user.upiId ?? undefined,
    joinedAt: user.joinedAt.toISOString(),
  };
}

function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

router.post('/send-otp', async (req, res: Response): Promise<void> => {
  try {
    const { email, phone, method, name, role, type } = req.body as {
      email?: string;
      phone?: string;
      method?: 'whatsapp' | 'email' | 'voice';
      name?: string;
      role?: string;
      type?: 'signup' | 'login' | 'reset';
    };

    const cleanEmail = (email ?? '').trim().toLowerCase();
    const cleanPhone = (phone ?? '').trim();
    const cleanName = (name ?? '').trim();
    const flowType: 'signup' | 'login' | 'reset' =
      type === 'signup' ? 'signup' : type === 'reset' ? 'reset' : 'login';
    const otpMethod: 'whatsapp' | 'email' | 'voice' =
      flowType === 'signup'
        ? method === 'voice'
          ? 'voice'
          : 'email'
        : method === 'voice'
          ? 'voice'
          : method === 'whatsapp'
            ? 'whatsapp'
            : 'email';
    const requestedRole =
      String(role ?? '').trim().toUpperCase() === 'MEDIATOR'
        ? 'MEDIATOR'
        : 'user';

    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }

    const existing = await prisma.user.findUnique({
      where: { email: cleanEmail },
    });

    if (flowType === 'signup') {
      if (cleanName.length < 2) {
        res.status(400).json({ error: 'Full name is required (min 2 characters).' });
        return;
      }
      if (cleanPhone.replace(/\D/g, '').length < 10) {
        res.status(400).json({ error: 'A valid 10-digit mobile number is required.' });
        return;
      }
      if (existing && existing.isVerified && existing.password) {
        res.status(409).json({
          error: 'An account with this email already exists. Please sign in.',
        });
        return;
      }
    } else {
      if (!existing) {
        res.status(404).json({
          error: 'No account found with this email. Please register first.',
        });
        return;
      }
      if (otpMethod === 'voice') {
        const effectivePhone = cleanPhone || existing.phone || '';
        if (effectivePhone.replace(/\D/g, '').length < 10) {
          res.status(400).json({
            error: 'Enter a valid phone number for voice call OTP.',
          });
          return;
        }
      }
    }

    const targetPhoneRaw = cleanPhone || existing?.phone || '';
    const normalizedWaPhone = normalizePhone(targetPhoneRaw);
    const phoneKey = targetPhoneRaw ? getLast10Digits(targetPhoneRaw) : '';
    const limitKeys = [
      `email:${cleanEmail}`,
      ...(phoneKey.length === 10 ? [`phone:${phoneKey}`] : []),
    ];
    const limitState = checkOtpSendLimits(limitKeys);
    if (limitState.hourlyExceeded) {
      res.status(429).json({
        error: 'Hourly OTP limit reached. Please try again later.',
      });
      return;
    }
    if (limitState.retryAfterSec) {
      res.setHeader('Retry-After', String(limitState.retryAfterSec));
      res.status(429).json({
        error: `Please wait ${limitState.retryAfterSec}s before requesting another OTP.`,
        retryAfterSec: limitState.retryAfterSec,
      });
      return;
    }

    const otp = generateSixDigitOtp();
    const otpHash = hashAuthOtp(cleanEmail, otp);
    const ttlMs =
      otpMethod === 'whatsapp'
        ? OTP_WHATSAPP_TTL_MS
        : OTP_LEGACY_TTL_MS;
    const otpExpiresAt = new Date(Date.now() + ttlMs);

    let channelUsed: 'whatsapp' | 'email' | 'voice' = otpMethod;
    let fallbackFrom: 'whatsapp' | undefined;
    let deliveryError: string | null = null;

    if (otpMethod === 'whatsapp') {
      const waText = `Your ShopVault verification OTP is ${otp}. Valid for 5 minutes. Do not share.`;
      const waResult = normalizedWaPhone
        ? await sendWhatsAppText(normalizedWaPhone, waText)
        : { ok: false, provider: null, error: 'Invalid mobile/WhatsApp number.' };

      if (waResult.ok) {
        channelUsed = 'whatsapp';
      } else {
        // Automatic fallback to Email via existing Resend mailer (never fake OTP delivery)
        fallbackFrom = 'whatsapp';
        try {
          await sendEmailOtp(cleanEmail, otp, flowType);
          channelUsed = 'email';
        } catch {
          deliveryError =
            'Unable to send OTP via WhatsApp or Email right now. Please try again shortly.';
        }
      }
    } else if (otpMethod === 'email') {
      try {
        await sendEmailOtp(cleanEmail, otp, flowType);
        channelUsed = 'email';
      } catch {
        deliveryError = 'Unable to send OTP email right now. Please try again.';
      }
    } else {
      try {
        await sendVoiceOtp(targetPhoneRaw, otp);
        channelUsed = 'voice';
      } catch {
        deliveryError = 'Unable to place voice OTP call right now. Please try Email OTP.';
      }
    }

    if (deliveryError) {
      res.status(502).json({ error: deliveryError });
      return;
    }

    const storedPhone = normalizedWaPhone || cleanPhone || existing?.phone || null;

    if (existing) {
      await prisma.user.update({
        where: { id: existing.id },
        data: {
          ...(flowType === 'signup'
            ? {
                name: cleanName || existing.name,
                role: requestedRole,
                mediatorStatus:
                  requestedRole === 'MEDIATOR' ? 'PENDING' : null,
              }
            : {}),
          ...(storedPhone ? { phone: storedPhone } : {}),
          otpCode: otpHash,
          otpExpiresAt,
          otpType: channelUsed,
        },
      });
    } else {
      await prisma.user.create({
        data: {
          name: cleanName,
          email: cleanEmail,
          phone: storedPhone,
          password: '',
          role: requestedRole,
          mediatorStatus: requestedRole === 'MEDIATOR' ? 'PENDING' : null,
          trustScore: 80,
          isVerified: false,
          otpCode: otpHash,
          otpExpiresAt,
          otpType: channelUsed,
        },
      });
    }

    otpVerifyAttempts.delete(cleanEmail);
    recordOtpSend(limitKeys);

    // Never log plaintext OTP or secrets
    const message =
      channelUsed === 'whatsapp'
        ? `OTP sent to your WhatsApp (${normalizedWaPhone}).`
        : channelUsed === 'email' && fallbackFrom === 'whatsapp'
          ? `WhatsApp OTP unavailable — OTP sent to your Email (${cleanEmail}).`
          : channelUsed === 'email'
            ? `OTP sent to your Email (${cleanEmail}).`
            : `Voice verification call dispatched to ${targetPhoneRaw}.`;

    res.json({
      ok: true,
      method: channelUsed,
      channelUsed,
      ...(fallbackFrom ? { fallbackFrom } : {}),
      cooldownSec: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
      message,
    });
  } catch (err) {
    console.error('Send OTP error:', err);
    res.status(500).json({ error: 'Failed to dispatch OTP.' });
  }
});

router.post('/verify-otp', async (req, res: Response): Promise<void> => {
  try {
    const { email, otp, type } = req.body as {
      email?: string;
      otp?: string;
      type?: 'signup' | 'login' | 'reset';
    };

    const cleanEmail = (email ?? '').trim().toLowerCase();
    const cleanOtp = (otp ?? '').trim();
    const flowType = type === 'signup' ? 'signup' : type === 'reset' ? 'reset' : 'login';

    if (!cleanEmail || !/^\d{6}$/.test(cleanOtp)) {
      res.status(400).json({ error: 'Email and 6-digit OTP code are required.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!user || !user.otpCode || !user.otpExpiresAt) {
      res.status(400).json({ error: 'No active OTP found. Request a new code.' });
      return;
    }

    if (user.otpExpiresAt.getTime() < Date.now()) {
      otpVerifyAttempts.delete(cleanEmail);
      res.status(400).json({ error: 'OTP code has expired. Please request a new one.' });
      return;
    }

    const attempts = otpVerifyAttempts.get(cleanEmail) ?? 0;
    if (attempts >= OTP_MAX_VERIFY_ATTEMPTS) {
      await prisma.user.update({
        where: { id: user.id },
        data: { otpCode: null, otpExpiresAt: null },
      });
      otpVerifyAttempts.delete(cleanEmail);
      res.status(429).json({
        error: 'Too many invalid attempts. Please request a new OTP.',
      });
      return;
    }

    if (!verifyAuthOtpHash(cleanEmail, cleanOtp, user.otpCode)) {
      const nextAttempts = attempts + 1;
      setBounded(otpVerifyAttempts, cleanEmail, nextAttempts);
      if (nextAttempts >= OTP_MAX_VERIFY_ATTEMPTS) {
        await prisma.user.update({
          where: { id: user.id },
          data: { otpCode: null, otpExpiresAt: null },
        });
        otpVerifyAttempts.delete(cleanEmail);
        res.status(429).json({
          error: 'Too many invalid attempts. Please request a new OTP.',
        });
        return;
      }
      res.status(400).json({ error: 'Invalid verification code.' });
      return;
    }

    otpVerifyAttempts.delete(cleanEmail);
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        otpCode: null,
        otpExpiresAt: null,
        isVerified: true,
      },
    });

    if (flowType === 'login' && !updated.password) {
      res.status(403).json({
        error: 'Account signup is incomplete. Please complete registration first.',
      });
      return;
    }

    const token =
      flowType === 'signup' || flowType === 'reset' || !updated.password
        ? null
        : signToken({
            userId: updated.id,
            email: updated.email,
            name: updated.name,
            role: updated.role as 'user' | 'mediator' | 'admin',
            mediatorStatus: updated.mediatorStatus,
          });

    res.json({
      verified: true,
      token,
      verificationToken: signSignupVerificationToken(updated.email),
      user: formatUserResponse(updated),
    });
  } catch (err) {
    console.error('Verify OTP error:', err);
    res.status(500).json({ error: 'Failed to verify OTP.' });
  }
});

router.post('/set-password', async (req, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body as {
      email?: string;
      password?: string;
    };

    const cleanEmail = (email ?? '').trim().toLowerCase();
    const rawPassword = password ?? '';

    if (!cleanEmail || !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }
    if (rawPassword.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (!user.isVerified) {
      res.status(403).json({
        error: 'Verify your OTP code before setting a password.',
      });
      return;
    }

    const hashedPassword = await bcrypt.hash(rawPassword, 10);
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { password: hashedPassword },
    });

    const token = signToken({
      userId: updated.id,
      email: updated.email,
      name: updated.name,
      role: updated.role as 'user' | 'mediator' | 'admin',
      mediatorStatus: updated.mediatorStatus,
    });

    res.json({
      token,
      user: formatUserResponse(updated),
    });
  } catch (err) {
    console.error('Set password error:', err);
    res.status(500).json({ error: 'Failed to save password.' });
  }
});

router.post('/signup', async (req, res: Response): Promise<void> => {
  try {
    const { name, email, password, role, phone, otp, verificationToken } =
      req.body as {
        name?: string;
        email?: string;
        password?: string;
        role?: string;
        phone?: string;
        otp?: string;
        verificationToken?: string;
      };

    const cleanName = (name ?? '').trim();
    const cleanEmail = (email ?? '').trim().toLowerCase();
    const cleanPhone = (phone ?? '').trim();
    const cleanOtp = (otp ?? '').trim();
    const rawPassword = password ?? '';
    const isMediatorSignup =
      String(role ?? '').trim().toUpperCase() === 'MEDIATOR';
    const requestedRole = isMediatorSignup ? 'MEDIATOR' : 'user';

    if (cleanName.length < 2) {
      res.status(400).json({ error: 'Full name is required (min 2 characters).' });
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }
    if (rawPassword.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    if (!verificationToken && !cleanOtp) {
      res.status(403).json({
        error: 'OTP token is required to create an account.',
      });
      return;
    }

    const existing = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!existing) {
      res.status(403).json({
        error: 'Email verification is required. Request an OTP code first.',
      });
      return;
    }
    if (existing.isVerified && existing.password) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const verifiedTokenEmail = verificationToken
      ? verifySignupVerificationToken(verificationToken)
      : null;
    const hasVerifiedSessionProof =
      existing.isVerified && verifiedTokenEmail === cleanEmail;
    const hasMatchingPendingOtp =
      Boolean(cleanOtp) &&
      /^\d{6}$/.test(cleanOtp) &&
      Boolean(existing.otpCode) &&
      Boolean(existing.otpExpiresAt) &&
      verifyAuthOtpHash(cleanEmail, cleanOtp, existing.otpCode!) &&
      existing.otpExpiresAt!.getTime() >= Date.now();

    if (!hasVerifiedSessionProof && !hasMatchingPendingOtp) {
      res.status(403).json({
        error: 'Please verify your 6-digit OTP before creating your account.',
      });
      return;
    }

    otpVerifyAttempts.delete(cleanEmail);
    const hashedPassword = await bcrypt.hash(rawPassword, 10);
    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: {
        name: cleanName,
        phone: cleanPhone || existing.phone || null,
        password: hashedPassword,
        role: requestedRole,
        mediatorStatus: isMediatorSignup ? 'PENDING' : null,
        isVerified: true,
        otpCode: null,
        otpExpiresAt: null,
      },
    });

    const token = signToken({
      userId: updated.id,
      email: updated.email,
      name: updated.name,
      role: updated.role as 'user' | 'mediator' | 'admin',
      mediatorStatus: updated.mediatorStatus,
    });

    if (updated.phone) {
      void sendOnboardingOnce(updated.phone, 'USER_SIGNUP');
    }

    res.status(201).json({
      token,
      user: formatUserResponse(updated),
    });
  } catch (err) {
    console.error('Signup error:', err);
    res.status(500).json({ error: 'Failed to create account.' });
  }
});

router.post('/login', async (req, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body as {
      email?: string;
      password?: string;
    };

    const cleanEmail = (email ?? '').trim().toLowerCase();
    const rawPassword = password ?? '';

    if (!cleanEmail || !rawPassword) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (!user.isVerified) {
      res.status(403).json({
        error: 'Account not verified. Please complete OTP verification first.',
      });
      return;
    }

    if (!user.password) {
      res.status(401).json({
        error: 'Password not set yet. Sign in with OTP to continue.',
      });
      return;
    }

    const matches = await bcrypt.compare(rawPassword, user.password);
    if (!matches) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role as 'user' | 'mediator' | 'admin',
      mediatorStatus: user.mediatorStatus,
    });

    res.json({
      token,
      user: formatUserResponse(user),
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Failed to sign in.' });
  }
});

router.post('/login-password', async (req, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body as {
      email?: string;
      password?: string;
    };

    const cleanEmail = (email ?? '').trim().toLowerCase();
    const rawPassword = password ?? '';

    if (!cleanEmail || !rawPassword) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    if (!user.isVerified) {
      res.status(403).json({
        error: 'Account not verified. Please complete OTP verification first.',
      });
      return;
    }

    if (!user.password) {
      res.status(401).json({
        error: 'No password set for this account. Use Forgot Password to set one.',
      });
      return;
    }

    const matches = await bcrypt.compare(rawPassword, user.password);
    if (!matches) {
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    const token = signToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role as 'user' | 'mediator' | 'admin',
      mediatorStatus: user.mediatorStatus,
    });

    res.json({
      token,
      user: formatUserResponse(user),
    });
  } catch (err) {
    console.error('Login password error:', err);
    res.status(500).json({ error: 'Failed to sign in.' });
  }
});

router.get('/me', authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const user = await prisma.user.findUnique({ where: { id: req.user.userId } });
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const token = signToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role.toLowerCase() as 'user' | 'mediator' | 'admin',
      mediatorStatus: user.mediatorStatus,
    });
    res.json({ token, user: formatUserResponse(user) });
  } catch (err) {
    console.error('Get /me error:', err);
    res.status(500).json({ error: 'Failed to load profile.' });
  }
});

router.get('/mediators', async (_req, res: Response): Promise<void> => {
  try {
    const mediators = await prisma.user.findMany({
      where: {
        OR: [
          { role: { in: ['mediator', 'MEDIATOR'] } },
          {
            mediatorStatus: {
              in: ['pending', 'PENDING', 'approved', 'APPROVED', 'rejected', 'REJECTED'],
            },
          },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
        mediatorStatus: true,
        joinedAt: true,
        trustScore: true,
      },
      orderBy: { joinedAt: 'desc' },
    });
    res.json(
      mediators.map((m) => ({
        id: m.id,
        name: m.name,
        email: m.email,
        status: ((m.mediatorStatus ?? 'pending').toLowerCase() === 'none'
          ? 'pending'
          : (m.mediatorStatus ?? 'pending').toLowerCase()) as
          | 'pending'
          | 'approved'
          | 'rejected',
        joinedAt: m.joinedAt.toISOString(),
        trustScore: m.trustScore,
      })),
    );
  } catch (err) {
    console.error('Get mediators error:', err);
    res.status(500).json({ error: 'Failed to fetch mediators.' });
  }
});

router.patch(
  '/mediators/:id/status',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { status } = req.body as { status?: string };
      const normalized = (status ?? '').trim().toLowerCase();
      if (!['pending', 'approved', 'rejected'].includes(normalized)) {
        res.status(400).json({ error: 'Invalid mediator status.' });
        return;
      }

      const updated = await prisma.user.update({
        where: { id },
        data: {
          mediatorStatus: normalized.toUpperCase(),
          ...(normalized === 'approved' ? { role: 'MEDIATOR' } : {}),
        },
      });

      res.json({
        id: updated.id,
        name: updated.name,
        email: updated.email,
        status: (updated.mediatorStatus ?? 'pending').toLowerCase(),
        joinedAt: updated.joinedAt.toISOString(),
        trustScore: updated.trustScore,
      });
    } catch (err) {
      console.error('Update mediator status error:', err);
      res.status(500).json({ error: 'Failed to update mediator status.' });
    }
  },
);

export default router;
