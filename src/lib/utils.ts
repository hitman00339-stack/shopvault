export const formatINR = (amount: number): string => {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
};

/**
 * Pins "Kaleen" (case-insensitive, trimmed) at index 0, then sorts all other
 * mediators alphabetically A-Z (case-insensitive).
 */
export function sortMediatorsKaleenFirst<T extends { name: string }>(
  list: T[],
): T[] {
  return [...list].sort((a, b) => {
    const aName = String(a.name ?? '').trim();
    const bName = String(b.name ?? '').trim();
    const aRank = aName.toLowerCase() === 'kaleen' ? 0 : 1;
    const bRank = bName.toLowerCase() === 'kaleen' ? 0 : 1;
    if (aRank !== bRank) return aRank - bRank;
    return aName.localeCompare(bName, undefined, { sensitivity: 'base' });
  });
}

export function sortMediatorNamesKaleenFirst(names: string[]): string[] {
  return [...names].sort((a, b) => {
    const aName = String(a ?? '').trim();
    const bName = String(b ?? '').trim();
    const aRank = aName.toLowerCase() === 'kaleen' ? 0 : 1;
    const bRank = bName.toLowerCase() === 'kaleen' ? 0 : 1;
    if (aRank !== bRank) return aRank - bRank;
    return aName.localeCompare(bName, undefined, { sensitivity: 'base' });
  });
}

export interface OrderFinances {
  sellerPaysAdmin: number;
  dealFee: number;
  userPayout: number;
  mediatorPayout: number;
  totalInflow: number;
  totalOutflow: number;
  adminProfit: number;
}

/**
 * Computes exact per-order financial breakdown across Margin and Commission deals,
 * including optional Deal Fee inflow on Commission deals.
 */
export function calculateOrderFinances(
  order: { orderAmount: number; dealFee?: number },
  product?: {
    dealModel?: string;
    adminEarningType?: string;
    offerPrice?: number;
    sellerCommission?: number;
    sellerDealAmount?: number;
    dealFee?: number;
  },
  mediatorCommission = 0,
): OrderFinances {
  const isCommission =
    (product?.dealModel ?? product?.adminEarningType) === 'COMMISSION';

  const dealFee = isCommission
    ? Math.max(0, order.dealFee ?? product?.dealFee ?? 0)
    : 0;

  // What the seller pays the Admin
  const sellerPaysAdmin = isCommission
    ? order.orderAmount + (product?.sellerCommission ?? 0)
    : (product?.sellerDealAmount ?? 0);

  // What the Admin pays the User (full refund on Commission deals; User Cashback = offerPrice on Margin deals)
  const userPayout = isCommission
    ? order.orderAmount
    : Math.max(0, product?.offerPrice ?? 0);

  // What the Admin pays the Mediator
  const mediatorPayout = mediatorCommission;

  // Admin Profit Calculation
  const totalInflow = sellerPaysAdmin + dealFee;
  const totalOutflow = userPayout + mediatorPayout;
  const adminProfit = totalInflow - totalOutflow;

  return {
    sellerPaysAdmin,
    dealFee,
    userPayout,
    mediatorPayout,
    totalInflow,
    totalOutflow,
    adminProfit,
  };
}

export function calculateAdminOrderProfit(
  orderAmount: number,
  mediatorCommission: number,
  product?: {
    dealModel?: string;
    adminProfit?: number;
    adminEarningType?: string;
    offerPrice?: number;
    sellerCommission?: number;
    sellerDealAmount?: number;
    dealFee?: number;
  },
): number {
  return calculateOrderFinances({ orderAmount }, product, mediatorCommission)
    .adminProfit;
}

/**
 * Computes net user refund display values for Commission deals,
 * accounting for optional Deal Processing Fee deductions.
 */
