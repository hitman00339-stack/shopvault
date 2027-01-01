import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { Router, type Request, type Response } from 'express';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
  type AuthPayload,
} from '../middleware/auth';
import { getRequestBaseUrl, resolveProductImageUrl } from '../utils/productImage';
import { parsePaginationParams } from '../utils/pagination';
import {
  createAndSendOrderConfirmation,
  isSpecialDealCategory,
  notifySellerOrderVerified,
} from '../services/referral/whatsappOrders';
import { sendOnboardingOnce } from '../services/referral/whatsappOnboarding';

const router = Router();

const VALID_DIRECT_STATUSES = [
  'PLACED',
  'CONFIRMED',
  'DELIVERED',
  'CANCELLED',
] as const;
type DirectOrderStatus = (typeof VALID_DIRECT_STATUSES)[number];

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

function serializeDirectOrder(
  d: {
    id: string;
    orderNumber: string;
    productId: string;
    userId: string | null;
    orderedByRole: string;
    customerName: string;
    phone: string;
    deliveryAddress: string;
    quantity: number;
    unitPrice: number;
    totalAmount: number;
    note: string | null;
    status: string;
    priceRequestId: string | null;
    createdAt: Date;
    updatedAt: Date;
    product?: {
      id: string;
      name: string;
      imageUrl: string;
      category: string;
      actualPrice: number;
      offerPrice: number;
      updatedAt: Date;
    } | null;
    user?: {
      id: string;
      name: string;
      email: string;
      phone: string | null;
      role: string;
    } | null;
  },
  includeAdminFields = false,
) {
  const productImage = d.product
    ? resolveProductImageUrl(d.product.id, d.product.imageUrl, d.product.updatedAt)
    : '';
  return {
    id: d.id,
    orderNumber: d.orderNumber,
    productId: d.productId,
    productName: d.product?.name ?? 'Fixed Catalog Product',
    productImage,
    category: d.product?.category ?? 'Electronics',
    userId: d.userId,
    orderedByRole: d.orderedByRole,
    customerName: d.customerName,
    phone: d.phone,
    deliveryAddress: d.deliveryAddress,
    quantity: d.quantity,
    unitPrice: d.unitPrice,
    totalAmount: d.totalAmount,
    note: d.note ?? undefined,
    status: d.status as DirectOrderStatus,
    ...(d.priceRequestId ? { priceRequestId: d.priceRequestId } : {}),
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
    ...(includeAdminFields && d.user
      ? {
          user: {
            id: d.user.id,
            name: d.user.name,
            email: d.user.email,
            phone: d.user.phone ?? undefined,
            role: d.user.role,
          },
        }
      : {}),
  };
}

/**
 * POST /api/direct-orders
 * Direct checkout for Fixed Catalog website products (guest, user, or mediator).
 * Decrements Product.available atomically and notifies Admin.
 */
