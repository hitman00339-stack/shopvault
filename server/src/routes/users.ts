import { Router, type Response } from 'express';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { resolveProductImageUrl } from '../utils/productImage';
import { sortMediatorsKaleenFirst } from '../utils/mediators';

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
          phone: true,
          isVerified: true,
          joinedAt: true,
          orders: {
            where: {
              status: { notIn: ['rejected', 'REJECTED'] },
              verificationStatus: { notIn: ['rejected', 'REJECTED'] },
              adminVerificationStatus: { notIn: ['rejected', 'REJECTED'] },
              reviewApprovalStatus: { notIn: ['rejected', 'REJECTED'] },
            },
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
          phone: u.phone ?? undefined,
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

      const sortedMediators = sortMediatorsKaleenFirst(mediators);

      res.json(
        sortedMediators.map((m) => ({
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

router.get(
  '/:id/mediator-details',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      if (!id) {
        res.status(400).json({ error: 'Mediator ID is required.' });
        return;
      }

      const mediator = await prisma.user.findUnique({
        where: { id },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          mediatorStatus: true,
          trustScore: true,
          isVerified: true,
          joinedAt: true,
        },
      });

      if (!mediator) {
        res.status(404).json({ error: 'Mediator not found.' });
        return;
      }

      const trimmedName = mediator.name.trim();
      const orders = await prisma.order.findMany({
        where: {
          OR: [
            { userId: mediator.id },
            ...(trimmedName
              ? [
                  {
                    mediatorName: {
                      equals: trimmedName,
                      mode: 'insensitive' as const,
                    },
                  },
                ]
              : []),
          ],
        },
        select: {
          id: true,
          productId: true,
          userId: true,
          submittedAt: true,
          deadline: true,
          orderId: true,
          userEmail: true,
          reviewerProfileName: true,
          whatsappNumber: true,
          forUserName: true,
          forUserPhone: true,
          createdByRole: true,
          orderDate: true,
          orderAmount: true,
          dealType: true,
          mediatorName: true,
          screenshotUrl: true,
          status: true,
          verificationStatus: true,
          verifiedAt: true,
          verificationNote: true,
          userReviewText: true,
          mediatorCommission: true,
          dealFee: true,
          sentToSeller: true,
          adminVerificationStatus: true,
          payoutStatus: true,
          userPayoutStatus: true,
          mediatorPayoutStatus: true,
          sellerPaymentStatus: true,
          refundStatus: true,
          amountReceived: true,
          reviewLink: true,
          finalReviewScreenshotUrl: true,
          reviewSubmittedAt: true,
          reviewApprovalStatus: true,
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
              id: true,
              name: true,
              imageUrl: true,
              sourcePlatform: true,
              actualPrice: true,
              offerPrice: true,
              dealModel: true,
              dealFee: true,
              dealCategory: true,
              sellerCommission: true,
              sellerDealAmount: true,
              adminProfit: true,
              adminEarningType: true,
              brandId: true,
              updatedAt: true,
              brand: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
        },
        orderBy: { submittedAt: 'desc' },
      });

      let totalPaidCommission = 0;
      let pendingCommission = 0;

      for (const o of orders) {
        const commission = Number(o.mediatorCommission) || 0;
        const isPaid =
          o.mediatorPayoutStatus === 'PAID' ||
          o.payoutStatus === 'COMMISSION_PAID';
        if (isPaid) {
          totalPaidCommission += commission;
        } else if (o.adminVerificationStatus !== 'REJECTED') {
          pendingCommission += commission;
        }
      }

      const rawStatus = (mediator.mediatorStatus ?? 'NONE').toLowerCase();
      const normalizedStatus =
        rawStatus === 'approved' ||
        rawStatus === 'pending' ||
        rawStatus === 'rejected'
          ? rawStatus
          : mediator.role.toLowerCase() === 'mediator'
            ? 'approved'
            : 'active';

      res.json({
        mediator: {
          id: mediator.id,
          name: mediator.name,
          email: mediator.email,
          phone: mediator.phone ?? undefined,
          role: mediator.role.toLowerCase(),
          mediatorStatus: mediator.mediatorStatus ?? 'NONE',
          status: normalizedStatus,
          trustScore: mediator.trustScore,
          isVerified: mediator.isVerified,
          joinedAt: mediator.joinedAt.toISOString(),
        },
        stats: {
          totalPaidCommission,
          pendingCommission,
          totalOrders: orders.length,
        },
        orders: orders.map((o) => {
          const brandName = o.product?.brand?.name?.trim() || '—';
          const productImageUrl = resolveProductImageUrl(
            o.product?.id ?? o.productId,
            o.product?.imageUrl,
            o.product?.updatedAt,
          );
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
            createdByRole: (o.createdByRole || 'user') as
              | 'user'
              | 'mediator'
              | 'admin',
            orderDate: o.orderDate,
            orderAmount: o.orderAmount,
            offerPrice: o.product?.offerPrice,
            dealType: o.dealType as 'review' | 'rating',
            mediatorName: o.mediatorName,
            screenshotUrl: o.screenshotUrl,
            status: o.status as 'pending' | 'approved' | 'rejected',
            mediatorVerification: {
              status: o.verificationStatus as
                | 'pending'
                | 'verified'
                | 'rejected',
              verifiedAt: o.verifiedAt
                ? o.verifiedAt.toISOString()
                : undefined,
              note: o.verificationNote ?? undefined,
            },
            userReviewText: o.userReviewText,
            mediatorCommission: o.mediatorCommission,
            dealFee: o.dealFee ?? 0,
            sentToSeller: Boolean(o.sentToSeller),
            adminVerificationStatus: o.adminVerificationStatus as
              | 'PENDING'
              | 'VERIFIED'
              | 'REJECTED',
            payoutStatus: o.payoutStatus as
              | 'PENDING'
              | 'PAID_TO_USER'
              | 'COMMISSION_PAID',
            userPayoutStatus: (o.userPayoutStatus || 'UNPAID') as
              | 'UNPAID'
              | 'PAID',
            mediatorPayoutStatus: (o.mediatorPayoutStatus || 'UNPAID') as
              | 'UNPAID'
              | 'PAID',
            sellerPaymentStatus: (o.sellerPaymentStatus || 'UNPAID') as
              | 'UNPAID'
              | 'PAID',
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
            ...(o.user?.bankName && o.user?.accountNumber && o.user?.ifscCode
              ? {
                  userBank: {
                    name: o.user.name,
                    email: o.user.email,
                    bankName: o.user.bankName,
                    accountNumber: o.user.accountNumber,
                    ifscCode: o.user.ifscCode,
                  },
                }
              : {}),
            brandId: o.product?.brandId ?? o.product?.brand?.id ?? '',
            brandName,
            product: o.product
              ? {
                  id: o.product.id,
                  name: o.product.name,
                  imageUrl: productImageUrl,
                  sourcePlatform: o.product.sourcePlatform,
                  actualPrice: o.product.actualPrice,
                  offerPrice: o.product.offerPrice,
                  dealModel: o.product.dealModel,
                  dealFee: o.product.dealFee,
                  dealCategory: o.product.dealCategory,
                  sellerCommission: o.product.sellerCommission,
                  sellerDealAmount: o.product.sellerDealAmount,
                  adminProfit: o.product.adminProfit,
                  adminEarningType: o.product.adminEarningType,
                  brandId: o.product.brandId,
                }
              : undefined,
          };
        }),
      });
    } catch (err) {
      console.error('Get mediator details error:', err);
      res.status(500).json({ error: 'Failed to load mediator details.' });
    }
  },
);

router.post(
  '/:id/share-mediator',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      if (!id) {
        res.status(400).json({ error: 'Mediator ID is required.' });
        return;
      }

      const mediator = await prisma.user.findUnique({
        where: { id },
        select: { id: true },
      });

      if (!mediator) {
        res.status(404).json({ error: 'Mediator not found.' });
        return;
      }

      const created = await prisma.sharedMediatorView.create({
        data: { mediatorId: mediator.id },
        select: { id: true, mediatorId: true, createdAt: true },
      });

      res.status(201).json({
        shareId: created.id,
        id: created.id,
        mediatorId: created.mediatorId,
        createdAt: created.createdAt.toISOString(),
      });
    } catch (err) {
      console.error('Create shared mediator view error:', err);
      res.status(500).json({ error: 'Failed to create shareable mediator link.' });
    }
  },
);

