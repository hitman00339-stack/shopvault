import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import {
  sendAdminOrderDetailsEmail,
  sendApprovalEmail,
  sendOverdueReviewReminderEmail,
} from '../utils/mailer';
import { uploadImageToSupabase } from '../utils/supabaseStorage';
import {
  getRequestBaseUrl,
  resolveAbsoluteAssetUrl,
  resolveProductImageUrl,
} from '../utils/productImage';
import {
  isWithinEveningCallWindowIST,
  notifyAdminForExchangeOrder,
} from '../jobs/reminders';
import {
  buildMediatorReminderHindiMessage,
  getShortProductName,
  triggerHindiVoiceCall,
} from '../utils/voiceCall';
import { parsePaginationParams } from '../utils/pagination';
import { getPublicVisiblePrice } from '../utils/publicPrice';
import {
  createAndSendOrderConfirmation,
  notifySellerOrderVerified,
  resolveUserPayoutWhatsappPhone,
  sendUserPayoutPaidWhatsApp,
} from '../services/referral/whatsappOrders';
import { sendOnboardingOnce } from '../services/referral/whatsappOnboarding';

const router = Router();
const activeOrderSubmissions = new Set<string>();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image uploads are allowed.'));
    }
  },
});

type OrderRecordWithUser = {
  id: string;
  productId: string;
  userId: string;
  submittedAt: Date;
  createdAt?: Date;
  deadline: Date;
  orderId: string | null;
  userEmail: string | null;
  reviewerProfileName: string;
  whatsappNumber: string;
  forUserName: string | null;
  forUserPhone: string | null;
  createdByRole: string;
  orderDate: string;
  orderAmount: number;
  dealType: string;
  mediatorName: string;
  screenshotUrl: string;
  status: string;
  verificationStatus: string;
  verifiedAt: Date | null;
  verificationNote: string | null;
  userReviewText: string;
  mediatorCommission: number;
  dealFee: number;
  adminVerificationStatus: string;
  payoutStatus: string;
  userPayoutStatus: string;
  userPayoutPaidAt?: Date | null;
  userPayoutNotifiedAt?: Date | null;
  mediatorPayoutStatus: string;
  sellerPaymentStatus: string;
  refundStatus: string;
  amountReceived: boolean;
  reviewLink: string | null;
  finalReviewScreenshotUrl: string | null;
  reviewSubmittedAt: Date | null;
  submittedDealType: string | null;
  reviewApprovalStatus: string;
  sentToSeller?: boolean;
  adminNotifiedAt?: Date | null;
  mediatorReminderSentAt?: Date | null;
  mediatorReminderChannel?: string | null;
  mediatorReminderStatus?: string | null;
  mediatorReminderCount?: number;
  priceRequestId?: string | null;
  quotedMrp?: number | null;
  quotedOfferPrice?: number | null;
  priceRequest?: {
    id: string;
    status: string;
    quotedMrp: number | null;
    quotedOfferPrice: number | null;
    quotedDealFee: number | null;
    quotedMediatorCommission: number | null;
    quotedSellerCommission: number | null;
  } | null;
  user?: {
    id?: string;
    name: string;
    email: string;
    phone?: string | null;
    role?: string;
    bankName?: string | null;
    accountNumber?: string | null;
    ifscCode?: string | null;
  };
  product?: Record<string, unknown> | null;
};

const ORDER_LIST_SELECT = {
  id: true,
  productId: true,
  userId: true,
  submittedAt: true,
  createdAt: true,
  deadline: true,
  orderId: true,
  userEmail: true,
  reviewerProfileName: true,
  whatsappNumber: true,
  forUserName: true,
  forUserPhone: true,
  createdByRole: true,
  orderDate: true,
  orderAmount: true,
  dealType: true,
  mediatorName: true,
  screenshotUrl: true,
  status: true,
  verificationStatus: true,
  verifiedAt: true,
  verificationNote: true,
  userReviewText: true,
  mediatorCommission: true,
  dealFee: true,
  adminVerificationStatus: true,
  payoutStatus: true,
  userPayoutStatus: true,
  userPayoutPaidAt: true,
  userPayoutNotifiedAt: true,
  mediatorPayoutStatus: true,
  sellerPaymentStatus: true,
  refundStatus: true,
  amountReceived: true,
  submittedDealType: true,
  reviewLink: true,
  finalReviewScreenshotUrl: true,
  reviewSubmittedAt: true,
  reviewApprovalStatus: true,
  mediatorReminderSentAt: true,
  mediatorReminderChannel: true,
  mediatorReminderStatus: true,
  mediatorReminderCount: true,
  priceRequestId: true,
  quotedMrp: true,
  quotedOfferPrice: true,
} as const;

const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function computeOverdueTiming(createdAtDate: Date, nowMs = Date.now()): {
  tenDayDeadlineAt: string;
  daysOverdue: number;
  isOverdue: boolean;
} {
  const createdMs = createdAtDate.getTime();
  const deadlineMs = createdMs + TEN_DAYS_MS;
  const overdueMs = nowMs - deadlineMs;
  const isOverdue = nowMs - createdMs >= TEN_DAYS_MS;
  const daysOverdue = isOverdue
    ? Math.max(1, Math.floor(overdueMs / ONE_DAY_MS))
    : 0;
  return {
    tenDayDeadlineAt: new Date(deadlineMs).toISOString(),
    daysOverdue,
    isOverdue,
  };
}

function buildOverdueReviewBaseClauses(
  tenDaysAgo: Date,
): Record<string, unknown>[] {
  return [
    { adminVerificationStatus: 'VERIFIED' },
    { createdAt: { lte: tenDaysAgo } },
    {
      OR: [
        { finalReviewScreenshotUrl: null },
        { finalReviewScreenshotUrl: '' },
      ],
    },
    { reviewApprovalStatus: { in: ['NONE', ''] } },
  ];
}

/**
 * Broadcasts an in-app notification to all ADMIN user accounts safely.
 */
async function notifyAdmins(
  title: string,
  message: string,
  type: string = 'INFO',
): Promise<void> {
  try {
    const admins = await prisma.user.findMany({
      where: { role: { in: ['admin', 'ADMIN'] } },
      select: { id: true },
    });
    if (admins.length === 0) return;
    await prisma.notification.createMany({
      data: admins.map((admin) => ({
        userId: admin.id,
        title,
        message,
        type,
      })),
    });
  } catch (err) {
    console.warn('Admin in-app notification warning:', err);
  }
}