router.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const caller = getOptionalAuthPayload(req);
    const body = (req.body ?? {}) as {
      productId?: string;
      customerName?: string;
      phone?: string;
      deliveryAddress?: string;
      quantity?: number | string;
      note?: string;
      priceRequestId?: string;
    };

    const productId = String(body.productId ?? '').trim();
    const customerName = String(body.customerName ?? '').trim();
    const cleanPhone = String(body.phone ?? '')
      .replace(/\D/g, '')
      .slice(-10);
    const deliveryAddress = String(body.deliveryAddress ?? '').trim();
    const quantity = Math.floor(Number(body.quantity ?? 1));
    const note = String(body.note ?? '').trim() || null;
    const requestedPriceRequestId = String(body.priceRequestId ?? '').trim();

    if (!productId) {
      res.status(400).json({ error: 'Product ID is required.' });
      return;
    }
    if (customerName.length < 2) {
      res.status(400).json({ error: 'Customer full name is required.' });
      return;
    }
    if (!/^\d{10}$/.test(cleanPhone)) {
      res.status(400).json({ error: 'Enter a valid 10-digit phone / WhatsApp number.' });
      return;
    }
    if (deliveryAddress.length < 5) {
      res.status(400).json({ error: 'Delivery address is required.' });
      return;
    }
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 99) {
      res.status(400).json({ error: 'Quantity must be between 1 and 99.' });
      return;
    }

    const orderNumber = `SV-DIR-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const result = await prisma.$transaction(
      async (tx) => {
        const product = await tx.product.findUnique({
          where: { id: productId },
          select: {
            id: true,
            name: true,
            catalogType: true,
            pricingMode: true,
            offerPrice: true,
            productCode: true,
            amazonAsin: true,
            available: true,
            status: true,
            isVisible: true,
          },
        });

        if (!product || !product.isVisible) {
          return { errorStatus: 404 as const, error: 'Product not found.' };
        }
        if (product.catalogType !== 'FIXED') {
          return {
            errorStatus: 400 as const,
            error: 'Direct checkout is only supported for Fixed Catalog products.',
          };
        }
        if (product.status.toLowerCase() === 'paused') {
          return {
            errorStatus: 400 as const,
            error: 'This product is currently paused.',
          };
        }

        let resolvedUnitPrice = Math.max(0, product.offerPrice ?? 0);
        let activeQuoteId: string | null = null;

        if (product.pricingMode === 'REQUEST' || requestedPriceRequestId) {
          if (!caller) {
            return {
              errorStatus: 401 as const,
              error: 'Please sign in to place an order using your private quote.',
            };
          }
          const quote = requestedPriceRequestId
            ? await tx.priceRequest.findUnique({
                where: { id: requestedPriceRequestId },
              })
            : await tx.priceRequest.findUnique({
                where: {
                  productId_requesterId: {
                    productId,
                    requesterId: caller.userId,
                  },
                },
              });

          if (!quote || quote.requesterId !== caller.userId) {
            return {
              errorStatus: 403 as const,
              error: 'A quoted Price Request for your account is required.',
            };
          }
          if (quote.status !== 'QUOTED') {
            return {
              errorStatus: 400 as const,
              error: 'Your price quote is either pending or already used.',
            };
          }
          resolvedUnitPrice = Math.max(0, quote.quotedOfferPrice ?? 0);
          activeQuoteId = quote.id;
        }

        const decremented = await tx.product.updateMany({
          where: {
            id: productId,
            available: { gte: quantity },
          },
          data: {
            available: { decrement: quantity },
          },
        });

        if (decremented.count === 0) {
          return {
            errorStatus: 400 as const,
            error:
              product.available > 0
                ? `Only ${product.available} unit(s) currently in stock.`
                : 'This product is currently out of stock.',
          };
        }

        await tx.product.updateMany({
          where: {
            id: productId,
            available: { lte: 0 },
            status: { not: 'sold_out' },
          },
          data: {
            available: 0,
            status: 'sold_out',
          },
        });

        if (activeQuoteId) {
          await tx.priceRequest.update({
            where: { id: activeQuoteId },
            data: { status: 'ACCEPTED' },
          });
        }

        const totalAmount = Math.round(resolvedUnitPrice * quantity * 100) / 100;
        const created = await tx.directOrder.create({
          data: {
            orderNumber,
            productId,
            userId: caller?.userId ?? null,
            orderedByRole: caller?.role ?? 'guest',
            customerName,
            phone: cleanPhone,
            deliveryAddress,
            quantity,
            unitPrice: resolvedUnitPrice,
            totalAmount,
            note,
            status: 'PLACED',
            priceRequestId: activeQuoteId,
          },
          include: {
            product: {
              select: {
                id: true,
                name: true,
                productCode: true,
                amazonAsin: true,
                dealCategory: true,
                imageUrl: true,
                category: true,
                actualPrice: true,
                offerPrice: true,
                updatedAt: true,
              },
            },
          },
        });

        return { created };
      },
      { maxWait: 10000, timeout: 25000 },
    );

    if ('errorStatus' in result && result.errorStatus) {
      res.status(result.errorStatus).json({ error: result.error });
      return;
    }

    const created = result.created;

    // Broadcast non-blocking Admin notification
    void (async () => {
      try {
        const admins = await prisma.user.findMany({
          where: { role: { in: ['admin', 'ADMIN'] } },
          select: { id: true },
        });
        if (admins.length > 0) {
          await prisma.notification.createMany({
            data: admins.map((a) => ({
              userId: a.id,
              title: 'New Direct Order',
              message: `${created.customerName} ordered ${created.product.name} × ${created.quantity} (₹${created.totalAmount.toLocaleString('en-IN')}) · #${created.orderNumber}`,
              type: 'DIRECT_ORDER',
            })),
          });
        }
      } catch (err) {
        console.warn('Admin direct order notification warning:', err);
      }
    })();

    const reqBaseUrl = getRequestBaseUrl(req);
    const specialCategory = isSpecialDealCategory(created.product.dealCategory);
    // Note: Seller WhatsApp order details are NOT sent on creation — they auto-fire
    // strictly after Admin confirms/delivers the order (PATCH /api/direct-orders/:id/status).

    if (!specialCategory) {
      void createAndSendOrderConfirmation({
        orderKind: 'DIRECT_ORDER',
        orderRecordId: created.id,
        orderNumber: created.orderNumber,
        buyerPhone: created.phone,
        buyerName: created.customerName,
        orderedByRole: created.orderedByRole,
        productId: created.product.id,
        productName: created.product.name,
        productCode: created.product.productCode,
        amazonAsin: created.product.amazonAsin,
        productImageUrl: created.product.imageUrl,
        productUpdatedAt: created.product.updatedAt,
        reqBaseUrl,
        dealCategory: created.product.dealCategory,
        status: created.status,
        unitPrice: created.unitPrice,
        quantity: created.quantity,
        totalAmount: created.totalAmount,
      }).catch((err) => {
        console.warn('Direct order WhatsApp confirmation warning:', err);
      });
    }

    if (created.phone) {
      void sendOnboardingOnce(created.phone, 'DIRECT_ORDER');
    }

    res.status(201).json(serializeDirectOrder(created, false));
  } catch (err) {
    console.error('Create direct order error:', err);
    res.status(500).json({ error: 'Failed to place direct order.' });
  }
});

