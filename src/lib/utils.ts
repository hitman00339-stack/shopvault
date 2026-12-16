export const formatINR = (amount: number): string => {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
};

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
  tone: 'warning' | 'danger' | 'success' | 'info' | 'neutral';
  label: string;
}

/**
 * Calculates days remaining in the 10-day review hold period using orderDate,
 * falling back to submittedAt when orderDate is unavailable.
 */
export function calculateReviewDaysLeft(order: {
  orderDate?: string;
  submittedAt: string;
}): number {
  const parsedOrderMs = order.orderDate
    ? new Date(order.orderDate).getTime()
    : NaN;
  const baseMs = Number.isFinite(parsedOrderMs)
    ? parsedOrderMs
    : new Date(order.submittedAt).getTime();
  return Math.ceil(
    (baseMs + 10 * 24 * 60 * 60 * 1000 - Date.now()) / (1000 * 60 * 60 * 24),
  );
}

/**
 * Returns the semantic chip tone and label for an order's 10-day review countdown.
 */
export function getReviewCountdownInfo(order: {
  orderDate?: string;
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
        label: 'Review Approved',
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
      tone: 'info',
      label: 'Review Submitted',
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
    submittedAt: string;
  },
  nowMs: number = Date.now(),
): TenDayProgress {
  const parsedOrderDate = order.orderDate
    ? new Date(`${order.orderDate.slice(0, 10)}T00:00:00`).getTime()
    : NaN;
  const fallbackMs = new Date(order.submittedAt).getTime();
  const baseMs = Number.isFinite(parsedOrderDate)
    ? parsedOrderDate
    : Number.isFinite(fallbackMs)
      ? fallbackMs
      : nowMs;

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
      brandId?: string;
      brand?: { id?: string; name?: string } | null;
    } | null;
  },
  catalogProduct?: {
    name?: string;
    imageUrl?: string;
    brandId?: string;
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
