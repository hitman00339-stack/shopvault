import { Router, type Request, type Response } from 'express';
import { prisma } from '../prisma';
import { handleGetSharedLedger } from './orders';
import { resolveProductImageUrl } from '../utils/productImage';
import { parsePaginationParams } from '../utils/pagination';

const router = Router();

function derivePublicOrderState(o: {
  orderDate: string;
  adminVerificationStatus: string;
  reviewApprovalStatus: string;
  refundStatus: string;
  payoutStatus: string;
  mediatorPayoutStatus: string;
  finalReviewScreenshotUrl: string | null;
}): {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral' | 'blue' | 'orange' | 'purple';
} {
  const adminStatus = (o.adminVerificationStatus || 'PENDING').toUpperCase();
  const reviewApproval = (o.reviewApprovalStatus || 'NONE').toUpperCase();
  const refundStatus = (o.refundStatus || 'NONE').toUpperCase();

  if (refundStatus === 'REQUESTED') {
    return { label: 'Refund Requested', tone: 'warning' };
  }
  if (refundStatus === 'APPROVED') {
    return { label: 'Refund Approved', tone: 'success' };
  }
  if (refundStatus === 'REJECTED') {
    return { label: 'Refund Rejected', tone: 'danger' };
  }
  if (adminStatus === 'REJECTED') {
    return { label: 'Rejected', tone: 'danger' };
  }
  if (adminStatus === 'PENDING') {
    return { label: 'Pending Admin Verification', tone: 'warning' };
  }
  if (reviewApproval === 'APPROVED') {
    const isPaid =
      o.mediatorPayoutStatus === 'PAID' || o.payoutStatus === 'COMMISSION_PAID';
    return isPaid
      ? { label: 'Approved & Commission Paid', tone: 'success' }
      : { label: 'Review Approved', tone: 'success' };
  }
  if (reviewApproval === 'REJECTED') {
    return { label: 'Review Rejected', tone: 'danger' };
  }
  if (o.finalReviewScreenshotUrl) {
    return { label: 'Review Submitted', tone: 'purple' };
  }

  const parsedMs = Date.parse(o.orderDate);
  if (Number.isFinite(parsedMs)) {
    const elapsedDays = Math.floor((Date.now() - parsedMs) / 86_400_000);
    if (elapsedDays < 10) {
      return {
        label: `10-Day Wait (${10 - Math.max(0, elapsedDays)}d left)`,
        tone: 'blue',
      };
    }
  }

  return { label: 'Pending Review', tone: 'orange' };
}

router.get('/ledger/:shareId', handleGetSharedLedger);

router.get(
  '/special-catalog/:shareId',
  async (req: Request, res: Response): Promise<void> => {
    try {
      const shareId = String(req.params.shareId ?? '').trim();
      if (!shareId) {
        res.status(400).json({ error: 'Share ID is required.' });
        return;
      }

      const catalog = await prisma.sharedSpecialCatalog.findUnique({
        where: { id: shareId },
        select: {
          id: true,
          title: true,
          productIds: true,
          createdAt: true,
        },
      });

      if (!catalog) {
        res.status(404).json({ error: 'Shared special catalog not found.' });
        return;
      }

      const rawIds = Array.isArray(catalog.productIds)
        ? catalog.productIds.map((x) => String(x ?? '').trim()).filter(Boolean)
        : [];
      const cappedIds = Array.from(new Set(rawIds)).slice(0, 200);
      const { take, skip } = parsePaginationParams(
        req.query as Record<string, unknown>,
        24,
        100,
      );
      const sliceIds = cappedIds.slice(skip, skip + take);

      const rows =
        sliceIds.length > 0
          ? await prisma.product.findMany({
              where: {
                id: { in: sliceIds },
                pricingMode: 'REQUEST',
                isVisible: true,
                status: { notIn: ['paused', 'PAUSED'] },
              },
              select: {
                id: true,
                name: true,
                imageUrl: true,
                category: true,
                pricingMode: true,
                available: true,
                status: true,
                sourcePlatform: true,
                dealType: true,
                dealCategory: true,
                dealEndsAt: true,
                updatedAt: true,
              },
            })
          : [];

      const byId = new Map(rows.map((r) => [r.id, r]));
      const ordered = sliceIds
        .map((pid) => byId.get(pid))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .map((p) => ({
          id: p.id,
          name: p.name,
          imageUrl: resolveProductImageUrl(p.id, p.imageUrl, p.updatedAt),
          category: (p.category ?? '').trim() || 'Electronics',
          pricingMode: 'REQUEST' as const,
          badge: 'Price on Request',
          available: p.available,
          status:
            p.status.toLowerCase() === 'sold_out' || p.available <= 0
              ? 'sold_out'
              : p.status,
          sourcePlatform: p.sourcePlatform,
          dealType: p.dealType,
          dealCategory: p.dealCategory,
          dealEndsAt: p.dealEndsAt ? p.dealEndsAt.toISOString() : null,
        }));

      res.json({
        shareId: catalog.id,
        title: catalog.title,
        createdAt: catalog.createdAt.toISOString(),
        totalCount: cappedIds.length,
        hasMore: skip + take < cappedIds.length,
        products: ordered,
      });
    } catch (err) {
      console.error('Get shared special catalog error:', err);
      res.status(500).json({ error: 'Failed to load shared special catalog.' });
    }
  },
);

