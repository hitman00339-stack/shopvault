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
      const records = await prisma.productMediatorCommission.findMany({
        select: {
          id: true,
          productId: true,
          mediatorId: true,
          commissionAmount: true,
        },
        orderBy: { updatedAt: 'desc' },
      });
      res.json(records);
    } catch (err) {
      console.error('Get commissions error:', err);
      res.status(500).json({ error: 'Failed to load commissions.' });
    }
  },
);

router.get(
  '/lookup',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const productId = String(req.query.productId ?? '').trim();
      const mediatorIdParam = String(req.query.mediatorId ?? '').trim();
      const mediatorNameParam = String(req.query.mediatorName ?? '').trim();

      if (!productId) {
        res.status(400).json({ error: 'productId is required.' });
        return;
      }

      let targetMediatorId = mediatorIdParam;
      if (!targetMediatorId && mediatorNameParam) {
        const med = await prisma.user.findFirst({
          where: {
            name: { equals: mediatorNameParam, mode: 'insensitive' },
            role: { in: ['mediator', 'MEDIATOR'] },
          },
          select: { id: true },
        });
        targetMediatorId = med?.id ?? '';
      }

      if (!targetMediatorId) {
        res.json({ commissionAmount: 0 });
        return;
      }

      const record = await prisma.productMediatorCommission.findUnique({
        where: {
          productId_mediatorId: {
            productId,
            mediatorId: targetMediatorId,
          },
        },
      });

      res.json({ commissionAmount: record?.commissionAmount ?? 0 });
    } catch (err) {
      console.error('Lookup commission error:', err);
      res.status(500).json({ error: 'Failed to lookup mediator commission.' });
    }
  },
);

router.post(
  '/',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { productId, commissions } = req.body as {
        productId?: string;
        commissions?: Array<{ mediatorId: string; commissionAmount: number }>;
      };

      const cleanProductId = String(productId ?? '').trim();
      if (!cleanProductId || !Array.isArray(commissions)) {
        res
          .status(400)
          .json({ error: 'productId and commissions array are required.' });
        return;
      }

      const cleanItems = commissions
        .filter(
          (item) =>
            item && typeof item.mediatorId === 'string' && item.mediatorId.trim(),
        )
        .map((item) => ({
          mediatorId: item.mediatorId.trim(),
          commissionAmount: Math.max(0, Number(item.commissionAmount) || 0),
        }));

      const saved = await prisma.$transaction(
        cleanItems.map((item) =>
          prisma.productMediatorCommission.upsert({
            where: {
              productId_mediatorId: {
                productId: cleanProductId,
                mediatorId: item.mediatorId,
              },
            },
            update: { commissionAmount: item.commissionAmount },
            create: {
              productId: cleanProductId,
              mediatorId: item.mediatorId,
              commissionAmount: item.commissionAmount,
            },
          }),
        ),
      );

      res.json(saved);
    } catch (err) {
      console.error('Save commissions matrix error:', err);
      res.status(500).json({ error: 'Failed to save product commissions.' });
    }
  },
);

router.put(
  '/product/:productId',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const productId = String(req.params.productId);
      const { commissions } = req.body as {
        commissions?: Array<{ mediatorId: string; commissionAmount: number }>;
      };

      if (!Array.isArray(commissions)) {
        res.status(400).json({ error: 'commissions array is required.' });
        return;
      }

      const cleanItems = commissions
        .filter((item) => item && typeof item.mediatorId === 'string' && item.mediatorId.trim())
        .map((item) => ({
          mediatorId: item.mediatorId.trim(),
          commissionAmount: Math.max(0, Number(item.commissionAmount) || 0),
        }));

      const saved = await prisma.$transaction(
        cleanItems.map((item) =>
          prisma.productMediatorCommission.upsert({
            where: {
              productId_mediatorId: {
                productId,
                mediatorId: item.mediatorId,
              },
            },
            update: { commissionAmount: item.commissionAmount },
            create: {
              productId,
              mediatorId: item.mediatorId,
              commissionAmount: item.commissionAmount,
            },
          }),
        ),
      );

      res.json(saved);
    } catch (err) {
      console.error('Update product commissions error:', err);
      res.status(500).json({ error: 'Failed to save product commissions.' });
    }
  },
);

router.post(
  '/bulk',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { productIds, mediatorIds, commissionAmount } = req.body as {
        productIds?: string[];
        mediatorIds?: string[];
        commissionAmount?: number;
      };

      if (
        !Array.isArray(productIds) ||
        productIds.length === 0 ||
        !Array.isArray(mediatorIds) ||
        mediatorIds.length === 0
      ) {
        res.status(400).json({
          error: 'Select at least one product and one mediator.',
        });
        return;
      }

      const amount = Math.max(0, Number(commissionAmount) || 0);
      const pairs: Array<{ productId: string; mediatorId: string }> = [];
      for (const productId of productIds) {
        for (const mediatorId of mediatorIds) {
          if (productId && mediatorId) {
            pairs.push({ productId, mediatorId });
          }
        }
      }

      const saved = await prisma.$transaction(
        pairs.map(({ productId, mediatorId }) =>
          prisma.productMediatorCommission.upsert({
            where: {
              productId_mediatorId: {
                productId,
                mediatorId,
              },
            },
            update: { commissionAmount: amount },
            create: {
              productId,
              mediatorId,
              commissionAmount: amount,
            },
          }),
        ),
      );

      res.json({ count: saved.length, records: saved });
    } catch (err) {
      console.error('Bulk commission assign error:', err);
      res.status(500).json({ error: 'Failed to apply bulk commissions.' });
    }
  },
);

export default router;
