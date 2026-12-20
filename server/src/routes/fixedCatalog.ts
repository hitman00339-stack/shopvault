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
  description: string;
  pricingMode: 'FIXED' | 'REQUEST';
  actualPrice: number | null;
  offerPrice: number | null;
  available: number;
  status: string;
}

const FIXED_PUBLIC_PRODUCT_SELECT = {
  id: true,
  name: true,
  imageUrl: true,
  category: true,
  description: true,
  pricingMode: true,
  actualPrice: true,
  offerPrice: true,
  available: true,
  status: true,
  updatedAt: true,
} as const;

function sanitizeFixedSnapshotItem(raw: {
  id: string;
  name: string;
  imageUrl?: string | null;
  category?: string | null;
  description?: string | null;
  pricingMode?: string | null;
  actualPrice?: number | null;
  offerPrice?: number | null;
  available?: number | null;
  status?: string | null;
  updatedAt?: Date | string | null;
}): PublicFixedCatalogItem {
  const pricingMode =
    String(raw.pricingMode ?? 'FIXED').trim().toUpperCase() === 'REQUEST'
      ? 'REQUEST'
      : 'FIXED';
  const available = Math.max(0, Number(raw.available ?? 0) || 0);
  const rawStatus = String(raw.status ?? 'active').toLowerCase();
  const status = rawStatus === 'sold_out' || available <= 0 ? 'sold_out' : rawStatus;

  return {
    id: raw.id,
    name: raw.name,
    imageUrl: resolveProductImageUrl(raw.id, raw.imageUrl, raw.updatedAt),
    category: (raw.category ?? '').trim() || 'Electronics',
    description: (raw.description ?? '').trim(),
    pricingMode,
    actualPrice:
      pricingMode === 'REQUEST'
        ? null
        : Math.max(0, Number(raw.actualPrice ?? 0) || 0),
    offerPrice:
      pricingMode === 'REQUEST'
        ? null
        : Math.max(0, Number(raw.offerPrice ?? 0) || 0),
    available,
    status,
  };
}

export const fixedCatalogRouter = Router();
export const fixedCatalogAdminRouter = Router();

/**
 * POST /api/fixed-catalog/share (Admin only)
 * Snapshots all visible FIXED direct-catalog products into an immutable SharedFixedCatalog record.
 * Strict privacy: emits NO brand, NO review/rating/deal/sourceUrl, NO commissions/adminProfit.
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
 * GET /api/fixed-catalog/product/:productId (Public, no auth)
 * Individual shareable view for a single visible Fixed Catalog product.
 */
fixedCatalogRouter.get(
  '/product/:productId',
  async (req, res: Response): Promise<void> => {
    try {
      const productId = String(req.params.productId ?? '').trim();
      if (!productId) {
        res.status(400).json({ error: 'Product ID is required.' });
        return;
      }
      const p = await prisma.product.findUnique({
        where: { id: productId },
        select: {
          ...FIXED_PUBLIC_PRODUCT_SELECT,
          catalogType: true,
          isVisible: true,
        },
      });
      if (!p || !p.isVisible || p.catalogType !== 'FIXED') {
        res.status(404).json({ error: 'Fixed catalog product not found.' });
        return;
      }
      res.json(sanitizeFixedSnapshotItem(p));
    } catch (err) {
      console.error('Get public fixed product error:', err);
      res.status(500).json({ error: 'Failed to load fixed product.' });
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
          description:
            typeof item.description === 'string' ? item.description : undefined,
          pricingMode:
            typeof item.pricingMode === 'string' ? item.pricingMode : 'FIXED',
          actualPrice:
            item.actualPrice === null || item.actualPrice === undefined
              ? null
              : Number(item.actualPrice),
          offerPrice:
            item.offerPrice === null || item.offerPrice === undefined
              ? null
              : Number(item.offerPrice),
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
 * Returns paginated FIXED products for Admin Fixed Catalog page.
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
            description: true,
            available: true,
            actualPrice: true,
            offerPrice: true,
            pricingMode: true,
            catalogType: true,
            status: true,
            isVisible: true,
            category: true,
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
          description: p.description ?? '',
          sourcePlatform: '',
          sourceUrl: '',
          available: p.available,
          actualPrice: p.actualPrice,
          offerPrice: p.offerPrice,
          pricingMode:
            p.pricingMode.toUpperCase() === 'REQUEST' ? 'REQUEST' : 'FIXED',
          catalogType: 'FIXED',
          status:
            p.status.toLowerCase() === 'sold_out' || p.available <= 0
              ? 'sold_out'
              : p.status,
          isVisible: Boolean(p.isVisible),
          dealEndsAt: null,
          brandId: null,
          dealType: 'rating',
          dealCategory: 'STANDARD',
          category: (p.category ?? '').trim() || 'Electronics',
          reviewInstructions: '',
          dealModel: 'COMMISSION',
          sellerCommission: 0,
          sellerDealAmount: 0,
          dealFee: 0,
          adminProfit: 0,
          adminEarningType: 'COMMISSION',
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
 * Returns direct-catalog fields only for clean PDF generation (zero brand/review/URL/commission).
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
