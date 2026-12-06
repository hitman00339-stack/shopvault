import { Router, type Response } from 'express';
import { prisma } from '../prisma';
import { authenticate, type AuthenticatedRequest } from '../middleware/auth';

const router = Router();

router.put(
  '/bank',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const { bankName, accountNumber, ifscCode } = req.body as {
        bankName?: string;
        accountNumber?: string;
        ifscCode?: string;
      };

      const cleanBank = (bankName ?? '').trim();
      const cleanAcc = (accountNumber ?? '').trim();
      const cleanIfsc = (ifscCode ?? '').trim().toUpperCase();

      if (!cleanBank || !cleanAcc || !cleanIfsc) {
        res.status(400).json({
          error: 'Bank name, account number, and IFSC code are required.',
        });
        return;
      }

      const updated = await prisma.user.update({
        where: { id: req.user.userId },
        data: {
          bankName: cleanBank,
          accountNumber: cleanAcc,
          ifscCode: cleanIfsc,
        },
      });

      res.json({
        user: {
          id: updated.id,
          name: updated.name,
          email: updated.email,
          role: updated.role,
          mediatorStatus: updated.mediatorStatus,
          mediatorId: updated.role === 'mediator' ? updated.id : undefined,
          trustScore: updated.trustScore,
          phone: updated.phone ?? undefined,
          isVerified: updated.isVerified,
          bankName: updated.bankName,
          accountNumber: updated.accountNumber,
          ifscCode: updated.ifscCode,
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
        data: { mediatorStatus: 'pending' },
      });

      res.json({
        message: 'Your application is under review by an Admin.',
        user: {
          id: updated.id,
          name: updated.name,
          email: updated.email,
          role: updated.role,
          mediatorStatus: updated.mediatorStatus,
          mediatorId: updated.role === 'mediator' ? updated.id : undefined,
          trustScore: updated.trustScore,
          phone: updated.phone ?? undefined,
          isVerified: updated.isVerified,
          bankName: updated.bankName ?? undefined,
          accountNumber: updated.accountNumber ?? undefined,
          ifscCode: updated.ifscCode ?? undefined,
          joinedAt: updated.joinedAt.toISOString(),
        },
      });
    } catch (err) {
      console.error('Apply mediator error:', err);
      res.status(500).json({ error: 'Failed to submit mediator application.' });
    }
  },
);

export default router;
