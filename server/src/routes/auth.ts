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
import { sendEmailOtp } from '../utils/mailer';
import { sendVoiceOtp } from '../utils/voiceOtp';

const router = Router();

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
  return String(Math.floor(100000 + Math.random() * 900000));
}

router.post('/send-otp', async (req, res: Response): Promise<void> => {
  try {
    const { email, phone, method, name, role, type } = req.body as {
      email?: string;
      phone?: string;
      method?: 'email' | 'voice';
      name?: string;
      role?: string;
      type?: 'signup' | 'login' | 'reset';
    };

    const cleanEmail = (email ?? '').trim().toLowerCase();
    const cleanPhone = (phone ?? '').trim();
    const cleanName = (name ?? '').trim();
    const otpMethod = method === 'voice' ? 'voice' : 'email';
    const flowType: 'signup' | 'login' | 'reset' =
      type === 'signup' ? 'signup' : type === 'reset' ? 'reset' : 'login';
    const requestedRole =
      String(role ?? '').trim().toUpperCase() === 'MEDIATOR'
        ? 'MEDIATOR'
        : 'user';

    if (!cleanEmail || !cleanEmail.includes('@')) {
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
        res.status(400).json({ error: 'A valid 10-digit phone number is required.' });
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

    const otp = generateSixDigitOtp();
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const targetPhone = cleanPhone || existing?.phone || '';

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
          ...(cleanPhone ? { phone: cleanPhone } : {}),
          otpCode: otp,
          otpExpiresAt,
          otpType: otpMethod,
        },
      });
    } else {
      await prisma.user.create({
        data: {
          name: cleanName,
          email: cleanEmail,
          phone: cleanPhone || null,
          password: '',
          role: requestedRole,
          mediatorStatus: requestedRole === 'MEDIATOR' ? 'PENDING' : null,
          trustScore: 80,
          isVerified: false,
          otpCode: otp,
          otpExpiresAt,
          otpType: otpMethod,
        },
      });
    }

    if (otpMethod === 'email') {
      await sendEmailOtp(cleanEmail, otp, flowType);
    } else {
      await sendVoiceOtp(targetPhone, otp);
    }

    res.json({
      ok: true,
      method: otpMethod,
      message:
        otpMethod === 'email'
          ? `Verification code sent to ${cleanEmail}.`
          : `Voice verification call dispatched to ${targetPhone}.`,
    });
  } catch (err) {
    console.error('Send OTP error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to dispatch OTP.',
    });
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

    if (!cleanEmail || !cleanOtp) {
      res.status(400).json({ error: 'Email and 6-digit OTP code are required.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!user || !user.otpCode || !user.otpExpiresAt) {
      res.status(400).json({ error: 'No active OTP found. Request a new code.' });
      return;
    }

    if (user.otpExpiresAt.getTime() < Date.now()) {
      res.status(400).json({ error: 'OTP code has expired. Please request a new one.' });
      return;
    }

    if (user.otpCode !== cleanOtp) {
      res.status(400).json({ error: 'Invalid verification code.' });
      return;
    }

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
      Boolean(existing.otpCode) &&
      Boolean(existing.otpExpiresAt) &&
      existing.otpCode === cleanOtp &&
      existing.otpExpiresAt!.getTime() >= Date.now();

    if (!hasVerifiedSessionProof && !hasMatchingPendingOtp) {
      res.status(403).json({
        error: 'Please verify your 6-digit OTP before creating your account.',
      });
      return;
    }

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
