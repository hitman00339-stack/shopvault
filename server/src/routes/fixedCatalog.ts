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

const TELEGRAM_SETTING_KEY = 'telegram_channel_url';
const DEFAULT_TELEGRAM_CHANNEL_URL =
  (process.env.TELEGRAM_CHANNEL_URL ?? '').trim() || 'https://t.me/shopvault';

function normalizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function isDisallowedProxyHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local')) return true;
  if (host === '::1' || host === '0.0.0.0') return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

async function getTelegramChannelUrl(): Promise<string> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: TELEGRAM_SETTING_KEY },
      select: { value: true },
    });
    return normalizeHttpUrl(row?.value) ?? DEFAULT_TELEGRAM_CHANNEL_URL;
  } catch {
    return DEFAULT_TELEGRAM_CHANNEL_URL;
  }
}

/**
 * GET /api/fixed-catalog/settings (Public, no auth)
 * Returns non-sensitive storefront settings such as the Telegram channel URL.
 */
fixedCatalogRouter.get('/settings', async (_req, res: Response): Promise<void> => {
  const telegramChannelUrl = await getTelegramChannelUrl();
  res.json({ telegramChannelUrl });
});

/**
 * PATCH /api/admin/fixed-catalog/settings (Admin only)
 * Updates the global Telegram channel URL stored in AppSetting.
 */
fixedCatalogAdminRouter.patch(
  '/fixed-catalog/settings',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const body = (req.body ?? {}) as { telegramChannelUrl?: unknown };
      const rawVal =
        typeof body.telegramChannelUrl === 'string'
          ? body.telegramChannelUrl.trim()
          : '';
      const nextUrl = rawVal
        ? normalizeHttpUrl(rawVal)
        : DEFAULT_TELEGRAM_CHANNEL_URL;
      if (!nextUrl) {
        res.status(400).json({
          error:
            'Please provide a valid Telegram URL starting with https:// or http://.',
        });
        return;
      }

      const saved = await prisma.appSetting.upsert({
        where: { key: TELEGRAM_SETTING_KEY },
        create: { key: TELEGRAM_SETTING_KEY, value: nextUrl },
        update: { value: nextUrl },
        select: { value: true, updatedAt: true },
      });

      res.json({
        telegramChannelUrl: saved.value,
        updatedAt: saved.updatedAt.toISOString(),
      });
    } catch (err) {
      console.error('Update fixed catalog settings error:', err);
      res.status(500).json({ error: 'Failed to save Telegram channel URL.' });
    }
  },
);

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
 * GET /api/fixed-catalog/product/:productId/image (Public, no auth)
 * Zero-SSRF CORS-safe image proxy strictly bound to a visible FIXED catalog product's
 * stored imageUrl so jsPDF can embed high-resolution images reliably.
 */
fixedCatalogRouter.get(
  '/product/:productId/image',
  async (req, res: Response): Promise<void> => {
    try {
      const productId = String(req.params.productId ?? '').trim();
      if (!productId) {
        res.status(400).json({ error: 'Product ID is required.' });
        return;
      }

      const product = await prisma.product.findUnique({
        where: { id: productId },
        select: { imageUrl: true, catalogType: true, isVisible: true },
      });
      if (!product || !product.isVisible || product.catalogType !== 'FIXED') {
        res.status(404).json({ error: 'Product image not found.' });
        return;
      }

      const rawImageUrl = (product.imageUrl ?? '').trim();
      if (!rawImageUrl) {
        res.status(404).json({ error: 'Product image not found.' });
        return;
      }

      if (rawImageUrl.startsWith('data:image/')) {
        const match = rawImageUrl.match(
          /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/i,
        );
        if (!match) {
          res.status(400).json({ error: 'Unsupported image format.' });
          return;
        }
        const buffer = Buffer.from(match[2], 'base64');
        res.setHeader('Content-Type', match[1].toLowerCase());
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.send(buffer);
        return;
      }

      const safeUrl = normalizeHttpUrl(rawImageUrl);
      if (!safeUrl) {
        res.status(404).json({ error: 'Image proxy supports external HTTP/HTTPS URLs only.' });
        return;
      }
      const parsed = new URL(safeUrl);
      if (isDisallowedProxyHost(parsed.hostname)) {
        res.status(403).json({ error: 'Disallowed image host.' });
        return;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const upstream = await fetch(safeUrl, {
          redirect: 'follow',
          signal: controller.signal,
        });
        if (!upstream.ok) {
          res.status(502).json({ error: 'Upstream image fetch failed.' });
          return;
        }
        const contentType = (upstream.headers.get('content-type') ?? '').toLowerCase();
        if (!contentType.startsWith('image/')) {
          res.status(415).json({ error: 'Upstream resource is not an image.' });
          return;
        }
        const contentLength = Number(upstream.headers.get('content-length') ?? 0);
        if (contentLength > 5 * 1024 * 1024) {
          res.status(413).json({ error: 'Image exceeds maximum allowed size.' });
          return;
        }
        const arrayBuffer = await upstream.arrayBuffer();
        if (arrayBuffer.byteLength > 5 * 1024 * 1024) {
          res.status(413).json({ error: 'Image exceeds maximum allowed size.' });
          return;
        }
        res.setHeader('Content-Type', contentType.split(';')[0]);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.send(Buffer.from(arrayBuffer));
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      console.error('Fixed product image proxy error:', err);
      res.status(502).json({ error: 'Failed to load product image.' });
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

    const telegramChannelUrl = await getTelegramChannelUrl();
    res.json({
      shareId: record.id,
      title: record.title,
      createdAt: record.createdAt.toISOString(),
      telegramChannelUrl,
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
      const [rows, telegramChannelUrl] = await Promise.all([
        prisma.product.findMany({
          where: {
            catalogType: 'FIXED',
            ...(includeHidden ? {} : { isVisible: true }),
          },
          orderBy: { createdAt: 'desc' },
          take: 200,
          select: FIXED_PUBLIC_PRODUCT_SELECT,
        }),
        getTelegramChannelUrl(),
      ]);

      res.json({
        title: 'ShopVault Fixed Catalog',
        generatedAt: new Date().toISOString(),
        telegramChannelUrl,
        totalCount: rows.length,
        products: rows.map((p) => sanitizeFixedSnapshotItem(p)),
      });
    } catch (err) {
      console.error('Get admin fixed catalog pdf-data error:', err);
      res.status(500).json({ error: 'Failed to load PDF catalog data.' });
    }
  },
);
