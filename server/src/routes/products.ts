import { Router, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
  type AuthPayload,
} from '../middleware/auth';
import { resolveProductImageUrl } from '../utils/productImage';
import { getPublicAppUrl } from '../utils/appUrl';
import {
  getPublicDiscountPercent,
  getPublicMrp,
  getPublicVisiblePrice,
} from '../utils/publicPrice';
import { generateUniqueProductCode } from '../services/referral/whatsappOrders';
import { parsePaginationParams } from '../utils/pagination';
import {
  MAX_STORAGE_UPLOAD_BYTES,
  uploadImageToSupabase,
} from '../utils/supabaseStorage';
import {
  extractAmazonAsinFromUrl,
  isAllowedAmazonHost,
  normalizeAmazonAsin,
  resolveAmazonShortLink,
} from '../utils/amazonLinkResolver';
import {
  serializePriceRequestForCaller,
  type PriceRequestRecord,
} from './requests';

const router = Router();

const productImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_STORAGE_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image uploads are allowed.'));
    }
  },
});

function getOptionalAuthPayload(req: Request): AuthPayload | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;
  try {
    const secret = process.env.JWT_SECRET || 'shapvault-super-secret-key';
    const decoded = jwt.verify(token, secret) as AuthPayload;
    return {
      ...decoded,
      role: decoded.role.toLowerCase() as 'user' | 'mediator' | 'admin',
    };
  } catch {
    return null;
  }
}

function isBase64DataUrl(url?: string | null): boolean {
  return typeof url === 'string' && url.trim().toLowerCase().startsWith('data:');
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
  imageUrl: true,
  description: true,
  sourcePlatform: true,
  sourceUrl: true,
  amazonAsin: true,
  available: true,
  actualPrice: true,
  offerPrice: true,
  pricingMode: true,
  catalogType: true,
  status: true,
  isVisible: true,
  dealEndsAt: true,
  dealType: true,
  dealCategory: true,
  category: true,
  dealModel: true,
  dealFee: true,
  adminEarningType: true,
  createdAt: true,
  updatedAt: true,
} as const;

const ADMIN_LIST_PRODUCT_SELECT = {
  ...PUBLIC_LIST_PRODUCT_SELECT,
  brandId: true,
  reviewInstructions: true,
  sellerCommission: true,
  sellerDealAmount: true,
  adminProfit: true,
} as const;

const PUBLIC_DETAIL_PRODUCT_SELECT = {
  ...PUBLIC_LIST_PRODUCT_SELECT,
  reviewInstructions: true,
} as const;

const ADMIN_DETAIL_PRODUCT_SELECT = {
  ...ADMIN_LIST_PRODUCT_SELECT,
} as const;

function resolvePublicImagePath(
  id: string,
  imageUrl: string | undefined,
  updatedAt: Date,
): string {
  return resolveProductImageUrl(id, imageUrl, updatedAt);
}

type SerializableProduct = {
  id: string;
  name: string;
  imageUrl?: string;
  description?: string | null;
  sourcePlatform: string;
  sourceUrl: string;
  amazonAsin?: string | null;
  available: number;
  actualPrice: number;
  offerPrice: number;
  pricingMode?: string;
  catalogType?: string;
  status: string;
  isVisible: boolean;
  dealEndsAt: Date | null;
  brandId?: string | null;
  dealType: string;
  dealCategory: string;
  category?: string;
  reviewInstructions?: string;
  dealModel: string;
  sellerCommission?: number;
  sellerDealAmount?: number;
  dealFee: number;
  adminProfit?: number;
  adminEarningType: string;
  createdAt: Date;
  updatedAt: Date;
};

