export const formatINR = (amount: number): string => {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
};

export function calculateAdminOrderProfit(
  orderAmount: number,
  mediatorCommission: number,
  product?: {
    adminProfit?: number;
    adminEarningType?: string;
  },
): number {
  if (product?.adminEarningType === 'COMMISSION') {
    return Math.max(0, product.adminProfit ?? 0);
  }
  if (product?.adminProfit && product.adminProfit > 0) {
    return product.adminProfit;
  }
  return Math.max(0, orderAmount - mediatorCommission);
}
