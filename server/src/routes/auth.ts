import { Router, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  signToken,
  type AuthenticatedRequest,
} from '../middleware/auth';

const router = Router();

function formatUserResponse(user: {
  id: string;
  name: string;
  email: string;
  role: string;
  mediatorStatus: string | null;
  trustScore: number;
  bankName: string | null;
  accountNumber: string | null;
  ifscCode: string | null;
  joinedAt: Date;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role as 'user' | 'mediator' | 'admin',
    mediatorStatus: user.mediatorStatus,
    mediatorId: user.role === 'mediator' ? user.id : undefined,
    trustScore: user.trustScore,
    bankName: user.bankName ?? undefined,
    accountNumber: user.accountNumber ?? undefined,
    ifscCode: user.ifscCode ?? undefined,
    joinedAt: user.joinedAt.toISOString(),
  };
}

router.post('/signup', async (req, res: Response): Promise<void> => {
  try {
    const { name, email, password, role } = req.body as {
      name?: string;
      email?: string;
      password?: string;
      role?: string;
    };

    const cleanName = (name ?? '').trim();
    const cleanEmail = (email ?? '').trim().toLowerCase();
    const rawPassword = password ?? '';
    const requestedRole = role === 'mediator' ? 'mediator' : 'user';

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

    const existing = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const hashedPassword = await bcrypt.hash(rawPassword, 10);
    const created = await prisma.user.create({
      data: {
        name: cleanName,
        email: cleanEmail,
        password: hashedPassword,
        role: requestedRole,
        mediatorStatus: requestedRole === 'mediator' ? 'pending' : null,
        trustScore: 80,
      },
    });

    const token = signToken({
      userId: created.id,
      email: created.email,
      name: created.name,
      role: created.role as 'user' | 'mediator' | 'admin',
      mediatorStatus: created.mediatorStatus,
    });

    res.status(201).json({
      token,
      user: formatUserResponse(created),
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
    res.json({ user: formatUserResponse(user) });
  } catch (err) {
    console.error('Get /me error:', err);
    res.status(500).json({ error: 'Failed to load profile.' });
  }
});

router.get('/mediators', async (_req, res: Response): Promise<void> => {
  try {
    const mediators = await prisma.user.findMany({
      where: { role: 'mediator' },
      orderBy: { joinedAt: 'desc' },
    });
    res.json(
      mediators.map((m) => ({
        id: m.id,
        name: m.name,
        email: m.email,
        status: (m.mediatorStatus ?? 'pending') as 'pending' | 'approved' | 'rejected',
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
      if (!status || !['pending', 'approved', 'rejected'].includes(status)) {
        res.status(400).json({ error: 'Invalid mediator status.' });
        return;
      }

      const updated = await prisma.user.update({
        where: { id },
        data: { mediatorStatus: status },
      });

      res.json({
        id: updated.id,
        name: updated.name,
        email: updated.email,
        status: updated.mediatorStatus,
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