/**
 * GET /api/direct-orders/my (Authenticated user or mediator)
 */
router.get(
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

      const rows = await prisma.directOrder.findMany({
        where: { userId: req.user.userId },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              category: true,
              actualPrice: true,
              offerPrice: true,
              updatedAt: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      });

      res.json(rows.map((r) => serializeDirectOrder(r, false)));
    } catch (err) {
      console.error('Get my direct orders error:', err);
      res.status(500).json({ error: 'Failed to load direct orders.' });
    }
  },
);

/**
 * GET /api/direct-orders/admin (Admin only)
 */
router.get(
  '/admin',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { take, skip } = parsePaginationParams(
        req.query as Record<string, unknown>,
        50,
        200,
      );
      const rawStatus =
        typeof req.query.status === 'string'
          ? req.query.status.trim().toUpperCase()
          : '';
      const rawSearch =
        typeof req.query.search === 'string'
          ? req.query.search.trim().toLowerCase()
          : '';
      const submittedStartDate =
        typeof req.query.submittedStartDate === 'string'
          ? req.query.submittedStartDate.trim()
          : '';
      const submittedEndDate =
        typeof req.query.submittedEndDate === 'string'
          ? req.query.submittedEndDate.trim()
          : '';

      const gte = submittedStartDate ? new Date(`${submittedStartDate}T00:00:00.000Z`) : null;
      const lte = submittedEndDate ? new Date(`${submittedEndDate}T23:59:59.999Z`) : null;

      const rows = await prisma.directOrder.findMany({
        where: {
          ...(VALID_DIRECT_STATUSES.includes(rawStatus as DirectOrderStatus)
            ? { status: rawStatus }
            : {}),
          ...(gte && !Number.isNaN(gte.getTime()) ||
          lte && !Number.isNaN(lte.getTime())
            ? {
                createdAt: {
                  ...(gte && !Number.isNaN(gte.getTime()) ? { gte } : {}),
                  ...(lte && !Number.isNaN(lte.getTime()) ? { lte } : {}),
                },
              }
            : {}),
        },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              category: true,
              actualPrice: true,
              offerPrice: true,
              updatedAt: true,
            },
          },
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              role: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      });

      const filtered = rawSearch
        ? rows.filter((r) => {
            const hay = [
              r.orderNumber,
              r.customerName,
              r.phone,
              r.deliveryAddress,
              r.product?.name ?? '',
              r.user?.name ?? '',
              r.user?.email ?? '',
            ]
              .join(' ')
              .toLowerCase();
            return hay.includes(rawSearch);
          })
        : rows;

      res.json(filtered.map((r) => serializeDirectOrder(r, true)));
    } catch (err) {
      console.error('Get admin direct orders error:', err);
      res.status(500).json({ error: 'Failed to load admin direct orders.' });
    }
  },
);