router.get(
  '/:mediatorId/catalog',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const mediatorId = String(req.params.mediatorId || '').trim();
      if (!mediatorId) {
        res.status(400).json({ error: 'Mediator ID is required.' });
        return;
      }
      const mediator = await prisma.user.findUnique({
        where: { id: mediatorId },
        select: { id: true, name: true, role: true },
      });
      if (!mediator) {
        res.status(404).json({ error: 'Mediator not found.' });
        return;
      }

      const brands = await prisma.brand.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          products: {
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              name: true,
              sourcePlatform: true,
              actualPrice: true,
              offerPrice: true,
              available: true,
              status: true,
              isVisible: true,
              dealType: true,
              dealCategory: true,
              updatedAt: true,
              mediatorCommissions: {
                where: { mediatorId },
                select: { commissionAmount: true, isVisible: true },
              },
            },
          },
        },
      });

      res.json({
        mediatorId: mediator.id,
        mediatorName: mediator.name,
        brands: brands
          .filter((b) => b.products.length > 0)
          .map((b) => ({
            id: b.id,
            name: b.name,
            products: b.products.map((p) => {
              const override = p.mediatorCommissions[0];
              return {
                id: p.id,
                name: p.name,
                imageUrl: `/api/products/${p.id}/image?v=${p.updatedAt.getTime()}`,
                sourcePlatform: p.sourcePlatform,
                actualPrice: p.actualPrice,
                offerPrice: p.offerPrice,
                available: p.available,
                status: p.status,
                globalVisible: p.isVisible,
                dealType: p.dealType,
                dealCategory: p.dealCategory,
                commissionAmount: override?.commissionAmount ?? 0,
                isVisible: override?.isVisible ?? true,
              };
            }),
          })),
      });
    } catch (err) {
      console.error('Get mediator catalog error:', err);
      res.status(500).json({ error: 'Failed to load mediator catalog.' });
    }
  },
);