function isValidHttpsUrl(rawUrl: string): boolean {
  if (!/^https:\/\/.+/i.test(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

const ORDER_PRODUCT_SUMMARY_SELECT = {
  id: true,
  name: true,
  imageUrl: true,
  updatedAt: true,
  sourcePlatform: true,
  catalogType: true,
  pricingMode: true,
  offerPrice: true,
  actualPrice: true,
  dealModel: true,
  adminEarningType: true,
  dealFee: true,
  dealCategory: true,
  brandId: true,
  brand: {
    select: {
      id: true,
      name: true,
    },
  },
} as const;

const ADMIN_ORDER_PRODUCT_SELECT = {
  ...ORDER_PRODUCT_SUMMARY_SELECT,
  sellerCommission: true,
  sellerDealAmount: true,
  adminProfit: true,
  category: true,
  status: true,
} as const;

type SerializableProductRecord = {
  id?: string;
  name?: string;
  imageUrl?: string;
  updatedAt?: Date | string;
  sourcePlatform?: string;
  catalogType?: string;
  pricingMode?: string;
  offerPrice?: number;
  actualPrice?: number;
  dealModel?: string;
  adminEarningType?: string;
  dealFee?: number;
  dealCategory?: string;
  brandId?: string;
  brand?: { id?: string; name?: string } | null;
  adminProfit?: number;
  sellerCommission?: number;
  sellerDealAmount?: number;
};

function sanitizeProductRelation(
  product: Record<string, unknown> | null | undefined,
  includeAdminFields: boolean,
  resolvedImageUrl?: string | null,
) {
  if (!product) return undefined;
  const sanitized = {
    ...product,
    ...(resolvedImageUrl !== undefined && resolvedImageUrl !== null
      ? { imageUrl: resolvedImageUrl }
      : {}),
  } as Record<string, unknown>;
  if (includeAdminFields) return sanitized;
  delete sanitized.adminProfit;
  delete sanitized.sellerCommission;
  delete sanitized.sellerDealAmount;
  return sanitized;
}

function isOrderCompletedStrict(o: {
  adminVerificationStatus?: string | null;
  reviewApprovalStatus?: string | null;
  finalReviewScreenshotUrl?: string | null;
}): boolean {
  return (
    String(o.adminVerificationStatus ?? '').toUpperCase() === 'VERIFIED' &&
    Boolean(o.finalReviewScreenshotUrl?.trim()) &&
    String(o.reviewApprovalStatus ?? '').toUpperCase() === 'APPROVED'
  );
}

function computeOrderUserPayable(
  orderAmountRaw: number | null | undefined,
  product: SerializableProductRecord | null | undefined,
): {
  orderAmount: number;
  visibleAmount: number | null;
  amountToPayUser: number;
  amountToPayUserUnavailable: boolean;
} {
  const orderAmount = Number.isFinite(Number(orderAmountRaw))
    ? Math.max(0, Number(orderAmountRaw))
    : 0;
  const visibleAmount = product ? getPublicVisiblePrice(product) : 0;
  if (visibleAmount === null) {
    return {
      orderAmount,
      visibleAmount: null,
      amountToPayUser: 0,
      amountToPayUserUnavailable: true,
    };
  }
  return {
    orderAmount,
    visibleAmount,
    amountToPayUser: Math.max(0, orderAmount - visibleAmount),
    amountToPayUserUnavailable: false,
  };
}

function serializeOrder(
  o: OrderRecordWithUser,
  includeAdminFields = false,
  req?: Pick<Request, 'headers' | 'protocol' | 'get'>,
) {
  const rawProduct = o.product as SerializableProductRecord | null | undefined;
  const resolvedProductImage =
    rawProduct?.id
      ? resolveAbsoluteAssetUrl(
          resolveProductImageUrl(
            rawProduct.id,
            rawProduct.imageUrl,
            rawProduct.updatedAt,
          ),
          req,
        )
      : null;
  const sanitizedProduct = sanitizeProductRelation(
    o.product,
    includeAdminFields,
    resolvedProductImage,
  );
  const quotedOfferResolved =
    typeof o.quotedOfferPrice === 'number'
      ? o.quotedOfferPrice
      : typeof o.priceRequest?.quotedOfferPrice === 'number'
        ? o.priceRequest.quotedOfferPrice
        : undefined;
  const quotedMrpResolved =
    typeof o.quotedMrp === 'number'
      ? o.quotedMrp
      : typeof o.priceRequest?.quotedMrp === 'number'
        ? o.priceRequest.quotedMrp
        : undefined;
  if (sanitizedProduct && quotedOfferResolved !== undefined) {
    sanitizedProduct.offerPrice = quotedOfferResolved;
  }
  if (sanitizedProduct && quotedMrpResolved !== undefined) {
    sanitizedProduct.actualPrice = quotedMrpResolved;
  }
  const rawOfferPrice =
    quotedOfferResolved !== undefined
      ? quotedOfferResolved
      : typeof rawProduct?.offerPrice === 'number'
        ? rawProduct.offerPrice
        : undefined;
  const resolvedProductName =
    typeof rawProduct?.name === 'string' && rawProduct.name.trim().length > 0
      ? rawProduct.name.trim()
      : null;
  const resolvedBrandName =
    typeof rawProduct?.brand?.name === 'string' &&
    rawProduct.brand.name.trim().length > 0
      ? rawProduct.brand.name.trim()
      : '—';

  const basePayload = {
    id: o.id,
    productId: o.productId,
    productName: resolvedProductName,
    productImage: resolvedProductImage || null,
    brandName: resolvedBrandName,
    sourcePlatform: rawProduct?.sourcePlatform ?? null,
    userId: o.userId,
    submittedAt: o.submittedAt.toISOString(),
    createdAt: (o.createdAt ?? o.submittedAt).toISOString(),
    deadline: o.deadline.toISOString(),
    orderId: o.orderId ?? '',
    platformOrderId: o.orderId ?? undefined,
    userEmail: o.userEmail ?? '',
    reviewerProfileName: o.reviewerProfileName,
    whatsappNumber: o.whatsappNumber,
    forUserName: o.forUserName ?? undefined,
    forUserPhone: o.forUserPhone ?? undefined,
    createdByRole: (o.createdByRole || 'user') as 'user' | 'mediator' | 'admin',
    orderDate: o.orderDate,
    ...(o.priceRequestId ? { priceRequestId: o.priceRequestId } : {}),
    ...(quotedMrpResolved !== undefined ? { quotedMrp: quotedMrpResolved } : {}),
    ...(quotedOfferResolved !== undefined
      ? { quotedOfferPrice: quotedOfferResolved }
      : {}),
    ...(includeAdminFields &&
    typeof o.priceRequest?.quotedSellerCommission === 'number'
      ? { quotedSellerCommission: o.priceRequest.quotedSellerCommission }
      : {}),
    ...(rawOfferPrice !== undefined ? { offerPrice: rawOfferPrice } : {}),
    dealType: o.dealType as 'review' | 'rating',
    submittedDealType:
      o.submittedDealType === 'REVIEW' || o.submittedDealType === 'RATING'
        ? (o.submittedDealType as 'REVIEW' | 'RATING')
        : undefined,
    mediatorName: o.mediatorName,
    screenshotUrl: resolveAbsoluteAssetUrl(o.screenshotUrl, req),
    status: o.status as 'pending' | 'approved' | 'rejected',
    mediatorVerification: {
      status: o.verificationStatus as 'pending' | 'verified' | 'rejected',
      verifiedAt: o.verifiedAt ? o.verifiedAt.toISOString() : undefined,
      note: o.verificationNote ?? undefined,
    },
    userReviewText: o.userReviewText,
    mediatorCommission: o.mediatorCommission,
    dealFee: o.dealFee ?? 0,
    ...(includeAdminFields
      ? {
          sentToSeller: Boolean(o.sentToSeller),
        }
      : {}),
    adminVerificationStatus: o.adminVerificationStatus as
      | 'PENDING'
      | 'VERIFIED'
      | 'REJECTED',
    payoutStatus: o.payoutStatus as
      | 'PENDING'
      | 'PAID_TO_USER'
      | 'COMMISSION_PAID',
    userPayoutStatus: (o.userPayoutStatus || 'UNPAID') as 'UNPAID' | 'PAID',
    userPayoutPaidAt: o.userPayoutPaidAt
      ? o.userPayoutPaidAt.toISOString()
      : null,
    userPayoutNotifiedAt: o.userPayoutNotifiedAt
      ? o.userPayoutNotifiedAt.toISOString()
      : null,
    mediatorPayoutStatus: (o.mediatorPayoutStatus || 'UNPAID') as 'UNPAID' | 'PAID',
    sellerPaymentStatus: (o.sellerPaymentStatus || 'UNPAID') as 'UNPAID' | 'PAID',
    ...computeOrderUserPayable(o.orderAmount, rawProduct),
    isCompleted: isOrderCompletedStrict(o),
    refundStatus: o.refundStatus as
      | 'NONE'
      | 'REQUESTED'
      | 'APPROVED'
      | 'REJECTED',
    amountReceived: o.amountReceived,
    reviewLink:
      o.submittedDealType === 'RATING'
        ? undefined
        : o.reviewLink?.trim() || undefined,
    finalReviewScreenshotUrl: o.finalReviewScreenshotUrl
      ? resolveAbsoluteAssetUrl(o.finalReviewScreenshotUrl, req)
      : undefined,
    reviewSubmittedAt: o.reviewSubmittedAt
      ? o.reviewSubmittedAt.toISOString()
      : undefined,
    reviewApprovalStatus: o.reviewApprovalStatus as
      | 'NONE'
      | 'PENDING'
      | 'APPROVED'
      | 'REJECTED',
    mediatorReminderSentAt: o.mediatorReminderSentAt
      ? o.mediatorReminderSentAt.toISOString()
      : undefined,
    mediatorReminderChannel: o.mediatorReminderChannel ?? null,
    mediatorReminderStatus: o.mediatorReminderStatus ?? null,
    mediatorReminderCount: o.mediatorReminderCount ?? 0,
    userBank: o.user
      ? {
          name: o.user.name,
          email: o.user.email,
          bankName: o.user.bankName ?? undefined,
          accountNumber: o.user.accountNumber ?? undefined,
          ifscCode: o.user.ifscCode ?? undefined,
        }
      : undefined,
    ...(includeAdminFields && o.user
      ? {
          user: {
            id: o.user.id ?? o.userId,
            name: o.user.name,
            email: o.user.email,
            phone: o.user.phone ?? null,
            role: o.user.role ?? o.createdByRole ?? 'user',
          },
        }
      : {}),
    ...(sanitizedProduct ? { product: sanitizedProduct } : {}),
  };

  if (!includeAdminFields) {
    const cleanPayload = { ...basePayload } as Record<string, unknown>;
    delete cleanPayload.adminProfit;
    delete cleanPayload.sellerCommission;
    delete cleanPayload.sellerDealAmount;
    return cleanPayload as typeof basePayload;
  }

  return basePayload;
}

router.post(
  '/',
  authenticate,
  upload.single('screenshot'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      if (req.user.role.toLowerCase() === 'admin') {
        res.status(200).json({ ok: true, skipped: true });
        return;
      }

      const body = req.body as {
        productId?: string;
        orderId?: string;
        platformOrderId?: string;
        userEmail?: string;
        reviewerProfileName?: string;
        whatsappNumber?: string;
        forUserName?: string;
        forUserPhone?: string;
        orderDate?: string;
        orderAmount?: string | number;
        dealType?: string;
        mediatorId?: string;
        mediatorName?: string;
        mediatorCommission?: string | number;
        dealFee?: string | number;
        priceRequestId?: string;
        userReviewText?: string;
        replacingOrderId?: string;
      };

      const isMediatorOrder = req.user.role.toLowerCase() === 'mediator';
      const productId = (body.productId ?? '').trim();
      const rawOrderId = (body.platformOrderId ?? body.orderId ?? '').trim();
      const userEmail = (body.userEmail ?? '').trim();
      const forUserName = (body.forUserName ?? '').trim();
      const forUserPhone = (body.forUserPhone ?? '').trim();
      const reviewerProfileName = (body.reviewerProfileName ?? '').trim();
      const rawWhatsapp = (body.whatsappNumber ?? '').trim() || forUserPhone;
      const whatsappNumber = rawWhatsapp.replace(/\D/g, '');
      const orderDate = (body.orderDate ?? '').trim();
      const orderAmount = Number(body.orderAmount ?? 0);
      const dealType = body.dealType === 'rating' ? 'rating' : 'review';
      const mediatorName =
        (body.mediatorName ?? '').trim() ||
        (isMediatorOrder ? req.user.name : '');
      const userReviewText = (body.userReviewText ?? '').trim();

      if (!reviewerProfileName || reviewerProfileName.length < 2) {
        res.status(400).json({ error: 'Reviewer profile name is required.' });
        return;
      }

      if (!/^\d{10}$/.test(whatsappNumber)) {
        res.status(400).json({ error: 'Enter a valid 10-digit WhatsApp number.' });
        return;
      }

      if (
        !productId ||
        !orderDate ||
        !Number.isFinite(orderAmount) ||
        orderAmount <= 0 ||
        !mediatorName
      ) {
        res.status(400).json({ error: 'All required order fields must be provided.' });
        return;
      }

      if (!rawOrderId || rawOrderId.length < 6) {
        res.status(400).json({
          error: 'Order number is required (minimum 6 characters).',
        });
        return;
      }

      if (!isMediatorOrder && !userEmail) {
        res.status(400).json({ error: 'All required order fields must be provided.' });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'Order screenshot file is required.' });
        return;
      }

      const duplicateSubmissionKey = `${req.user.userId}:${rawOrderId.toUpperCase()}`;
      if (activeOrderSubmissions.has(duplicateSubmissionKey)) {
        res.status(400).json({ error: 'This order ID has already been submitted.' });
        return;
      }

      activeOrderSubmissions.add(duplicateSubmissionKey);
      try {
        const duplicateOrder = await prisma.order.findFirst({
          where: {
            userId: req.user.userId,
            orderId: { equals: rawOrderId, mode: 'insensitive' },
            ...(body.replacingOrderId
              ? { id: { not: body.replacingOrderId } }
              : {}),
          },
          select: { id: true },
        });

        if (duplicateOrder) {
          res.status(400).json({ error: 'This order ID has already been submitted.' });
          return;
        }

      const now = new Date();
      const deadline = new Date(now.getTime() + 20 * 60 * 60 * 1000);
      const effectiveOrderId =
        rawOrderId || (isMediatorOrder ? `MED-${Date.now().toString().slice(-6)}` : '');

      const bodyMediatorId = (body.mediatorId ?? '').trim();
      const bodyCommissionRaw = Number(body.mediatorCommission);
      let resolvedMediatorCommission =
        body.mediatorCommission !== undefined &&
        Number.isFinite(bodyCommissionRaw) &&
        bodyCommissionRaw >= 0
          ? bodyCommissionRaw
          : 0;

      let targetMediatorId = bodyMediatorId;
      if (!targetMediatorId && isMediatorOrder) {
        targetMediatorId = req.user.userId;
      }
      if (!targetMediatorId && mediatorName.trim()) {
        const medUser = await prisma.user.findFirst({
          where: {
            name: { equals: mediatorName.trim(), mode: 'insensitive' },
            role: { in: ['mediator', 'MEDIATOR'] },
          },
          select: { id: true },
        });
        targetMediatorId = medUser?.id ?? '';
      }
      if (targetMediatorId) {
        const medCommRow = await prisma.productMediatorCommission.findUnique({
          where: {
            productId_mediatorId: {
              productId,
              mediatorId: targetMediatorId,
            },
          },
          select: { commissionAmount: true },
        });
        if (medCommRow) {
          resolvedMediatorCommission = medCommRow.commissionAmount;
        }
      }

      const productMeta = await prisma.product.findUnique({
        where: { id: productId },
        select: {
          name: true,
          productCode: true,
          amazonAsin: true,
          pricingMode: true,
          catalogType: true,
          dealModel: true,
          dealFee: true,
          dealCategory: true,
        },
      });
      if (!productMeta) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }

      const requestedPriceRequestId = (body.priceRequestId ?? '').trim();
      let activeQuoteRequest: {
        id: string;
        status: string;
        requesterId: string;
        requesterRole: string;
        quotedMrp: number | null;
        quotedOfferPrice: number | null;
        quotedDealFee: number | null;
        quotedMediatorCommission: number | null;
        quotedSellerCommission: number | null;
      } | null = null;

      if (
        productMeta.pricingMode === 'REQUEST' ||
        productMeta.catalogType === 'FIXED' ||
        requestedPriceRequestId
      ) {
        activeQuoteRequest = requestedPriceRequestId
          ? await prisma.priceRequest.findUnique({
              where: { id: requestedPriceRequestId },
              select: {
                id: true,
                status: true,
                requesterId: true,
                requesterRole: true,
                quotedMrp: true,
                quotedOfferPrice: true,
                quotedDealFee: true,
                quotedMediatorCommission: true,
                quotedSellerCommission: true,
              },
            })
          : await prisma.priceRequest.findUnique({
              where: {
                productId_requesterId: {
                  productId,
                  requesterId: req.user.userId,
                },
              },
              select: {
                id: true,
                status: true,
                requesterId: true,
                requesterRole: true,
                quotedMrp: true,
                quotedOfferPrice: true,
                quotedDealFee: true,
                quotedMediatorCommission: true,
                quotedSellerCommission: true,
              },
            });

        if (
          !activeQuoteRequest ||
          activeQuoteRequest.requesterId !== req.user.userId
        ) {
          res.status(403).json({
            error:
              'A private quoted Price Request for your account is required before placing this order.',
          });
          return;
        }

        if (activeQuoteRequest.status !== 'QUOTED') {
          res.status(400).json({
            error:
              activeQuoteRequest.status === 'ACCEPTED'
                ? 'This price quote has already been accepted into an order.'
                : 'Your price request has not been quoted by Admin yet.',
          });
          return;
        }
      }

      if (activeQuoteRequest) {
        if (
          (isMediatorOrder || activeQuoteRequest.requesterRole === 'MEDIATOR') &&
          typeof activeQuoteRequest.quotedMediatorCommission === 'number'
        ) {
          resolvedMediatorCommission = Math.max(
            0,
            activeQuoteRequest.quotedMediatorCommission,
          );
        }
      }

      const bodyDealFeeRaw = Number(body.dealFee);
      const resolvedDealFee = activeQuoteRequest
        ? Math.max(0, activeQuoteRequest.quotedDealFee ?? 0)
        : productMeta.dealModel === 'COMMISSION'
          ? Math.max(
              0,
              req.user.role === 'admin' &&
                body.dealFee !== undefined &&
                Number.isFinite(bodyDealFeeRaw)
                ? bodyDealFeeRaw
                : productMeta.dealFee ?? 0,
            )
          : 0;

      const screenshotUrl = await uploadImageToSupabase(req.file, 'orders');

      if (body.replacingOrderId) {
        const existing = await prisma.order.findUnique({
          where: { id: body.replacingOrderId },
        });
        if (existing && existing.userId === req.user.userId) {
          const updated = await prisma.order.update({
            where: { id: existing.id },
            data: {
              productId,
              submittedAt: now,
              deadline,
              orderId: effectiveOrderId || null,
              userEmail: userEmail || null,
              reviewerProfileName: reviewerProfileName || forUserName,
              whatsappNumber: whatsappNumber || forUserPhone,
              forUserName: forUserName || null,
              forUserPhone: forUserPhone || null,
              createdByRole: req.user.role,
              orderDate,
              orderAmount,
              dealType,
              mediatorName,
              mediatorCommission: resolvedMediatorCommission,
              dealFee: resolvedDealFee,
              ...(activeQuoteRequest
                ? {
                    priceRequestId: activeQuoteRequest.id,
                    quotedMrp: activeQuoteRequest.quotedMrp,
                    quotedOfferPrice: activeQuoteRequest.quotedOfferPrice,
                  }
                : {}),
              screenshotUrl,
              status: 'pending',
              verificationStatus: 'pending',
              verifiedAt: null,
              verificationNote: null,
              userReviewText,
            },
            include: {
              product: { select: ORDER_PRODUCT_SUMMARY_SELECT },
            },
          });
          await prisma.abandonedCart.updateMany({
            where: {
              userId: req.user.userId,
              productId,
              isConverted: false,
            },
            data: { isConverted: true },
          });

          res.status(200).json(serializeOrder(updated, req.user.role === 'admin'));
          return;
        }
      }

      const isExchangeOrEmptyBox =
        productMeta?.dealCategory === 'EXCHANGE' ||
        productMeta?.dealCategory === 'EMPTY_BOX';
      const isEveningWindow = isWithinEveningCallWindowIST();

      const created = await prisma
        .$transaction(
          async (tx) => {
            const newOrder = await tx.order.create({
              data: {
                productId,
                userId: req.user!.userId,
                submittedAt: now,
                deadline,
                orderId: effectiveOrderId || null,
                userEmail: userEmail || null,
                reviewerProfileName: reviewerProfileName || forUserName,
                whatsappNumber: whatsappNumber || forUserPhone,
                forUserName: forUserName || null,
                forUserPhone: forUserPhone || null,
                createdByRole: req.user!.role,
                orderDate,
                orderAmount,
                dealType,
                mediatorName,
                mediatorCommission: resolvedMediatorCommission,
                dealFee: resolvedDealFee,
                ...(activeQuoteRequest
                  ? {
                      priceRequestId: activeQuoteRequest.id,
                      quotedMrp: activeQuoteRequest.quotedMrp,
                      quotedOfferPrice: activeQuoteRequest.quotedOfferPrice,
                    }
                  : {}),
                screenshotUrl,
                status: isMediatorOrder ? 'approved' : 'pending',
                verificationStatus: isMediatorOrder ? 'verified' : 'pending',
                verifiedAt: isMediatorOrder ? now : null,
                verificationNote: isMediatorOrder
                  ? 'Auto-verified (placed by Mediator).'
                  : null,
                adminVerificationStatus: 'PENDING',
                payoutStatus: 'PENDING',
                refundStatus: 'NONE',
                reviewApprovalStatus: 'NONE',
                pendingAdminCall: Boolean(isExchangeOrEmptyBox && !isEveningWindow),
                userReviewText,
              },
              include: {
                product: { select: ORDER_PRODUCT_SUMMARY_SELECT },
              },
            });

            await tx.product.updateMany({
              where: { id: productId, available: { gt: 0 } },
              data: { available: { decrement: 1 } },
            });

            await Promise.all([
              tx.product.updateMany({
                where: { id: productId, available: { lte: 0 }, status: { not: 'SOLD_OUT' } },
                data: { available: 0, status: 'SOLD_OUT' },
              }),
              ...(activeQuoteRequest
                ? [
                    tx.priceRequest.update({
                      where: { id: activeQuoteRequest.id },
                      data: { status: 'ACCEPTED' },
                    }),
                  ]
                : []),
            ]);

            return newOrder;
          },
          { maxWait: 10000, timeout: 25000 },
        )
        .then(async (newOrder) => {
          await prisma.abandonedCart
            .updateMany({
              where: {
                userId: req.user!.userId,
                productId,
                isConverted: false,
              },
              data: { isConverted: true },
            })
            .catch(() => {});

          if (isExchangeOrEmptyBox && isEveningWindow) {
            void notifyAdminForExchangeOrder(newOrder.id).catch((err) => {
              console.warn('Immediate exchange order alert warning:', err);
            });
          }
          return newOrder;
        });

      await notifyAdmins(
        'New Order Awaiting Verification',
        `Order #${created.orderId || created.id.slice(-6)} for ${productMeta?.name || 'Deal'} (${created.reviewerProfileName || created.forUserName || 'User'}) is awaiting verification.`,
        'ORDER',
      );

      void (async () => {
        const adminUser = await prisma.user.findFirst({
          where: {
            OR: [
              { email: 'shivanshky@gmail.com' },
              { role: { in: ['admin', 'ADMIN'] } },
            ],
          },
          select: { email: true },
        });
        const adminEmail =
          adminUser?.email || process.env.ADMIN_EMAIL || 'shivanshky@gmail.com';
        if (adminEmail) {
          await sendAdminOrderDetailsEmail(adminEmail, {
            orderRef: created.orderId || created.id.slice(-6),
            productName: productMeta?.name || 'ShopVault Deal',
            dealCategory: productMeta?.dealCategory || 'STANDARD',
            orderAmount: created.orderAmount,
            orderDate: created.orderDate,
            reviewerProfileName: created.reviewerProfileName,
            userEmail: created.userEmail,
            whatsappNumber: created.whatsappNumber,
            mediatorName: created.mediatorName,
            screenshotUrl: created.screenshotUrl,
          });
        }
      })().catch((err) => {
        console.warn('Admin order details email warning:', err);
      });

      const reqBaseUrl = getRequestBaseUrl(req);
      // Note: Seller WhatsApp order details are NOT sent on creation — they auto-fire
      // strictly after Admin verifies the order (PATCH /api/orders/:id/verify).

      if (!isExchangeOrEmptyBox) {
        void createAndSendOrderConfirmation({
          orderKind: 'ORDER',
          orderRecordId: created.id,
          orderNumber: created.orderId || created.id.slice(-6),
          buyerPhone: created.whatsappNumber,
          buyerName: created.forUserName || created.reviewerProfileName,
          orderedByRole: created.createdByRole,
          mediatorName: created.mediatorName || null,
          productId,
          productName: productMeta?.name || 'ShopVault Deal',
          productCode: productMeta?.productCode,
          amazonAsin: productMeta?.amazonAsin,
          productImageUrl: created.product?.imageUrl ?? null,
          productUpdatedAt: created.product?.updatedAt ?? null,
          reqBaseUrl,
          dealCategory: productMeta?.dealCategory,
          dealType: created.dealType,
          dealModel: productMeta?.dealModel,
          status: created.status,
          unitPrice: created.orderAmount,
          quantity: 1,
          totalAmount: created.orderAmount,
          fees: created.dealFee || 0,
        }).catch((err) => {
          console.warn('Order WhatsApp confirmation warning:', err);
        });
      }

      if (created.whatsappNumber) {
        void sendOnboardingOnce(created.whatsappNumber, 'ORDER');
      }
      if (created.forUserPhone && created.forUserPhone !== created.whatsappNumber) {
        void sendOnboardingOnce(created.forUserPhone, 'ORDER');
      }

      res.status(201).json(serializeOrder(created, req.user.role === 'admin'));
      } finally {
        activeOrderSubmissions.delete(duplicateSubmissionKey);
      }
    } catch (err) {
      console.error('Create order error:', err);
      res.status(500).json({ error: 'Failed to submit order.' });
    }
  },
);

