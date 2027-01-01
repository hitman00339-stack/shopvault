import express, { type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthPayload,
} from '../middleware/auth';
import { getPublicAppUrl } from '../utils/appUrl';
import { sendBrandLedgerWhatsapp } from '../services/referral/whatsappOrders';
import { invalidateSellerWhatsappCache } from '../utils/sellerPhone';
import { parsePaginationParams } from '../utils/pagination';
import {
  getRequestBaseUrl,
  resolveAbsoluteAssetUrl,
  resolveProductImageUrl,
} from '../utils/productImage';

const router = express.Router();

function isAdminCaller(req: Request): boolean {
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

function serializeBrand(b: {
  id: string;
  name: string;
  sellerWhatsappNumber: string | null;
  amountReceived: number;
  amountReceivedFromSeller: number;
  _count?: { products: number };
}) {
  const received = Math.max(
    b.amountReceivedFromSeller ?? 0,
    b.amountReceived ?? 0,
  );
  return {
    id: b.id,
    name: b.name,
    sellerWhatsappNumber: b.sellerWhatsappNumber ?? undefined,
    amountReceived: received,
    amountReceivedFromSeller: received,
    ...(typeof b._count?.products === 'number'
      ? { productCount: b._count.products }
      : {}),
  };
}

interface NormalizedLedgerOrder {
  id: string;
  type: 'NORMAL' | 'DIRECT';
  orderNumber: string;
  orderId: string;
  orderDate: string;
  createdAt: string;
  productId: string;
  productName: string;
  productImageUrl: string;
  productCode: string | null;
  amazonAsin: string | null;
  quantity: number;
  amount: number;
  orderAmount: number;
  isCompleted: boolean;
  sellerReceivable: number;
  adminProfit: number;
  dealFee: number;
  statusLabel: string;
  statusGroup: 'COMPLETED' | 'PENDING' | 'REJECTED';
  adminVerificationStatus: string;
  reviewApprovalStatus: string;
  submittedDealType: string | null;
  reviewLink: string | null;
  reviewScreenshotUrl: string | null;
  orderScreenshotUrl: string | null;
  reviewerName: string;
  mediatorName: string;
  userPayoutStatus: string;
  mediatorPayoutStatus: string;
  sellerPaymentStatus: string;
  amountReceived: boolean;
  deadline: string | null;
  deliveryAddress: string | null;
  directStatus: string | null;
  dealType: string;
  userEmail: string | null;
  forUserName: string | null;
  forUserPhone: string | null;
  whatsappNumber: string;
  createdByRole: string;
  reviewSubmittedAt: string | null;
  payoutStatus: string;
  refundStatus: string;
  verificationStatus: string;
  submittedAt: string;
  mediatorCommission: number;
}

function deriveNormalOrderStatus(o: {
  status: string;
  adminVerificationStatus: string;
  reviewApprovalStatus: string;
  reviewSubmittedAt: Date | null;
  finalReviewScreenshotUrl: string | null;
  payoutStatus: string;
  deadline: Date;
}): { label: string; group: 'COMPLETED' | 'PENDING' | 'REJECTED' } {
  const adminSt = (o.adminVerificationStatus ?? '').toUpperCase();
  const revSt = (o.reviewApprovalStatus ?? '').toUpperCase();
  const baseSt = (o.status ?? '').toLowerCase();
  const hasReviewScreenshot = Boolean(o.finalReviewScreenshotUrl?.trim());

  // Strictly COMPLETED only when admin verified + review screenshot present + review approved.
  if (
    adminSt === 'VERIFIED' &&
    hasReviewScreenshot &&
    revSt === 'APPROVED'
  ) {
    return { label: 'Completed / Approved', group: 'COMPLETED' };
  }
  if (adminSt === 'REJECTED' || baseSt === 'rejected') {
    return { label: 'Rejected', group: 'REJECTED' };
  }
  // Rejected review stays PENDING so it is never counted as Completed.
  if (revSt === 'REJECTED') {
    return { label: 'Review Rejected', group: 'PENDING' };
  }
  if (o.reviewSubmittedAt || hasReviewScreenshot) {
    return { label: 'Review Submitted Awaiting Approval', group: 'PENDING' };
  }
  if (adminSt === 'VERIFIED') {
    const passed = Boolean(o.deadline && o.deadline.getTime() <= Date.now());
    return {
      label: passed ? 'Pending Review/Rating' : 'Verified - 10 Day Wait',
      group: 'PENDING',
    };
  }
  return { label: 'Pending Admin Verification', group: 'PENDING' };
}

function deriveDirectOrderStatus(status: string): {
  label: string;
  group: 'COMPLETED' | 'PENDING' | 'REJECTED';
} {
  const st = (status ?? '').toUpperCase();
  if (st === 'CANCELLED') return { label: 'Cancelled', group: 'REJECTED' };
  if (st === 'DELIVERED' || st === 'COMPLETED') {
    return { label: 'Delivered / Completed', group: 'COMPLETED' };
  }
  if (st === 'CONFIRMED') return { label: 'Confirmed (Direct)', group: 'PENDING' };
  return { label: 'Direct Order (Placed)', group: 'PENDING' };
}

function computeNormalFinances(
  order: { orderAmount: number; dealFee: number; mediatorCommission: number },
  product: {
    dealModel: string;
    adminEarningType: string;
    offerPrice: number;
    sellerCommission: number;
    sellerDealAmount: number;
    dealFee: number;
  },
) {
  const isCommission =
    (product.dealModel || product.adminEarningType) === 'COMMISSION';
  const dealFee = isCommission
    ? Math.max(0, order.dealFee || product.dealFee || 0)
    : 0;
  const sellerPaysAdmin = isCommission
    ? order.orderAmount + (product.sellerCommission || 0)
    : product.sellerDealAmount || 0;
  const userPayout = isCommission
    ? order.orderAmount
    : Math.max(0, product.offerPrice || 0);
  const adminProfit =
    sellerPaysAdmin + dealFee - (userPayout + (order.mediatorCommission || 0));
  return { sellerPaysAdmin, dealFee, userPayout, adminProfit };
}

function parseDateBoundary(raw: unknown, endOfDay: boolean): number | null {
  const clean = String(raw ?? '').trim();
  if (!clean) return null;
  const suffix = /^\d{4}-\d{2}-\d{2}$/.test(clean)
    ? endOfDay
      ? 'T23:59:59.999'
      : 'T00:00:00.000'
    : '';
  const d = new Date(`${clean}${suffix}`);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

function resolveAbsProductImg(
  product: { id: string; imageUrl: string; updatedAt: Date },
  req: Request,
): string {
  const resolved = resolveProductImageUrl(
    product.id,
    product.imageUrl,
    product.updatedAt,
  );
  if (!resolved) return '';
  if (/^https?:\/\//i.test(resolved)) return resolved;
  const base = getRequestBaseUrl(req);
  if (resolved.startsWith('/') && base) return `${base}${resolved}`;
  return resolveAbsoluteAssetUrl(resolved, req) || resolved;
}

async function buildBrandLedgerData(params: {
  brandId: string;
  status?: string;
  fromDate?: string;
  toDate?: string;
  q?: string;
  page?: number;
  limit?: number;
  req: Request;
}) {
  const brand = await prisma.brand.findUnique({ where: { id: params.brandId } });
  if (!brand) return null;

  const products = await prisma.product.findMany({
    where: { brandId: brand.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      imageUrl: true,
      offerPrice: true,
      actualPrice: true,
      dealType: true,
      dealCategory: true,
      category: true,
      catalogType: true,
      productCode: true,
      amazonAsin: true,
      dealModel: true,
      adminEarningType: true,
      sellerCommission: true,
      sellerDealAmount: true,
      dealFee: true,
      updatedAt: true,
    },
  });

  const brandProductIds = products.map((p) => p.id);

  const [normalOrders, directOrders] =
    brandProductIds.length > 0
      ? await Promise.all([
          prisma.order.findMany({
            where: { productId: { in: brandProductIds } },
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              orderId: true,
              orderDate: true,
              orderAmount: true,
              dealType: true,
              dealFee: true,
              mediatorName: true,
              mediatorCommission: true,
              reviewerProfileName: true,
              forUserName: true,
              forUserPhone: true,
              userEmail: true,
              whatsappNumber: true,
              createdByRole: true,
              screenshotUrl: true,
              status: true,
              verificationStatus: true,
              adminVerificationStatus: true,
              reviewApprovalStatus: true,
              reviewSubmittedAt: true,
              submittedDealType: true,
              reviewLink: true,
              finalReviewScreenshotUrl: true,
              payoutStatus: true,
              userPayoutStatus: true,
              mediatorPayoutStatus: true,
              sellerPaymentStatus: true,
              refundStatus: true,
              amountReceived: true,
              deadline: true,
              submittedAt: true,
              createdAt: true,
              product: {
                select: {
                  id: true,
                  name: true,
                  imageUrl: true,
                  productCode: true,
                  amazonAsin: true,
                  dealModel: true,
                  adminEarningType: true,
                  offerPrice: true,
                  actualPrice: true,
                  sellerCommission: true,
                  sellerDealAmount: true,
                  dealFee: true,
                  updatedAt: true,
                },
              },
            },
          }),
          prisma.directOrder.findMany({
            where: { productId: { in: brandProductIds } },
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              orderNumber: true,
              customerName: true,
              phone: true,
              deliveryAddress: true,
              orderedByRole: true,
              quantity: true,
              unitPrice: true,
              totalAmount: true,
              status: true,
              createdAt: true,
              product: {
                select: {
                  id: true,
                  name: true,
                  imageUrl: true,
                  productCode: true,
                  amazonAsin: true,
                  offerPrice: true,
                  actualPrice: true,
                  updatedAt: true,
                },
              },
            },
          }),
        ])
      : [[], []];

  const resolveOrderAmount = (
    rawAmount: number | null | undefined,
    offerPrice: number | null | undefined,
    actualPrice: number | null | undefined,
  ): number => {
    const amt = Number(rawAmount ?? 0);
    if (Number.isFinite(amt) && amt > 0) return amt;
    const offer = Number(offerPrice ?? 0);
    if (Number.isFinite(offer) && offer > 0) return offer;
    const actual = Number(actualPrice ?? 0);
    if (Number.isFinite(actual) && actual > 0) return actual;
    return 0;
  };

  const productStats = new Map<string, { total: number; completed: number }>();
  for (const p of products) {
    productStats.set(p.id, { total: 0, completed: 0 });
  }

  const allOrders: NormalizedLedgerOrder[] = [];
  let totalOrderAmount = 0;
  let completedOrderAmount = 0;
  let pendingOrderAmount = 0;
  let completedOrders = 0;
  let pendingOrders = 0;
  let totalEarned = 0;
  let adminProfitTotal = 0;
  const monthBuckets = new Map<
    string,
    { month: string; label: string; volume: number; completedCount: number; totalCount: number }
  >();

  const bumpMonth = (date: Date, volume: number, isCompleted: boolean) => {
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const existing = monthBuckets.get(key) ?? {
      month: key,
      label: date.toLocaleString('en-IN', { month: 'short', year: 'numeric' }),
      volume: 0,
      completedCount: 0,
      totalCount: 0,
    };
    existing.volume += volume;
    existing.totalCount += 1;
    if (isCompleted) existing.completedCount += 1;
    monthBuckets.set(key, existing);
  };

  for (const o of normalOrders) {
    const st = deriveNormalOrderStatus(o);
    const fullAmount = resolveOrderAmount(
      o.orderAmount,
      o.product.offerPrice,
      o.product.actualPrice,
    );
    const fin = computeNormalFinances({ ...o, orderAmount: fullAmount }, o.product);
    const stat = productStats.get(o.product.id) ?? { total: 0, completed: 0 };
    stat.total += 1;
    if (st.group === 'COMPLETED') stat.completed += 1;
    productStats.set(o.product.id, stat);

    if (st.group !== 'REJECTED') {
      totalOrderAmount += fullAmount;
      totalEarned += fin.sellerPaysAdmin;
      adminProfitTotal += fin.adminProfit;
    }
    if (st.group === 'COMPLETED') {
      completedOrders += 1;
      completedOrderAmount += fullAmount;
    } else if (st.group === 'PENDING') {
      pendingOrders += 1;
      pendingOrderAmount += fullAmount;
    }

    bumpMonth(o.createdAt, st.group !== 'REJECTED' ? fullAmount : 0, st.group === 'COMPLETED');

    const orderNum = o.orderId || o.id.slice(-6);
    allOrders.push({
      id: o.id,
      type: 'NORMAL',
      orderNumber: orderNum,
      orderId: o.orderId || orderNum,
      orderDate: o.orderDate || o.createdAt.toISOString().slice(0, 10),
      createdAt: o.createdAt.toISOString(),
      submittedAt: o.submittedAt.toISOString(),
      productId: o.product.id,
      productName: o.product.name,
      productImageUrl: resolveAbsProductImg(o.product, params.req),
      productCode: o.product.productCode ?? null,
      amazonAsin: o.product.amazonAsin ?? null,
      quantity: 1,
      amount: fullAmount,
      orderAmount: fullAmount,
      isCompleted: st.group === 'COMPLETED',
      sellerReceivable: fin.sellerPaysAdmin,
      adminProfit: fin.adminProfit,
      dealFee: fin.dealFee,
      statusLabel: st.label,
      statusGroup: st.group,
      adminVerificationStatus: o.adminVerificationStatus,
      reviewApprovalStatus: o.reviewApprovalStatus,
      submittedDealType: o.submittedDealType ?? null,
      reviewLink: o.reviewLink ?? null,
      reviewScreenshotUrl: o.finalReviewScreenshotUrl
        ? resolveAbsoluteAssetUrl(o.finalReviewScreenshotUrl, params.req)
        : null,
      orderScreenshotUrl: o.screenshotUrl
        ? resolveAbsoluteAssetUrl(o.screenshotUrl, params.req)
        : null,
      reviewerName: o.forUserName || o.reviewerProfileName || 'Member',
      mediatorName: o.mediatorName || '—',
      userPayoutStatus: o.userPayoutStatus,
      mediatorPayoutStatus: o.mediatorPayoutStatus,
      sellerPaymentStatus: o.sellerPaymentStatus,
      amountReceived: o.amountReceived,
      deadline: o.deadline ? o.deadline.toISOString() : null,
      deliveryAddress: null,
      directStatus: null,
      dealType: o.dealType,
      userEmail: o.userEmail ?? null,
      forUserName: o.forUserName ?? null,
      forUserPhone: o.forUserPhone ?? null,
      whatsappNumber: o.whatsappNumber,
      createdByRole: o.createdByRole,
      reviewSubmittedAt: o.reviewSubmittedAt ? o.reviewSubmittedAt.toISOString() : null,
      payoutStatus: o.payoutStatus,
      refundStatus: o.refundStatus,
      verificationStatus: o.verificationStatus,
      mediatorCommission: o.mediatorCommission,
    });
  }

  for (const d of directOrders) {
    const st = deriveDirectOrderStatus(d.status);
    const fullAmount = resolveOrderAmount(
      d.totalAmount,
      d.product.offerPrice,
      d.product.actualPrice,
    );
    const stat = productStats.get(d.product.id) ?? { total: 0, completed: 0 };
    stat.total += 1;
    if (st.group === 'COMPLETED') stat.completed += 1;
    productStats.set(d.product.id, stat);

    if (st.group !== 'REJECTED') {
      totalOrderAmount += fullAmount;
      totalEarned += fullAmount;
    }
    if (st.group === 'COMPLETED') {
      completedOrders += 1;
      completedOrderAmount += fullAmount;
    } else if (st.group === 'PENDING') {
      pendingOrders += 1;
      pendingOrderAmount += fullAmount;
    }

    bumpMonth(d.createdAt, st.group !== 'REJECTED' ? fullAmount : 0, st.group === 'COMPLETED');

    allOrders.push({
      id: d.id,
      type: 'DIRECT',
      orderNumber: d.orderNumber,
      orderId: d.orderNumber,
      orderDate: d.createdAt.toISOString().slice(0, 10),
      createdAt: d.createdAt.toISOString(),
      submittedAt: d.createdAt.toISOString(),
      productId: d.product.id,
      productName: d.product.name,
      productImageUrl: resolveAbsProductImg(d.product, params.req),
      productCode: d.product.productCode ?? null,
      amazonAsin: d.product.amazonAsin ?? null,
      quantity: d.quantity,
      amount: fullAmount,
      orderAmount: fullAmount,
      isCompleted: st.group === 'COMPLETED',
      sellerReceivable: fullAmount,
      adminProfit: 0,
      dealFee: 0,
      statusLabel: st.label,
      statusGroup: st.group,
      adminVerificationStatus: st.group === 'COMPLETED' ? 'VERIFIED' : 'PENDING',
      reviewApprovalStatus: 'NONE',
      submittedDealType: null,
      reviewLink: null,
      reviewScreenshotUrl: null,
      orderScreenshotUrl: null,
      reviewerName: d.customerName || 'Guest',
      mediatorName: 'Direct',
      userPayoutStatus: 'UNPAID',
      mediatorPayoutStatus: 'UNPAID',
      sellerPaymentStatus: st.group === 'COMPLETED' ? 'PAID' : 'UNPAID',
      amountReceived: false,
      deadline: null,
      deliveryAddress: d.deliveryAddress,
      directStatus: d.status,
      dealType: 'direct',
      userEmail: null,
      forUserName: d.customerName,
      forUserPhone: d.phone,
      whatsappNumber: d.phone,
      createdByRole: d.orderedByRole,
      reviewSubmittedAt: null,
      payoutStatus: 'PENDING',
      refundStatus: 'NONE',
      verificationStatus: 'pending',
      mediatorCommission: 0,
    });
  }

  allOrders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  // Apply filters
  const statusFilter = String(params.status ?? 'ALL').trim().toUpperCase();
  const fromMs = parseDateBoundary(params.fromDate, false);
  const toMs = parseDateBoundary(params.toDate, true);
  const queryLower = String(params.q ?? '').trim().toLowerCase();

  const filteredOrders = allOrders.filter((o) => {
    if (statusFilter === 'COMPLETED' && o.statusGroup !== 'COMPLETED') return false;
    if (statusFilter === 'PENDING' && o.statusGroup !== 'PENDING') return false;
    if (
      statusFilter === 'PAID' &&
      !o.amountReceived &&
      o.sellerPaymentStatus.toUpperCase() !== 'PAID'
    ) {
      return false;
    }
    if (
      statusFilter === 'UNPAID' &&
      (o.amountReceived || o.sellerPaymentStatus.toUpperCase() === 'PAID')
    ) {
      return false;
    }

    const orderMs = new Date(o.createdAt).getTime();
    if (fromMs !== null && orderMs < fromMs) return false;
    if (toMs !== null && orderMs > toMs) return false;

    if (queryLower) {
      const hay = `${o.orderNumber} ${o.productName} ${o.reviewerName} ${o.mediatorName} ${o.productCode ?? ''}`.toLowerCase();
      if (!hay.includes(queryLower)) return false;
    }
    return true;
  });

  const amountReceivedFromSeller = Math.max(
    brand.amountReceivedFromSeller ?? 0,
    brand.amountReceived ?? 0,
  );
  // Seller owes full Order Amount minus amount received from seller.
  const pendingToBePaidToUs = Math.max(
    0,
    totalOrderAmount - amountReceivedFromSeller,
  );

  const pageSize = Math.min(Math.max(1, params.limit ?? 20), 100);
  const pageNum = Math.max(1, params.page ?? 1);
  const skip = (pageNum - 1) * pageSize;
  const pagedOrders = filteredOrders.slice(skip, skip + pageSize);

  const totalsByMonth = Array.from(monthBuckets.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-6);

  return {
    brand: serializeBrand(brand),
    summary: {
      totalProducts: products.length,
      totalOrders: allOrders.length,
      completedOrders,
      pendingOrders,
      totalOrderAmount,
      completedOrderAmount,
      pendingOrderAmount,
      totalOrderVolume: totalOrderAmount,
      completedVolume: completedOrderAmount,
      totalEarned,
      amountReceivedFromSeller,
      pendingToBePaidToUs,
      pendingAmount: pendingToBePaidToUs,
      adminProfitTotal,
    },
    products: products.map((p) => {
      const stat = productStats.get(p.id) ?? { total: 0, completed: 0 };
      return {
        id: p.id,
        name: p.name,
        imageUrl: resolveAbsProductImg(p, params.req),
        offerPrice: p.offerPrice,
        actualPrice: p.actualPrice,
        dealType: p.dealType,
        dealCategory: p.dealCategory,
        category: p.category,
        catalogType: p.catalogType,
        productCode: p.productCode ?? null,
        totalOrders: stat.total,
        completedOrders: stat.completed,
      };
    }),
    filteredOrders,
    orders: pagedOrders,
    pagination: {
      page: pageNum,
      limit: pageSize,
      total: filteredOrders.length,
      totalPages: Math.max(1, Math.ceil(filteredOrders.length / pageSize)),
    },
    totalsByMonth,
  };
}

router.get('/', async (req, res: Response): Promise<void> => {
  try {
    const admin = isAdminCaller(req);
    const brands = await prisma.brand.findMany({
      include: {
        _count: {
          select: { products: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(
      brands.map((b) =>
        admin
          ? serializeBrand(b)
          : {
              id: b.id,
              name: b.name,
              productCount: b._count?.products ?? 0,
            },
      ),
    );
  } catch (err) {
    console.error('Get brands error:', err);
    res.status(500).json({ error: 'Failed to load brands.' });
  }
});

router.get(
  '/:id/ledger',
  authenticate,
  requireRole('admin'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { take, skip } = parsePaginationParams(
        req.query as Record<string, unknown>,
        20,
        100,
      );
      const page = Math.floor(skip / take) + 1;
      const data = await buildBrandLedgerData({
        brandId: id,
        status: typeof req.query.status === 'string' ? req.query.status : 'ALL',
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        page,
        limit: take,
        req,
      });

      if (!data) {
        res.status(404).json({ error: 'Brand not found.' });
        return;
      }

      const { filteredOrders: _unused, ...responseBody } = data;
      res.json(responseBody);
    } catch (err) {
      console.error('Get brand ledger error:', err);
      res.status(500).json({ error: 'Failed to load brand ledger.' });
    }
  },
);

router.post(
  '/',
  authenticate,
  requireRole('admin'),
  async (req, res: Response): Promise<void> => {
    try {
      const { name, sellerWhatsappNumber } = req.body as {
        name?: string;
        sellerWhatsappNumber?: string;
      };
      const trimmed = (name ?? '').trim();
      if (trimmed.length < 2) {
        res.status(400).json({ error: 'Brand name must be at least 2 characters.' });
        return;
      }

      const rawWhatsapp = (sellerWhatsappNumber ?? '').replace(/\D/g, '');
      if (rawWhatsapp && rawWhatsapp.length < 10) {
        res.status(400).json({
          error: 'Seller WhatsApp number must have at least 10 digits.',
        });
        return;
      }

      const existing = await prisma.brand.findFirst({
        where: { name: { equals: trimmed, mode: 'insensitive' } },
      });
      if (existing) {
        res.status(409).json({ error: 'This brand already exists.' });
        return;
      }

      const created = await prisma.brand.create({
        data: {
          name: trimmed,
          sellerWhatsappNumber: rawWhatsapp || null,
        },
      });
      invalidateSellerWhatsappCache();

      res.status(201).json(serializeBrand(created));
    } catch (err) {
      console.error('Create brand error:', err);
      res.status(500).json({ error: 'Failed to create brand.' });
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
      const { name, sellerWhatsappNumber } = req.body as {
        name?: string;
        sellerWhatsappNumber?: string;
      };
      const trimmed = (name ?? '').trim();
      if (trimmed && trimmed.length < 2) {
        res.status(400).json({ error: 'Brand name must be at least 2 characters.' });
        return;
      }

      const rawWhatsapp =
        sellerWhatsappNumber !== undefined
          ? sellerWhatsappNumber.replace(/\D/g, '')
          : undefined;
      if (rawWhatsapp && rawWhatsapp.length < 10) {
        res.status(400).json({
          error: 'Seller WhatsApp number must have at least 10 digits.',
        });
        return;
      }

      const updated = await prisma.brand.update({
        where: { id },
        data: {
          ...(trimmed ? { name: trimmed } : {}),
          ...(rawWhatsapp !== undefined
            ? { sellerWhatsappNumber: rawWhatsapp || null }
            : {}),
        },
      });
      invalidateSellerWhatsappCache();

      res.json(serializeBrand(updated));
    } catch (err) {
      console.error('Update brand error:', err);
      res.status(500).json({ error: 'Failed to update brand.' });
    }
  },
);

router.post(
  '/:id/received-amount',
  authenticate,
  requireRole('admin'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const body = req.body as {
        amount?: number;
        mode?: string;
        note?: string;
      };
      const num = Number(body.amount);
      if (!Number.isFinite(num) || num <= 0) {
        res.status(400).json({ error: 'Enter a valid amount greater than ₹0.' });
        return;
      }
      const mode = String(body.mode ?? 'ADD').trim().toUpperCase() === 'SET'
        ? 'SET'
        : 'ADD';

      const existing = await prisma.brand.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Brand not found.' });
        return;
      }

      const currentReceived = Math.max(
        existing.amountReceivedFromSeller ?? 0,
        existing.amountReceived ?? 0,
      );
      const nextReceived = mode === 'SET' ? num : currentReceived + num;

      const updated = await prisma.brand.update({
        where: { id },
        data: {
          amountReceived: nextReceived,
          amountReceivedFromSeller: nextReceived,
        },
      });

      const ledger = await buildBrandLedgerData({ brandId: id, limit: 1, req });
      const totalOrderAmount = ledger?.summary.totalOrderAmount ?? 0;
      const totalEarned = ledger?.summary.totalEarned ?? 0;
      const pendingToBePaidToUs = Math.max(0, totalOrderAmount - nextReceived);
      const safeNote = String(body.note ?? '').trim().slice(0, 160);
      console.log(
        `[brand-ledger] brand=${id} mode=${mode} amount=${num} received=${nextReceived}`,
      );

      const serialized = serializeBrand(updated);
      res.json({
        ...serialized,
        brand: serialized,
        totalOrderAmount,
        totalEarned,
        pendingToBePaidToUs,
        pendingAmount: pendingToBePaidToUs,
        mode,
        ...(safeNote ? { note: safeNote } : {}),
      });
    } catch (err) {
      console.error('Record brand received amount error:', err);
      res.status(500).json({ error: 'Failed to record received amount.' });
    }
  },
);

router.post(
  '/:id/funds',
  authenticate,
  requireRole('admin'),
  async (req, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { amount } = req.body as { amount?: number };
      const num = Number(amount);
      if (!Number.isFinite(num) || num <= 0) {
        res.status(400).json({ error: 'Enter a valid amount greater than ₹0.' });
        return;
      }

      const existing = await prisma.brand.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Brand not found.' });
        return;
      }

      const currentReceived = Math.max(
        existing.amountReceivedFromSeller ?? 0,
        existing.amountReceived ?? 0,
      );
      const nextReceived = currentReceived + num;

      const updated = await prisma.brand.update({
        where: { id },
        data: {
          amountReceived: nextReceived,
          amountReceivedFromSeller: nextReceived,
        },
      });

      res.json(serializeBrand(updated));
    } catch (err) {
      console.error('Add brand funds error:', err);
      res.status(500).json({ error: 'Failed to record received funds.' });
    }
  },
);

function buildImmutableBrandSnapshot(
  ledger: NonNullable<Awaited<ReturnType<typeof buildBrandLedgerData>>>,
  opts: {
    orders: NormalizedLedgerOrder[];
    filterLabel: string;
    completedOnly: boolean;
  },
) {
  const snapOrders = opts.completedOnly
    ? opts.orders.filter((o) => o.isCompleted)
    : opts.orders;
  const snapTotalAmount = snapOrders.reduce(
    (sum, o) => (o.statusGroup !== 'REJECTED' ? sum + o.orderAmount : sum),
    0,
  );
  const snapCompletedOrders = snapOrders.filter((o) => o.isCompleted).length;
  const snapPendingOrders = opts.completedOnly
    ? 0
    : snapOrders.filter((o) => o.statusGroup === 'PENDING').length;
  const snapCompletedAmount = snapOrders.reduce(
    (sum, o) => (o.isCompleted ? sum + o.orderAmount : sum),
    0,
  );
  const snapPendingOrderAmount = opts.completedOnly
    ? 0
    : snapOrders.reduce(
        (sum, o) => (o.statusGroup === 'PENDING' ? sum + o.orderAmount : sum),
        0,
      );
  const received = ledger.summary.amountReceivedFromSeller;
  const snapPendingToBePaid = Math.max(0, snapTotalAmount - received);

  return {
    generatedAt: new Date().toISOString(),
    completedOnly: opts.completedOnly,
    filterLabel: opts.filterLabel,
    brand: {
      id: ledger.brand.id,
      name: ledger.brand.name,
    },
    summary: {
      totalProducts: ledger.summary.totalProducts,
      totalOrders: snapOrders.length,
      completedOrders: snapCompletedOrders,
      pendingOrders: snapPendingOrders,
      totalOrderAmount: snapTotalAmount,
      completedOrderAmount: snapCompletedAmount,
      pendingOrderAmount: snapPendingOrderAmount,
      amountReceivedFromSeller: received,
      pendingToBePaidToUs: snapPendingToBePaid,
    },
    products: ledger.products.map((p) => ({
      id: p.id,
      name: p.name,
      imageUrl: p.imageUrl,
      offerPrice: p.offerPrice,
      actualPrice: p.actualPrice,
      dealType: p.dealType,
      category: p.category,
      productCode: p.productCode,
      totalOrders: p.totalOrders,
      completedOrders: p.completedOrders,
    })),
    // Strip internal/admin-only fields (no adminProfit, emails, phones, or addresses).
    orders: snapOrders.map((o) => ({
      id: o.id,
      type: o.type,
      orderNumber: o.orderNumber,
      orderDate: o.orderDate,
      createdAt: o.createdAt,
      productId: o.productId,
      productName: o.productName,
      productImageUrl: o.productImageUrl,
      productCode: o.productCode,
      quantity: o.quantity,
      orderAmount: o.orderAmount,
      statusLabel: o.statusLabel,
      statusGroup: o.statusGroup,
      isCompleted: o.isCompleted,
      reviewerName: o.reviewerName,
      mediatorName: o.mediatorName,
      submittedDealType: o.submittedDealType,
      reviewLink: o.reviewLink,
      reviewScreenshotUrl: o.reviewScreenshotUrl,
      orderScreenshotUrl: o.orderScreenshotUrl,
      sellerPaymentStatus: o.sellerPaymentStatus,
      amountReceived: o.amountReceived,
    })),
    totalsByMonth: ledger.totalsByMonth,
    metrics: {
      completedOrdersCount: snapCompletedOrders,
      completedOrderVolume: snapCompletedAmount,
      completedPendingBalance: Math.max(0, snapCompletedAmount - received),
    },
  };
}

router.post(
  '/:id/send-ledger-whatsapp',
  authenticate,
  requireRole('admin'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const body = (req.body ?? {}) as {
        note?: string;
        includeThumbnails?: boolean;
      };

      // Strictly send COMPLETED orders only, regardless of caller's active tab/filter.
      const ledger = await buildBrandLedgerData({
        brandId: id,
        status: 'COMPLETED',
        page: 1,
        limit: 100,
        req,
      });

      if (!ledger) {
        res.status(404).json({ error: 'Brand not found.' });
        return;
      }

      const sellerPhone = ledger.brand.sellerWhatsappNumber?.trim() || '';
      if (!sellerPhone) {
        res.status(400).json({
          error: 'Seller WhatsApp number not set for this brand',
        });
        return;
      }

      const completedOrders = ledger.filteredOrders.filter((o) => o.isCompleted);
      const { metrics, ...snapshot } = buildImmutableBrandSnapshot(ledger, {
        orders: completedOrders,
        filterLabel: 'COMPLETED',
        completedOnly: true,
      });

      const saved = await prisma.sharedBrandLedger.create({
        data: {
          brandId: ledger.brand.id,
          title: `${ledger.brand.name} — Completed Orders Ledger`,
          filters: { status: 'COMPLETED', completedOnly: true },
          snapshot,
        },
      });

      const relUrl = `/shared/brand-ledger/${saved.id}`;
      const shareUrl = `${getPublicAppUrl()}${relUrl}`;

      const sendRes = await sendBrandLedgerWhatsapp({
        brandName: ledger.brand.name,
        sellerPhone,
        filterLabel: 'COMPLETED',
        completedOrders: metrics.completedOrdersCount,
        totalOrderVolume: metrics.completedOrderVolume,
        amountReceivedFromSeller: ledger.summary.amountReceivedFromSeller,
        pendingAmount: metrics.completedPendingBalance,
        orders: completedOrders.map((o) => ({
          productName: o.productName,
          orderNumber: o.orderNumber,
          amount: o.orderAmount,
          statusLabel: o.statusLabel,
          productCode: o.productCode,
          productImageUrl: o.productImageUrl,
          quantity: o.quantity,
        })),
        note: body.note,
        includeThumbnails: Boolean(body.includeThumbnails),
        shareUrl,
        completedOnly: true,
      });

      if (!sendRes.ok) {
        const statusCode = sendRes.skipped ? 409 : sendRes.timelocked ? 429 : 502;
        res.status(statusCode).json({
          ok: false,
          error: sendRes.error || 'Failed to send completed ledger on WhatsApp.',
          sentTo: sendRes.sentTo,
          shareId: saved.id,
          shareUrl,
        });
        return;
      }

      res.json({
        ok: true,
        shareId: saved.id,
        shareUrl,
        url: relUrl,
        sentTo: sendRes.sentTo,
        itemCount: sendRes.itemCount,
        thumbnailsSent: sendRes.thumbnailsSent,
        completedOrdersCount: metrics.completedOrdersCount,
        completedOrderVolume: metrics.completedOrderVolume,
        completedPendingBalance: metrics.completedPendingBalance,
      });
    } catch (err) {
      console.error('Send brand ledger WhatsApp error:', err);
      res.status(500).json({ error: 'Failed to send brand ledger on WhatsApp.' });
    }
  },
);

