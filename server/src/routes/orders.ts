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
import { sendApprovalEmail } from '../utils/mailer';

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

type OrderRecordWithUser = {
  id: string;
  productId: string;
  userId: string;
  submittedAt: Date;
  deadline: Date;
  orderId: string | null;
  userEmail: string | null;
  reviewerProfileName: string;
  whatsappNumber: string;
  forUserName: string | null;
  forUserPhone: string | null;
  createdByRole: string;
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
  mediatorCommission: number;
  adminVerificationStatus: string;
  payoutStatus: string;
  userPayoutStatus: string;
  mediatorPayoutStatus: string;
  sellerPaymentStatus: string;
  refundStatus: string;
  amountReceived: boolean;
  reviewLink: string | null;
  finalReviewScreenshotUrl: string | null;
  reviewSubmittedAt: Date | null;
  reviewApprovalStatus: string;
  user?: {
    name: string;
    email: string;
    bankName: string | null;
    accountNumber: string | null;
    ifscCode: string | null;
  };
};

function serializeOrder(o: OrderRecordWithUser) {
  return {
    id: o.id,
    productId: o.productId,
    userId: o.userId,
    submittedAt: o.submittedAt.toISOString(),
    deadline: o.deadline.toISOString(),
    orderId: o.orderId ?? '',
    platformOrderId: o.orderId ?? undefined,
    userEmail: o.userEmail ?? '',
    reviewerProfileName: o.reviewerProfileName,
    whatsappNumber: o.whatsappNumber,
    forUserName: o.forUserName ?? undefined,
    forUserPhone: o.forUserPhone ?? undefined,
    createdByRole: (o.createdByRole || 'user') as 'user' | 'mediator' | 'admin',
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
    mediatorCommission: o.mediatorCommission,
    adminVerificationStatus: o.adminVerificationStatus as
      | 'PENDING'
      | 'VERIFIED'
      | 'REJECTED',
    payoutStatus: o.payoutStatus as
      | 'PENDING'
      | 'PAID_TO_USER'
      | 'COMMISSION_PAID',
    userPayoutStatus: (o.userPayoutStatus || 'UNPAID') as 'UNPAID' | 'PAID',
    mediatorPayoutStatus: (o.mediatorPayoutStatus || 'UNPAID') as 'UNPAID' | 'PAID',
    sellerPaymentStatus: (o.sellerPaymentStatus || 'UNPAID') as 'UNPAID' | 'PAID',
    refundStatus: o.refundStatus as
      | 'NONE'
      | 'REQUESTED'
      | 'APPROVED'
      | 'REJECTED',
    amountReceived: o.amountReceived,
    reviewLink: o.reviewLink ?? undefined,
    finalReviewScreenshotUrl: o.finalReviewScreenshotUrl ?? undefined,
    reviewSubmittedAt: o.reviewSubmittedAt
      ? o.reviewSubmittedAt.toISOString()
      : undefined,
    reviewApprovalStatus: o.reviewApprovalStatus as
      | 'NONE'
      | 'PENDING'
      | 'APPROVED'
      | 'REJECTED',
    userBank: o.user
      ? {
          name: o.user.name,
          email: o.user.email,
          bankName: o.user.bankName ?? undefined,
          accountNumber: o.user.accountNumber ?? undefined,
          ifscCode: o.user.ifscCode ?? undefined,
        }
      : undefined,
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
        platformOrderId?: string;
        userEmail?: string;
        reviewerProfileName?: string;
        whatsappNumber?: string;
        forUserName?: string;
        forUserPhone?: string;
        orderDate?: string;
        orderAmount?: string | number;
        dealType?: string;
        mediatorId?: string;
        mediatorName?: string;
        mediatorCommission?: string | number;
        userReviewText?: string;
        replacingOrderId?: string;
      };

      const isMediatorOrder = req.user.role === 'mediator';
      const productId = (body.productId ?? '').trim();
      const rawOrderId = (body.platformOrderId ?? body.orderId ?? '').trim();
      const userEmail = (body.userEmail ?? '').trim();
      const forUserName = (body.forUserName ?? '').trim();
      const forUserPhone = (body.forUserPhone ?? '').trim();
      const reviewerProfileName = (body.reviewerProfileName ?? '').trim();
      const whatsappNumber =
        (body.whatsappNumber ?? '').trim() || forUserPhone;
      const orderDate = (body.orderDate ?? '').trim();
      const orderAmount = Number(body.orderAmount ?? 0);
      const dealType = body.dealType === 'rating' ? 'rating' : 'review';
      const mediatorName =
        (body.mediatorName ?? '').trim() ||
        (isMediatorOrder ? req.user.name : '');
      const userReviewText = (body.userReviewText ?? '').trim();

      if (!reviewerProfileName || reviewerProfileName.length < 2) {
        res.status(400).json({ error: 'Reviewer profile name is required.' });
        return;
      }

      if (
        !productId ||
        !orderDate ||
        !Number.isFinite(orderAmount) ||
        orderAmount <= 0 ||
        !mediatorName
      ) {
        res.status(400).json({ error: 'All required order fields must be provided.' });
        return;
      }

      if (isMediatorOrder) {
        if (!forUserPhone) {
          res.status(400).json({
            error: 'User Phone Number is required for mediator orders.',
          });
          return;
        }
      } else {
        if (!rawOrderId || !userEmail || !whatsappNumber) {
          res.status(400).json({ error: 'All required order fields must be provided.' });
          return;
        }
      }

      if (!req.file) {
        res.status(400).json({ error: 'Order screenshot file is required.' });
        return;
      }

      const screenshotUrl = `/uploads/${req.file.filename}`;
      const now = new Date();
      const deadline = new Date(now.getTime() + 20 * 60 * 60 * 1000);
      const effectiveOrderId =
        rawOrderId || (isMediatorOrder ? `MED-${Date.now().toString().slice(-6)}` : '');

      const bodyMediatorId = (body.mediatorId ?? '').trim();
      const bodyCommissionRaw = Number(body.mediatorCommission);
      let resolvedMediatorCommission =
        body.mediatorCommission !== undefined &&
        Number.isFinite(bodyCommissionRaw) &&
        bodyCommissionRaw >= 0
          ? bodyCommissionRaw
          : 0;

      let targetMediatorId = bodyMediatorId;
      if (!targetMediatorId && mediatorName.trim()) {
        const medUser = await prisma.user.findFirst({
          where: {
            name: { equals: mediatorName.trim(), mode: 'insensitive' },
            role: { in: ['mediator', 'MEDIATOR'] },
          },
          select: { id: true },
        });
        targetMediatorId = medUser?.id ?? '';
      }
      if (targetMediatorId) {
        const medCommRow = await prisma.productMediatorCommission.findUnique({
          where: {
            productId_mediatorId: {
              productId,
              mediatorId: targetMediatorId,
            },
          },
          select: { commissionAmount: true },
        });
        if (medCommRow) {
          resolvedMediatorCommission = medCommRow.commissionAmount;
        }
      }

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
              orderId: effectiveOrderId || null,
              userEmail: userEmail || null,
              reviewerProfileName: reviewerProfileName || forUserName,
              whatsappNumber: whatsappNumber || forUserPhone,
              forUserName: forUserName || null,
              forUserPhone: forUserPhone || null,
              createdByRole: req.user.role,
              orderDate,
              orderAmount,
              dealType,
              mediatorName,
              mediatorCommission: resolvedMediatorCommission,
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
          orderId: effectiveOrderId || null,
          userEmail: userEmail || null,
          reviewerProfileName: reviewerProfileName || forUserName,
          whatsappNumber: whatsappNumber || forUserPhone,
          forUserName: forUserName || null,
          forUserPhone: forUserPhone || null,
          createdByRole: req.user.role,
          orderDate,
          orderAmount,
          dealType,
          mediatorName,
          mediatorCommission: resolvedMediatorCommission,
          screenshotUrl,
          status: 'pending',
          verificationStatus: 'pending',
          adminVerificationStatus: 'PENDING',
          payoutStatus: 'PENDING',
          refundStatus: 'NONE',
          reviewApprovalStatus: 'NONE',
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
        where: {
          OR: [
            { userId: req.user.userId },
            { userEmail: { equals: req.user.email, mode: 'insensitive' } },
          ],
        },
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
                OR: [
                  { userId: req.user.userId },
                  {
                    mediatorName: {
                      equals: req.user.name,
                      mode: 'insensitive',
                    },
                  },
                ],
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
        include: {
          user: {
            select: {
              name: true,
              email: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
            },
          },
        },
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

      const adminStatus =
        req.user?.role === 'admin'
          ? status === 'verified'
            ? 'VERIFIED'
            : status === 'rejected'
              ? 'REJECTED'
              : 'PENDING'
          : undefined;

      const updated = await prisma.order.update({
        where: { id },
        data: {
          status: orderStatus,
          verificationStatus: status,
          verifiedAt: status === 'pending' ? null : new Date(),
          verificationNote: note?.trim() || null,
          ...(adminStatus ? { adminVerificationStatus: adminStatus } : {}),
        },
      });

      res.json(serializeOrder(updated));
    } catch (err) {
      console.error('Verify order error:', err);
      res.status(500).json({ error: 'Failed to update order verification.' });
    }
  },
);