router.post(
  '/abandoned',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      if (req.user.role.toLowerCase() !== 'user') {
        res.status(200).json({
          ok: true,
          skipped: true,
          message: 'Skipped abandoned cart tracking for non-users.',
        });
        return;
      }

      const productId = String((req.body as { productId?: string })?.productId ?? '').trim();
      if (!productId) {
        res.status(400).json({ error: 'productId is required.' });
        return;
      }

      const product = await prisma.product.findUnique({
        where: { id: productId },
        select: { id: true },
      });
      if (!product) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }

      const recentCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const existing = await prisma.abandonedCart.findFirst({
        where: {
          userId: req.user.userId,
          productId,
          isConverted: false,
          createdAt: { gte: recentCutoff },
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });

      if (existing) {
        res.status(200).json({ ok: true, id: existing.id });
        return;
      }

      const created = await prisma.abandonedCart.create({
        data: {
          userId: req.user.userId,
          productId,
        },
        select: { id: true },
      });

      res.status(201).json({ ok: true, id: created.id });
    } catch (err) {
      console.error('Track abandoned cart error:', err);
      res.status(500).json({ error: 'Failed to track cart.' });
    }
  },
);

router.post(
  '/abandoned/convert',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      if (req.user.role.toLowerCase() !== 'user') {
        res.status(200).json({
          ok: true,
          skipped: true,
          message: 'Skipped abandoned cart conversion for non-users.',
        });
        return;
      }

      const productId = String(
        (req.body as { productId?: string })?.productId ?? '',
      ).trim();
      if (!productId) {
        res.status(400).json({ error: 'productId is required.' });
        return;
      }

      const result = await prisma.abandonedCart.updateMany({
        where: {
          userId: req.user.userId,
          productId,
          isConverted: false,
        },
        data: { isConverted: true },
      });

      res.json({ ok: true, updatedCount: result.count });
    } catch (err) {
      console.error('Convert abandoned cart error:', err);
      res.status(500).json({ error: 'Failed to convert abandoned cart.' });
    }
  },
);

router.get(
  '/abandoned',
  authenticate,
  requireRole('admin'),
  async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const carts = await prisma.abandonedCart.findMany({
        where: {
          user: {
            role: { equals: 'user', mode: 'insensitive' },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: {
          user: { select: { name: true, phone: true, email: true } },
          product: { select: { name: true } },
        },
      });

      res.json(
        carts.map((cart) => ({
          id: cart.id,
          userId: cart.userId,
          productId: cart.productId,
          userName: cart.user?.name ?? 'User',
          userPhone: cart.user?.phone ?? 'Not set',
          userEmail: cart.user?.email ?? '',
          productName: cart.product?.name ?? 'Product',
          createdAt: cart.createdAt.toISOString(),
          isCalled: Boolean(cart.isCalled),
          isConverted: Boolean(cart.isConverted),
        })),
      );
    } catch (err) {
      console.error('Fetch abandoned carts error:', err);
      res.status(500).json({ error: 'Failed to load abandoned carts.' });
    }
  },
);

interface SharedLedgerFilters {
  brandId?: string;
  productId?: string;
  mediatorId?: string;
  mediatorName?: string;
  startDate?: string;
  endDate?: string;
  submittedStartDate?: string;
  submittedEndDate?: string;
  statusFilter?: string;
  completedOnly?: boolean;
  includeDirectOrders?: boolean;
  query?: string;
}

interface PublicSharedLedgerRow {
  id: string;
  orderId: string;
  orderDate: string;
  orderAmount: number;
  submittedAt: string;
  createdAt?: string;
  isDirectOrder?: boolean;
  quantity?: number;
  unitPrice?: number;
  dealType: string;
  submittedDealType: 'REVIEW' | 'RATING' | null;
  productId: string;
  productName: string;
  productImageUrl: string;
  sourcePlatform: string;
  brandName: string;
  customerName: string;
  reviewerName: string;
  reviewerProfileName: string;
  createdByRole: string;
  mediatorName: string;
  screenshotUrl: string;
  finalReviewScreenshotUrl: string | null;
  reviewLink: string | null;
  reviewSubmittedAt: string | null;
  status: string;
  verificationStatus: string;
  verifiedAt?: string;
  adminVerificationStatus: string;
  reviewApprovalStatus: string;
  payoutStatus: string;
  userPayoutStatus?: string;
  userPayoutPaidAt?: string | null;
  visibleAmount?: number | null;
  amountToPayUser?: number;
  isCompleted?: boolean;
  refundStatus: string;
}

function normalizeSubmittedDealType(raw: unknown): 'REVIEW' | 'RATING' | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'REVIEW') return 'REVIEW';
  if (upper === 'RATING') return 'RATING';
  return null;
}

function derivePublicDealStatus(order: {
  refundStatus: string;
  adminVerificationStatus: string;
  reviewApprovalStatus: string;
  payoutStatus: string;
}): 'Active' | 'Pending' | 'Completed' | 'Disputed' {
  if (
    order.refundStatus === 'REQUESTED' ||
    order.adminVerificationStatus === 'REJECTED'
  ) {
    return 'Disputed';
  }
  if (
    order.reviewApprovalStatus === 'APPROVED' ||
    order.payoutStatus === 'PAID_TO_USER'
  ) {
    return 'Completed';
  }
  if (order.adminVerificationStatus === 'VERIFIED') {
    return 'Active';
  }
  return 'Pending';
}

function sanitizeSnapshotOrderRow(
  raw: unknown,
  req?: Pick<Request, 'headers' | 'protocol' | 'get'>,
): PublicSharedLedgerRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id : '';
  if (!id) return null;
  const rawProductId = typeof r.productId === 'string' ? r.productId : '';
  const rawProductName =
    typeof r.productName === 'string' ? r.productName.trim() : '';
  const safeProductName =
    rawProductName && rawProductName !== 'Shop Product'
      ? rawProductName
      : rawProductId
        ? `Product Unavailable (#${rawProductId})`
        : 'Product Unavailable';
  const rawBrandName =
    typeof r.brandName === 'string' ? r.brandName.trim() : '';
  const resolvedReviewer =
    typeof r.reviewerProfileName === 'string' && r.reviewerProfileName.trim()
      ? r.reviewerProfileName.trim()
      : typeof r.reviewerName === 'string' && r.reviewerName.trim()
        ? r.reviewerName.trim()
        : typeof r.customerName === 'string' && r.customerName.trim()
          ? r.customerName.trim()
          : 'Member';
  const resolvedReviewShot =
    typeof r.finalReviewScreenshotUrl === 'string' &&
    r.finalReviewScreenshotUrl.trim()
      ? resolveAbsoluteAssetUrl(r.finalReviewScreenshotUrl, req)
      : null;
  const normalizedSubmittedType = normalizeSubmittedDealType(r.submittedDealType);
  const resolvedReviewLink =
    normalizedSubmittedType === 'RATING'
      ? null
      : typeof r.reviewLink === 'string' && r.reviewLink.trim()
        ? r.reviewLink.trim()
        : null;
  const resolvedReviewSubmittedAt =
    typeof r.reviewSubmittedAt === 'string' && r.reviewSubmittedAt.trim()
      ? r.reviewSubmittedAt.trim()
      : null;

  return {
    id,
    orderId: typeof r.orderId === 'string' ? r.orderId : id.slice(-6),
    orderDate: typeof r.orderDate === 'string' ? r.orderDate : '',
    orderAmount: Number(r.orderAmount ?? 0) || 0,
    submittedAt: typeof r.submittedAt === 'string' ? r.submittedAt : '',
    ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {}),
    ...(r.isDirectOrder ? { isDirectOrder: true } : {}),
    ...(typeof r.quantity === 'number' ? { quantity: r.quantity } : {}),
    ...(typeof r.unitPrice === 'number' ? { unitPrice: r.unitPrice } : {}),
    dealType: typeof r.dealType === 'string' ? r.dealType : 'review',
    submittedDealType: normalizedSubmittedType,
    productId: rawProductId,
    productName: safeProductName,
    productImageUrl: resolveAbsoluteAssetUrl(
      typeof r.productImageUrl === 'string' ? r.productImageUrl : '',
      req,
    ),
    sourcePlatform:
      typeof r.sourcePlatform === 'string' ? r.sourcePlatform : 'amazon',
    brandName: rawBrandName || '—',
    customerName:
      typeof r.customerName === 'string' ? r.customerName : 'Member',
    reviewerName: resolvedReviewer,
    reviewerProfileName: resolvedReviewer,
    createdByRole:
      typeof r.createdByRole === 'string' ? r.createdByRole : 'user',
    mediatorName:
      typeof r.mediatorName === 'string' ? r.mediatorName : 'Direct',
    screenshotUrl: resolveAbsoluteAssetUrl(
      typeof r.screenshotUrl === 'string' ? r.screenshotUrl : '',
      req,
    ),
    finalReviewScreenshotUrl: resolvedReviewShot,
    reviewLink: resolvedReviewLink,
    reviewSubmittedAt: resolvedReviewSubmittedAt,
    status: typeof r.status === 'string' ? r.status : 'pending',
    verificationStatus:
      typeof r.verificationStatus === 'string'
        ? r.verificationStatus
        : 'pending',
    ...(typeof r.verifiedAt === 'string' ? { verifiedAt: r.verifiedAt } : {}),
    adminVerificationStatus:
      typeof r.adminVerificationStatus === 'string'
        ? r.adminVerificationStatus
        : 'PENDING',
    reviewApprovalStatus:
      typeof r.reviewApprovalStatus === 'string'
        ? r.reviewApprovalStatus
        : 'NONE',
    payoutStatus:
      typeof r.payoutStatus === 'string' ? r.payoutStatus : 'PENDING',
    ...(typeof r.userPayoutStatus === 'string'
      ? { userPayoutStatus: r.userPayoutStatus }
      : {}),
    ...(typeof r.userPayoutPaidAt === 'string' || r.userPayoutPaidAt === null
      ? { userPayoutPaidAt: r.userPayoutPaidAt as string | null }
      : {}),
    ...(typeof r.visibleAmount === 'number' || r.visibleAmount === null
      ? { visibleAmount: r.visibleAmount as number | null }
      : {}),
    ...(typeof r.amountToPayUser === 'number'
      ? { amountToPayUser: r.amountToPayUser }
      : {}),
    ...(typeof r.isCompleted === 'boolean'
      ? { isCompleted: r.isCompleted }
      : {}),
    refundStatus:
      typeof r.refundStatus === 'string' ? r.refundStatus : 'NONE',
  };
}

