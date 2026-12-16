import { Router, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
  type AuthPayload,
} from '../middleware/auth';

const router = Router();

function isAdminRequest(req: Request): boolean {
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

const MAX_PRODUCT_IMAGE_BYTES = 3 * 1024 * 1024;

function isImageDataUriTooLarge(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith('data:')) return false;
  const commaIdx = trimmed.indexOf(',');
  if (commaIdx === -1) return false;
  const base64Body = trimmed.slice(commaIdx + 1);
  const estimatedBytes = Math.ceil((base64Body.length * 3) / 4);
  return estimatedBytes > MAX_PRODUCT_IMAGE_BYTES;
}

function parseDealEndsAt(raw: unknown): Date | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string') return null;
  const parsed = new Date(raw.trim());
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const PUBLIC_LIST_PRODUCT_SELECT = {
  id: true,
  name: true,
  sourcePlatform: true,
  sourceUrl: true,
  available: true,
  actualPrice: true,
  offerPrice: true,
  status: true,
  isVisible: true,
  dealEndsAt: true,
  brandId: true,
  dealType: true,
  dealCategory: true,
  category: true,
  reviewInstructions: true,
  dealModel: true,
  dealFee: true,
  adminEarningType: true,
  createdAt: true,
  updatedAt: true,
} as const;

const ADMIN_LIST_PRODUCT_SELECT = {
  ...PUBLIC_LIST_PRODUCT_SELECT,
  sellerCommission: true,
  sellerDealAmount: true,
  adminProfit: true,
} as const;

const PUBLIC_PRODUCT_SELECT = {
  ...PUBLIC_LIST_PRODUCT_SELECT,
  imageUrl: true,
} as const;

const ADMIN_PRODUCT_SELECT = {
  ...PUBLIC_PRODUCT_SELECT,
  sellerCommission: true,
  sellerDealAmount: true,
  adminProfit: true,
} as const;

function resolvePublicImagePath(id: string, imageUrl: string | undefined, updatedAt: Date): string {
  if (imageUrl && !imageUrl.startsWith('data:')) {
    return imageUrl;
  }
  return `/api/products/${id}/image?v=${updatedAt.getTime()}`;
}

function serializeProduct(
  p: {
    id: string;
    name: string;
    imageUrl?: string;
    sourcePlatform: string;
    sourceUrl: string;
    available: number;
    actualPrice: number;
    offerPrice: number;
    status: string;
    isVisible: boolean;
    dealEndsAt: Date | null;
    brandId: string;
    dealType: string;
    dealCategory: string;
    category?: string;
    reviewInstructions: string;
    dealModel: string;
    sellerCommission?: number;
    sellerDealAmount?: number;
    dealFee: number;
    adminProfit?: number;
    adminEarningType: string;
    createdAt: Date;
    updatedAt: Date;
  },
  isAdmin: boolean,
  mediatorCommission?: number,
) {
  const base = {
    id: p.id,
    name: p.name,
    imageUrl: resolvePublicImagePath(p.id, p.imageUrl, p.updatedAt),
    sourcePlatform: p.sourcePlatform,
    sourceUrl: p.sourceUrl,
    available: p.available,
    actualPrice: p.actualPrice,
    offerPrice: p.offerPrice,
    status:
      p.status.toLowerCase() === 'sold_out' || p.available <= 0
        ? 'sold_out'
        : p.status,
    isVisible: Boolean(p.isVisible),
    dealEndsAt: p.dealEndsAt ? p.dealEndsAt.toISOString() : null,
    brandId: p.brandId,
    dealType: p.dealType,
    dealCategory: p.dealCategory || 'STANDARD',
    category: (p.category ?? '').trim() || 'Electronics',
    reviewInstructions: p.reviewInstructions,
    dealModel: p.dealModel,
    dealFee: p.dealModel === 'COMMISSION' ? Math.max(0, p.dealFee ?? 0) : 0,
    adminEarningType: p.adminEarningType,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };

  if (!isAdmin) {
    const publicProduct = {
      ...base,
      ...(typeof mediatorCommission === 'number'
        ? { commissionAmount: mediatorCommission }
        : {}),
    } as Record<string, unknown>;
    delete publicProduct.adminProfit;
    delete publicProduct.sellerCommission;
    delete publicProduct.sellerDealAmount;
    return publicProduct;
  }

  return {
    ...base,
    sellerCommission: p.sellerCommission ?? 0,
    sellerDealAmount: p.sellerDealAmount ?? 0,
    adminProfit: p.adminProfit ?? 0,
  };
}

