import { Router, type Response } from 'express';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { resolveProductImageUrl } from '../utils/productImage';
import { parsePaginationParams } from '../utils/pagination';

export interface PriceRequestRecord {
  id: string;
  productId: string;
  requesterId: string;
  requesterRole: string;
  status: string;
  quotedMrp: number | null;
  quotedOfferPrice: number | null;
  quotedDealFee: number | null;
  quotedSellerCommission: number | null;
  quotedMediatorCommission: number | null;
  adminNote: string | null;
  createdAt: Date;
  updatedAt: Date;
  product?: {
    id: string;
    name: string;
    imageUrl?: string | null;
    category?: string | null;
    pricingMode?: string | null;
    status?: string | null;
    available?: number | null;
    sourcePlatform?: string | null;
    sourceUrl?: string | null;
    amazonAsin?: string | null;
    dealType?: string | null;
    dealCategory?: string | null;
    dealModel?: string | null;
    updatedAt?: Date;
    brand?: { id: string; name: string } | null;
  } | null;
  requester?: {
    id: string;
    name: string;
    email: string;
    phone?: string | null;
    role: string;
  } | null;
}

export interface SerializedPriceRequest {
  id: string;
  productId: string;
  requesterId: string;
  requesterRole: string;
  status: 'PENDING' | 'QUOTED' | 'ACCEPTED' | 'REJECTED';
  quotedMrp: number | null;
  quotedOfferPrice: number | null;
  quotedDealFee: number | null;
  adminNote: string | null;
  quotedSellerCommission?: number | null;
  quotedMediatorCommission?: number | null;
  createdAt: string;
  updatedAt: string;
  product?: {
    id: string;
    name: string;
    imageUrl: string;
    category: string;
    pricingMode: string;
    status: string;
    available: number;
    sourcePlatform: string;
    sourceUrl: string;
    amazonAsin: string | null;
    dealType: string;
    dealCategory: string;
    brandId?: string;
    brandName?: string;
  };
  requester?: {
    id: string;
    name: string;
    email: string;
    phone?: string;
    role: string;
  };
}

export function serializePriceRequestForCaller(
  reqRecord: PriceRequestRecord,
  viewerRole: 'admin' | 'mediator' | 'user',
): SerializedPriceRequest {
  const isAdmin = viewerRole === 'admin';
  const isMediator = viewerRole === 'mediator';
  const isQuoteRevealed =
    reqRecord.status === 'QUOTED' || reqRecord.status === 'ACCEPTED';

  const productPayload = reqRecord.product
    ? {
        id: reqRecord.product.id,
        name: reqRecord.product.name,
        imageUrl: resolveProductImageUrl(
          reqRecord.product.id,
          reqRecord.product.imageUrl,
          reqRecord.product.updatedAt,
        ),
        category: (reqRecord.product.category ?? '').trim() || 'Electronics',
        pricingMode: reqRecord.product.pricingMode ?? 'REQUEST',
        status:
          (reqRecord.product.status ?? 'active').toLowerCase() === 'sold_out' ||
          (reqRecord.product.available ?? 0) <= 0
            ? 'sold_out'
            : (reqRecord.product.status ?? 'active'),
        available: reqRecord.product.available ?? 0,
        sourcePlatform: reqRecord.product.sourcePlatform ?? 'amazon',
        sourceUrl: reqRecord.product.sourceUrl ?? '',
        amazonAsin: reqRecord.product.amazonAsin ?? null,
        dealType: reqRecord.product.dealType ?? 'review',
        dealCategory: reqRecord.product.dealCategory ?? 'STANDARD',
        ...(isAdmin && reqRecord.product.brand
          ? {
              brandId: reqRecord.product.brand.id,
              brandName: reqRecord.product.brand.name,
            }
          : {}),
      }
    : undefined;

  return {
    id: reqRecord.id,
    productId: reqRecord.productId,
    requesterId: reqRecord.requesterId,
    requesterRole: reqRecord.requesterRole,
    status: reqRecord.status as 'PENDING' | 'QUOTED' | 'ACCEPTED' | 'REJECTED',
    ...(isAdmin || isQuoteRevealed
      ? {
          quotedMrp: reqRecord.quotedMrp ?? null,
          quotedOfferPrice: reqRecord.quotedOfferPrice ?? null,
          quotedDealFee: reqRecord.quotedDealFee ?? null,
          adminNote: reqRecord.adminNote ?? null,
        }
      : {
          quotedMrp: null,
          quotedOfferPrice: null,
          quotedDealFee: null,
          adminNote: null,
        }),
    ...(isAdmin
      ? {
          quotedSellerCommission: reqRecord.quotedSellerCommission ?? null,
          quotedMediatorCommission: reqRecord.quotedMediatorCommission ?? null,
        }
      : isMediator && isQuoteRevealed
        ? {
            quotedMediatorCommission:
              reqRecord.quotedMediatorCommission ?? null,
          }
        : {}),
    createdAt: reqRecord.createdAt.toISOString(),
    updatedAt: reqRecord.updatedAt.toISOString(),
    ...(productPayload ? { product: productPayload } : {}),
    ...(isAdmin && reqRecord.requester
      ? {
          requester: {
            id: reqRecord.requester.id,
            name: reqRecord.requester.name,
            email: reqRecord.requester.email,
            phone: reqRecord.requester.phone ?? undefined,
            role: reqRecord.requester.role.toLowerCase(),
          },
        }
      : {}),
  };
}