async function resolveSharedFilterMeta(rawFilters: SharedLedgerFilters) {
  const brandId = String(rawFilters.brandId ?? '').trim();
  const productId = String(rawFilters.productId ?? '').trim();
  const mediatorId = String(rawFilters.mediatorId ?? '').trim();
  const rawMediatorName = String(rawFilters.mediatorName ?? '').trim();
  const startDate = String(rawFilters.startDate ?? '').trim();
  const endDate = String(rawFilters.endDate ?? '').trim();
  const submittedStartDate = String(
    rawFilters.submittedStartDate ?? '',
  ).trim();
  const submittedEndDate = String(rawFilters.submittedEndDate ?? '').trim();
  const statusFilter = String(rawFilters.statusFilter ?? 'All').trim() || 'All';
  const completedOnly = Boolean(rawFilters.completedOnly);
  const includeDirectOrders = Boolean(rawFilters.includeDirectOrders);
  const query = String(rawFilters.query ?? '').trim();

  let resolvedBrandName = '';
  if (brandId) {
    const brand = await prisma.brand.findUnique({
      where: { id: brandId },
      select: { name: true },
    });
    resolvedBrandName = brand?.name ?? '';
  }

  let resolvedProductName = '';
  if (productId) {
    const prod = await prisma.product.findUnique({
      where: { id: productId },
      select: { name: true },
    });
    resolvedProductName = prod?.name ?? '';
  }

  let resolvedMediatorName = rawMediatorName;
  if (mediatorId && !resolvedMediatorName) {
    const med = await prisma.user.findUnique({
      where: { id: mediatorId },
      select: { name: true },
    });
    resolvedMediatorName = med?.name ?? '';
  }

  return {
    brandId,
    productId,
    mediatorId,
    resolvedMediatorName,
    resolvedBrandName,
    resolvedProductName,
    startDate,
    endDate,
    submittedStartDate,
    submittedEndDate,
    statusFilter,
    completedOnly,
    includeDirectOrders,
    query,
  };
}

async function buildSharedLedgerSnapshot(
  rawFilters: SharedLedgerFilters,
  req?: Pick<Request, 'headers' | 'protocol' | 'get'>,
) {
  const meta = await resolveSharedFilterMeta(rawFilters);
  const gte = parseSubmittedBoundaryDate(meta.submittedStartDate, 'start');
  const lte = parseSubmittedBoundaryDate(meta.submittedEndDate, 'end');
  const searchQuery = meta.query.toLowerCase();

  const candidates = await prisma.order.findMany({
    where: {
      ...(gte || lte
        ? {
            createdAt: {
              ...(gte ? { gte } : {}),
              ...(lte ? { lte } : {}),
            },
          }
        : {}),
      ...(meta.brandId ? { product: { brandId: meta.brandId } } : {}),
      ...(meta.productId ? { productId: meta.productId } : {}),
      ...(meta.completedOnly || meta.statusFilter === 'All Done'
        ? {
            adminVerificationStatus: 'VERIFIED',
            reviewApprovalStatus: 'APPROVED',
          }
        : {}),
      ...(meta.mediatorId || meta.resolvedMediatorName
        ? {
            OR: [
              ...(meta.mediatorId ? [{ userId: meta.mediatorId }] : []),
              ...(meta.resolvedMediatorName
                ? [
                    {
                      mediatorName: {
                        equals: meta.resolvedMediatorName,
                        mode: 'insensitive' as const,
                      },
                    },
                  ]
                : []),
            ],
          }
        : {}),
    },
    select: {
      ...ORDER_LIST_SELECT,
      user: { select: { name: true } },
      product: {
        select: {
          id: true,
          name: true,
          imageUrl: true,
          sourcePlatform: true,
          catalogType: true,
          pricingMode: true,
          offerPrice: true,
          actualPrice: true,
          dealFee: true,
          dealCategory: true,
          dealModel: true,
          adminEarningType: true,
          updatedAt: true,
          brand: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });

  const filtered = candidates.filter((o) => {
    const rawDate = (o.orderDate || o.submittedAt.toISOString().slice(0, 10)).slice(
      0,
      10,
    );
    if (meta.startDate && rawDate < meta.startDate) return false;
    if (meta.endDate && rawDate > meta.endDate) return false;
    if (
      !meta.completedOnly &&
      meta.statusFilter !== 'All' &&
      meta.statusFilter !== 'All Done' &&
      derivePublicDealStatus(o) !== meta.statusFilter
    ) {
      return false;
    }
    if (searchQuery) {
      const prodName = (o.product?.name ?? '').toLowerCase();
      const bName = (o.product?.brand?.name ?? '').toLowerCase();
      const ref = (o.orderId || o.id.slice(-6)).toLowerCase();
      const cust = (
        o.forUserName ||
        o.reviewerProfileName ||
        o.user?.name ||
        ''
      ).toLowerCase();
      const med = (o.mediatorName || '').toLowerCase();
      if (
        !prodName.includes(searchQuery) &&
        !bName.includes(searchQuery) &&
        !ref.includes(searchQuery) &&
        !cust.includes(searchQuery) &&
        !med.includes(searchQuery)
      ) {
        return false;
      }
    }
    return true;
  });

  const rows: PublicSharedLedgerRow[] = filtered.map((o) => {
    const reviewerLabel =
      o.reviewerProfileName ||
      o.forUserName ||
      o.user?.name ||
      'Member';
    const normalizedSubmittedType = normalizeSubmittedDealType(
      o.submittedDealType,
    );
    return {
      id: o.id,
      orderId: o.orderId || o.id.slice(-6),
      orderDate: o.orderDate,
      orderAmount: o.orderAmount,
      submittedAt: o.submittedAt.toISOString(),
      createdAt: o.createdAt.toISOString(),
      dealType: o.dealType,
      submittedDealType: normalizedSubmittedType,
      productId: o.productId,
      productName:
        o.product?.name?.trim() ||
        (o.productId
          ? `Product Unavailable (#${o.productId})`
          : 'Product Unavailable'),
      productImageUrl: resolveAbsoluteAssetUrl(
        resolveProductImageUrl(
          o.product?.id ?? o.productId,
          o.product?.imageUrl,
          o.product?.updatedAt,
        ),
        req,
      ),
      sourcePlatform: o.product?.sourcePlatform ?? 'amazon',
      brandName: o.product?.brand?.name?.trim() || '—',
      customerName:
        o.forUserName ||
        o.reviewerProfileName ||
        o.user?.name ||
        'Member',
      reviewerName: reviewerLabel,
      reviewerProfileName: reviewerLabel,
      createdByRole: o.createdByRole || 'user',
      mediatorName: o.mediatorName || 'Direct',
      screenshotUrl: resolveAbsoluteAssetUrl(o.screenshotUrl, req),
      finalReviewScreenshotUrl: o.finalReviewScreenshotUrl
        ? resolveAbsoluteAssetUrl(o.finalReviewScreenshotUrl, req)
        : null,
      reviewLink:
        normalizedSubmittedType === 'RATING'
          ? null
          : o.reviewLink?.trim() || null,
      reviewSubmittedAt: o.reviewSubmittedAt
        ? o.reviewSubmittedAt.toISOString()
        : null,
      status: o.status,
      verificationStatus: o.verificationStatus,
      ...(o.verifiedAt ? { verifiedAt: o.verifiedAt.toISOString() } : {}),
      adminVerificationStatus: o.adminVerificationStatus,
      reviewApprovalStatus: o.reviewApprovalStatus,
      payoutStatus: o.payoutStatus,
      userPayoutStatus: o.userPayoutStatus || 'UNPAID',
      userPayoutPaidAt: o.userPayoutPaidAt
        ? o.userPayoutPaidAt.toISOString()
        : null,
      ...(() => {
        const payable = computeOrderUserPayable(
          o.orderAmount,
          o.product as SerializableProductRecord | null | undefined,
        );
        return {
          visibleAmount: payable.visibleAmount,
          amountToPayUser: payable.amountToPayUser,
        };
      })(),
      isCompleted: isOrderCompletedStrict(o),
      refundStatus: o.refundStatus,
    };
  });

  if (meta.includeDirectOrders && !meta.brandId && !meta.completedOnly) {
    const directCandidates = await prisma.directOrder.findMany({
      where: {
        ...(gte || lte
          ? {
              createdAt: {
                ...(gte ? { gte } : {}),
                ...(lte ? { lte } : {}),
              },
            }
          : {}),
        ...(meta.productId ? { productId: meta.productId } : {}),
        ...(meta.mediatorId ? { userId: meta.mediatorId } : {}),
      },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            imageUrl: true,
            updatedAt: true,
          },
        },
        user: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const filteredDirect = directCandidates.filter((d) => {
      const dDate = d.createdAt.toISOString().slice(0, 10);
      if (meta.startDate && dDate < meta.startDate) return false;
      if (meta.endDate && dDate > meta.endDate) return false;
      if (searchQuery) {
        const hay = [
          d.orderNumber,
          d.customerName,
          d.product?.name ?? '',
          d.user?.name ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });

    for (const d of filteredDirect) {
      rows.push({
        id: d.id,
        orderId: d.orderNumber,
        orderDate: d.createdAt.toISOString().slice(0, 10),
        orderAmount: d.totalAmount,
        submittedAt: d.createdAt.toISOString(),
        createdAt: d.createdAt.toISOString(),
        isDirectOrder: true,
        quantity: d.quantity,
        unitPrice: d.unitPrice,
        dealType: 'direct',
        submittedDealType: null,
        productId: d.productId,
        productName: d.product?.name ?? 'Fixed Catalog Product',
        productImageUrl: resolveAbsoluteAssetUrl(
          resolveProductImageUrl(
            d.product?.id ?? d.productId,
            d.product?.imageUrl,
            d.product?.updatedAt,
          ),
          req,
        ),
        sourcePlatform: '',
        brandName: '—',
        customerName: d.customerName,
        reviewerName: d.customerName,
        reviewerProfileName: d.customerName,
        createdByRole: d.orderedByRole || 'guest',
        mediatorName:
          d.orderedByRole === 'mediator' && d.user?.name
            ? d.user.name
            : 'Direct Store',
        screenshotUrl: '',
        finalReviewScreenshotUrl: null,
        reviewLink: null,
        reviewSubmittedAt: null,
        status: d.status,
        verificationStatus: 'verified',
        adminVerificationStatus: 'VERIFIED',
        reviewApprovalStatus: 'NONE',
        payoutStatus: 'PENDING',
        refundStatus: 'NONE',
      });
    }
    rows.sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt));
  }

  return { meta, rows };
}

router.post(
  '/share-ledger',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const body = (req.body ?? {}) as SharedLedgerFilters;
      const filters: SharedLedgerFilters = {
        brandId: String(body.brandId ?? '').trim(),
        productId: String(body.productId ?? '').trim(),
        mediatorId: String(body.mediatorId ?? '').trim(),
        mediatorName: String(body.mediatorName ?? '').trim(),
        startDate: String(body.startDate ?? '').trim(),
        endDate: String(body.endDate ?? '').trim(),
        submittedStartDate: String(body.submittedStartDate ?? '').trim(),
        submittedEndDate: String(body.submittedEndDate ?? '').trim(),
        statusFilter: String(body.statusFilter ?? 'All').trim() || 'All',
        completedOnly: Boolean(body.completedOnly),
        includeDirectOrders: Boolean(body.includeDirectOrders),
        query: String(body.query ?? '').trim(),
      };

      const { meta, rows } = await buildSharedLedgerSnapshot(filters, req);
      const storedFilters: SharedLedgerFilters = {
        ...filters,
        mediatorName: meta.resolvedMediatorName || filters.mediatorName,
      };

      const created = await prisma.sharedLedger.create({
        data: {
          filters: storedFilters as object,
          snapshotData: rows as unknown as object,
        },
        select: { id: true, filters: true, createdAt: true },
      });

      res.status(201).json({
        id: created.id,
        filters: created.filters,
        createdAt: created.createdAt.toISOString(),
        snapshotCount: rows.length,
      });
    } catch (err) {
      console.error('Create shared ledger error:', err);
      res.status(500).json({ error: 'Failed to generate shareable ledger link.' });
    }
  },
);

function buildSharedLedgerPayload(
  shared: { id: string; createdAt: Date },
  meta: Awaited<ReturnType<typeof resolveSharedFilterMeta>>,
  orders: PublicSharedLedgerRow[],
  isSnapshot: boolean,
) {
  return {
    id: shared.id,
    createdAt: shared.createdAt.toISOString(),
    isSnapshot,
    filters: {
      brandId: meta.brandId,
      productId: meta.productId,
      mediatorId: meta.mediatorId,
      mediatorName: meta.resolvedMediatorName,
      startDate: meta.startDate,
      endDate: meta.endDate,
      submittedStartDate: meta.submittedStartDate,
      submittedEndDate: meta.submittedEndDate,
      statusFilter: meta.statusFilter,
      completedOnly: meta.completedOnly,
      includeDirectOrders: meta.includeDirectOrders,
      query: meta.query,
    },
    filterSummary: {
      brandName: meta.resolvedBrandName || undefined,
      productName: meta.resolvedProductName || undefined,
      mediatorName: meta.resolvedMediatorName || undefined,
      startDate: meta.startDate || undefined,
      endDate: meta.endDate || undefined,
      submittedStartDate: meta.submittedStartDate || undefined,
      submittedEndDate: meta.submittedEndDate || undefined,
      statusFilter: meta.statusFilter !== 'All' ? meta.statusFilter : undefined,
      completedOnly: meta.completedOnly || undefined,
      query: meta.query || undefined,
    },
    orders,
  };
}

export async function handleGetSharedLedger(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = String(req.params.shareId ?? req.params.id ?? '').trim();
    if (!id) {
      res.status(400).json({ error: 'Share ID is required.' });
      return;
    }

    const shared = await prisma.sharedLedger.findUnique({
      where: { id },
      select: {
        id: true,
        filters: true,
        snapshotData: true,
        createdAt: true,
      },
    });
    if (!shared) {
      res.status(404).json({ error: 'Shared ledger link not found.' });
      return;
    }

    const rawFilters =
      shared.filters && typeof shared.filters === 'object'
        ? (shared.filters as SharedLedgerFilters)
        : {};

    if (Array.isArray(shared.snapshotData)) {
      const meta = await resolveSharedFilterMeta(rawFilters);
      const snapshotOrders = shared.snapshotData
        .map((row) => sanitizeSnapshotOrderRow(row, req))
        .filter((row): row is PublicSharedLedgerRow => Boolean(row));

      res.json(buildSharedLedgerPayload(shared, meta, snapshotOrders, true));
      return;
    }

    const { meta, rows } = await buildSharedLedgerSnapshot(rawFilters, req);
    res.json(buildSharedLedgerPayload(shared, meta, rows, false));
  } catch (err) {
    console.error('Get shared ledger error:', err);
    res.status(500).json({ error: 'Failed to load shared ledger view.' });
  }
}