function serializeProduct(
  p: SerializableProduct,
  isAdmin: boolean,
  options?: {
    mediatorCommission?: number;
    myRequest?: ReturnType<typeof serializePriceRequestForCaller> | null;
    hidePrices?: boolean;
  },
) {
  const catalogType =
    (p.catalogType ?? 'NORMAL').toUpperCase() === 'FIXED' ? 'FIXED' : 'NORMAL';
  const rawPricingMode =
    (p.pricingMode ?? 'FIXED').toUpperCase() === 'REQUEST'
      ? 'REQUEST'
      : 'FIXED';
  const isFixedCatalog = catalogType === 'FIXED';
  const isRequestOnly = rawPricingMode === 'REQUEST';
  const maskPrices = !isAdmin && (isRequestOnly || Boolean(options?.hidePrices));
  const pricingMode = isRequestOnly ? 'REQUEST' : 'FIXED';

  const base = {
    id: p.id,
    publicUrl: `${getPublicAppUrl()}/product/${encodeURIComponent(p.id)}`,
    name: p.name,
    imageUrl: resolvePublicImagePath(p.id, p.imageUrl, p.updatedAt),
    description: p.description ?? '',
    sourcePlatform: isFixedCatalog ? '' : p.sourcePlatform,
    sourceUrl: isFixedCatalog ? '' : p.sourceUrl,
    amazonAsin: isFixedCatalog ? null : p.amazonAsin ?? null,
    available: p.available,
    pricingMode,
    catalogType,
    actualPrice: maskPrices ? null : p.actualPrice,
    offerPrice: maskPrices ? null : p.offerPrice,
    visiblePrice: maskPrices ? null : getPublicVisiblePrice(p),
    mrp: maskPrices ? null : getPublicMrp(p),
    discountPercent: maskPrices ? 0 : getPublicDiscountPercent(p),
    status:
      p.status.toLowerCase() === 'sold_out' || p.available <= 0
        ? 'sold_out'
        : p.status,
    isVisible: Boolean(p.isVisible),
    dealEndsAt:
      !isFixedCatalog && p.dealEndsAt ? p.dealEndsAt.toISOString() : null,
    dealType: p.dealType,
    dealCategory: p.dealCategory || 'STANDARD',
    category: (p.category ?? '').trim() || 'Electronics',
    ...(typeof p.reviewInstructions === 'string' && !isFixedCatalog
      ? { reviewInstructions: p.reviewInstructions }
      : {}),
    dealModel: p.dealModel,
    dealFee: maskPrices
      ? null
      : isFixedCatalog
        ? 0
        : Math.max(0, p.dealFee ?? 0),
    adminEarningType: p.adminEarningType,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };

  if (!isAdmin) {
    const publicProduct: Record<string, unknown> = {
      ...base,
      ...(typeof options?.mediatorCommission === 'number'
        ? { commissionAmount: options.mediatorCommission }
        : {}),
      ...(options?.myRequest !== undefined
        ? { myRequest: options.myRequest }
        : {}),
    };
    delete publicProduct.brand;
    delete publicProduct.brandId;
    delete publicProduct.adminProfit;
    delete publicProduct.sellerCommission;
    delete publicProduct.sellerDealAmount;
    return publicProduct;
  }

  return {
    ...base,
    brandId: p.brandId ?? '',
    sellerCommission: p.sellerCommission ?? 0,
    sellerDealAmount: p.sellerDealAmount ?? 0,
    adminProfit: p.adminProfit ?? 0,
  };
}

async function loadCallerRequestsMap(
  caller: AuthPayload | null,
  productIds: string[],
): Promise<Map<string, ReturnType<typeof serializePriceRequestForCaller>>> {
  const map = new Map<
    string,
    ReturnType<typeof serializePriceRequestForCaller>
  >();
  if (!caller || caller.role === 'admin' || productIds.length === 0) {
    return map;
  }
  const rows = await prisma.priceRequest.findMany({
    where: {
      requesterId: caller.userId,
      productId: { in: productIds },
    },
  });
  const viewerRole = caller.role === 'mediator' ? 'mediator' : 'user';
  for (const r of rows) {
    map.set(
      r.productId,
      serializePriceRequestForCaller(
        r as unknown as PriceRequestRecord,
        viewerRole,
      ),
    );
  }
  return map;
}