export const requestsRouter = Router();
export const adminRouter = Router();

requestsRouter.post(
  '/',
  authenticate,
  requireRole('user', 'mediator'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const body = (req.body ?? {}) as { productId?: string };
      const productId = String(body.productId ?? '').trim();
      if (!productId) {
        res.status(400).json({ error: 'productId is required.' });
        return;
      }

      const product = await prisma.product.findUnique({
        where: { id: productId },
        select: {
          id: true,
          name: true,
          imageUrl: true,
          category: true,
          pricingMode: true,
          catalogType: true,
          isVisible: true,
          status: true,
          available: true,
          sourcePlatform: true,
          sourceUrl: true,
          amazonAsin: true,
          dealType: true,
          dealCategory: true,
          updatedAt: true,
        },
      });

      if (!product || !product.isVisible) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }

      if (product.pricingMode !== 'REQUEST' && product.catalogType !== 'FIXED') {
        res.status(400).json({
          error: 'Price requests are only supported for Price-on-Request products.',
        });
        return;
      }

      const requesterRole =
        req.user.role.toLowerCase() === 'mediator' ? 'MEDIATOR' : 'USER';

      const existing = await prisma.priceRequest.findUnique({
        where: {
          productId_requesterId: {
            productId,
            requesterId: req.user.userId,
          },
        },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              category: true,
              pricingMode: true,
              status: true,
              available: true,
              sourcePlatform: true,
              sourceUrl: true,
              amazonAsin: true,
              dealType: true,
              dealCategory: true,
              updatedAt: true,
            },
          },
        },
      });

      const viewerRole = requesterRole === 'MEDIATOR' ? 'mediator' : 'user';

      if (
        existing &&
        (existing.status === 'QUOTED' ||
          existing.status === 'ACCEPTED' ||
          existing.status === 'PENDING')
      ) {
        res.json(serializePriceRequestForCaller(existing, viewerRole));
        return;
      }

      const record = existing
        ? await prisma.priceRequest.update({
            where: { id: existing.id },
            data: {
              requesterRole,
              status: 'PENDING',
              quotedMrp: null,
              quotedOfferPrice: null,
              quotedDealFee: null,
              quotedSellerCommission: null,
              quotedMediatorCommission: null,
              adminNote: null,
            },
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  imageUrl: true,
                  category: true,
                  pricingMode: true,
                  status: true,
                  available: true,
                  sourcePlatform: true,
                  sourceUrl: true,
                  amazonAsin: true,
                  dealType: true,
                  dealCategory: true,
                  updatedAt: true,
                },
              },
            },
          })
        : await prisma.priceRequest.create({
            data: {
              productId,
              requesterId: req.user.userId,
              requesterRole,
              status: 'PENDING',
            },
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  imageUrl: true,
                  category: true,
                  pricingMode: true,
                  status: true,
                  available: true,
                  sourcePlatform: true,
                  sourceUrl: true,
                  amazonAsin: true,
                  dealType: true,
                  dealCategory: true,
                  updatedAt: true,
                },
              },
            },
          });

      try {
        const admins = await prisma.user.findMany({
          where: { role: { in: ['admin', 'ADMIN'] } },
          select: { id: true },
        });
        if (admins.length > 0) {
          await prisma.notification.createMany({
            data: admins.map((admin) => ({
              userId: admin.id,
              title: 'New Price Request',
              message: `${req.user!.name} (${requesterRole}) requested a private quote for ${product.name}.`,
              type: 'QUOTE_REQUEST',
            })),
          });
        }
      } catch (err) {
        console.warn('Admin price request notification warning:', err);
      }

      res.status(201).json(serializePriceRequestForCaller(record, viewerRole));
    } catch (err) {
      console.error('Create price request error:', err);
      res.status(500).json({ error: 'Failed to submit price request.' });
    }
  },
);

