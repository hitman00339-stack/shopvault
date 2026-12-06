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

export default router;