router.post(
  '/:id/review',
  authenticate,
  upload.single('finalReviewScreenshot'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const id = String(req.params.id);
      const existing = await prisma.order.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const isOwner =
        existing.userId === req.user.userId ||
        (existing.userEmail &&
          existing.userEmail.toLowerCase() === req.user.email.toLowerCase()) ||
        (req.user.role === 'mediator' &&
          existing.mediatorName.toLowerCase() === req.user.name.toLowerCase()) ||
        req.user.role === 'admin';

      if (!isOwner) {
        res.status(403).json({ error: 'Not authorized to submit review for this order.' });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'Final Review Screenshot is required.' });
        return;
      }

      const { reviewLink } = req.body as { reviewLink?: string };
      const cleanLink = (reviewLink ?? '').trim();
      const finalReviewScreenshotUrl = `/uploads/${req.file.filename}`;

      const updated = await prisma.order.update({
        where: { id },
        data: {
          reviewLink: cleanLink || null,
          finalReviewScreenshotUrl,
          reviewSubmittedAt: new Date(),
          reviewApprovalStatus: 'PENDING',
        },
      });

      res.json(serializeOrder(updated));
    } catch (err) {
      console.error('Submit review error:', err);
      res.status(500).json({ error: 'Failed to submit review.' });
    }
  },
);

