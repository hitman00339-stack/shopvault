export interface PublicPriceInput {
  dealModel?: string | null;
  adminEarningType?: string | null;
  offerPrice?: number | null;
  dealFee?: number | null;
  actualPrice?: number | null;
}

function toPositiveFinite(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Single source of truth for publicly displayed product price.
 * Never subtracts actualPrice - offerPrice or offerPrice - dealFee.
 */
export function getPublicVisiblePrice(
  product: PublicPriceInput | null | undefined,
): number {
  const model = String(
    product?.dealModel || product?.adminEarningType || '',
  ).toUpperCase();
  const offer = toPositiveFinite(product?.offerPrice);
  const dealFee = toPositiveFinite(product?.dealFee);
  const actual = toPositiveFinite(product?.actualPrice);

  // Commission deal: user visible price is DEAL FEE (full refund model)
  if (model === 'COMMISSION') {
    if (dealFee > 0) return dealFee;
    if (offer > 0 && offer < actual) return offer; // legacy fallback
    return offer > 0 ? offer : 0;
  }

  // Margin / Fixed deal: user visible price is OFFER/SELLING price
  if (offer > 0) return offer;
  if (dealFee > 0) return dealFee;
  return 0;
}

export function getPublicMrp(
  product: PublicPriceInput | null | undefined,
): number {
  return toPositiveFinite(product?.actualPrice);
}

export function getPublicDiscountPercent(
  product: PublicPriceInput | null | undefined,
): number {
  const mrp = getPublicMrp(product);
  const price = getPublicVisiblePrice(product);
  if (mrp <= 0 || price <= 0 || price >= mrp) return 0;
  return Math.round(((mrp - price) / mrp) * 100);
}
