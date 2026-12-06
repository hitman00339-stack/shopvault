import express, { type Response } from 'express';
import { prisma } from '../prisma';
import { authenticate, requireRole } from '../middleware/auth';

const router = express.Router();

router.get('/', async (_req, res: Response): Promise<void> => {
  try {
    const brands = await prisma.brand.findMany({
      orderBy: { createdAt: 'desc' },
    });
    res.json(
      brands.map((b) => ({
        id: b.id,
        name: b.name,
      })),
    );
  } catch (err) {
    console.error('Get brands error:', err);
    res.status(500).json({ error: 'Failed to load brands.' });
  }
});

router.post(
  '/',
  authenticate,
  requireRole('admin'),
  async (req, res: Response): Promise<void> => {
    try {
      const { name } = req.body as { name?: string };
      const trimmed = (name ?? '').trim();
      if (trimmed.length < 2) {
        res.status(400).json({ error: 'Brand name must be at least 2 characters.' });
        return;
      }

      const existing = await prisma.brand.findFirst({
        where: { name: { equals: trimmed, mode: 'insensitive' } },
      });
      if (existing) {
        res.status(409).json({ error: 'This brand already exists.' });
        return;
      }

      const created = await prisma.brand.create({
        data: { name: trimmed },
      });

      res.status(201).json({
        id: created.id,
        name: created.name,
      });
    } catch (err) {
      console.error('Create brand error:', err);
      res.status(500).json({ error: 'Failed to create brand.' });
    }
  },
);

export default router;