router.get('/shared/:id', handleGetSharedLedger);

router.get(
  '/user',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      if (req.user.role.toLowerCase() === 'admin') {
        res.status(200).json({ ok: true, skipped: true });
        return;
      }
      const { take, skip } = parsePaginationParams(
        req.query as Record<string, unknown>,
        24,
        100,
      );
      const orders = await prisma.order.findMany({
        where: {
          OR: [
            { userId: req.user.userId },
            { userEmail: { equals: req.user.email, mode: 'insensitive' } },
          ],
        },
        select: {
          ...ORDER_LIST_SELECT,
          product: {
            select: ORDER_PRODUCT_SUMMARY_SELECT,
          },
        },
        orderBy: { submittedAt: 'desc' },
        take,
        skip,
      });
      res.json(orders.map((o) => serializeOrder(o, false)));
    } catch (err) {
      console.error('Get user orders error:', err);
      res.status(500).json({ error: 'Failed to fetch user orders.' });
    }
  },
);

router.get(
  '/mediator',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      if (req.user.role.toLowerCase() === 'admin') {
        res.status(200).json({ ok: true, skipped: true });
        return;
      }
      const { take, skip } = parsePaginationParams(
        req.query as Record<string, unknown>,
        24,
        100,
      );
      const orders = await prisma.order.findMany({
        where:
          req.user.role === 'admin'
            ? undefined
            : {
                OR: [
                  { userId: req.user.userId },
                  {
                    mediatorName: {
                      equals: req.user.name,
                      mode: 'insensitive',
                    },
                  },
                ],
              },
        select: {
          ...ORDER_LIST_SELECT,
          product: {
            select: ORDER_PRODUCT_SUMMARY_SELECT,
          },
        },
        orderBy: { submittedAt: 'desc' },
        take,
        skip,
      });
      const isAdminCaller = req.user.role.toLowerCase() === 'admin';
      res.json(orders.map((o) => serializeOrder(o, isAdminCaller)));
    } catch (err) {
      console.error('Get mediator orders error:', err);
      res.status(500).json({ error: 'Failed to fetch mediator orders.' });
    }
  },
);

router.get(
  '/mediator/overdue-reviews',
  authenticate,
  requireRole('mediator', 'admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const search =
        typeof req.query.search === 'string'
          ? req.query.search.trim().toLowerCase()
          : '';
      const nowMs = Date.now();
      const tenDaysAgo = new Date(nowMs - TEN_DAYS_MS);
      const cleanMedName = req.user.name.trim();

      const andClauses: Record<string, unknown>[] = [
        ...buildOverdueReviewBaseClauses(tenDaysAgo),
        {
          OR: [
            { userId: req.user.userId },
            ...(cleanMedName
              ? [
                  {
                    mediatorName: {
                      equals: cleanMedName,
                      mode: 'insensitive',
                    },
                  },
                ]
              : []),
          ],
        },
      ];

      const { take, skip } = parsePaginationParams(
        req.query as Record<string, unknown>,
        24,
        100,
      );
      const orders = await prisma.order.findMany({
        where: { AND: andClauses },
        select: {
          ...ORDER_LIST_SELECT,
          product: {
            select: ORDER_PRODUCT_SUMMARY_SELECT,
          },
        },
        orderBy: { createdAt: 'asc' },
        take,
        skip,
      });

      const filtered = search
        ? orders.filter((o) => {
            const prodName = (o.product?.name ?? '').toLowerCase();
            const bName = (o.product?.brand?.name ?? '').toLowerCase();
            const oid = (o.orderId || o.id.slice(-6)).toLowerCase();
            const reviewer = (o.reviewerProfileName || '').toLowerCase();
            const forUser = (o.forUserName || '').toLowerCase();
            return (
              prodName.includes(search) ||
              bName.includes(search) ||
              oid.includes(search) ||
              reviewer.includes(search) ||
              forUser.includes(search)
            );
          })
        : orders;

      res.json(
        filtered.map((o) => {
          const timing = computeOverdueTiming(
            o.createdAt ?? o.submittedAt,
            nowMs,
          );
          const safeSerialized = serializeOrder(o, false) as Record<
            string,
            unknown
          >;
          delete safeSerialized.adminProfit;
          delete safeSerialized.sellerCommission;
          delete safeSerialized.sellerDealAmount;
          delete safeSerialized.sentToSeller;
          return {
            ...safeSerialized,
            daysOverdue: timing.daysOverdue,
            tenDayDeadlineAt: timing.tenDayDeadlineAt,
          };
        }),
      );
    } catch (err) {
      console.error('Get mediator overdue reviews error:', err);
      res.status(500).json({ error: 'Failed to fetch overdue reviews.' });
    }
  },
);

router.get(
  '/track/:orderId',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      if (req.user.role.toLowerCase() === 'admin') {
        res.status(200).json({ ok: true, skipped: true });
        return;
      }

      const rawParam = String(req.params.orderId ?? '').trim();
      const cleanId = rawParam.replace(/^#+/, '').trim();
      if (!cleanId) {
        res.status(400).json({ error: 'Order ID is required.' });
        return;
      }

      const idMatchWhere = {
        OR: [
          { orderId: { equals: cleanId, mode: 'insensitive' as const } },
          { id: cleanId },
          ...(cleanId.length >= 6
            ? [{ id: { endsWith: cleanId } }]
            : []),
        ],
      };

      const roleNormalized = req.user.role.toLowerCase();
      const scopedWhere =
        roleNormalized === 'admin'
          ? idMatchWhere
          : roleNormalized === 'mediator'
            ? {
                AND: [
                  idMatchWhere,
                  {
                    OR: [
                      { userId: req.user.userId },
                      {
                        mediatorName: {
                          equals: req.user.name,
                          mode: 'insensitive' as const,
                        },
                      },
                    ],
                  },
                ],
              }
            : {
                AND: [idMatchWhere, { userId: req.user.userId }],
              };

      const found = await prisma.order.findFirst({
        where: scopedWhere,
        orderBy: { submittedAt: 'desc' },
        include: {
          user: {
            select: {
              name: true,
              email: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
            },
          },
          product: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              updatedAt: true,
              sourcePlatform: true,
              offerPrice: true,
              actualPrice: true,
              dealModel: true,
              sellerCommission: true,
              sellerDealAmount: true,
              dealFee: true,
              brandId: true,
              brand: {
                select: { id: true, name: true },
              },
            },
          },
        },
      });

      if (!found) {
        res.status(404).json({ error: 'Order not found. Please check the ID.' });
        return;
      }

      const DAY_MS = 24 * 60 * 60 * 1000;
      const anchorDate = found.createdAt ?? found.submittedAt;
      const elapsedDays = Math.floor((Date.now() - anchorDate.getTime()) / DAY_MS);
      const waitDaysRemaining = Math.max(0, 10 - elapsedDays);
      const isReviewSubmitted =
        Boolean(found.reviewSubmittedAt) ||
        found.reviewApprovalStatus === 'PENDING' ||
        found.reviewApprovalStatus === 'APPROVED' ||
        found.reviewApprovalStatus === 'REJECTED';
      const submittedTypeLabel =
        found.submittedDealType === 'RATING'
          ? 'Rating'
          : found.submittedDealType === 'REVIEW'
            ? 'Review'
            : found.dealType === 'rating'
              ? 'Rating'
              : 'Review';

      let trackingStatus = 'Pending Verification';
      if (found.refundStatus === 'REQUESTED') {
        trackingStatus = 'Refund Requested';
      } else if (found.refundStatus === 'APPROVED') {
        trackingStatus = 'Refund Approved';
      } else if (found.refundStatus === 'REJECTED') {
        trackingStatus = 'Refund Declined';
      } else if (found.adminVerificationStatus === 'REJECTED') {
        trackingStatus = 'Rejected by Admin';
      } else if (found.verificationStatus === 'rejected') {
        trackingStatus = 'Verification Rejected';
      } else if (found.reviewApprovalStatus === 'APPROVED') {
        trackingStatus =
          found.userPayoutStatus === 'PAID' || found.payoutStatus === 'PAID_TO_USER'
            ? 'Approved & Paid'
            : 'Approved — Payout Queued';
      } else if (found.reviewApprovalStatus === 'REJECTED') {
        trackingStatus = 'Review Rejected';
      } else if (isReviewSubmitted) {
        trackingStatus = 'Review Submitted — Awaiting Approval';
      } else if (found.adminVerificationStatus === 'VERIFIED') {
        trackingStatus =
          waitDaysRemaining > 0
            ? `10-Day Wait (${waitDaysRemaining}d remaining)`
            : 'Ready for Review Submission';
      } else if (found.verificationStatus === 'verified') {
        trackingStatus = 'Verified by Mediator — Awaiting Admin';
      }

      const timeline = [
        {
          key: 'submitted',
          label: 'Order Submitted',
          description: `Order #${found.orderId || found.id.slice(-6)} logged for ₹${found.orderAmount.toLocaleString('en-IN')}.`,
          timestamp: found.submittedAt.toISOString(),
          status: 'completed' as const,
        },
        {
          key: 'mediator',
          label: 'Mediator Verification',
          description:
            found.verificationStatus === 'verified'
              ? `Verified by ${found.mediatorName}.`
              : found.verificationStatus === 'rejected'
                ? found.verificationNote || `Rejected by ${found.mediatorName}.`
                : `Awaiting verification from ${found.mediatorName}.`,
          timestamp: found.verifiedAt ? found.verifiedAt.toISOString() : undefined,
          status:
            found.verificationStatus === 'verified'
              ? ('completed' as const)
              : found.verificationStatus === 'rejected'
                ? ('rejected' as const)
                : ('active' as const),
        },
        {
          key: 'wait',
          label: 'Admin Approval & 10-Day Escrow Hold',
          description:
            found.adminVerificationStatus === 'REJECTED'
              ? 'Order rejected by Admin.'
              : found.adminVerificationStatus === 'VERIFIED'
                ? waitDaysRemaining > 0 && !isReviewSubmitted
                  ? `${waitDaysRemaining} day(s) remaining before review submission unlocks.`
                  : '10-day escrow hold completed.'
                : found.verificationStatus === 'verified'
                  ? 'Pending final Admin verification.'
                  : 'Starts after Mediator verification.',
          timestamp: found.verifiedAt ? found.verifiedAt.toISOString() : undefined,
          status:
            found.adminVerificationStatus === 'REJECTED'
              ? ('rejected' as const)
              : found.adminVerificationStatus === 'VERIFIED' &&
                  (waitDaysRemaining === 0 || isReviewSubmitted)
                ? ('completed' as const)
                : found.adminVerificationStatus === 'VERIFIED' ||
                    found.verificationStatus === 'verified'
                  ? ('active' as const)
                  : ('pending' as const),
        },
        {
          key: 'review',
          label: 'Review/Rating Submitted',
          description: isReviewSubmitted
            ? `${submittedTypeLabel} proof submitted${found.reviewLink ? ' with link' : ''}.`
            : found.adminVerificationStatus === 'VERIFIED' &&
                waitDaysRemaining === 0
              ? '10-day window elapsed — upload review or rating proof.'
              : 'Available once the 10-day escrow wait finishes.',
          timestamp: found.reviewSubmittedAt
            ? found.reviewSubmittedAt.toISOString()
            : undefined,
          status: isReviewSubmitted
            ? ('completed' as const)
            : found.adminVerificationStatus === 'VERIFIED' &&
                waitDaysRemaining === 0
              ? ('active' as const)
              : ('pending' as const),
        },
        {
          key: 'approved',
          label: 'Approved by Admin',
          description:
            found.reviewApprovalStatus === 'APPROVED'
              ? found.userPayoutStatus === 'PAID' ||
                found.payoutStatus === 'PAID_TO_USER'
                ? `${submittedTypeLabel} approved by Admin and payout completed.`
                : `${submittedTypeLabel} approved by Admin — payout queued.`
              : found.reviewApprovalStatus === 'REJECTED'
                ? found.verificationNote || `Submitted ${submittedTypeLabel.toLowerCase()} was rejected.`
                : isReviewSubmitted
                  ? `Awaiting Admin approval of ${submittedTypeLabel.toLowerCase()}.`
                  : 'Completes after Admin approval.',
          timestamp: undefined,
          status:
            found.reviewApprovalStatus === 'APPROVED'
              ? ('completed' as const)
              : found.reviewApprovalStatus === 'REJECTED'
                ? ('rejected' as const)
                : isReviewSubmitted
                  ? ('active' as const)
                  : ('pending' as const),
        },
      ];

      if (found.refundStatus !== 'NONE') {
        timeline.push({
          key: 'refund',
          label: `Refund ${found.refundStatus}`,
          description:
            found.refundStatus === 'APPROVED'
              ? 'Refund approved to saved payout method.'
              : found.refundStatus === 'REJECTED'
                ? 'Refund request declined.'
                : 'Refund requested by customer.',
          timestamp: found.updatedAt.toISOString(),
          status:
            found.refundStatus === 'APPROVED'
              ? ('completed' as const)
              : found.refundStatus === 'REJECTED'
                ? ('rejected' as const)
                : ('active' as const),
        });
      }

      const isAdminCaller = roleNormalized === 'admin';
      const sanitizedProduct = found.product
        ? isAdminCaller
          ? found.product
          : {
              id: found.product.id,
              name: found.product.name,
              imageUrl: found.product.imageUrl,
              sourcePlatform: found.product.sourcePlatform,
              offerPrice: found.product.offerPrice,
              actualPrice: found.product.actualPrice,
              dealModel: found.product.dealModel,
              dealFee: found.product.dealFee,
            }
        : null;

      res.json({
        order: serializeOrder(found, isAdminCaller),
        product: sanitizedProduct,
        trackingStatus,
        timeline,
      });
    } catch (err) {
      console.error('Track order error:', err);
      res.status(500).json({ error: 'Failed to track order.' });
    }
  },
);