export function getCommissionRefundDisplay(
  product: {
    offerPrice: number;
    actualPrice: number;
    dealFee?: number;
  },
  overrideDealFee?: number,
): { dealFee: number; netRefund: number; headline: string } {
  const dealFee = Math.max(0, overrideDealFee ?? product.dealFee ?? 0);
  const grossBase =
    product.offerPrice > 0 ? product.offerPrice : product.actualPrice;
  const netRefund = Math.max(0, grossBase - dealFee);
  return {
    dealFee,
    netRefund,
    headline:
      dealFee > 0 ? `Get ${formatINR(netRefund)} Refund` : 'Get Full Refund',
  };
}

export interface ReviewCountdownInfo {
  daysLeft: number;
  isSubmitted: boolean;
  tone: 'warning' | 'danger' | 'success' | 'info' | 'neutral' | 'purple';
  label: string;
}

/**
 * Calculates days remaining in the 10-day review hold period using order creation/submission time.
 */
export function calculateReviewDaysLeft(order: {
  orderDate?: string;
  createdAt?: string;
  submittedAt: string;
}): number {
  const parsedCreatedMs = new Date(
    order.createdAt || order.submittedAt,
  ).getTime();
  const baseMs = Number.isFinite(parsedCreatedMs)
    ? parsedCreatedMs
    : Date.now();
  return Math.ceil(
    (baseMs + 10 * 24 * 60 * 60 * 1000 - Date.now()) / (1000 * 60 * 60 * 24),
  );
}

/**
 * Returns the semantic chip tone and label for an order's 10-day review countdown.
 */
export function getReviewCountdownInfo(order: {
  orderDate?: string;
  createdAt?: string;
  submittedAt: string;
  finalReviewScreenshotUrl?: string;
  reviewApprovalStatus?: string;
  adminVerificationStatus?: string;
  refundStatus?: string;
}): ReviewCountdownInfo {
  const daysLeft = calculateReviewDaysLeft(order);

  if (order.finalReviewScreenshotUrl) {
    if (order.reviewApprovalStatus === 'APPROVED') {
      return {
        daysLeft: 0,
        isSubmitted: true,
        tone: 'success',
        label: 'Completed / Approved',
      };
    }
    if (order.reviewApprovalStatus === 'REJECTED') {
      return {
        daysLeft: 0,
        isSubmitted: true,
        tone: 'danger',
        label: 'Review Rejected',
      };
    }
    return {
      daysLeft: 0,
      isSubmitted: true,
      tone: 'purple',
      label: 'Review Submitted - Awaiting Admin Approval',
    };
  }

  if (
    order.adminVerificationStatus === 'REJECTED' ||
    order.refundStatus === 'APPROVED' ||
    order.refundStatus === 'REQUESTED'
  ) {
    return {
      daysLeft,
      isSubmitted: false,
      tone: 'neutral',
      label:
        order.refundStatus === 'REQUESTED'
          ? 'Refund Requested'
          : order.refundStatus === 'APPROVED'
            ? 'Refunded'
            : 'Closed',
    };
  }

  if (daysLeft > 0) {
    return {
      daysLeft,
      isSubmitted: false,
      tone: 'warning',
      label: `${daysLeft} ${daysLeft === 1 ? 'Day' : 'Days'} Left for Review`,
    };
  }

  return {
    daysLeft,
    isSubmitted: false,
    tone: 'danger',
    label: 'Review Overdue',
  };
}