router.get(
  '/mediator/:shareId',
  async (req: Request, res: Response): Promise<void> => {
    try {
      const shareId = String(req.params.shareId ?? '').trim();
      if (!shareId) {
        res.status(400).json({ error: 'Share ID is required.' });
        return;
      }

      const shared = await prisma.sharedMediatorView.findUnique({
        where: { id: shareId },
        select: { id: true, mediatorId: true, createdAt: true },
      });

      if (!shared) {
        res.status(404).json({ error: 'Shared mediator report not found.' });
        return;
      }

      const mediator = await prisma.user.findUnique({
        where: { id: shared.mediatorId },
        select: {
          id: true,
          name: true,
          mediatorStatus: true,
          trustScore: true,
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
          orderId: true,
          productId: true,
          orderDate: true,
          submittedAt: true,
          orderAmount: true,
          reviewerProfileName: true,
          forUserName: true,
          screenshotUrl: true,
          mediatorCommission: true,
          adminVerificationStatus: true,
          reviewApprovalStatus: true,
          payoutStatus: true,
          mediatorPayoutStatus: true,
          refundStatus: true,
          finalReviewScreenshotUrl: true,
          user: {
            select: {
              name: true,
            },
          },
          product: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              sourcePlatform: true,
              updatedAt: true,
              brand: {
                select: {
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

      const safeOrders = orders.map((o) => {
        const commission = Number(o.mediatorCommission) || 0;
        const isPaid =
          o.mediatorPayoutStatus === 'PAID' ||
          o.payoutStatus === 'COMMISSION_PAID';

        if (isPaid) {
          totalPaidCommission += commission;
        } else if (o.adminVerificationStatus !== 'REJECTED') {
          pendingCommission += commission;
        }

        const state = derivePublicOrderState(o);
        const reviewerName =
          o.forUserName || o.reviewerProfileName || o.user?.name || 'Member';

        return {
          id: o.id,
          orderRef: o.orderId || o.id.slice(-6),
          orderDate: o.orderDate,
          submittedAt: o.submittedAt.toISOString(),
          reviewerName,
          orderAmount: o.orderAmount,
          screenshotUrl: o.screenshotUrl,
          productId: o.productId,
          productName:
            o.product?.name?.trim() ||
            (o.productId
              ? `Product Unavailable (#${o.productId})`
              : 'Product Unavailable'),
          productImageUrl: resolveProductImageUrl(
            o.product?.id ?? o.productId,
            o.product?.imageUrl,
            o.product?.updatedAt,
          ),
          brandName: o.product?.brand?.name?.trim() || '—',
          statusLabel: state.label,
          statusTone: state.tone,
          commission,
          commissionPaid: isPaid,
        };
      });

      const rawStatus = (mediator.mediatorStatus ?? 'NONE').toLowerCase();
      const status =
        rawStatus === 'approved' ||
        rawStatus === 'pending' ||
        rawStatus === 'rejected'
          ? rawStatus
          : 'approved';

      res.json({
        shareId: shared.id,
        createdAt: shared.createdAt.toISOString(),
        mediator: {
          name: mediator.name,
          status,
          trustScore: mediator.trustScore,
          joinedAt: mediator.joinedAt.toISOString(),
        },
        stats: {
          totalPaidCommission,
          pendingCommission,
          totalOrders: safeOrders.length,
        },
        orders: safeOrders,
      });
    } catch (err) {
      console.error('Get public mediator report error:', err);
      res.status(500).json({ error: 'Failed to load shared mediator report.' });
    }
  },
);

/**
 * GET /api/public/brand-ledger/:shareId (Public, read-only immutable snapshot)
 * Never re-queries live orders — serves the exact snapshot stored at share time.
 */
router.get(
  '/brand-ledger/:shareId',
  async (req: Request, res: Response): Promise<void> => {
    try {
      const shareId = String(req.params.shareId ?? '').trim();
      if (!shareId) {
        res.status(400).json({ error: 'Invalid share ID.' });
        return;
      }

      const shared = await prisma.sharedBrandLedger.findUnique({
        where: { id: shareId },
        select: {
          id: true,
          brandId: true,
          title: true,
          filters: true,
          snapshot: true,
          createdAt: true,
        },
      });

      if (!shared) {
        res.status(404).json({ error: 'Shared brand ledger not found.' });
        return;
      }

      res.json({
        shareId: shared.id,
        brandId: shared.brandId,
        title: shared.title,
        filters: shared.filters,
        createdAt: shared.createdAt.toISOString(),
        snapshot: shared.snapshot,
      });
    } catch (err) {
      console.error('Get public brand ledger error:', err);
      res.status(500).json({ error: 'Failed to load shared brand ledger.' });
    }
  },
);

export default router;