router.patch(
  '/:id/review-approval',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { decision, note } = req.body as {
        decision?: 'APPROVED' | 'REJECTED';
        note?: string;
      };

      if (!decision || !['APPROVED', 'REJECTED'].includes(decision)) {
        res.status(400).json({ error: 'Invalid review approval decision.' });
        return;
      }

      const updated = await prisma.order.update({
        where: { id },
        data: {
          reviewApprovalStatus: decision,
          status: decision === 'APPROVED' ? 'approved' : 'rejected',
          verificationNote: note?.trim() || undefined,
        },
        include: {
          user: {
            select: {
              name: true,
              email: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
            },
          },
          product: {
            select: {
              name: true,
              offerPrice: true,
              dealModel: true,
            },
          },
        },
      });

      if (decision === 'APPROVED') {
        const productName = updated.product?.name ?? 'ShopVault Deal';
        const isCommissionDeal = updated.product?.dealModel === 'COMMISSION';
        const userPayoutAmount = isCommissionDeal
          ? updated.orderAmount
          : Math.max(0, updated.orderAmount - (updated.product?.offerPrice ?? 0));
        const mediatorCommissionAmount = updated.mediatorCommission || 0;
        const userRecipientEmail =
          updated.user?.email || updated.userEmail || '';

        const notificationTasks: Array<Promise<unknown>> = [
          prisma.notification.create({
            data: {
              userId: updated.userId,
              title: 'Review Approved',
              message: `Your review for ${productName} has been approved! Your payout of ₹${userPayoutAmount.toLocaleString('en-IN')} is being processed.`,
              type: 'PAYOUT',
            },
          }),
        ];

        if (userRecipientEmail) {
          notificationTasks.push(
            sendApprovalEmail(
              userRecipientEmail,
              'USER',
              productName,
              userPayoutAmount,
            ).catch((err) => {
              console.warn('User approval email warning:', err);
            }),
          );
        }

        const mediatorNameTrimmed = updated.mediatorName.trim();
        if (mediatorNameTrimmed) {
          const mediatorUser = await prisma.user.findFirst({
            where: {
              name: { equals: mediatorNameTrimmed, mode: 'insensitive' },
              role: { in: ['mediator', 'MEDIATOR'] },
            },
          });

          if (mediatorUser) {
            notificationTasks.push(
              prisma.notification.create({
                data: {
                  userId: mediatorUser.id,
                  title: 'Order Approved',
                  message: `The order for ${productName} has been approved. Your commission of ₹${mediatorCommissionAmount.toLocaleString('en-IN')} is being processed.`,
                  type: 'COMMISSION',
                },
              }),
            );

            if (mediatorUser.email) {
              notificationTasks.push(
                sendApprovalEmail(
                  mediatorUser.email,
                  'MEDIATOR',
                  productName,
                  mediatorCommissionAmount,
                ).catch((err) => {
                  console.warn('Mediator approval email warning:', err);
                }),
              );
            }
          }
        }

        await Promise.allSettled(notificationTasks);
      }

      res.json(serializeOrder(updated));
    } catch (err) {
      console.error('Review approval error:', err);
      res.status(500).json({ error: 'Failed to update review approval.' });
    }
  },
);

