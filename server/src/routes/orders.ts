import fs from 'node:fs';
import path from 'node:path';
import { Router, type Response } from 'express';
import multer from 'multer';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';

const router = Router();

const uploadsDir = path.resolve(__dirname, '..', '..', 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image uploads are allowed.'));
    }
  },
});

function serializeOrder(o: {
  id: string;
  productId: string;
  userId: string;
  submittedAt: Date;
  deadline: Date;
  orderId: string;
  userEmail: string;
  reviewerProfileName: string;
  whatsappNumber: string;
  orderDate: string;
  orderAmount: number;
  dealType: string;
  mediatorName: string;
  screenshotUrl: string;
  status: string;
  verificationStatus: string;
  verifiedAt: Date | null;
  verificationNote: string | null;
  userReviewText: string;
}) {
  return {
    id: o.id,
    productId: o.productId,
    userId: o.userId,
    submittedAt: o.submittedAt.toISOString(),
    deadline: o.deadline.toISOString(),
    orderId: o.orderId,
    userEmail: o.userEmail,
    reviewerProfileName: o.reviewerProfileName,
    whatsappNumber: o.whatsappNumber,
    orderDate: o.orderDate,
    orderAmount: o.orderAmount,
    dealType: o.dealType as 'review' | 'rating',
    mediatorName: o.mediatorName,
    screenshotUrl: o.screenshotUrl,
    status: o.status as 'pending' | 'approved' | 'rejected',
    mediatorVerification: {
      status: o.verificationStatus as 'pending' | 'verified' | 'rejected',
      verifiedAt: o.verifiedAt ? o.verifiedAt.toISOString() : undefined,
      note: o.verificationNote ?? undefined,
    },
    userReviewText: o.userReviewText,
  };
}

router.post(
  '/',
  authenticate,
  upload.single('screenshot'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const body = req.body as {
        productId?: string;
        orderId?: string;
        userEmail?: string;
        reviewerProfileName?: string;
        whatsappNumber?: string;
        orderDate?: string;
        orderAmount?: string | number;
        dealType?: string;
        mediatorName?: string;
        userReviewText?: string;
        replacingOrderId?: string;
      };

      const productId = (body.productId ?? '').trim();
      const orderId = (body.orderId ?? '').trim();
      const userEmail = (body.userEmail ?? '').trim();
      const reviewerProfileName = (body.reviewerProfileName ?? '').trim();
      const whatsappNumber = (body.whatsappNumber ?? '').trim();
      const orderDate = (body.orderDate ?? '').trim();
      const orderAmount = Number(body.orderAmount ?? 0);
      const dealType = body.dealType === 'rating' ? 'rating' : 'review';
      const mediatorName = (body.mediatorName ?? '').trim();
      const userReviewText = (body.userReviewText ?? '').trim();

      if (
        !productId ||
        !orderId ||
        !userEmail ||
        !reviewerProfileName ||
        !whatsappNumber ||
        !orderDate ||
        !Number.isFinite(orderAmount) ||
        orderAmount <= 0 ||
        !mediatorName
      ) {
        res.status(400).json({ error: 'All required order fields must be provided.' });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'Order screenshot file is required.' });
        return;
      }

      const screenshotUrl = `/uploads/${req.file.filename}`;
      const now = new Date();
      const deadline = new Date(now.getTime() + 20 * 60 * 60 * 1000);

      if (body.replacingOrderId) {
        const existing = await prisma.order.findUnique({
          where: { id: body.replacingOrderId },
        });
        if (existing && existing.userId === req.user.userId) {
          const updated = await prisma.order.update({
            where: { id: existing.id },
            data: {
              productId,
              submittedAt: now,
              deadline,
              orderId,
              userEmail,
              reviewerProfileName,
              whatsappNumber,
              orderDate,
              orderAmount,
              dealType,
              mediatorName,
              screenshotUrl,
              status: 'pending',
              verificationStatus: 'pending',
              verifiedAt: null,
              verificationNote: null,
              userReviewText,
            },
          });
          res.status(200).json(serializeOrder(updated));
          return;
        }
      }

      const created = await prisma.order.create({
        data: {
          productId,
          userId: req.user.userId,
          submittedAt: now,
          deadline,
          orderId,
          userEmail,
          reviewerProfileName,
          whatsappNumber,
          orderDate,
          orderAmount,
          dealType,
          mediatorName,
          screenshotUrl,
          status: 'pending',
          verificationStatus: 'pending',
          userReviewText,
        },
      });

      res.status(201).json(serializeOrder(created));
    } catch (err) {
      console.error('Create order error:', err);
      res.status(500).json({ error: 'Failed to submit order.' });
    }
  },
);

router.get(
  '/user',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const orders = await prisma.order.findMany({
        where: { userId: req.user.userId },
        orderBy: { submittedAt: 'desc' },
      });
      res.json(orders.map(serializeOrder));
    } catch (err) {
      console.error('Get user orders error:', err);
      res.status(500).json({ error: 'Failed to fetch user orders.' });
    }
  },
);

router.get(
  '/mediator',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const orders = await prisma.order.findMany({
        where:
          req.user.role === 'admin'
            ? undefined
            : {
                mediatorName: {
                  equals: req.user.name,
                  mode: 'insensitive',
                },
              },
        orderBy: { submittedAt: 'desc' },
      });
      res.json(orders.map(serializeOrder));
    } catch (err) {
      console.error('Get mediator orders error:', err);
      res.status(500).json({ error: 'Failed to fetch mediator orders.' });
    }
  },
);

router.get(
  '/',
  authenticate,
  requireRole('admin'),
  async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const orders = await prisma.order.findMany({
        orderBy: { submittedAt: 'desc' },
      });
      res.json(orders.map(serializeOrder));
    } catch (err) {
      console.error('Get all orders error:', err);
      res.status(500).json({ error: 'Failed to fetch orders.' });
    }
  },
);

router.patch(
  '/:id/verify',
  authenticate,
  requireRole('mediator', 'admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { status, note } = req.body as {
        status?: 'pending' | 'verified' | 'rejected';
        note?: string;
      };

      if (!status || !['pending', 'verified', 'rejected'].includes(status)) {
        res.status(400).json({ error: 'Invalid verification status.' });
        return;
      }

      const orderStatus =
        status === 'verified'
          ? 'approved'
          : status === 'rejected'
            ? 'rejected'
            : 'pending';

      const updated = await prisma.order.update({
        where: { id },
        data: {
          status: orderStatus,
          verificationStatus: status,
          verifiedAt: status === 'pending' ? null : new Date(),
          verificationNote: note?.trim() || null,
        },
      });

      res.json(serializeOrder(updated));
    } catch (err) {
      console.error('Verify order error:', err);
      res.status(500).json({ error: 'Failed to update order verification.' });
    }
  },
);

export default router;