router.post(
  '/:id/share-ledger',
  authenticate,
  requireRole('admin'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const body = (req.body ?? {}) as {
        status?: string;
        fromDate?: string;
        toDate?: string;
        q?: string;
        title?: string;
      };

      const ledger = await buildBrandLedgerData({
        brandId: id,
        status: body.status ?? 'ALL',
        fromDate: body.fromDate,
        toDate: body.toDate,
        q: body.q,
        page: 1,
        limit: 100,
        req,
      });

      if (!ledger) {
        res.status(404).json({ error: 'Brand not found.' });
        return;
      }

      const statusFilter = String(body.status ?? 'ALL').trim().toUpperCase();
      const filterParts = [statusFilter];
      if (body.fromDate || body.toDate) {
        filterParts.push(`${body.fromDate || 'start'} to ${body.toDate || 'today'}`);
      }
      if (body.q) filterParts.push(`"${String(body.q).trim().slice(0, 24)}"`);
      const filterLabel = filterParts.join(' · ');
      const { metrics: _unusedMetrics, ...snapshot } = buildImmutableBrandSnapshot(ledger, {
        orders: ledger.filteredOrders,
        filterLabel,
        completedOnly: statusFilter === 'COMPLETED',
      });

      const saved = await prisma.sharedBrandLedger.create({
        data: {
          brandId: ledger.brand.id,
          title: body.title?.trim().slice(0, 120) || `${ledger.brand.name} Ledger`,
          filters: {
            status: statusFilter,
            fromDate: body.fromDate || null,
            toDate: body.toDate || null,
            q: body.q || null,
          },
          snapshot,
        },
      });

      const relUrl = `/shared/brand-ledger/${saved.id}`;
      res.status(201).json({
        shareId: saved.id,
        url: relUrl,
        fullUrl: `${getPublicAppUrl()}${relUrl}`,
        createdAt: saved.createdAt.toISOString(),
      });
    } catch (err) {
      console.error('Share brand ledger error:', err);
      res.status(500).json({ error: 'Failed to create immutable brand ledger snapshot.' });
    }
  },
);

export default router;