router.get('/', async (req, res: Response): Promise<void> => {
  try {
    const isAdmin = isAdminRequest(req);
    const products = await prisma.product.findMany({
      where: isAdmin ? undefined : { isVisible: true },
      select: isAdmin ? ADMIN_LIST_PRODUCT_SELECT : PUBLIC_LIST_PRODUCT_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    res.json(products.map((p) => serializeProduct(p, isAdmin)));
  } catch (err) {
    console.error('Get products error:', err);
    res.status(500).json({ error: 'Failed to load products.' });
  }
});

router.get(
  '/mediator',
  authenticate,
  requireRole('mediator', 'admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const products = await prisma.product.findMany({
        where: {
          isVisible: true,
          mediatorCommissions: {
            none: {
              mediatorId: req.user.userId,
              isVisible: false,
            },
          },
        },
        select: {
          ...PUBLIC_LIST_PRODUCT_SELECT,
          mediatorCommissions: {
            where: { mediatorId: req.user.userId },
            select: { commissionAmount: true, isVisible: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
      });
      res.json(
        products
          .filter((p) => p.mediatorCommissions[0]?.isVisible !== false)
          .map((p) =>
            serializeProduct(
              p,
              false,
              p.mediatorCommissions[0]?.commissionAmount ?? 0,
            ),
          ),
      );
    } catch (err) {
      console.error('Get mediator products error:', err);
      res.status(500).json({ error: 'Failed to load mediator deals.' });
    }
  },
);

router.get('/:id/image', async (req, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const product = await prisma.product.findUnique({
      where: { id },
      select: { imageUrl: true },
    });
    if (!product || !product.imageUrl) {
      res.status(404).json({ error: 'Product image not found.' });
      return;
    }

    const raw = product.imageUrl.trim();
    if (raw.toLowerCase().startsWith('data:')) {
      const match = /^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/is.exec(raw);
      if (!match) {
        res.status(415).json({ error: 'Unsupported image format.' });
        return;
      }
      const mimeType = match[1];
      const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
      res.setHeader('Content-Type', mimeType);
      res.setHeader(
        'Cache-Control',
        'public, max-age=86400, stale-while-revalidate=604800',
      );
      res.send(buffer);
      return;
    }

    res.redirect(302, raw);
  } catch (err) {
    console.error('Get product image error:', err);
    res.status(500).json({ error: 'Failed to load product image.' });
  }
});

router.get(
  '/:id/checkout-fee',
  authenticate,
  async (req, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const product = await prisma.product.findUnique({
        where: { id },
        select: { dealModel: true, dealFee: true },
      });
      if (!product) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }
      const processingFee =
        product.dealModel === 'COMMISSION' ? Math.max(0, product.dealFee ?? 0) : 0;
      res.json({ processingFee });
    } catch (err) {
      console.error('Get checkout fee error:', err);
      res.status(500).json({ error: 'Failed to load checkout notice.' });
    }
  },
);

router.get('/:id', async (req, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const isAdmin = isAdminRequest(req);
    const product = await prisma.product.findUnique({
      where: { id },
      select: isAdmin ? ADMIN_PRODUCT_SELECT : PUBLIC_PRODUCT_SELECT,
    });
    if (!product || (!isAdmin && !product.isVisible)) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.json(serializeProduct(product, isAdmin));
  } catch (err) {
    console.error('Get product by id error:', err);
    res.status(500).json({ error: 'Failed to load product.' });
  }
});