router.post(
  '/:id/refund',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const id = String(req.params.id);
      const existing = await prisma.order.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const isAuthorized =
        existing.userId === req.user.userId ||
        (existing.userEmail &&
          existing.userEmail.toLowerCase() === req.user.email.toLowerCase()) ||
        (req.user.role === 'mediator' &&
          existing.mediatorName.toLowerCase() === req.user.name.toLowerCase()) ||
        req.user.role === 'admin';

      if (!isAuthorized) {
        res.status(403).json({ error: 'Not authorized to request refund for this order.' });
        return;
      }

      if (existing.adminVerificationStatus !== 'VERIFIED') {
        res.status(400).json({
          error: 'Only admin-verified orders are eligible for a refund request.',
        });
        return;
      }

      if (existing.reviewApprovalStatus === 'APPROVED') {
        res.status(400).json({
          error: 'Completed orders cannot request a refund.',
        });
        return;
      }

      const updated = await prisma.order.update({
        where: { id },
        data: { refundStatus: 'REQUESTED' },
      });

      res.json(serializeOrder(updated));
    } catch (err) {
      console.error('Request refund error:', err);
      res.status(500).json({ error: 'Failed to request refund.' });
    }
  },
);

router.patch(
  '/:id/refund',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { decision } = req.body as { decision?: 'APPROVED' | 'REJECTED' };

      if (!decision || !['APPROVED', 'REJECTED'].includes(decision)) {
        res.status(400).json({ error: 'Invalid refund decision.' });
        return;
      }

      const updated = await prisma.order.update({
        where: { id },
        data: { refundStatus: decision },
        include: {
          user: {
            select: {
              name: true,
              email: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
            },
          },
        },
      });

      res.json(serializeOrder(updated));
    } catch (err) {
      console.error('Update refund error:', err);
      res.status(500).json({ error: 'Failed to update refund status.' });
    }
  },
);

