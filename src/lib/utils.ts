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
