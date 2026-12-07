export const formatINR = (amount: number): string => {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
};

export interface OrderFinances {
  sellerPaysAdmin: number;
  userPayout: number;
  mediatorPayout: number;
  adminProfit: number;
}

/**
 * Computes exact per-order financial breakdown across Margin and Commission deals.
 */
export function calculateOrderFinances(
  order: { orderAmount: number },
  product?: {
    dealModel?: string;
    adminEarningType?: string;
    offerPrice?: number;
    sellerCommission?: number;
    sellerDealAmount?: number;
  },
  mediatorCommission = 0,
): OrderFinances {
  const isCommission =
    (product?.dealModel ?? product?.adminEarningType) === 'COMMISSION';

  // What the seller pays the Admin
  const sellerPaysAdmin = isCommission
    ? order.orderAmount + (product?.sellerCommission ?? 0)
    : (product?.sellerDealAmount ?? 0);

  // What the Admin pays the User
  const userPayout = isCommission
    ? order.orderAmount
    : order.orderAmount - (product?.offerPrice ?? 0);

  // What the Admin pays the Mediator
  const mediatorPayout = isCommission ? mediatorCommission : mediatorCommission;

  // Admin's Net Profit
  const adminProfit = sellerPaysAdmin - (userPayout + mediatorPayout);

  return {
    sellerPaysAdmin,
    userPayout,
    mediatorPayout,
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
  },
): number {
  return calculateOrderFinances({ orderAmount }, product, mediatorCommission)
    .adminProfit;
}