router.patch(
  '/:id/financials',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const {
        mediatorCommission,
        payoutStatus,
        amountReceived,
        adminVerificationStatus,
      } = req.body as {
        mediatorCommission?: number;
        payoutStatus?: 'PENDING' | 'PAID_TO_USER' | 'COMMISSION_PAID';
        amountReceived?: boolean;
        adminVerificationStatus?: 'PENDING' | 'VERIFIED' | 'REJECTED';
      };

      const data: Record<string, unknown> = {};

      if (typeof mediatorCommission === 'number' && Number.isFinite(mediatorCommission)) {
        data.mediatorCommission = Math.max(0, mediatorCommission);
      }

      if (
        payoutStatus &&
        ['PENDING', 'PAID_TO_USER', 'COMMISSION_PAID'].includes(payoutStatus)
      ) {
        data.payoutStatus = payoutStatus;
      }

      if (typeof amountReceived === 'boolean') {
        data.amountReceived = amountReceived;
      }

      if (
        adminVerificationStatus &&
        ['PENDING', 'VERIFIED', 'REJECTED'].includes(adminVerificationStatus)
      ) {
        data.adminVerificationStatus = adminVerificationStatus;
        data.verificationStatus =
          adminVerificationStatus === 'VERIFIED'
            ? 'verified'
            : adminVerificationStatus === 'REJECTED'
              ? 'rejected'
              : 'pending';
        data.status =
          adminVerificationStatus === 'VERIFIED'
            ? 'approved'
            : adminVerificationStatus === 'REJECTED'
              ? 'rejected'
              : 'pending';
        data.verifiedAt = adminVerificationStatus === 'PENDING' ? null : new Date();
      }

      const updated = await prisma.order.update({
        where: { id },
        data,
        include: {
          user: {
            select: {
              name: true,
              email: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
            },
          },
        },
      });

      res.json(serializeOrder(updated));
    } catch (err) {
      console.error('Update financials error:', err);
      res.status(500).json({ error: 'Failed to update order financials.' });
    }
  },
);

router.patch(
  '/:id/payout-status',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { userPayoutStatus, mediatorPayoutStatus, sellerPaymentStatus } =
        req.body as {
          userPayoutStatus?: string;
          mediatorPayoutStatus?: string;
          sellerPaymentStatus?: string;
        };

      const data: Record<string, unknown> = {};
      const valid = new Set(['UNPAID', 'PAID']);

      if (userPayoutStatus && valid.has(userPayoutStatus.toUpperCase())) {
        const nextUser = userPayoutStatus.toUpperCase();
        data.userPayoutStatus = nextUser;
        if (nextUser === 'PAID') {
          data.payoutStatus = 'PAID_TO_USER';
        }
      }

      if (mediatorPayoutStatus && valid.has(mediatorPayoutStatus.toUpperCase())) {
        const nextMed = mediatorPayoutStatus.toUpperCase();
        data.mediatorPayoutStatus = nextMed;
        if (nextMed === 'PAID' && !data.payoutStatus) {
          data.payoutStatus = 'COMMISSION_PAID';
        }
      }

      if (sellerPaymentStatus && valid.has(sellerPaymentStatus.toUpperCase())) {
        const nextSeller = sellerPaymentStatus.toUpperCase();
        data.sellerPaymentStatus = nextSeller;
        data.amountReceived = nextSeller === 'PAID';
      }

      if (Object.keys(data).length === 0) {
        res.status(400).json({ error: 'Provide at least one valid UNPAID/PAID payout status.' });
        return;
      }

      const updated = await prisma.order.update({
        where: { id },
        data,
        include: {
          user: {
            select: {
              name: true,
              email: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
            },
          },
        },
      });

      res.json(serializeOrder(updated));
    } catch (err) {
      console.error('Update payout status error:', err);
      res.status(500).json({ error: 'Failed to update payout status.' });
    }
  },
);

export default router;
