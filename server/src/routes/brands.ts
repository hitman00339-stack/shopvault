import express, { type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthPayload,
} from '../middleware/auth';

const router = express.Router();

function isAdminCaller(req: Request): boolean {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return false;
  const token = header.slice(7).trim();
  if (!token) return false;
  try {
    const secret = process.env.JWT_SECRET || 'shapvault-super-secret-key';
    const decoded = jwt.verify(token, secret) as AuthPayload;
    return decoded.role?.toLowerCase() === 'admin';
  } catch {
    return false;
  }
}

router.get('/', async (req, res: Response): Promise<void> => {
  try {
    const admin = isAdminCaller(req);
    const brands = await prisma.brand.findMany({
      orderBy: { createdAt: 'desc' },
    });
    res.json(
      brands.map((b) =>
        admin
          ? {
              id: b.id,
              name: b.name,
              sellerWhatsappNumber: b.sellerWhatsappNumber ?? undefined,
              amountReceived: b.amountReceived ?? 0,
            }
          : {
              id: b.id,
              name: b.name,
            },
      ),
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
      const { name, sellerWhatsappNumber } = req.body as {
        name?: string;
        sellerWhatsappNumber?: string;
      };
      const trimmed = (name ?? '').trim();
      if (trimmed.length < 2) {
        res.status(400).json({ error: 'Brand name must be at least 2 characters.' });
        return;
      }

      const rawWhatsapp = (sellerWhatsappNumber ?? '').replace(/\D/g, '');
      if (rawWhatsapp && rawWhatsapp.length < 10) {
        res.status(400).json({
          error: 'Seller WhatsApp number must have at least 10 digits.',
        });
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
        data: {
          name: trimmed,
          sellerWhatsappNumber: rawWhatsapp || null,
        },
      });

      res.status(201).json({
        id: created.id,
        name: created.name,
        sellerWhatsappNumber: created.sellerWhatsappNumber ?? undefined,
        amountReceived: created.amountReceived ?? 0,
      });
    } catch (err) {
      console.error('Create brand error:', err);
      res.status(500).json({ error: 'Failed to create brand.' });
    }
  },
);

router.put(
  '/:id',
  authenticate,
  requireRole('admin'),
  async (req, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { name, sellerWhatsappNumber } = req.body as {
        name?: string;
        sellerWhatsappNumber?: string;
      };
      const trimmed = (name ?? '').trim();
      if (trimmed && trimmed.length < 2) {
        res.status(400).json({ error: 'Brand name must be at least 2 characters.' });
        return;
      }

      const rawWhatsapp =
        sellerWhatsappNumber !== undefined
          ? sellerWhatsappNumber.replace(/\D/g, '')
          : undefined;
      if (rawWhatsapp && rawWhatsapp.length < 10) {
        res.status(400).json({
          error: 'Seller WhatsApp number must have at least 10 digits.',
        });
        return;
      }

      const updated = await prisma.brand.update({
        where: { id },
        data: {
          ...(trimmed ? { name: trimmed } : {}),
          ...(rawWhatsapp !== undefined
            ? { sellerWhatsappNumber: rawWhatsapp || null }
            : {}),
        },
      });

      res.json({
        id: updated.id,
        name: updated.name,
        sellerWhatsappNumber: updated.sellerWhatsappNumber ?? undefined,
        amountReceived: updated.amountReceived ?? 0,
      });
    } catch (err) {
      console.error('Update brand error:', err);
      res.status(500).json({ error: 'Failed to update brand.' });
    }
  },
);

router.post(
  '/:id/funds',
  authenticate,
  requireRole('admin'),
  async (req, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { amount } = req.body as { amount?: number };
      const num = Number(amount);
      if (!Number.isFinite(num) || num <= 0) {
        res.status(400).json({ error: 'Enter a valid amount greater than ₹0.' });
        return;
      }

      const updated = await prisma.brand.update({
        where: { id },
        data: {
          amountReceived: { increment: num },
        },
      });

      res.json({
        id: updated.id,
        name: updated.name,
        sellerWhatsappNumber: updated.sellerWhatsappNumber ?? undefined,
        amountReceived: updated.amountReceived,
      });
    } catch (err) {
      console.error('Add brand funds error:', err);
      res.status(500).json({ error: 'Failed to record received funds.' });
    }
  },
);

export default router;