/**
 * PATCH /api/direct-orders/:id/status (Admin only)
 */
router.patch(
  '/:id/status',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id ?? '').trim();
      const nextStatusRaw = String(
        (req.body as { status?: string })?.status ?? '',
      )
        .trim()
        .toUpperCase();

      if (!VALID_DIRECT_STATUSES.includes(nextStatusRaw as DirectOrderStatus)) {
        res.status(400).json({ error: 'Invalid direct order status.' });
        return;
      }

      const result = await prisma.$transaction(
        async (tx) => {
          const existing = await tx.directOrder.findUnique({
            where: { id },
            select: {
              id: true,
              orderNumber: true,
              productId: true,
              userId: true,
              quantity: true,
              status: true,
            },
          });
          if (!existing) {
            return { errorStatus: 404 as const, error: 'Direct order not found.' };
          }

          if (existing.status !== 'CANCELLED' && nextStatusRaw === 'CANCELLED') {
            await tx.product.update({
              where: { id: existing.productId },
              data: {
                available: { increment: existing.quantity },
              },
            });
            await tx.product.updateMany({
              where: {
                id: existing.productId,
                available: { gt: 0 },
                status: 'sold_out',
              },
              data: { status: 'active' },
            });
          } else if (
            existing.status === 'CANCELLED' &&
            nextStatusRaw !== 'CANCELLED'
          ) {
            const dec = await tx.product.updateMany({
              where: {
                id: existing.productId,
                available: { gte: existing.quantity },
              },
              data: {
                available: { decrement: existing.quantity },
              },
            });
            if (dec.count === 0) {
              return {
                errorStatus: 400 as const,
                error: 'Insufficient product stock to reopen cancelled order.',
              };
            }
            await tx.product.updateMany({
              where: {
                id: existing.productId,
                available: { lte: 0 },
                status: { not: 'sold_out' },
              },
              data: { available: 0, status: 'sold_out' },
            });
          }

          const updated = await tx.directOrder.update({
            where: { id },
            data: { status: nextStatusRaw },
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  imageUrl: true,
                  category: true,
                  actualPrice: true,
                  offerPrice: true,
                  updatedAt: true,
                },
              },
              user: {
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

          return { updated, previousStatus: existing.status };
        },
        { maxWait: 10000, timeout: 25000 },
      );

      if ('errorStatus' in result && result.errorStatus) {
        res.status(result.errorStatus).json({ error: result.error });
        return;
      }

      const updated = result.updated;
      if (
        (nextStatusRaw === 'CONFIRMED' || nextStatusRaw === 'DELIVERED') &&
        result.previousStatus !== nextStatusRaw
      ) {
        void notifySellerOrderVerified({
          orderKind: 'DIRECT_ORDER',
          orderRecordId: updated.id,
          reqBaseUrl: getRequestBaseUrl(req),
        }).catch((err) => {
          console.warn('Verified direct order seller WhatsApp alert warning:', err);
        });
      }
      if (updated.userId) {
        void prisma.notification
          .create({
            data: {
              userId: updated.userId,
              title: `Direct Order ${updated.status}`,
              message: `Your order #${updated.orderNumber} for ${updated.product.name} is now ${updated.status}.`,
              type: 'DIRECT_ORDER',
            },
          })
          .catch(() => {});
      }

      res.json(serializeDirectOrder(updated, true));
    } catch (err) {
      console.error('Update direct order status error:', err);
      res.status(500).json({ error: 'Failed to update direct order status.' });
    }
  },
);

export default router;
