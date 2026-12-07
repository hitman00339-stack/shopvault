import { Router, type Response } from 'express';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';

const router = Router();

router.get(
  '/',
  authenticate,
  requireRole('admin'),
  async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const users = await prisma.user.findMany({
        orderBy: { joinedAt: 'desc' },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          mediatorStatus: true,
          trustScore: true,
          isVerified: true,
          joinedAt: true,
          orders: {
            select: { orderAmount: true },
          },
        },
      });
      res.json(
        users.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role.toLowerCase(),
          mediatorStatus: u.mediatorStatus ?? 'NONE',
          trustScore: u.trustScore,
          isVerified: u.isVerified,
          joinedAt: u.joinedAt.toISOString(),
          dealsCount: u.orders.length,
          totalVolume: u.orders.reduce((sum, o) => sum + o.orderAmount, 0),
        })),
      );
    } catch (err) {
      console.error('Get users error:', err);
      res.status(500).json({ error: 'Failed to load users.' });
    }
  },
);

router.get(
  '/mediators',
  authenticate,
  requireRole('admin'),
  async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const mediators = await prisma.user.findMany({
        where: {
          OR: [
            { role: { in: ['mediator', 'MEDIATOR'] } },
            {
              mediatorStatus: {
                in: [
                  'pending',
                  'PENDING',
                  'approved',
                  'APPROVED',
                  'rejected',
                  'REJECTED',
                ],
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
      console.error('Get users/mediators error:', err);
      res.status(500).json({ error: 'Failed to load mediators.' });
    }
  },
);

router.put(
  '/bank',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const { bankName, accountNumber, ifscCode, upiId, phone } = req.body as {
        bankName?: string;
        accountNumber?: string;
        ifscCode?: string;
        upiId?: string;
        phone?: string;
      };

      const cleanBank = (bankName ?? '').trim();
      const cleanAcc = (accountNumber ?? '').trim();
      const cleanIfsc = (ifscCode ?? '').trim().toUpperCase();
      const cleanUpi = (upiId ?? '').trim();
      const cleanWhatsappDigits = (phone ?? '').replace(/\D/g, '');

      if (!/^\d{10}$/.test(cleanWhatsappDigits)) {
        res.status(400).json({
          error: 'Enter a valid 10-digit WhatsApp number.',
        });
        return;
      }

      const hasAllBank = Boolean(cleanBank && cleanAcc && cleanIfsc);
      const hasAnyBank = Boolean(cleanBank || cleanAcc || cleanIfsc);

      if (hasAnyBank && !hasAllBank) {
        res.status(400).json({
          error: 'Bank name, account number, and IFSC code must all be completed together.',
        });
        return;
      }

      if (!hasAllBank && !cleanUpi) {
        res.status(400).json({
          error: 'Provide a UPI ID or complete Bank Name, Account Number, and IFSC code.',
        });
        return;
      }

      const updated = await prisma.user.update({
        where: { id: req.user.userId },
        data: {
          bankName: cleanBank || null,
          accountNumber: cleanAcc || null,
          ifscCode: cleanIfsc || null,
          upiId: cleanUpi || null,
          phone: cleanWhatsappDigits,
        },
      });

      res.json({
        user: {
          id: updated.id,
          name: updated.name,
          email: updated.email,
          role: updated.role.toLowerCase(),
          mediatorStatus: updated.mediatorStatus,
          mediatorId:
            updated.role.toLowerCase() === 'mediator' ? updated.id : undefined,
          trustScore: updated.trustScore,
          phone: updated.phone ?? undefined,
          isVerified: updated.isVerified,
          bankName: updated.bankName ?? undefined,
          accountNumber: updated.accountNumber ?? undefined,
          ifscCode: updated.ifscCode ?? undefined,
          upiId: updated.upiId ?? undefined,
          joinedAt: updated.joinedAt.toISOString(),
        },
      });
    } catch (err) {
      console.error('Update bank details error:', err);
      res.status(500).json({ error: 'Failed to save bank details.' });
    }
  },
);

router.post(
  '/apply-mediator',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const current = await prisma.user.findUnique({
        where: { id: req.user.userId },
      });
      if (!current) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const normalizedStatus = (current.mediatorStatus ?? 'NONE').toUpperCase();
      if (current.role === 'mediator' && normalizedStatus === 'APPROVED') {
        res.status(400).json({ error: 'You are already a verified mediator.' });
        return;
      }

      const updated = await prisma.user.update({
        where: { id: current.id },
        data: { mediatorStatus: 'PENDING' },
      });

      res.json({
        message: 'An Admin is reviewing your request. You will get access once approved.',
        user: {
          id: updated.id,
          name: updated.name,
          email: updated.email,
          role: updated.role.toLowerCase(),
          mediatorStatus: updated.mediatorStatus,
          mediatorId:
            updated.role.toLowerCase() === 'mediator' ? updated.id : undefined,
          trustScore: updated.trustScore,
          phone: updated.phone ?? undefined,
          isVerified: updated.isVerified,
          bankName: updated.bankName ?? undefined,
          accountNumber: updated.accountNumber ?? undefined,
          ifscCode: updated.ifscCode ?? undefined,
          upiId: updated.upiId ?? undefined,
          joinedAt: updated.joinedAt.toISOString(),
        },
      });
    } catch (err) {
      console.error('Apply mediator error:', err);
      res.status(500).json({ error: 'Failed to submit mediator application.' });
    }
  },
);

router.patch(
  '/:id/approve-mediator',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const updated = await prisma.user.update({
        where: { id },
        data: {
          role: 'MEDIATOR',
          mediatorStatus: 'APPROVED',
        },
      });

      res.json({
        id: updated.id,
        name: updated.name,
        email: updated.email,
        status: 'approved',
        joinedAt: updated.joinedAt.toISOString(),
        trustScore: updated.trustScore,
      });
    } catch (err) {
      console.error('Approve mediator error:', err);
      res.status(500).json({ error: 'Failed to approve mediator.' });
    }
  },
);

router.patch(
  '/:id/reject-mediator',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const updated = await prisma.user.update({
        where: { id },
        data: {
          mediatorStatus: 'REJECTED',
        },
      });

      res.json({
        id: updated.id,
        name: updated.name,
        email: updated.email,
        status: 'rejected',
        joinedAt: updated.joinedAt.toISOString(),
        trustScore: updated.trustScore,
      });
    } catch (err) {
      console.error('Reject mediator error:', err);
      res.status(500).json({ error: 'Failed to reject mediator.' });
    }
  },
);

export default router;