export interface TenDayProgress {
  elapsedDays: number;
  totalDays: number;
  waitDaysRemaining: number;
  percent: number;
  isComplete: boolean;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const TEN_DAY_WINDOW_MS = 10 * ONE_DAY_MS;

/**
 * Calculates elapsed progress (Day 0–10 and 0–100%) across the 10-day escrow wait.
 */
export function getTenDayProgress(
  order: {
    orderDate?: string;
    createdAt?: string;
    submittedAt: string;
  },
  nowMs: number = Date.now(),
): TenDayProgress {
  const parsedCreatedMs = new Date(
    order.createdAt || order.submittedAt,
  ).getTime();
  const baseMs = Number.isFinite(parsedCreatedMs) ? parsedCreatedMs : nowMs;

  const elapsedMs = Math.max(0, nowMs - baseMs);
  const unlockMs = baseMs + TEN_DAY_WINDOW_MS;
  const isComplete = elapsedMs >= TEN_DAY_WINDOW_MS;
  const waitDaysRemaining = isComplete
    ? 0
    : Math.max(1, Math.ceil((unlockMs - nowMs) / ONE_DAY_MS));
  const elapsedDays = isComplete
    ? 10
    : Math.min(9, Math.max(0, Math.floor(elapsedMs / ONE_DAY_MS)));
  const percent = isComplete
    ? 100
    : Math.min(99, Math.max(0, Math.round((elapsedMs / TEN_DAY_WINDOW_MS) * 100)));

  return {
    elapsedDays,
    totalDays: 10,
    waitDaysRemaining,
    percent,
    isComplete,
  };
}

export const formatSubmittedAt = (dateString?: string): string => {
  if (!dateString) return '—';
  const parsed = new Date(dateString);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

export interface OrderProductDisplay {
  productName: string;
  productImage: string;
  brandName: string;
}

/**
 * Resolves display product name, image URL, and brand name for an order row
 * using catalog maps first and embedded order serialization fields as fallback.
 */
export function resolveOrderDisplayProduct(
  order: {
    productId: string;
    productName?: string | null;
    productImage?: string | null;
    brandName?: string | null;
    product?: {
      name?: string;
      imageUrl?: string;
      brandId?: string | null;
      brand?: { id?: string; name?: string } | null;
    } | null;
  },
  catalogProduct?: {
    name?: string;
    imageUrl?: string;
    brandId?: string | null;
  } | null,
  catalogBrand?: { name?: string } | null,
): OrderProductDisplay {
  const rawName =
    catalogProduct?.name?.trim() ||
    order.product?.name?.trim() ||
    order.productName?.trim() ||
    '';
  const productName =
    rawName && rawName !== 'Shop Product'
      ? rawName
      : order.productId
        ? `Product Unavailable (#${order.productId})`
        : 'Product Unavailable';

  const productImage =
    catalogProduct?.imageUrl?.trim() ||
    order.productImage?.trim() ||
    order.product?.imageUrl?.trim() ||
    '';

  const rawBrand =
    catalogBrand?.name?.trim() ||
    order.product?.brand?.name?.trim() ||
    order.brandName?.trim() ||
    '';
  const brandName = rawBrand || '—';

  return { productName, productImage, brandName };
}

export type ResolvedSubmissionType = 'REVIEW' | 'RATING' | null;

/**
 * Resolves the user/mediator's actual submitted proof type (`submittedDealType`)
 * with graceful fallback to legacy `dealType` when `submittedDealType` is null.
 */
export function getFinalSubmissionType(order: {
  submittedDealType?: string | null;
  dealType?: string | null;
}): ResolvedSubmissionType {
  const rawSubmitted = (order.submittedDealType ?? '').trim().toUpperCase();
  if (rawSubmitted === 'REVIEW') return 'REVIEW';
  if (rawSubmitted === 'RATING') return 'RATING';
  const rawDeal = (order.dealType ?? '').trim().toLowerCase();
  if (rawDeal === 'review') return 'REVIEW';
  if (rawDeal === 'rating') return 'RATING';
  return null;
}

export function getFinalSubmissionTypeLabel(order: {
  submittedDealType?: string | null;
  dealType?: string | null;
}): 'Review' | 'Rating' | '—' {
  const resolved = getFinalSubmissionType(order);
  if (resolved === 'RATING') return 'Rating';
  if (resolved === 'REVIEW') return 'Review';
  return '—';
}

export function getFinalScreenshotLabel(order: {
  submittedDealType?: string | null;
  dealType?: string | null;
}): 'Review Screenshot' | 'Rating Screenshot' | 'Screenshot' {
  const resolved = getFinalSubmissionType(order);
  if (resolved === 'RATING') return 'Rating Screenshot';
  if (resolved === 'REVIEW') return 'Review Screenshot';
  return 'Screenshot';
}