function parseSubmittedBoundaryDate(
  raw: string,
  edge: 'start' | 'end',
): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix =
      edge === 'start' ? 'T00:00:00.000+05:30' : 'T23:59:59.999+05:30';
    const d = new Date(`${trimmed}${suffix}`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function handleGetAdminOrders(
  req: AuthenticatedRequest,
  res: Response,
  forceCompletedOnly = false,
): Promise<void> {
  try {
    const rawSubmittedStart =
      typeof req.query.submittedStartDate === 'string'
        ? req.query.submittedStartDate
        : typeof req.query.submittedFrom === 'string'
          ? req.query.submittedFrom
          : '';
    const rawSubmittedEnd =
      typeof req.query.submittedEndDate === 'string'
        ? req.query.submittedEndDate
        : typeof req.query.submittedTo === 'string'
          ? req.query.submittedTo
          : '';
    const brandId =
      typeof req.query.brandId === 'string' ? req.query.brandId.trim() : '';
    const productId =
      typeof req.query.productId === 'string' ? req.query.productId.trim() : '';
    const userId =
      typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    const userSearch =
      typeof req.query.userSearch === 'string'
        ? req.query.userSearch.trim().toLowerCase()
        : '';
    const mediatorId =
      typeof req.query.mediatorId === 'string'
        ? req.query.mediatorId.trim()
        : '';
    const startDate =
      typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
    const endDate =
      typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
    const searchRaw =
      typeof req.query.search === 'string'
        ? req.query.search
        : typeof req.query.q === 'string'
          ? req.query.q
          : '';
    const search = searchRaw.trim().toLowerCase();
    const completedOnly =
      forceCompletedOnly ||
      String(req.query.completedOnly ?? '').toLowerCase() === 'true';
    const rawCompletionFilter = String(
      req.query.completionFilter ?? req.query.statusFilter ?? 'ALL',
    )
      .trim()
      .toUpperCase();
    const completionFilter = completedOnly
      ? 'COMPLETED'
      : new Set([
            'ALL',
            'COMPLETED',
            'COMPLETED_UNPAID',
            'USER_PAID',
            'NOT_COMPLETED',
          ]).has(rawCompletionFilter)
        ? rawCompletionFilter
        : 'ALL';
    const useEnvelope =
      String(req.query.includeMeta ?? '').toLowerCase() === 'true' ||
      String(req.query.envelope ?? '') === '1';

    const gte = parseSubmittedBoundaryDate(rawSubmittedStart, 'start');
    const lte = parseSubmittedBoundaryDate(rawSubmittedEnd, 'end');

    let resolvedMediatorName = '';
    if (mediatorId) {
      const med = await prisma.user.findUnique({
        where: { id: mediatorId },
        select: { name: true },
      });
      resolvedMediatorName = med?.name?.trim() ?? '';
    }

    const where: Record<string, unknown> = {};

    if (gte || lte) {
      where.createdAt = {
        ...(gte ? { gte } : {}),
        ...(lte ? { lte } : {}),
      };
    }

    if (brandId) {
      where.product = { brandId };
    }

    if (productId) {
      where.productId = productId;
    }

    if (userId) {
      where.userId = userId;
    }

    if (mediatorId || resolvedMediatorName) {
      where.OR = [
        ...(mediatorId ? [{ userId: mediatorId }] : []),
        ...(resolvedMediatorName
          ? [
              {
                mediatorName: {
                  equals: resolvedMediatorName,
                  mode: 'insensitive',
                },
              },
            ]
          : []),
      ];
    }

    const { take, skip } = parsePaginationParams(
      req.query as Record<string, unknown>,
      24,
      100,
    );
    const orders = await prisma.order.findMany({
      where,
      select: {
        ...ORDER_LIST_SELECT,
        sentToSeller: true,
        priceRequest: {
          select: {
            id: true,
            status: true,
            quotedMrp: true,
            quotedOfferPrice: true,
            quotedDealFee: true,
            quotedMediatorCommission: true,
            quotedSellerCommission: true,
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            role: true,
            bankName: true,
            accountNumber: true,
            ifscCode: true,
          },
        },
        product: {
          select: ADMIN_ORDER_PRODUCT_SELECT,
        },
      },
      orderBy: { createdAt: 'desc' },
      take,
      skip,
    });

    const baseFiltered = orders.filter((o) => {
      if (startDate || endDate) {
        const rawDate = (
          o.orderDate || o.submittedAt.toISOString().slice(0, 10)
        ).slice(0, 10);
        if (startDate && rawDate < startDate) return false;
        if (endDate && rawDate > endDate) return false;
      }
      if (userSearch) {
        const uHay = [
          o.user?.name ?? '',
          o.user?.email ?? '',
          o.user?.phone ?? '',
          o.reviewerProfileName ?? '',
          o.forUserName ?? '',
          o.forUserPhone ?? '',
          o.whatsappNumber ?? '',
          o.userEmail ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!uHay.includes(userSearch)) return false;
      }
      if (search) {
        const prodName = (o.product?.name ?? '').toLowerCase();
        const bName = (o.product?.brand?.name ?? '').toLowerCase();
        const oid = (o.orderId || o.id.slice(-6)).toLowerCase();
        const reviewer = (o.reviewerProfileName || '').toLowerCase();
        const forUser = (o.forUserName || '').toLowerCase();
        const email = (o.userEmail || o.user?.email || '').toLowerCase();
        const med = (o.mediatorName || '').toLowerCase();
        if (
          !prodName.includes(search) &&
          !bName.includes(search) &&
          !oid.includes(search) &&
          !reviewer.includes(search) &&
          !forUser.includes(search) &&
          !email.includes(search) &&
          !med.includes(search)
        ) {
          return false;
        }
      }
      return true;
    });

    let completedCount = 0;
    let completedUnpaidCount = 0;
    let userPaidCount = 0;
    let notCompletedCount = 0;
    const usersMap = new Map<
      string,
      { id: string; name: string; email: string; phone: string | null; role: string }
    >();

    for (const o of baseFiltered) {
      const done = isOrderCompletedStrict(o);
      const paid = String(o.userPayoutStatus ?? 'UNPAID').toUpperCase() === 'PAID';
      if (done) {
        completedCount += 1;
        if (!paid) completedUnpaidCount += 1;
      } else {
        notCompletedCount += 1;
      }
      if (paid) userPaidCount += 1;
      if (o.user?.id && !usersMap.has(o.user.id)) {
        usersMap.set(o.user.id, {
          id: o.user.id,
          name: o.user.name || o.reviewerProfileName || 'Member',
          email: o.user.email || o.userEmail || '',
          phone: o.user.phone ?? null,
          role: o.user.role || o.createdByRole || 'user',
        });
      }
    }

    const counts = {
      total: baseFiltered.length,
      completed: completedCount,
      completedUnpaid: completedUnpaidCount,
      userPaid: userPaidCount,
      notCompleted: notCompletedCount,
    };

    const filtered = baseFiltered.filter((o) => {
      if (completionFilter === 'ALL') return true;
      const done = isOrderCompletedStrict(o);
      const paid = String(o.userPayoutStatus ?? 'UNPAID').toUpperCase() === 'PAID';
      if (completionFilter === 'COMPLETED') return done;
      if (completionFilter === 'COMPLETED_UNPAID') return done && !paid;
      if (completionFilter === 'USER_PAID') return paid;
      if (completionFilter === 'NOT_COMPLETED') return !done;
      return true;
    });

    res.setHeader('X-Count-Total', String(counts.total));
    res.setHeader('X-Count-Completed', String(counts.completed));
    res.setHeader('X-Count-Completed-Unpaid', String(counts.completedUnpaid));
    res.setHeader('X-Count-User-Paid', String(counts.userPaid));
    res.setHeader('X-Count-Not-Completed', String(counts.notCompleted));

    const serialized = filtered.map((o) => serializeOrder(o, true, req));
    if (useEnvelope) {
      res.json({
        items: serialized,
        counts,
        users: Array.from(usersMap.values()).sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      });
      return;
    }
    res.json(serialized);
  } catch (err) {
    console.error('Get all orders error:', err);
    res.status(500).json({ error: 'Failed to fetch orders.' });
  }
}

router.get(
  '/admin/overdue-reviews',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const brandId =
        typeof req.query.brandId === 'string' ? req.query.brandId.trim() : '';
      const mediatorId =
        typeof req.query.mediatorId === 'string'
          ? req.query.mediatorId.trim()
          : '';
      const startDate =
        typeof req.query.startDate === 'string'
          ? req.query.startDate.trim()
          : '';
      const endDate =
        typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
      const search =
        typeof req.query.search === 'string'
          ? req.query.search.trim().toLowerCase()
          : '';

      const nowMs = Date.now();
      const tenDaysAgo = new Date(nowMs - TEN_DAYS_MS);

      let resolvedMediatorName = '';
      if (mediatorId) {
        const med = await prisma.user.findUnique({
          where: { id: mediatorId },
          select: { name: true },
        });
        resolvedMediatorName = med?.name?.trim() ?? '';
      }

      const andClauses: Record<string, unknown>[] = [
        ...buildOverdueReviewBaseClauses(tenDaysAgo),
      ];

      if (brandId) {
        andClauses.push({ product: { brandId } });
      }

      if (mediatorId || resolvedMediatorName) {
        andClauses.push({
          OR: [
            ...(mediatorId ? [{ userId: mediatorId }] : []),
            ...(resolvedMediatorName
              ? [
                  {
                    mediatorName: {
                      equals: resolvedMediatorName,
                      mode: 'insensitive',
                    },
                  },
                ]
              : []),
          ],
        });
      }

      const { take, skip } = parsePaginationParams(
        req.query as Record<string, unknown>,
        24,
        100,
      );
      const orders = await prisma.order.findMany({
        where: { AND: andClauses },
        select: {
          ...ORDER_LIST_SELECT,
          sentToSeller: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
            },
          },
          product: {
            select: ADMIN_ORDER_PRODUCT_SELECT,
          },
        },
        orderBy: { createdAt: 'asc' },
        take,
        skip,
      });

      const filtered = orders.filter((o) => {
        if (startDate || endDate) {
          const rawDate = (
            o.orderDate || o.submittedAt.toISOString().slice(0, 10)
          ).slice(0, 10);
          if (startDate && rawDate < startDate) return false;
          if (endDate && rawDate > endDate) return false;
        }
        if (search) {
          const prodName = (o.product?.name ?? '').toLowerCase();
          const bName = (o.product?.brand?.name ?? '').toLowerCase();
          const oid = (o.orderId || o.id.slice(-6)).toLowerCase();
          const reviewer = (o.reviewerProfileName || '').toLowerCase();
          const forUser = (o.forUserName || '').toLowerCase();
          const email = (o.userEmail || o.user?.email || '').toLowerCase();
          const med = (o.mediatorName || '').toLowerCase();
          if (
            !prodName.includes(search) &&
            !bName.includes(search) &&
            !oid.includes(search) &&
            !reviewer.includes(search) &&
            !forUser.includes(search) &&
            !email.includes(search) &&
            !med.includes(search)
          ) {
            return false;
          }
        }
        return true;
      });

      const mediatorNames = Array.from(
        new Set(
          filtered
            .map((o) => o.mediatorName?.trim())
            .filter((name): name is string => Boolean(name)),
        ),
      );
      const mediatorMap = new Map<
        string,
        { id: string; name: string; email: string; phone: string | null }
      >();
      if (mediatorNames.length > 0) {
        const medRows = await prisma.user.findMany({
          where: {
            role: { in: ['mediator', 'MEDIATOR'] },
            OR: mediatorNames.map((n) => ({
              name: { equals: n, mode: 'insensitive' },
            })),
          },
          select: { id: true, name: true, email: true, phone: true },
        });
        for (const m of medRows) {
          mediatorMap.set(m.name.trim().toLowerCase(), m);
        }
      }

      res.json(
        filtered.map((o) => {
          const timing = computeOverdueTiming(
            o.createdAt ?? o.submittedAt,
            nowMs,
          );
          const matchedMediator = o.mediatorName
            ? mediatorMap.get(o.mediatorName.trim().toLowerCase())
            : undefined;
          return {
            ...serializeOrder(o, true),
            user: o.user
              ? {
                  id: o.user.id,
                  name: o.user.name,
                  email: o.user.email,
                  phone: o.user.phone ?? undefined,
                }
              : undefined,
            mediator: matchedMediator
              ? {
                  id: matchedMediator.id,
                  name: matchedMediator.name,
                  email: matchedMediator.email,
                  phone: matchedMediator.phone ?? undefined,
                }
              : o.mediatorName
                ? { name: o.mediatorName }
                : undefined,
            daysOverdue: timing.daysOverdue,
            tenDayDeadlineAt: timing.tenDayDeadlineAt,
          };
        }),
      );
    } catch (err) {
      console.error('Get admin overdue reviews error:', err);
      res.status(500).json({ error: 'Failed to fetch overdue reviews.' });
    }
  },
);

router.get(
  '/admin/completed',
  authenticate,
  requireRole('admin'),
  (req: AuthenticatedRequest, res: Response) =>
    handleGetAdminOrders(req, res, true),
);

router.get(
  '/admin',
  authenticate,
  requireRole('admin'),
  (req: AuthenticatedRequest, res: Response) =>
    handleGetAdminOrders(req, res, false),
);

router.get(
  '/',
  authenticate,
  requireRole('admin'),
  (req: AuthenticatedRequest, res: Response) =>
    handleGetAdminOrders(req, res, false),
);