router.post(
  '/',
  authenticate,
  requireRole('admin'),
  async (req, res: Response): Promise<void> => {
    try {
      const body = req.body as {
        id?: string;
        name?: string;
        imageUrl?: string;
        sourcePlatform?: string;
        sourceUrl?: string;
        available?: number;
        actualPrice?: number;
        offerPrice?: number;
        status?: string;
        isVisible?: boolean;
        dealEndsAt?: string | null;
        brandId?: string;
        dealType?: string;
        dealCategory?: string;
        category?: string;
        reviewInstructions?: string;
        dealModel?: string;
        sellerCommission?: number;
        sellerDealAmount?: number;
        dealFee?: number;
        adminProfit?: number;
        adminEarningType?: string;
      };

      const name = (body.name ?? '').trim();
      const sourceUrl = (body.sourceUrl ?? '').trim();
      const reviewInstructions = (body.reviewInstructions ?? '').trim();
      const brandId = (body.brandId ?? '').trim();

      if (!name || !sourceUrl || !brandId || !reviewInstructions) {
        res.status(400).json({ error: 'Missing required product fields.' });
        return;
      }

      if (isImageDataUriTooLarge(body.imageUrl)) {
        res.status(413).json({
          error: 'Image is too large. Please select an image under 3MB.',
        });
        return;
      }

      const available = Number(body.available ?? 0);
      const actualPrice = Number(body.actualPrice ?? 0);
      const offerPrice = Number(body.offerPrice ?? 0);
      const dealModel =
        body.dealModel === 'COMMISSION' || body.adminEarningType === 'COMMISSION'
          ? 'COMMISSION'
          : 'MARGIN';
      const dealCategory =
        body.dealCategory === 'EXCHANGE' || body.dealCategory === 'EMPTY_BOX'
          ? body.dealCategory
          : 'STANDARD';
      const category =
        typeof body.category === 'string' && body.category.trim().length > 0
          ? body.category.trim()
          : 'Electronics';
      const sellerCommission = Math.max(0, Number(body.sellerCommission ?? 0) || 0);
      const sellerDealAmount = Math.max(0, Number(body.sellerDealAmount ?? 0) || 0);
      const dealFee =
        dealModel === 'COMMISSION'
          ? Math.max(0, Number(body.dealFee ?? 0) || 0)
          : 0;
      const adminProfit = Math.max(0, Number(body.adminProfit ?? 0) || 0);
      const adminEarningType = dealModel;
      const status =
        available <= 0
          ? 'sold_out'
          : body.status === 'paused'
            ? 'paused'
            : 'active';
      const isVisible =
        typeof body.isVisible === 'boolean' ? body.isVisible : true;
      const dealEndsAt = parseDealEndsAt(body.dealEndsAt);

      const created = await prisma.product.create({
        data: {
          name,
          imageUrl:
            body.imageUrl?.trim() ||
            'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&q=80',
          sourcePlatform: body.sourcePlatform === 'flipkart' ? 'flipkart' : 'amazon',
          sourceUrl,
          available,
          actualPrice,
          offerPrice,
          status,
          isVisible,
          dealEndsAt,
          brandId,
          dealType:
            body.dealType === 'rating' || body.dealType === 'both'
              ? body.dealType
              : 'review',
          dealCategory,
          category,
          reviewInstructions,
          dealModel,
          sellerCommission,
          sellerDealAmount,
          dealFee,
          adminProfit,
          adminEarningType,
        },
      });

      res.status(201).json(serializeProduct(created, true));
    } catch (err) {
      console.error('Create product error:', err);
      res.status(500).json({ error: 'Failed to create product.' });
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
      const body = req.body as {
        name?: string;
        imageUrl?: string;
        sourcePlatform?: string;
        sourceUrl?: string;
        available?: number;
        actualPrice?: number;
        offerPrice?: number;
        status?: string;
        isVisible?: boolean;
        dealEndsAt?: string | null;
        brandId?: string;
        dealType?: string;
        dealCategory?: string;
        category?: string;
        reviewInstructions?: string;
        dealModel?: string;
        sellerCommission?: number;
        sellerDealAmount?: number;
        dealFee?: number;
        adminProfit?: number;
        adminEarningType?: string;
      };

      const available = Number(body.available ?? 0);
      const status =
        available <= 0
          ? 'sold_out'
          : body.status === 'paused'
            ? 'paused'
            : 'active';

      const nextDealModel =
        body.dealModel === 'COMMISSION' || body.dealModel === 'MARGIN'
          ? body.dealModel
          : body.adminEarningType === 'COMMISSION' ||
              body.adminEarningType === 'MARGIN'
            ? body.adminEarningType
            : undefined;

      const nextDealCategory =
        body.dealCategory === 'STANDARD' ||
        body.dealCategory === 'EXCHANGE' ||
        body.dealCategory === 'EMPTY_BOX'
          ? body.dealCategory
          : undefined;

      if (isImageDataUriTooLarge(body.imageUrl)) {
        res.status(413).json({
          error: 'Image is too large. Please select an image under 3MB.',
        });
        return;
      }

      const trimmedImageUrl = body.imageUrl?.trim();
      const isImageProxyRef =
        Boolean(trimmedImageUrl) &&
        trimmedImageUrl!.includes(`/api/products/${id}/image`);

      const updated = await prisma.product.update({
        where: { id },
        data: {
          name: body.name?.trim(),
          ...(isImageProxyRef ? {} : { imageUrl: trimmedImageUrl }),
          sourcePlatform: body.sourcePlatform,
          sourceUrl: body.sourceUrl?.trim(),
          available,
          actualPrice: body.actualPrice !== undefined ? Number(body.actualPrice) : undefined,
          offerPrice: body.offerPrice !== undefined ? Number(body.offerPrice) : undefined,
          status,
          ...(typeof body.isVisible === 'boolean'
            ? { isVisible: body.isVisible }
            : {}),
          ...(body.dealEndsAt !== undefined
            ? { dealEndsAt: parseDealEndsAt(body.dealEndsAt) }
            : {}),
          brandId: body.brandId,
          dealType: body.dealType,
          ...(nextDealCategory ? { dealCategory: nextDealCategory } : {}),
          ...(typeof body.category === 'string' && body.category.trim().length > 0
            ? { category: body.category.trim() }
            : {}),
          reviewInstructions: body.reviewInstructions?.trim(),
          ...(nextDealModel
            ? { dealModel: nextDealModel, adminEarningType: nextDealModel }
            : {}),
          ...(body.sellerCommission !== undefined
            ? { sellerCommission: Math.max(0, Number(body.sellerCommission) || 0) }
            : {}),
          ...(body.sellerDealAmount !== undefined
            ? { sellerDealAmount: Math.max(0, Number(body.sellerDealAmount) || 0) }
            : {}),
          ...(nextDealModel === 'MARGIN'
            ? { dealFee: 0 }
            : body.dealFee !== undefined
              ? { dealFee: Math.max(0, Number(body.dealFee) || 0) }
              : {}),
          ...(body.adminProfit !== undefined
            ? { adminProfit: Math.max(0, Number(body.adminProfit) || 0) }
            : {}),
        },
      });

      res.json(serializeProduct(updated, true));
    } catch (err) {
      console.error('Update product error:', err);
      res.status(500).json({ error: 'Failed to update product.' });
    }
  },
);

router.patch(
  '/:id/visibility',
  authenticate,
  requireRole('admin'),
  async (req, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const existing = await prisma.product.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }
      const { isVisible } = req.body as { isVisible?: boolean };
      const nextVisible =
        typeof isVisible === 'boolean' ? isVisible : !existing.isVisible;

      const updated = await prisma.product.update({
        where: { id },
        data: { isVisible: nextVisible },
      });
      res.json(serializeProduct(updated, true));
    } catch (err) {
      console.error('Toggle product visibility error:', err);
      res.status(500).json({ error: 'Failed to update product visibility.' });
    }
  },
);

router.delete(
  '/:id',
  authenticate,
  requireRole('admin'),
  async (req, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      await prisma.order.deleteMany({ where: { productId: id } });
      await prisma.product.delete({ where: { id } });
      res.status(204).send();
    } catch (err) {
      console.error('Delete product error:', err);
      res.status(500).json({ error: 'Failed to delete product.' });
    }
  },
);

export default router;