requestsRouter.get(
  '/my',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const { take, skip } = parsePaginationParams(
        req.query as Record<string, unknown>,
        24,
        100,
      );
      const viewerRole =
        req.user.role.toLowerCase() === 'mediator'
          ? 'mediator'
          : req.user.role.toLowerCase() === 'admin'
            ? 'admin'
            : 'user';

      const rows = await prisma.priceRequest.findMany({
        where: { requesterId: req.user.userId },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              category: true,
              pricingMode: true,
              status: true,
              available: true,
              sourcePlatform: true,
              sourceUrl: true,
              amazonAsin: true,
              dealType: true,
              dealCategory: true,
              updatedAt: true,
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take,
        skip,
      });

      res.json(rows.map((r) => serializePriceRequestForCaller(r, viewerRole)));
    } catch (err) {
      console.error('Fetch my price requests error:', err);
      res.status(500).json({ error: 'Failed to load your price requests.' });
    }
  },
);

adminRouter.get(
  '/requests',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { take, skip } = parsePaginationParams(
        req.query as Record<string, unknown>,
        24,
        100,
      );
      const status =
        typeof req.query.status === 'string'
          ? req.query.status.trim().toUpperCase()
          : '';

      const where =
        status && ['PENDING', 'QUOTED', 'ACCEPTED', 'REJECTED'].includes(status)
          ? { status }
          : undefined;

      const rows = await prisma.priceRequest.findMany({
        where,
        include: {
          product: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              category: true,
              pricingMode: true,
              status: true,
              available: true,
              sourcePlatform: true,
              sourceUrl: true,
              amazonAsin: true,
              dealType: true,
              dealCategory: true,
              dealModel: true,
              updatedAt: true,
              brand: {
                select: { id: true, name: true },
              },
            },
          },
          requester: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              role: true,
            },
          },
        },
        orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
        take,
        skip,
      });

      res.json(rows.map((r) => serializePriceRequestForCaller(r, 'admin')));
    } catch (err) {
      console.error('Fetch admin price requests error:', err);
      res.status(500).json({ error: 'Failed to load price requests.' });
    }
  },
);

function parseOptionalNonNegFloat(raw: unknown): number | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return undefined;
  return num;
}

adminRouter.patch(
  '/requests/:id/quote',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      if (!id) {
        res.status(400).json({ error: 'Request ID is required.' });
        return;
      }

      const existing = await prisma.priceRequest.findUnique({
        where: { id },
        include: {
          product: { select: { id: true, name: true } },
        },
      });
      if (!existing) {
        res.status(404).json({ error: 'Price request not found.' });
        return;
      }

      const body = (req.body ?? {}) as {
        quotedMrp?: number | string | null;
        quotedOfferPrice?: number | string | null;
        quotedDealFee?: number | string | null;
        quotedSellerCommission?: number | string | null;
        quotedMediatorCommission?: number | string | null;
        adminNote?: string | null;
        status?: string;
      };

      const quotedOfferPrice = parseOptionalNonNegFloat(body.quotedOfferPrice);
      const quotedMrp = parseOptionalNonNegFloat(body.quotedMrp);
      const quotedDealFee = parseOptionalNonNegFloat(body.quotedDealFee);
      const quotedSellerCommission = parseOptionalNonNegFloat(
        body.quotedSellerCommission,
      );
      const quotedMediatorCommission = parseOptionalNonNegFloat(
        body.quotedMediatorCommission,
      );

      const numericChecks: Array<[string, number | null | undefined, unknown]> = [
        ['quotedOfferPrice', quotedOfferPrice, body.quotedOfferPrice],
        ['quotedMrp', quotedMrp, body.quotedMrp],
        ['quotedDealFee', quotedDealFee, body.quotedDealFee],
        ['quotedSellerCommission', quotedSellerCommission, body.quotedSellerCommission],
        ['quotedMediatorCommission', quotedMediatorCommission, body.quotedMediatorCommission],
      ];
      for (const [fieldName, parsed, rawVal] of numericChecks) {
        if (parsed === undefined && rawVal !== undefined) {
          res.status(400).json({
            error: `Invalid ${fieldName} value. Must be a non-negative number.`,
          });
          return;
        }
      }

      const nextStatusRaw = String(body.status ?? 'QUOTED')
        .trim()
        .toUpperCase();
      const nextStatus = ['PENDING', 'QUOTED', 'ACCEPTED', 'REJECTED'].includes(
        nextStatusRaw,
      )
        ? nextStatusRaw
        : 'QUOTED';

      if (
        nextStatus === 'QUOTED' &&
        (quotedOfferPrice === undefined
          ? existing.quotedOfferPrice === null
          : quotedOfferPrice === null)
      ) {
        res.status(400).json({
          error: 'Offer price (0 or greater) is required when sending a quote.',
        });
        return;
      }

      const updated = await prisma.priceRequest.update({
        where: { id },
        data: {
          status: nextStatus,
          ...(quotedMrp !== undefined ? { quotedMrp } : {}),
          ...(quotedOfferPrice !== undefined ? { quotedOfferPrice } : {}),
          ...(quotedDealFee !== undefined ? { quotedDealFee } : {}),
          ...(quotedSellerCommission !== undefined
            ? { quotedSellerCommission }
            : {}),
          ...(quotedMediatorCommission !== undefined
            ? { quotedMediatorCommission }
            : {}),
          ...(body.adminNote !== undefined
            ? { adminNote: body.adminNote?.trim() || null }
            : {}),
        },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              category: true,
              pricingMode: true,
              status: true,
              available: true,
              sourcePlatform: true,
              sourceUrl: true,
              amazonAsin: true,
              dealType: true,
              dealCategory: true,
              dealModel: true,
              updatedAt: true,
              brand: {
                select: { id: true, name: true },
              },
            },
          },
          requester: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              role: true,
            },
          },
        },
      });

      if (nextStatus === 'QUOTED') {
        const displayOffer = updated.quotedOfferPrice ?? 0;
        await prisma.notification
          .create({
            data: {
              userId: updated.requesterId,
              title: 'Your private price is ready',
              message: `Your private price quote for ${existing.product.name} is ready: ₹${displayOffer.toLocaleString('en-IN')}.`,
              type: 'QUOTE_READY',
            },
          })
          .catch((err) => {
            console.warn('Requester quote notification warning:', err);
          });
      }

      res.json(serializePriceRequestForCaller(updated, 'admin'));
    } catch (err) {
      console.error('Quote price request error:', err);
      res.status(500).json({ error: 'Failed to save quote.' });
    }
  },
);