router.post(
  '/:mediatorId/catalog',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const mediatorId = String(req.params.mediatorId || '').trim();
      if (!mediatorId) {
        res.status(400).json({ error: 'Mediator ID is required.' });
        return;
      }
      const mediator = await prisma.user.findUnique({
        where: { id: mediatorId },
        select: { id: true },
      });
      if (!mediator) {
        res.status(404).json({ error: 'Mediator not found.' });
        return;
      }

      const rawUpdates: unknown[] | null = Array.isArray(req.body)
        ? (req.body as unknown[])
        : req.body &&
            typeof req.body === 'object' &&
            Array.isArray((req.body as { updates?: unknown }).updates)
          ? ((req.body as { updates: unknown[] }).updates)
          : null;

      if (!rawUpdates) {
        res.status(400).json({ error: 'updates array is required.' });
        return;
      }

      const deduped = new Map<
        string,
        { productId: string; commissionAmount: number; isVisible: boolean }
      >();

      for (const entry of rawUpdates) {
        if (!entry || typeof entry !== 'object') {
          res.status(400).json({ error: 'Invalid catalog update entry.' });
          return;
        }
        const item = entry as {
          productId?: unknown;
          commissionAmount?: unknown;
          isVisible?: unknown;
        };
        const productId =
          typeof item.productId === 'string' ? item.productId.trim() : '';
        if (!productId) {
          res.status(400).json({ error: 'Each update requires a valid productId.' });
          return;
        }
        const parsedCommission = Number(item.commissionAmount ?? 0);
        if (!Number.isFinite(parsedCommission) || parsedCommission < 0) {
          res.status(400).json({
            error: 'Commission amount must be a non-negative number.',
          });
          return;
        }
        const isVisible =
          typeof item.isVisible === 'boolean' ? item.isVisible : true;

        deduped.set(productId, {
          productId,
          commissionAmount: Math.round(parsedCommission * 100) / 100,
          isVisible,
        });
      }

      const normalized = Array.from(deduped.values());
      if (normalized.length === 0) {
        res.json({ updatedCount: 0, records: [] });
        return;
      }

      const existingProducts = await prisma.product.findMany({
        where: { id: { in: normalized.map((u) => u.productId) } },
        select: { id: true },
      });
      const existingSet = new Set(existingProducts.map((p) => p.id));
      const validUpdates = normalized.filter((u) => existingSet.has(u.productId));

      if (validUpdates.length === 0) {
        res.status(400).json({ error: 'No matching products found to update.' });
        return;
      }

      const records = await prisma.$transaction(
        validUpdates.map((item) =>
          prisma.productMediatorCommission.upsert({
            where: {
              productId_mediatorId: {
                productId: item.productId,
                mediatorId,
              },
            },
            update: {
              commissionAmount: item.commissionAmount,
              isVisible: item.isVisible,
            },
            create: {
              productId: item.productId,
              mediatorId,
              commissionAmount: item.commissionAmount,
              isVisible: item.isVisible,
            },
            select: {
              id: true,
              productId: true,
              mediatorId: true,
              commissionAmount: true,
              isVisible: true,
              updatedAt: true,
            },
          }),
        ),
      );

      res.json({
        updatedCount: records.length,
        records: records.map((r) => ({
          ...r,
          updatedAt: r.updatedAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Update mediator catalog error:', err);
      res.status(500).json({ error: 'Failed to update mediator catalog.' });
    }
  },
);

export default router;