router.post(
  '/:id/send-overdue-reminder',
  authenticate,
  requireRole('mediator', 'admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const id = String(req.params.id);
      const { includeVoiceCall = false } = (req.body ?? {}) as {
        includeVoiceCall?: boolean;
      };

      const existing = await prisma.order.findUnique({
        where: { id },
        include: {
          product: { select: { name: true } },
          user: { select: { id: true, name: true, email: true, phone: true } },
        },
      });
      if (!existing) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const callerRole = req.user.role.toLowerCase();
      if (callerRole === 'mediator') {
        const ownsOrder =
          existing.userId === req.user.userId ||
          existing.mediatorName.trim().toLowerCase() ===
            req.user.name.trim().toLowerCase();
        if (!ownsOrder) {
          res.status(403).json({
            error: 'Not authorized to send overdue reminders for this order.',
          });
          return;
        }
      }

      if (existing.adminVerificationStatus !== 'VERIFIED') {
        res.status(400).json({
          error: 'Only admin-verified orders can trigger an overdue reminder.',
        });
        return;
      }

      if (
        (existing.finalReviewScreenshotUrl &&
          existing.finalReviewScreenshotUrl.trim().length > 0) ||
        (existing.reviewApprovalStatus &&
          existing.reviewApprovalStatus !== 'NONE')
      ) {
        res.status(400).json({
          error: 'Review proof has already been submitted for this order.',
        });
        return;
      }

      const anchorDate = existing.createdAt ?? existing.submittedAt;
      const timing = computeOverdueTiming(anchorDate);
      if (!timing.isOverdue) {
        res.status(400).json({
          error: 'This order is still within its 10-day escrow hold period.',
        });
        return;
      }

      const orderRef = existing.orderId || existing.id.slice(-6);
      const productName = existing.product?.name || 'ShopVault Deal';
      const shortProductName = getShortProductName(productName);
      const cleanMedName = existing.mediatorName.trim();

      const mediatorUser = cleanMedName
        ? await prisma.user.findFirst({
            where: {
              name: { equals: cleanMedName, mode: 'insensitive' },
              role: { in: ['mediator', 'MEDIATOR'] },
            },
            select: { id: true, name: true, email: true, phone: true },
          })
        : null;

      const notificationRows: Array<{
        userId: string;
        title: string;
        message: string;
        type: string;
      }> = [];

      if (existing.userId) {
        notificationRows.push({
          userId: existing.userId,
          title: `Overdue Review Reminder (${timing.daysOverdue}d)`,
          message: `Order #${orderRef} (${productName}) is ${timing.daysOverdue} day(s) past the 10-day wait. Please submit your review or rating proof.`,
          type: 'WARNING',
        });
      }

      if (
        callerRole === 'admin' &&
        mediatorUser?.id &&
        mediatorUser.id !== existing.userId
      ) {
        notificationRows.push({
          userId: mediatorUser.id,
          title: `Admin Reminder: Review Overdue (${timing.daysOverdue}d)`,
          message: `Order #${orderRef} (${productName}) is ${timing.daysOverdue} day(s) overdue. Please follow up on review/rating submission.`,
          type: 'WARNING',
        });
      }

      let notificationSent = false;
      if (notificationRows.length > 0) {
        await prisma.notification
          .createMany({ data: notificationRows })
          .then(() => {
            notificationSent = true;
          })
          .catch((err) => {
            console.warn('Manual overdue notification warning:', err);
          });
      }

      const emailTargets = new Map<string, 'USER' | 'MEDIATOR'>();
      if (callerRole === 'admin' && mediatorUser?.email) {
        emailTargets.set(mediatorUser.email.trim().toLowerCase(), 'MEDIATOR');
      }
      const buyerEmail = (existing.userEmail || existing.user?.email || '').trim();
      if (buyerEmail && !emailTargets.has(buyerEmail.toLowerCase())) {
        emailTargets.set(buyerEmail.toLowerCase(), 'USER');
      }

      const emailResults = await Promise.allSettled(
        Array.from(emailTargets.entries()).map(([email, role]) =>
          sendOverdueReviewReminderEmail(email, {
            orderRef,
            productName,
            orderDate: existing.orderDate,
            reviewerProfileName: existing.reviewerProfileName,
            daysOverdue: timing.daysOverdue,
            recipientRole: role,
          }),
        ),
      );
      const emailSent = emailResults.some((r) => r.status === 'fulfilled');

      let voiceCallSent = false;
      if (includeVoiceCall) {
        const targetPhone =
          callerRole === 'admin'
            ? mediatorUser?.phone || existing.whatsappNumber || existing.forUserPhone || ''
            : existing.forUserPhone || existing.whatsappNumber || existing.user?.phone || '';
        if (targetPhone.trim()) {
          voiceCallSent = await triggerHindiVoiceCall(
            targetPhone.trim(),
            buildMediatorReminderHindiMessage(shortProductName),
            {
              type: 'MANUAL_OVERDUE_REMINDER',
              orderId: existing.id,
              orderRef,
              mediatorName: mediatorUser?.name || cleanMedName,
              productName: shortProductName,
              daysOverdue: timing.daysOverdue,
            },
          );
        }
      }

      await prisma.order.update({
        where: { id: existing.id },
        data: { mediatorReminderSentAt: new Date() },
      });

      res.json({
        ok: true,
        orderId: existing.id,
        daysOverdue: timing.daysOverdue,
        channels: {
          notification: notificationSent,
          email: emailSent,
          voiceCall: voiceCallSent,
        },
        message: voiceCallSent
          ? 'Overdue reminder sent via notification, email, and AI voice call.'
          : emailSent
            ? 'Overdue reminder sent via in-app notification and email.'
            : 'In-app overdue reminder notification created.',
      });
    } catch (err) {
      console.error('Send overdue reminder error:', err);
      res.status(500).json({ error: 'Failed to send overdue reminder.' });
    }
  },
);

router.patch(
  '/:id/verify',
  authenticate,
  requireRole('mediator', 'admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { status, note } = req.body as {
        status?: 'pending' | 'verified' | 'rejected';
        note?: string;
      };

      if (!status || !['pending', 'verified', 'rejected'].includes(status)) {
        res.status(400).json({ error: 'Invalid verification status.' });
        return;
      }

      const orderStatus =
        status === 'verified'
          ? 'approved'
          : status === 'rejected'
            ? 'rejected'
            : 'pending';

      const adminStatus =
        req.user?.role === 'admin'
          ? status === 'verified'
            ? 'VERIFIED'
            : status === 'rejected'
              ? 'REJECTED'
              : 'PENDING'
          : undefined;

      const updated = await prisma.order.update({
        where: { id },
        data: {
          status: orderStatus,
          verificationStatus: status,
          verifiedAt: status === 'pending' ? null : new Date(),
          verificationNote: note?.trim() || null,
          ...(adminStatus ? { adminVerificationStatus: adminStatus } : {}),
        },
        include: {
          product: { select: ADMIN_ORDER_PRODUCT_SELECT },
        },
      });

      if (req.user?.role?.toLowerCase() === 'admin' && status === 'verified') {
        void notifySellerOrderVerified({
          orderKind: 'ORDER',
          orderRecordId: updated.id,
          reqBaseUrl: getRequestBaseUrl(req),
        }).catch((err) => {
          console.warn('Verified order seller WhatsApp alert warning:', err);
        });
      }

      res.json(serializeOrder(updated, req.user?.role?.toLowerCase() === 'admin'));
    } catch (err) {
      console.error('Verify order error:', err);
      res.status(500).json({ error: 'Failed to update order verification.' });
    }
  },
);

router.post(
  '/:id/review',
  authenticate,
  upload.single('finalReviewScreenshot'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      if (req.user.role.toLowerCase() === 'admin') {
        res.status(200).json({ ok: true, skipped: true });
        return;
      }

      const id = String(req.params.id);
      const existing = await prisma.order.findUnique({
        where: { id },
        include: {
          product: { select: { name: true } },
          user: { select: { name: true } },
        },
      });
      if (!existing) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const isOwner =
        existing.userId === req.user.userId ||
        (existing.userEmail &&
          existing.userEmail.toLowerCase() === req.user.email.toLowerCase()) ||
        (req.user.role === 'mediator' &&
          existing.mediatorName.toLowerCase() === req.user.name.toLowerCase()) ||
        req.user.role === 'admin';

      if (!isOwner) {
        res.status(403).json({ error: 'Not authorized to submit review for this order.' });
        return;
      }

      if (existing.adminVerificationStatus === 'REJECTED') {
        res.status(400).json({
          error: 'Order was rejected and cannot submit review/rating proof.',
        });
        return;
      }

      if (
        existing.refundStatus === 'APPROVED' ||
        existing.refundStatus === 'REQUESTED'
      ) {
        res.status(400).json({
          error: 'Orders with an active or approved refund cannot submit a review.',
        });
        return;
      }

      const orderCreatedMs = new Date(
        existing.createdAt ?? existing.submittedAt,
      ).getTime();
      if (!Number.isFinite(orderCreatedMs) || Date.now() - orderCreatedMs < TEN_DAYS_MS) {
        res.status(400).json({
          error: 'Review/Rating can only be submitted after 10 days.',
        });
        return;
      }

      const { reviewLink, submittedDealType: rawSubmittedType } = req.body as {
        reviewLink?: string;
        submittedDealType?: string;
      };
      const normalizedTypeRaw = String(rawSubmittedType ?? '')
        .trim()
        .toUpperCase();
      if (
        normalizedTypeRaw &&
        normalizedTypeRaw !== 'REVIEW' &&
        normalizedTypeRaw !== 'RATING'
      ) {
        res.status(400).json({
          error: 'submittedDealType must be REVIEW or RATING.',
        });
        return;
      }
      const submittedDealType: 'REVIEW' | 'RATING' =
        normalizedTypeRaw === 'RATING'
          ? 'RATING'
          : normalizedTypeRaw === 'REVIEW'
            ? 'REVIEW'
            : existing.dealType?.toLowerCase() === 'rating'
              ? 'RATING'
              : 'REVIEW';

      const cleanLink = (reviewLink ?? '').trim();
      if (submittedDealType === 'REVIEW') {
        if (!cleanLink || !isValidHttpsUrl(cleanLink)) {
          res.status(400).json({
            error: 'Review link starting with https:// is required for Review submissions.',
          });
          return;
        }
      }

      if (!req.file) {
        res.status(400).json({
          error:
            submittedDealType === 'RATING'
              ? 'Final Rating Screenshot is required.'
              : 'Final Review Screenshot is required.',
        });
        return;
      }

      const finalReviewScreenshotUrl = await uploadImageToSupabase(
        req.file,
        'reviews',
      );

      const updated = await prisma.order.update({
        where: { id },
        data: {
          submittedDealType,
          reviewLink: submittedDealType === 'REVIEW' ? cleanLink : null,
          finalReviewScreenshotUrl,
          reviewSubmittedAt: new Date(),
          reviewApprovalStatus: 'PENDING',
          status:
            existing.adminVerificationStatus === 'VERIFIED'
              ? 'approved'
              : existing.status,
        },
        include: {
          product: { select: ORDER_PRODUCT_SUMMARY_SELECT },
        },
      });

      const productName = existing.product?.name ?? 'ShopVault Deal';
      const submitterName =
        existing.forUserName ||
        existing.reviewerProfileName ||
        existing.user?.name ||
        req.user.name ||
        'Member';
      const typeLabel = submittedDealType === 'RATING' ? 'Rating' : 'Review';
      await notifyAdmins(
        'New Review/Rating Awaiting Approval',
        `${submitterName} (${req.user.role}) submitted ${typeLabel} proof for ${productName} (Order #${existing.orderId || existing.id.slice(-6)}).`,
        'REVIEW',
      );

      res.json(serializeOrder(updated, false, req));
    } catch (err) {
      console.error('Submit review error:', err);
      res.status(500).json({ error: 'Failed to submit review.' });
    }
  },
);

router.patch(
  '/:id/review-approval',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const body = (req.body ?? {}) as {
        status?: string;
        decision?: string;
        note?: string;
      };
      const rawDecision = String(body.status ?? body.decision ?? '')
        .trim()
        .toUpperCase();
      const decision =
        rawDecision === 'APPROVED' || rawDecision === 'REJECTED'
          ? (rawDecision as 'APPROVED' | 'REJECTED')
          : null;
      const trimmedNote = typeof body.note === 'string' ? body.note.trim() : '';

      if (!decision) {
        res.status(400).json({ error: 'Invalid review approval decision.' });
        return;
      }

      const updated = await prisma.order.update({
        where: { id },
        data: {
          reviewApprovalStatus: decision,
          status: decision === 'APPROVED' ? 'approved' : 'rejected',
          ...(trimmedNote ? { verificationNote: trimmedNote } : {}),
        },
        include: {
          user: {
            select: {
              name: true,
              email: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
            },
          },
          product: {
            select: ADMIN_ORDER_PRODUCT_SELECT,
          },
        },
      });

      const productName = updated.product?.name ?? 'ShopVault Deal';
      const orderRef = updated.orderId || updated.id.slice(-6);
      const submittedTypeLabel =
        updated.submittedDealType === 'RATING' ||
        (!updated.submittedDealType && updated.dealType === 'rating')
          ? 'Rating'
          : 'Review';
      const isCommissionDeal = updated.product?.dealModel === 'COMMISSION';
      const userPayoutAmount = isCommissionDeal
        ? updated.orderAmount
        : Math.max(0, updated.product?.offerPrice ?? 0);
      const mediatorCommissionAmount = updated.mediatorCommission || 0;
      const userRecipientEmail =
        updated.user?.email || updated.userEmail || '';

      const notificationTasks: Array<Promise<unknown>> = [
        prisma.notification.create({
          data: {
            userId: updated.userId,
            title:
              decision === 'APPROVED'
                ? `${submittedTypeLabel} Approved`
                : `${submittedTypeLabel} Rejected`,
            message:
              decision === 'APPROVED'
                ? `Your ${submittedTypeLabel.toLowerCase()} for ${productName} (Order #${orderRef}) has been approved! Your payout of ₹${userPayoutAmount.toLocaleString('en-IN')} is being processed.`
                : `Your ${submittedTypeLabel.toLowerCase()} submission for ${productName} (Order #${orderRef}) was rejected.${trimmedNote ? ` Reason: ${trimmedNote}` : ' Please upload a clearer proof screenshot.'}`,
            type: decision === 'APPROVED' ? 'PAYOUT' : 'REVIEW',
          },
        }),
      ];

      if (decision === 'APPROVED' && userRecipientEmail) {
        notificationTasks.push(
          sendApprovalEmail(
            userRecipientEmail,
            'USER',
            productName,
            userPayoutAmount,
          ).catch((err) => {
            console.warn('User approval email warning:', err);
          }),
        );
      }

      const mediatorNameTrimmed = updated.mediatorName.trim();
      if (mediatorNameTrimmed) {
        const mediatorUser = await prisma.user.findFirst({
          where: {
            name: { equals: mediatorNameTrimmed, mode: 'insensitive' },
            role: { in: ['mediator', 'MEDIATOR'] },
          },
        });

        if (mediatorUser && mediatorUser.id !== updated.userId) {
          notificationTasks.push(
            prisma.notification.create({
              data: {
                userId: mediatorUser.id,
                title:
                  decision === 'APPROVED'
                    ? 'Order Approved'
                    : `Order ${submittedTypeLabel} Rejected`,
                message:
                  decision === 'APPROVED'
                    ? `The ${submittedTypeLabel.toLowerCase()} for ${productName} (Order #${orderRef}) has been approved. Your commission of ₹${mediatorCommissionAmount.toLocaleString('en-IN')} is being processed.`
                    : `The ${submittedTypeLabel.toLowerCase()} submission for ${productName} (Order #${orderRef}) was rejected.${trimmedNote ? ` Reason: ${trimmedNote}` : ''}`,
                type: decision === 'APPROVED' ? 'COMMISSION' : 'REVIEW',
              },
            }),
          );

          if (decision === 'APPROVED' && mediatorUser.email) {
            notificationTasks.push(
              sendApprovalEmail(
                mediatorUser.email,
                'MEDIATOR',
                productName,
                mediatorCommissionAmount,
              ).catch((err) => {
                console.warn('Mediator approval email warning:', err);
              }),
            );
          }
        }
      }

      await Promise.allSettled(notificationTasks);

      res.json(serializeOrder(updated, true));
    } catch (err) {
      console.error('Review approval error:', err);
      res.status(500).json({ error: 'Failed to update review approval.' });
    }
  },
);