adminRouter.patch(
  '/requests/:id/reject',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      if (!id) {
        res.status(400).json({ error: 'Request ID is required.' });
        return;
      }

      const existing = await prisma.priceRequest.findUnique({
        where: { id },
        include: { product: { select: { name: true } } },
      });
      if (!existing) {
        res.status(404).json({ error: 'Price request not found.' });
        return;
      }

      const { adminNote } = (req.body ?? {}) as { adminNote?: string };
      const updated = await prisma.priceRequest.update({
        where: { id },
        data: {
          status: 'REJECTED',
          ...(adminNote !== undefined
            ? { adminNote: adminNote?.trim() || null }
            : {}),
        },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              category: true,
              pricingMode: true,
              status: true,
              available: true,
              sourcePlatform: true,
              sourceUrl: true,
              amazonAsin: true,
              dealType: true,
              dealCategory: true,
              dealModel: true,
              updatedAt: true,
              brand: {
                select: { id: true, name: true },
              },
            },
          },
          requester: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              role: true,
            },
          },
        },
      });

      await prisma.notification
        .create({
          data: {
            userId: updated.requesterId,
            title: 'Price request declined',
            message: `Your price request for ${existing.product.name} was declined by Admin.${adminNote?.trim() ? ` Note: ${adminNote.trim()}` : ''}`,
            type: 'WARNING',
          },
        })
        .catch((err) => {
          console.warn('Requester reject notification warning:', err);
        });

      res.json(serializePriceRequestForCaller(updated, 'admin'));
    } catch (err) {
      console.error('Reject price request error:', err);
      res.status(500).json({ error: 'Failed to reject price request.' });
    }
  },
);

adminRouter.post(
  '/share-special-catalog',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const body = (req.body ?? {}) as {
        productIds?: string[];
        title?: string;
      };
      const cleanTitle =
        typeof body.title === 'string' && body.title.trim().length > 0
          ? body.title.trim().slice(0, 80)
          : 'Special Catalog';

      let productIds: string[] = [];
      if (Array.isArray(body.productIds) && body.productIds.length > 0) {
        const cleanIds = Array.from(
          new Set(
            body.productIds
              .map((x) => String(x ?? '').trim())
              .filter(Boolean),
          ),
        ).slice(0, 200);
        const matching = await prisma.product.findMany({
          where: {
            id: { in: cleanIds },
            pricingMode: 'REQUEST',
            isVisible: true,
          },
          select: { id: true },
          take: 200,
        });
        productIds = matching.map((p) => p.id);
      } else {
        const requestProducts = await prisma.product.findMany({
          where: {
            pricingMode: 'REQUEST',
            isVisible: true,
            status: { notIn: ['paused', 'PAUSED'] },
          },
          select: { id: true },
          orderBy: { createdAt: 'desc' },
          take: 200,
        });
        productIds = requestProducts.map((p) => p.id);
      }

      if (productIds.length === 0) {
        res.status(400).json({
          error: 'No active Price-on-Request products are available to share.',
        });
        return;
      }

      const created = await prisma.sharedSpecialCatalog.create({
        data: {
          title: cleanTitle,
          productIds,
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
        count: productIds.length,
        createdAt: created.createdAt.toISOString(),
      });
    } catch (err) {
      console.error('Share special catalog error:', err);
      res.status(500).json({ error: 'Failed to create shareable special catalog.' });
    }
  },
);
