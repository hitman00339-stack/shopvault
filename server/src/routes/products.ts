import { Router, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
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

function serializeProduct(
  p: {
    id: string;
    name: string;
    imageUrl: string;
    sourcePlatform: string;
    sourceUrl: string;
    available: number;
    actualPrice: number;
    offerPrice: number;
    status: string;
    brandId: string;
    dealType: string;
    dealCategory: string;
    reviewInstructions: string;
    dealModel: string;
    sellerCommission: number;
    sellerDealAmount: number;
    dealFee: number;
    adminProfit: number;
    adminEarningType: string;
    createdAt: Date;
    updatedAt: Date;
  },
  isAdmin: boolean,
) {
  const base = {
    id: p.id,
    name: p.name,
    imageUrl: p.imageUrl,
    sourcePlatform: p.sourcePlatform,
    sourceUrl: p.sourceUrl,
    available: p.available,
    actualPrice: p.actualPrice,
    offerPrice: p.offerPrice,
    status: p.status,
    brandId: p.brandId,
    dealType: p.dealType,
    dealCategory: p.dealCategory || 'STANDARD',
    reviewInstructions: p.reviewInstructions,
    dealModel: p.dealModel,
    adminEarningType: p.adminEarningType,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };

  if (!isAdmin) {
    const publicProduct = { ...base } as Record<string, unknown>;
    delete publicProduct.adminProfit;
    delete publicProduct.sellerCommission;
    delete publicProduct.sellerDealAmount;
    delete publicProduct.dealFee;
    return publicProduct;
  }

  return {
    ...base,
    sellerCommission: p.sellerCommission,
    sellerDealAmount: p.sellerDealAmount,
    dealFee: p.dealFee,
    adminProfit: p.adminProfit,
  };
}

router.get('/', async (req, res: Response): Promise<void> => {
  try {
    const isAdmin = isAdminRequest(req);
    const products = await prisma.product.findMany({
      orderBy: { createdAt: 'desc' },
    });
    res.json(products.map((p) => serializeProduct(p, isAdmin)));
  } catch (err) {
    console.error('Get products error:', err);
    res.status(500).json({ error: 'Failed to load products.' });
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
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) {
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
        brandId?: string;
        dealType?: string;
        dealCategory?: string;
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
          brandId,
          dealType:
            body.dealType === 'rating' || body.dealType === 'both'
              ? body.dealType
              : 'review',
          dealCategory,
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
        brandId?: string;
        dealType?: string;
        dealCategory?: string;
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

      const updated = await prisma.product.update({
        where: { id },
        data: {
          name: body.name?.trim(),
          imageUrl: body.imageUrl?.trim(),
          sourcePlatform: body.sourcePlatform,
          sourceUrl: body.sourceUrl?.trim(),
          available,
          actualPrice: body.actualPrice !== undefined ? Number(body.actualPrice) : undefined,
          offerPrice: body.offerPrice !== undefined ? Number(body.offerPrice) : undefined,
          status,
          brandId: body.brandId,
          dealType: body.dealType,
          ...(nextDealCategory ? { dealCategory: nextDealCategory } : {}),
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