router.post(
  '/:id/refund',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      if (req.user.role.toLowerCase() === 'admin') {
        res.status(200).json({ ok: true, skipped: true });
        return;
      }

      const id = String(req.params.id);
      const existing = await prisma.order.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const isAuthorized =
        existing.userId === req.user.userId ||
        (existing.userEmail &&
          existing.userEmail.toLowerCase() === req.user.email.toLowerCase()) ||
        (req.user.role === 'mediator' &&
          existing.mediatorName.toLowerCase() === req.user.name.toLowerCase()) ||
        req.user.role === 'admin';

      if (!isAuthorized) {
        res.status(403).json({ error: 'Not authorized to request refund for this order.' });
        return;
      }

      if (existing.adminVerificationStatus !== 'VERIFIED') {
        res.status(400).json({
          error: 'Only admin-verified orders are eligible for a refund request.',
        });
        return;
      }

      if (existing.reviewApprovalStatus === 'APPROVED') {
        res.status(400).json({
          error: 'Completed orders cannot request a refund.',
        });
        return;
      }

      const updated = await prisma.order.update({
        where: { id },
        data: { refundStatus: 'REQUESTED' },
        include: {
          product: { select: ORDER_PRODUCT_SUMMARY_SELECT },
        },
      });

      res.json(serializeOrder(updated));
    } catch (err) {
      console.error('Request refund error:', err);
      res.status(500).json({ error: 'Failed to request refund.' });
    }
  },
);

router.patch(
  '/:id/refund',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { decision } = req.body as { decision?: 'APPROVED' | 'REJECTED' };

      if (!decision || !['APPROVED', 'REJECTED'].includes(decision)) {
        res.status(400).json({ error: 'Invalid refund decision.' });
        return;
      }

      const updated = await prisma.order.update({
        where: { id },
        data: { refundStatus: decision },
        include: {
          user: {
            select: {
              name: true,
              email: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
            },
          },
          product: { select: ADMIN_ORDER_PRODUCT_SELECT },
        },
      });

      res.json(serializeOrder(updated, true));
    } catch (err) {
      console.error('Update refund error:', err);
      res.status(500).json({ error: 'Failed to update refund status.' });
    }
  },
);

router.patch(
  '/:id/financials',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const {
        mediatorCommission,
        payoutStatus,
        amountReceived,
        adminVerificationStatus,
      } = req.body as {
        mediatorCommission?: number;
        payoutStatus?: 'PENDING' | 'PAID_TO_USER' | 'COMMISSION_PAID';
        amountReceived?: boolean;
        adminVerificationStatus?: 'PENDING' | 'VERIFIED' | 'REJECTED';
      };

      const data: Record<string, unknown> = {};

      if (typeof mediatorCommission === 'number' && Number.isFinite(mediatorCommission)) {
        data.mediatorCommission = Math.max(0, mediatorCommission);
      }

      if (
        payoutStatus &&
        ['PENDING', 'PAID_TO_USER', 'COMMISSION_PAID'].includes(payoutStatus)
      ) {
        data.payoutStatus = payoutStatus;
      }

      if (typeof amountReceived === 'boolean') {
        data.amountReceived = amountReceived;
      }

      if (
        adminVerificationStatus &&
        ['PENDING', 'VERIFIED', 'REJECTED'].includes(adminVerificationStatus)
      ) {
        data.adminVerificationStatus = adminVerificationStatus;
        data.verificationStatus =
          adminVerificationStatus === 'VERIFIED'
            ? 'verified'
            : adminVerificationStatus === 'REJECTED'
              ? 'rejected'
              : 'pending';
        data.status =
          adminVerificationStatus === 'VERIFIED'
            ? 'approved'
            : adminVerificationStatus === 'REJECTED'
              ? 'rejected'
              : 'pending';
        data.verifiedAt = adminVerificationStatus === 'PENDING' ? null : new Date();
      }

      const updated = await prisma.order.update({
        where: { id },
        data,
        include: {
          user: {
            select: {
              name: true,
              email: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
            },
          },
          product: { select: ADMIN_ORDER_PRODUCT_SELECT },
        },
      });

      res.json(serializeOrder(updated, true));
    } catch (err) {
      console.error('Update financials error:', err);
      res.status(500).json({ error: 'Failed to update order financials.' });
    }
  },
);

async function handleUpdateUserPayout(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  try {
    const id = String(req.params.id);
    const body = (req.body ?? {}) as {
      status?: string;
      note?: string;
      resend?: boolean;
    };
    const rawStatus = String(body.status ?? '').trim().toUpperCase();
    const isResend = body.resend === true;
    if (rawStatus !== 'PAID' && rawStatus !== 'UNPAID') {
      res.status(400).json({ error: 'status must be PAID or UNPAID.' });
      return;
    }

    const existing = await prisma.order.findUnique({
      where: { id },
      select: {
        id: true,
        payoutStatus: true,
        userPayoutStatus: true,
        userPayoutNotifiedAt: true,
      },
    });
    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const nextPayoutStatus =
      rawStatus === 'PAID'
        ? 'PAID_TO_USER'
        : existing.payoutStatus === 'PAID_TO_USER'
          ? 'PENDING'
          : existing.payoutStatus;

    const updated = await prisma.order.update({
      where: { id },
      data: {
        userPayoutStatus: rawStatus,
        ...(rawStatus === 'PAID'
          ? isResend
            ? {}
            : { userPayoutPaidAt: new Date() }
          : { userPayoutPaidAt: null }),
        payoutStatus: nextPayoutStatus,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            role: true,
            bankName: true,
            accountNumber: true,
            ifscCode: true,
          },
        },
        product: { select: ADMIN_ORDER_PRODUCT_SELECT },
      },
    });

    const serialized = serializeOrder(updated, true, req);
    let whatsappSent = false;
    let whatsappReason: string | undefined;

    if (rawStatus === 'PAID') {
      const targetPhone = resolveUserPayoutWhatsappPhone({
        whatsappNumber: updated.whatsappNumber,
        forUserPhone: updated.forUserPhone,
        userPhone: updated.user?.phone ?? null,
      });

      if (!targetPhone) {
        whatsappSent = false;
        whatsappReason = 'no_phone';
        console.log(
          `[user-payout-wa] order=${id} skipped (no_phone)`,
        );
      } else {
        let shouldSend = false;
        const notifiedAt = new Date();
        if (isResend) {
          await prisma.order.update({
            where: { id },
            data: { userPayoutNotifiedAt: notifiedAt },
          });
          shouldSend = true;
        } else if (!existing.userPayoutNotifiedAt) {
          const claim = await prisma.order.updateMany({
            where: { id, userPayoutNotifiedAt: null },
            data: { userPayoutNotifiedAt: notifiedAt },
          });
          shouldSend = claim.count > 0;
        }

        if (shouldSend) {
          serialized.userPayoutNotifiedAt = notifiedAt.toISOString();
          const payable = computeOrderUserPayable(
            updated.orderAmount,
            updated.product as SerializableProductRecord | null | undefined,
          );
          const recipientName =
            updated.forUserName ||
            updated.reviewerProfileName ||
            updated.user?.name ||
            'Member';
          const orderNumber = updated.orderId || updated.id.slice(-6);
          const productName =
            (updated.product as SerializableProductRecord | null | undefined)
              ?.name || 'ShopVault Product';

          whatsappSent = true;
          if (isResend) whatsappReason = 'resent';

          // Fire-and-forget so Admin UI never blocks on WhatsApp provider latency.
          void sendUserPayoutPaidWhatsApp({
            recipientName,
            whatsappNumber: updated.whatsappNumber,
            forUserPhone: updated.forUserPhone,
            userPhone: updated.user?.phone ?? null,
            orderNumber,
            productName,
            orderAmount: payable.orderAmount,
            visibleAmount: payable.visibleAmount,
            amountToPayUser: payable.amountToPayUser,
            createdByRole: updated.createdByRole,
            userRole: updated.user?.role ?? null,
          })
            .then((waRes) => {
              if (!waRes.ok) {
                console.warn(
                  `[user-payout-wa] order=${id} send failed: ${waRes.reason || waRes.error || 'unknown'}`,
                );
              }
            })
            .catch((waErr) => {
              console.warn(
                `[user-payout-wa] order=${id} error:`,
                waErr instanceof Error ? waErr.message : waErr,
              );
            });
        } else {
          whatsappSent = false;
          whatsappReason = 'already_notified';
        }
      }
    } else {
      whatsappReason = 'unpaid';
    }

    const message =
      rawStatus === 'UNPAID'
        ? 'Marked User Unpaid'
        : isResend
          ? whatsappSent
            ? 'Payout WhatsApp resent ✅'
            : 'No user WhatsApp number found'
          : whatsappSent
            ? 'Marked User Paid & WhatsApp sent ✅'
            : whatsappReason === 'no_phone'
              ? 'Marked User Paid (no user WhatsApp number found)'
              : 'Marked User Paid ✅';

    res.json({
      ...serialized,
      ok: true,
      order: serialized,
      whatsappSent,
      ...(whatsappReason ? { whatsappReason } : {}),
      message,
    });
  } catch (err) {
    console.error('Update user payout error:', err);
    res.status(500).json({ error: 'Failed to update user payout status.' });
  }
}

router.patch(
  '/admin/:id/user-payout',
  authenticate,
  requireRole('admin'),
  handleUpdateUserPayout,
);

router.patch(
  '/:id/user-payout',
  authenticate,
  requireRole('admin'),
  handleUpdateUserPayout,
);

router.patch(
  '/:id/payout-status',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { userPayoutStatus, mediatorPayoutStatus, sellerPaymentStatus } =
        req.body as {
          userPayoutStatus?: string;
          mediatorPayoutStatus?: string;
          sellerPaymentStatus?: string;
        };

      const data: Record<string, unknown> = {};
      const valid = new Set(['UNPAID', 'PAID']);

      if (userPayoutStatus && valid.has(userPayoutStatus.toUpperCase())) {
        const nextUser = userPayoutStatus.toUpperCase();
        data.userPayoutStatus = nextUser;
        data.userPayoutPaidAt = nextUser === 'PAID' ? new Date() : null;
        if (nextUser === 'PAID') {
          data.payoutStatus = 'PAID_TO_USER';
        }
      }

      if (mediatorPayoutStatus && valid.has(mediatorPayoutStatus.toUpperCase())) {
        const nextMed = mediatorPayoutStatus.toUpperCase();
        data.mediatorPayoutStatus = nextMed;
        if (nextMed === 'PAID' && !data.payoutStatus) {
          data.payoutStatus = 'COMMISSION_PAID';
        }
      }

      if (sellerPaymentStatus && valid.has(sellerPaymentStatus.toUpperCase())) {
        const nextSeller = sellerPaymentStatus.toUpperCase();
        data.sellerPaymentStatus = nextSeller;
        data.amountReceived = nextSeller === 'PAID';
      }

      if (Object.keys(data).length === 0) {
        res.status(400).json({ error: 'Provide at least one valid UNPAID/PAID payout status.' });
        return;
      }

      const updated = await prisma.order.update({
        where: { id },
        data,
        include: {
          user: {
            select: {
              name: true,
              email: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
            },
          },
          product: { select: ADMIN_ORDER_PRODUCT_SELECT },
        },
      });

      res.json(serializeOrder(updated, true));
    } catch (err) {
      console.error('Update payout status error:', err);
      res.status(500).json({ error: 'Failed to update payout status.' });
    }
  },
);

router.patch(
  '/:id/sent-to-seller',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { sentToSeller } = req.body as { sentToSeller?: boolean };
      const nextSent = Boolean(sentToSeller ?? true);
      const updated = await prisma.order.update({
        where: { id },
        data: {
          sentToSeller: nextSent,
          ...(nextSent ? { pendingAdminCall: false } : {}),
        },
        include: {
          user: {
            select: {
              name: true,
              email: true,
              bankName: true,
              accountNumber: true,
              ifscCode: true,
            },
          },
          product: { select: ADMIN_ORDER_PRODUCT_SELECT },
        },
      });
      res.json(serializeOrder(updated, true));
    } catch (err) {
      console.error('Update sent-to-seller error:', err);
      res.status(500).json({ error: 'Failed to update WhatsApp dispatch status.' });
    }
  },
);

export default router;
