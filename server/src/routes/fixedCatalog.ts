import { Router, type Response } from 'express';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { resolveProductImageUrl } from '../utils/productImage';
import { parsePaginationParams } from '../utils/pagination';

export interface PublicFixedCatalogItem {
  id: string;
  name: string;
  imageUrl: string;
  category: string;
  actualPrice: number;
  offerPrice: number;
  dealFee: number;
  dealModel: 'MARGIN' | 'COMMISSION';
  dealCategory: 'STANDARD' | 'EXCHANGE' | 'EMPTY_BOX';
  dealType: 'review' | 'rating' | 'both';
  sourcePlatform: 'amazon' | 'flipkart';
  sourceUrl: string;
  available: number;
  status: string;
}

const FIXED_PUBLIC_PRODUCT_SELECT = {
  id: true,
  name: true,
  imageUrl: true,
  category: true,
  actualPrice: true,
  offerPrice: true,
  dealFee: true,
  dealModel: true,
  dealCategory: true,
  dealType: true,
  sourcePlatform: true,
  sourceUrl: true,
  available: true,
  status: true,
  updatedAt: true,
} as const;

function sanitizeFixedSnapshotItem(raw: {
  id: string;
  name: string;
  imageUrl?: string | null;
  category?: string | null;
  actualPrice?: number | null;
  offerPrice?: number | null;
  dealFee?: number | null;
  dealModel?: string | null;
  dealCategory?: string | null;
  dealType?: string | null;
  sourcePlatform?: string | null;
  sourceUrl?: string | null;
  available?: number | null;
  status?: string | null;
  updatedAt?: Date | string | null;
}): PublicFixedCatalogItem {
  const dealModel =
    String(raw.dealModel ?? '').toUpperCase() === 'COMMISSION'
      ? 'COMMISSION'
      : 'MARGIN';
  const dealCategoryRaw = String(raw.dealCategory ?? '').toUpperCase();
  const dealCategory: 'STANDARD' | 'EXCHANGE' | 'EMPTY_BOX' =
    dealCategoryRaw === 'EXCHANGE' || dealCategoryRaw === 'EMPTY_BOX'
      ? dealCategoryRaw
      : 'STANDARD';
  const dealTypeRaw = String(raw.dealType ?? '').toLowerCase();
  const dealType: 'review' | 'rating' | 'both' =
    dealTypeRaw === 'rating' || dealTypeRaw === 'both' ? dealTypeRaw : 'review';
  const available = Math.max(0, Number(raw.available ?? 0) || 0);
  const rawStatus = String(raw.status ?? 'active').toLowerCase();
  const status = rawStatus === 'sold_out' || available <= 0 ? 'sold_out' : rawStatus;

  return {
    id: raw.id,
    name: raw.name,
    imageUrl: resolveProductImageUrl(raw.id, raw.imageUrl, raw.updatedAt),
    category: (raw.category ?? '').trim() || 'Electronics',
    actualPrice: Math.max(0, Number(raw.actualPrice ?? 0) || 0),
    offerPrice: Math.max(0, Number(raw.offerPrice ?? 0) || 0),
    dealFee:
      dealModel === 'COMMISSION'
        ? Math.max(0, Number(raw.dealFee ?? 0) || 0)
        : 0,
    dealModel,
    dealCategory,
    dealType,
    sourcePlatform:
      String(raw.sourcePlatform ?? '').toLowerCase() === 'flipkart'
        ? 'flipkart'
        : 'amazon',
    sourceUrl: raw.sourceUrl ?? '',
    available,
    status,
  };
}

export const fixedCatalogRouter = Router();
export const fixedCatalogAdminRouter = Router();

/**
 * POST /api/fixed-catalog/share (Admin only)
 * Snapshots all visible FIXED products into an immutable SharedFixedCatalog record.
 * Strict privacy: omits brand, sellerCommission, adminProfit, and mediator fields.
 */
fixedCatalogRouter.post(
  '/share',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const body = (req.body ?? {}) as { title?: string };
      const cleanTitle =
        typeof body.title === 'string' && body.title.trim().length > 0
          ? body.title.trim().slice(0, 80)
          : 'Fixed Catalog';

      const rows = await prisma.product.findMany({
        where: {
          catalogType: 'FIXED',
          isVisible: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: FIXED_PUBLIC_PRODUCT_SELECT,
      });

      if (rows.length === 0) {
        res.status(400).json({
          error: 'No visible Fixed Products found to share.',
        });
        return;
      }

      const snapshot = rows.map((p) => sanitizeFixedSnapshotItem(p));
      const productIds = snapshot.map((item) => item.id);

      const created = await prisma.sharedFixedCatalog.create({
        data: {
          title: cleanTitle,
          productIds,
          snapshot: snapshot as unknown as object,
        },
        select: {
          id: true,
          title: true,
          createdAt: true,
        },
      });

      res.status(201).json({
        shareId: created.id,
        title: created.title,
        url: `/shared/fixed-catalog/${created.id}`,
        count: snapshot.length,
        createdAt: created.createdAt.toISOString(),
      });
    } catch (err) {
      console.error('Share fixed catalog error:', err);
      res.status(500).json({ error: 'Failed to create shared fixed catalog.' });
    }
  },
);

/**
 * GET /api/fixed-catalog/:shareId (Public, no auth)
 * Returns the immutable snapshot from SharedFixedCatalog.
 */