router.post(
  '/upload-image',
  authenticate,
  requireRole('admin'),
  productImageUpload.single('image'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Product image file is required.' });
        return;
      }
      const imageUrl = await uploadImageToSupabase(req.file, 'products');
      res.status(201).json({ imageUrl });
    } catch (err) {
      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      console.error('Upload product image error:', err);
      res.status(status).json({
        error:
          err instanceof Error
            ? err.message
            : 'Failed to upload product image.',
      });
    }
  },
);

router.get('/', async (req, res: Response): Promise<void> => {
  try {
    const caller = getOptionalAuthPayload(req);
    const isAdmin = caller?.role === 'admin';
    const rawPage =
      req.query.page !== undefined ? Number(req.query.page) : undefined;
    const rawLimit =
      req.query.limit !== undefined ? Number(req.query.limit) : undefined;
    const useEnvelope =
      req.query.page !== undefined ||
      String(req.query.envelope ?? '') === '1' ||
      String(req.query.paginated ?? '').toLowerCase() === 'true';

    const page =
      rawPage !== undefined && Number.isFinite(rawPage) && rawPage >= 1
        ? Math.floor(rawPage)
        : 1;
    const { take: defaultTake, skip: defaultSkip } = parsePaginationParams(
      req.query as Record<string, unknown>,
      24,
      100,
    );
    const take =
      rawLimit !== undefined && Number.isFinite(rawLimit) && rawLimit >= 1
        ? Math.min(100, Math.floor(rawLimit))
        : defaultTake;
    const skip =
      rawPage !== undefined && Number.isFinite(rawPage) && rawPage >= 1
        ? (page - 1) * take
        : defaultSkip;

    const rawPricingMode =
      typeof req.query.pricingMode === 'string'
        ? req.query.pricingMode.trim().toUpperCase()
        : '';
    const rawCatalogType =
      typeof req.query.catalogType === 'string'
        ? req.query.catalogType.trim().toUpperCase()
        : '';
    const rawCategory =
      typeof req.query.category === 'string' ? req.query.category.trim() : '';

    const andClauses: Record<string, unknown>[] = [];
    if (!isAdmin) andClauses.push({ isVisible: true });

    if (rawCatalogType === 'FIXED') {
      if (rawPricingMode === 'REQUEST') {
        andClauses.push({ pricingMode: 'REQUEST' });
      } else if (rawPricingMode === 'FIXED') {
        andClauses.push({ catalogType: 'FIXED', pricingMode: 'FIXED' });
      } else {
        andClauses.push({
          OR: [{ catalogType: 'FIXED' }, { pricingMode: 'REQUEST' }],
        });
      }
    } else if (rawPricingMode === 'REQUEST') {
      andClauses.push({ pricingMode: 'REQUEST' });
    } else if (rawCatalogType === 'NORMAL') {
      andClauses.push({ catalogType: 'NORMAL' });
      if (!isAdmin) {
        andClauses.push({ pricingMode: { not: 'REQUEST' } });
      } else if (rawPricingMode === 'FIXED') {
        andClauses.push({ pricingMode: 'FIXED' });
      }
    } else if (!isAdmin) {
      // Non-admin default feed strictly serves NORMAL direct-buy deals only
      andClauses.push({ catalogType: 'NORMAL' });
      andClauses.push({ pricingMode: { not: 'REQUEST' } });
    } else if (rawPricingMode === 'FIXED') {
      andClauses.push({ pricingMode: 'FIXED' });
    }

    if (rawCategory && rawCategory.toLowerCase() !== 'all') {
      andClauses.push({ category: { equals: rawCategory, mode: 'insensitive' } });
    }
    const where: Record<string, unknown> =
      andClauses.length > 0 ? { AND: andClauses } : {};

    const total = await prisma.product.count({ where });
    const products = await prisma.product.findMany({
      where,
      select: isAdmin ? ADMIN_LIST_PRODUCT_SELECT : PUBLIC_LIST_PRODUCT_SELECT,
      orderBy: { createdAt: 'desc' },
      take,
      skip,
    });

    const requestIds = !isAdmin
      ? products
          .filter((p) => p.pricingMode === 'REQUEST' || p.catalogType === 'FIXED')
          .map((p) => p.id)
      : [];
    const reqMap = await loadCallerRequestsMap(caller, requestIds);

    const maskUnquotedFixed =
      !isAdmin && rawCatalogType === 'FIXED' && rawPricingMode !== 'FIXED';
    const serialized = products.map((p) =>
      serializeProduct(p, isAdmin, {
        hidePrices: maskUnquotedFixed,
        myRequest:
          !isAdmin && (p.pricingMode === 'REQUEST' || p.catalogType === 'FIXED')
            ? reqMap.get(p.id) ?? null
            : undefined,
      }),
    );
    const hasMore = skip + serialized.length < total;
    res.setHeader('X-Total-Count', String(total));
    res.setHeader('X-Has-More', hasMore ? 'true' : 'false');

    if (useEnvelope) {
      res.json({ items: serialized, total, page, hasMore });
      return;
    }

    res.json(serialized);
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
      const rawPage =
        req.query.page !== undefined ? Number(req.query.page) : undefined;
      const rawLimit =
        req.query.limit !== undefined ? Number(req.query.limit) : undefined;
      const useEnvelope =
        req.query.page !== undefined ||
        String(req.query.envelope ?? '') === '1' ||
        String(req.query.paginated ?? '').toLowerCase() === 'true';

      const page =
        rawPage !== undefined && Number.isFinite(rawPage) && rawPage >= 1
          ? Math.floor(rawPage)
          : 1;
      const { take: defaultTake, skip: defaultSkip } = parsePaginationParams(
        req.query as Record<string, unknown>,
        24,
        100,
      );
      const take =
        rawLimit !== undefined && Number.isFinite(rawLimit) && rawLimit >= 1
          ? Math.min(100, Math.floor(rawLimit))
          : defaultTake;
      const skip =
        rawPage !== undefined && Number.isFinite(rawPage) && rawPage >= 1
          ? (page - 1) * take
          : defaultSkip;
      const rawPricingMode =
        typeof req.query.pricingMode === 'string'
          ? req.query.pricingMode.trim().toUpperCase()
          : '';
      const rawCatalogType =
        typeof req.query.catalogType === 'string'
          ? req.query.catalogType.trim().toUpperCase()
          : '';
      const rawCategory =
        typeof req.query.category === 'string' ? req.query.category.trim() : '';

      const medAndClauses: Record<string, unknown>[] = [
        { isVisible: true },
        {
          mediatorCommissions: {
            none: {
              mediatorId: req.user.userId,
              isVisible: false,
            },
          },
        },
      ];
      if (rawCatalogType === 'FIXED') {
        if (rawPricingMode === 'REQUEST') {
          medAndClauses.push({ pricingMode: 'REQUEST' });
        } else if (rawPricingMode === 'FIXED') {
          medAndClauses.push({ catalogType: 'FIXED', pricingMode: 'FIXED' });
        } else {
          medAndClauses.push({
            OR: [{ catalogType: 'FIXED' }, { pricingMode: 'REQUEST' }],
          });
        }
      } else if (rawPricingMode === 'REQUEST') {
        medAndClauses.push({ pricingMode: 'REQUEST' });
      } else {
        // Mediator default shop strictly serves NORMAL direct-buy deals only
        medAndClauses.push({ catalogType: 'NORMAL' });
        medAndClauses.push({ pricingMode: { not: 'REQUEST' } });
      }
      if (rawCategory && rawCategory.toLowerCase() !== 'all') {
        medAndClauses.push({
          category: { equals: rawCategory, mode: 'insensitive' },
        });
      }
      const where: Record<string, unknown> = { AND: medAndClauses };

      const total = await prisma.product.count({ where });
      const products = await prisma.product.findMany({
        where,
        select: {
          ...PUBLIC_LIST_PRODUCT_SELECT,
          mediatorCommissions: {
            where: { mediatorId: req.user.userId },
            select: { commissionAmount: true, isVisible: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      });

      const visibleProducts = products.filter(
        (p) => p.mediatorCommissions[0]?.isVisible !== false,
      );
      const requestIds = visibleProducts
        .filter((p) => p.pricingMode === 'REQUEST' || p.catalogType === 'FIXED')
        .map((p) => p.id);
      const reqMap = await loadCallerRequestsMap(req.user, requestIds);

      const maskMedUnquotedFixed =
        rawCatalogType === 'FIXED' && rawPricingMode !== 'FIXED';
      const serialized = visibleProducts.map((p) => {
        const isRequestOrFixed =
          p.pricingMode === 'REQUEST' || p.catalogType === 'FIXED';
        const myReq = isRequestOrFixed ? reqMap.get(p.id) ?? null : undefined;
        const quotedComm =
          myReq &&
          (myReq.status === 'QUOTED' || myReq.status === 'ACCEPTED') &&
          typeof myReq.quotedMediatorCommission === 'number'
            ? myReq.quotedMediatorCommission
            : 0;
        return serializeProduct(p, false, {
          hidePrices: maskMedUnquotedFixed,
          mediatorCommission:
            p.pricingMode === 'REQUEST'
              ? quotedComm
              : p.catalogType === 'FIXED'
                ? undefined
                : p.mediatorCommissions[0]?.commissionAmount ?? 0,
          myRequest: myReq,
        });
      });

      const hasMore = skip + products.length < total;
      res.setHeader('X-Total-Count', String(total));
      res.setHeader('X-Has-More', hasMore ? 'true' : 'false');

      if (useEnvelope) {
        res.json({ items: serialized, total, page, hasMore });
        return;
      }

      res.json(serialized);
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
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const product = await prisma.product.findUnique({
        where: { id },
        select: {
          pricingMode: true,
          catalogType: true,
          dealModel: true,
          dealFee: true,
        },
      });
      if (!product) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }
      if (
        (product.pricingMode === 'REQUEST' || product.catalogType === 'FIXED') &&
        req.user
      ) {
        const pr = await prisma.priceRequest.findUnique({
          where: {
            productId_requesterId: {
              productId: id,
              requesterId: req.user.userId,
            },
          },
          select: { status: true, quotedDealFee: true },
        });
        if (pr && (pr.status === 'QUOTED' || pr.status === 'ACCEPTED')) {
          res.json({ processingFee: Math.max(0, pr.quotedDealFee ?? 0) });
          return;
        }
        res.json({ processingFee: 0 });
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
    const caller = getOptionalAuthPayload(req);
    const isAdmin = caller?.role === 'admin';
    const product = await prisma.product.findUnique({
      where: { id },
      select: isAdmin ? ADMIN_DETAIL_PRODUCT_SELECT : PUBLIC_DETAIL_PRODUCT_SELECT,
    });
    if (!product || (!isAdmin && !product.isVisible)) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const isRequestTarget =
      !isAdmin &&
      (product.pricingMode === 'REQUEST' || product.catalogType === 'FIXED');
    const reqMap = isRequestTarget
      ? await loadCallerRequestsMap(caller, [product.id])
      : null;
    res.json(
      serializeProduct(product, isAdmin, {
        myRequest: isRequestTarget ? reqMap?.get(product.id) ?? null : undefined,
      }),
    );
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
        description?: string;
        sourcePlatform?: string;
        sourceUrl?: string;
        amazonAsin?: string | null;
        available?: number;
        actualPrice?: number;
        offerPrice?: number;
        pricingMode?: string;
        catalogType?: string;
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
      const catalogType =
        String(body.catalogType ?? 'NORMAL').trim().toUpperCase() === 'FIXED'
          ? 'FIXED'
          : 'NORMAL';
      const isFixedCatalog = catalogType === 'FIXED';
      const sourceUrl = isFixedCatalog ? '' : (body.sourceUrl ?? '').trim();
      let amazonAsin = isFixedCatalog
        ? null
        : normalizeAmazonAsin(body.amazonAsin);
      if (!isFixedCatalog && sourceUrl && !amazonAsin) {
        const direct = extractAmazonAsinFromUrl(sourceUrl);
        if (direct) {
          amazonAsin = direct.asin;
        } else {
          try {
            const parsed = new URL(sourceUrl);
            if (isAllowedAmazonHost(parsed.hostname)) {
              const resolved = await resolveAmazonShortLink(sourceUrl);
              amazonAsin = resolved.asin;
            }
          } catch (resolveErr) {
            console.warn(
              'Auto-resolve Amazon ASIN on product create skipped:',
              resolveErr instanceof Error ? resolveErr.message : resolveErr,
            );
          }
        }
      }
      const rawBrandId = (body.brandId ?? '').trim();
      const pricingMode =
        String(body.pricingMode ?? 'FIXED').trim().toUpperCase() === 'REQUEST'
          ? 'REQUEST'
          : 'FIXED';
      const isRequestOnly = pricingMode === 'REQUEST';
      const brandId: string | null = isFixedCatalog
        ? null
        : isRequestOnly
          ? rawBrandId || null
          : rawBrandId || null;
      const reviewInstructions = isFixedCatalog
        ? ''
        : (body.reviewInstructions ?? '').trim() ||
          (isRequestOnly
            ? 'Follow private quote instructions provided after request approval.'
            : '');
      const description =
        typeof body.description === 'string' ? body.description.trim() : '';

      if (!name) {
        res.status(400).json({ error: 'Product name is required.' });
        return;
      }

      if (!isFixedCatalog && (!sourceUrl || (!isRequestOnly && (!brandId || !reviewInstructions)))) {
        res.status(400).json({ error: 'Missing required product fields.' });
        return;
      }

      if (isFixedCatalog && !isRequestOnly) {
        const sellingPrice = Number(body.offerPrice ?? -1);
        if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) {
          res.status(400).json({ error: 'Selling Price must be greater than ₹0.' });
          return;
        }
      }

      if (isBase64DataUrl(body.imageUrl)) {
        res.status(400).json({
          error:
            'Base64 images cannot be stored in the database. Upload product images to storage first.',
        });
        return;
      }

      const available =
        body.available !== undefined && Number.isFinite(Number(body.available))
          ? Math.max(0, Number(body.available))
          : 10;
      const actualPrice = isRequestOnly
        ? 0
        : isFixedCatalog
          ? Math.max(0, Number(body.actualPrice ?? 0) || 0)
          : Number(body.actualPrice ?? 0);
      const offerPrice = isRequestOnly
        ? 0
        : isFixedCatalog
          ? Math.max(0, Number(body.offerPrice ?? 0) || 0)
          : Number(body.offerPrice ?? 0);
      const dealModel = isFixedCatalog
        ? 'COMMISSION'
        : body.dealModel === 'COMMISSION' || body.adminEarningType === 'COMMISSION'
          ? 'COMMISSION'
          : 'MARGIN';
      const dealCategory = isFixedCatalog
        ? 'STANDARD'
        : body.dealCategory === 'EXCHANGE' || body.dealCategory === 'EMPTY_BOX'
          ? body.dealCategory
          : 'STANDARD';
      const category =
        typeof body.category === 'string' && body.category.trim().length > 0
          ? body.category.trim()
          : 'Electronics';
      const sellerCommission =
        isFixedCatalog || isRequestOnly
          ? 0
          : Math.max(0, Number(body.sellerCommission ?? 0) || 0);
      const sellerDealAmount =
        isFixedCatalog || isRequestOnly
          ? 0
          : Math.max(0, Number(body.sellerDealAmount ?? 0) || 0);
      const dealFee =
        isFixedCatalog || isRequestOnly
          ? 0
          : dealModel === 'COMMISSION'
            ? Math.max(0, Number(body.dealFee ?? 0) || 0)
            : 0;
      const adminProfit =
        isFixedCatalog || isRequestOnly
          ? 0
          : Math.max(0, Number(body.adminProfit ?? 0) || 0);
      const adminEarningType = dealModel;
      const status =
        available <= 0
          ? 'sold_out'
          : body.status === 'paused'
            ? 'paused'
            : 'active';
      const isVisible =
        typeof body.isVisible === 'boolean' ? body.isVisible : true;
      const dealEndsAt = isFixedCatalog ? null : parseDealEndsAt(body.dealEndsAt);
      const productCode = await generateUniqueProductCode();

      const created = await prisma.product.create({
        data: {
          name,
          productCode,
          imageUrl:
            body.imageUrl?.trim() ||
            'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&q=80',
          description: description || null,
          sourcePlatform: isFixedCatalog
            ? ''
            : body.sourcePlatform === 'flipkart'
              ? 'flipkart'
              : 'amazon',
          sourceUrl,
          amazonAsin,
          available,
          actualPrice,
          offerPrice,
          pricingMode,
          catalogType,
          status,
          isVisible,
          dealEndsAt,
          brandId,
          dealType: isFixedCatalog
            ? 'rating'
            : body.dealType === 'rating' || body.dealType === 'both'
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
        description?: string;
        sourcePlatform?: string;
        sourceUrl?: string;
        amazonAsin?: string | null;
        available?: number;
        actualPrice?: number;
        offerPrice?: number;
        pricingMode?: string;
        catalogType?: string;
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

      const existingProd = await prisma.product.findUnique({
        where: { id },
        select: {
          catalogType: true,
          pricingMode: true,
          reviewInstructions: true,
          sourceUrl: true,
          amazonAsin: true,
        },
      });
      if (!existingProd) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }

      const available = Number(body.available ?? 0);
      const status =
        available <= 0
          ? 'sold_out'
          : body.status === 'paused'
            ? 'paused'
            : 'active';

      const nextCatalogType =
        body.catalogType !== undefined
          ? String(body.catalogType).trim().toUpperCase() === 'FIXED'
            ? 'FIXED'
            : 'NORMAL'
          : existingProd.catalogType === 'FIXED'
            ? 'FIXED'
            : 'NORMAL';
      const isFixedCatalog = nextCatalogType === 'FIXED';

      const nextPricingMode =
        body.pricingMode !== undefined
          ? String(body.pricingMode).trim().toUpperCase() === 'REQUEST'
            ? 'REQUEST'
            : 'FIXED'
          : existingProd.pricingMode === 'REQUEST'
            ? 'REQUEST'
            : 'FIXED';
      const isRequestOnly = nextPricingMode === 'REQUEST';

      const nextDealModel = isFixedCatalog
        ? 'COMMISSION'
        : body.dealModel === 'COMMISSION' || body.dealModel === 'MARGIN'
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

      if (isBase64DataUrl(body.imageUrl)) {
        res.status(400).json({
          error:
            'Base64 images cannot be stored in the database. Upload product images to storage first.',
        });
        return;
      }

      const trimmedImageUrl = body.imageUrl?.trim();
      const isImageProxyRef =
        Boolean(trimmedImageUrl) &&
        trimmedImageUrl!.includes(`/api/products/${id}/image`);

      const nextSourceUrl = isFixedCatalog
        ? ''
        : body.sourceUrl !== undefined
          ? body.sourceUrl.trim()
          : existingProd.sourceUrl;
      const sourceUrlChanged =
        body.sourceUrl !== undefined &&
        nextSourceUrl !== (existingProd.sourceUrl ?? '').trim();
      let nextAmazonAsin: string | null | undefined = isFixedCatalog
        ? null
        : body.amazonAsin !== undefined
          ? normalizeAmazonAsin(body.amazonAsin)
          : undefined;
      if (
        !isFixedCatalog &&
        nextSourceUrl &&
        ((nextAmazonAsin === undefined && (sourceUrlChanged || !existingProd.amazonAsin)) ||
          nextAmazonAsin === null)
      ) {
        const shouldAutoResolve =
          body.amazonAsin === undefined || !String(body.amazonAsin ?? '').trim();
        if (shouldAutoResolve) {
          const direct = extractAmazonAsinFromUrl(nextSourceUrl);
          if (direct) {
            nextAmazonAsin = direct.asin;
          } else {
            try {
              const parsed = new URL(nextSourceUrl);
              if (isAllowedAmazonHost(parsed.hostname)) {
                const resolved = await resolveAmazonShortLink(nextSourceUrl);
                nextAmazonAsin = resolved.asin;
              } else if (sourceUrlChanged) {
                nextAmazonAsin = null;
              }
            } catch (resolveErr) {
              console.warn(
                'Auto-resolve Amazon ASIN on product update skipped:',
                resolveErr instanceof Error ? resolveErr.message : resolveErr,
              );
              if (sourceUrlChanged) nextAmazonAsin = null;
            }
          }
        }
      }

      const updated = await prisma.product.update({
        where: { id },
        data: {
          name: body.name?.trim(),
          ...(trimmedImageUrl && !isImageProxyRef
            ? { imageUrl: trimmedImageUrl }
            : {}),
          ...(body.description !== undefined
            ? { description: body.description?.trim() || null }
            : {}),
          sourcePlatform: isFixedCatalog ? '' : body.sourcePlatform,
          sourceUrl: isFixedCatalog ? '' : body.sourceUrl?.trim(),
          ...(nextAmazonAsin !== undefined ? { amazonAsin: nextAmazonAsin } : {}),
          available,
          pricingMode: nextPricingMode,
          catalogType: nextCatalogType,
          actualPrice: isRequestOnly
            ? 0
            : body.actualPrice !== undefined
              ? Math.max(0, Number(body.actualPrice) || 0)
              : undefined,
          offerPrice: isRequestOnly
            ? 0
            : body.offerPrice !== undefined
              ? Math.max(0, Number(body.offerPrice) || 0)
              : undefined,
          status,
          ...(typeof body.isVisible === 'boolean'
            ? { isVisible: body.isVisible }
            : {}),
          ...(isFixedCatalog
            ? { dealEndsAt: null }
            : body.dealEndsAt !== undefined
              ? { dealEndsAt: parseDealEndsAt(body.dealEndsAt) }
              : {}),
          ...(isFixedCatalog
            ? { brandId: null }
            : body.brandId !== undefined
              ? { brandId: body.brandId?.trim() || null }
              : {}),
          dealType: isFixedCatalog ? 'rating' : body.dealType,
          ...(isFixedCatalog
            ? { dealCategory: 'STANDARD' }
            : nextDealCategory
              ? { dealCategory: nextDealCategory }
              : {}),
          ...(typeof body.category === 'string' && body.category.trim().length > 0
            ? { category: body.category.trim() }
            : {}),
          reviewInstructions: isFixedCatalog
            ? ''
            : body.reviewInstructions !== undefined
              ? body.reviewInstructions.trim() ||
                existingProd.reviewInstructions ||
                'Submit a 5-star review or rating as instructed.'
              : undefined,
          ...(nextDealModel
            ? { dealModel: nextDealModel, adminEarningType: nextDealModel }
            : {}),
          ...(isFixedCatalog || isRequestOnly
            ? {
                sellerCommission: 0,
                sellerDealAmount: 0,
                dealFee: 0,
                adminProfit: 0,
              }
            : {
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
              }),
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
