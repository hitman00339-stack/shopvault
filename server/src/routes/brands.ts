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

function serializeBrand(b: {
  id: string;
  name: string;
  sellerWhatsappNumber: string | null;
  amountReceived: number;
  amountReceivedFromSeller: number;
  _count?: { products: number };
}) {
  const received = Math.max(
    b.amountReceivedFromSeller ?? 0,
    b.amountReceived ?? 0,
  );
  return {
    id: b.id,
    name: b.name,
    sellerWhatsappNumber: b.sellerWhatsappNumber ?? undefined,
    amountReceived: received,
    amountReceivedFromSeller: received,
    ...(typeof b._count?.products === 'number'
      ? { productCount: b._count.products }
      : {}),
  };
}

router.get('/', async (req, res: Response): Promise<void> => {
  try {
    const admin = isAdminCaller(req);
    const brands = await prisma.brand.findMany({
      include: {
        _count: {
          select: { products: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(
      brands.map((b) =>
        admin
          ? serializeBrand(b)
          : {
              id: b.id,
              name: b.name,
              productCount: b._count?.products ?? 0,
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

      res.status(201).json(serializeBrand(created));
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

      res.json(serializeBrand(updated));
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

      const existing = await prisma.brand.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Brand not found.' });
        return;
      }

      const currentReceived = Math.max(
        existing.amountReceivedFromSeller ?? 0,
        existing.amountReceived ?? 0,
      );
      const nextReceived = currentReceived + num;

      const updated = await prisma.brand.update({
        where: { id },
        data: {
          amountReceived: nextReceived,
          amountReceivedFromSeller: nextReceived,
        },
      });

      res.json(serializeBrand(updated));
    } catch (err) {
      console.error('Add brand funds error:', err);
      res.status(500).json({ error: 'Failed to record received funds.' });
    }
  },
);

export default router;