fixedCatalogRouter.get('/:shareId', async (req, res: Response): Promise<void> => {
  try {
    const shareId = String(req.params.shareId ?? '').trim();
    if (!shareId) {
      res.status(400).json({ error: 'Share ID is required.' });
      return;
    }

    const record = await prisma.sharedFixedCatalog.findUnique({
      where: { id: shareId },
      select: {
        id: true,
        title: true,
        snapshot: true,
        createdAt: true,
      },
    });

    if (!record) {
      res.status(404).json({ error: 'Shared fixed catalog link not found.' });
      return;
    }

    const rawList: unknown[] = Array.isArray(record.snapshot)
      ? (record.snapshot as unknown[])
      : [];
    const safeProducts = rawList
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item && typeof item === 'object' && !Array.isArray(item)),
      )
      .slice(0, 200)
      .map((item) =>
        sanitizeFixedSnapshotItem({
          id: String(item.id ?? ''),
          name: String(item.name ?? ''),
          imageUrl:
            typeof item.imageUrl === 'string' ? item.imageUrl : undefined,
          category:
            typeof item.category === 'string' ? item.category : undefined,
          actualPrice: Number(item.actualPrice ?? 0),
          offerPrice: Number(item.offerPrice ?? 0),
          dealFee: Number(item.dealFee ?? 0),
          dealModel:
            typeof item.dealModel === 'string' ? item.dealModel : undefined,
          dealCategory:
            typeof item.dealCategory === 'string'
              ? item.dealCategory
              : undefined,
          dealType:
            typeof item.dealType === 'string' ? item.dealType : undefined,
          sourcePlatform:
            typeof item.sourcePlatform === 'string'
              ? item.sourcePlatform
              : undefined,
          sourceUrl:
            typeof item.sourceUrl === 'string' ? item.sourceUrl : undefined,
          available: Number(item.available ?? 0),
          status: typeof item.status === 'string' ? item.status : undefined,
        }),
      );

    res.json({
      shareId: record.id,
      title: record.title,
      createdAt: record.createdAt.toISOString(),
      totalCount: safeProducts.length,
      products: safeProducts,
    });
  } catch (err) {
    console.error('Get shared fixed catalog error:', err);
    res.status(500).json({ error: 'Failed to load shared fixed catalog.' });
  }
});

/**
 * GET /api/admin/fixed-catalog (Admin only)
 * Returns paginated FIXED products with full admin metadata.
 */
fixedCatalogAdminRouter.get(
  '/fixed-catalog',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { take, skip } = parsePaginationParams(
        req.query as Record<string, unknown>,
        24,
        200,
      );

      const [totalCount, rows] = await Promise.all([
        prisma.product.count({ where: { catalogType: 'FIXED' } }),
        prisma.product.findMany({
          where: { catalogType: 'FIXED' },
          orderBy: { createdAt: 'desc' },
          take,
          skip,
          select: {
            id: true,
            name: true,
            imageUrl: true,
            sourcePlatform: true,
            sourceUrl: true,
            available: true,
            actualPrice: true,
            offerPrice: true,
            pricingMode: true,
            catalogType: true,
            status: true,
            isVisible: true,
            dealEndsAt: true,
            brandId: true,
            brand: { select: { id: true, name: true } },
            dealType: true,
            dealCategory: true,
            category: true,
            reviewInstructions: true,
            dealModel: true,
            sellerCommission: true,
            sellerDealAmount: true,
            dealFee: true,
            adminProfit: true,
            adminEarningType: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
      ]);

      res.json({
        totalCount,
        hasMore: skip + rows.length < totalCount,
        products: rows.map((p) => ({
          id: p.id,
          name: p.name,
          imageUrl: resolveProductImageUrl(p.id, p.imageUrl, p.updatedAt),
          sourcePlatform: p.sourcePlatform,
          sourceUrl: p.sourceUrl,
          available: p.available,
          actualPrice: p.actualPrice,
          offerPrice: p.offerPrice,
          pricingMode: p.pricingMode === 'REQUEST' ? 'REQUEST' : 'FIXED',
          catalogType: 'FIXED',
          status:
            p.status.toLowerCase() === 'sold_out' || p.available <= 0
              ? 'sold_out'
              : p.status,
          isVisible: Boolean(p.isVisible),
          dealEndsAt: p.dealEndsAt ? p.dealEndsAt.toISOString() : null,
          brandId: p.brandId,
          brandName: p.brand?.name ?? '—',
          dealType: p.dealType,
          dealCategory: p.dealCategory,
          category: (p.category ?? '').trim() || 'Electronics',
          reviewInstructions: p.reviewInstructions,
          dealModel: p.dealModel,
          sellerCommission: p.sellerCommission,
          sellerDealAmount: p.sellerDealAmount,
          dealFee: p.dealModel === 'COMMISSION' ? Math.max(0, p.dealFee ?? 0) : 0,
          adminProfit: p.adminProfit,
          adminEarningType: p.adminEarningType,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Get admin fixed catalog error:', err);
      res.status(500).json({ error: 'Failed to load admin fixed catalog.' });
    }
  },
);

/**
 * GET /api/admin/fixed-catalog/pdf-data (Admin only)
 * Returns privacy-safe lightweight data for PDF generation (zero brand/commission/profit).
 */
fixedCatalogAdminRouter.get(
  '/fixed-catalog/pdf-data',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const includeHidden =
        String(req.query.includeHidden ?? '').toLowerCase() === 'true';
      const rows = await prisma.product.findMany({
        where: {
          catalogType: 'FIXED',
          ...(includeHidden ? {} : { isVisible: true }),
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: FIXED_PUBLIC_PRODUCT_SELECT,
      });

      res.json({
        title: 'ShopVault Fixed Catalog',
        generatedAt: new Date().toISOString(),
        totalCount: rows.length,
        products: rows.map((p) => sanitizeFixedSnapshotItem(p)),
      });
    } catch (err) {
      console.error('Get admin fixed catalog pdf-data error:', err);
      res.status(500).json({ error: 'Failed to load PDF catalog data.' });
    }
  },
);
