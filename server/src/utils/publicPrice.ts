export interface PublicPriceInput {
  catalogType?: string | null;
  pricingMode?: string | null;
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
 * Single source of truth for publicly displayed ShopVault product price.
 * Verified against live Postgres records & Admin ProductFormPage field semantics:
 * - pricingMode === 'REQUEST' -> null ("Price on Request")
 * - catalogType === 'FIXED'   -> offerPrice (direct Selling Price)
 * - dealModel === 'COMMISSION'-> dealFee when > 0, else offerPrice (full refund model; never subtract)
 * - dealModel === 'MARGIN'    -> actualPrice - offerPrice (ProductFormPage stores "User Cashback" in offerPrice)
 */
export function getPublicVisiblePrice(
  product: PublicPriceInput | null | undefined,
): number | null {
  if (!product) return 0;
  const pricingMode = String(product.pricingMode || '').toUpperCase();
  if (pricingMode === 'REQUEST') return null;

  const catalogType = String(product.catalogType || 'NORMAL').toUpperCase();
  const model = String(
    product.dealModel || product.adminEarningType || '',
  ).toUpperCase();
  const offer = toPositiveFinite(product.offerPrice);
  const dealFee = toPositiveFinite(product.dealFee);
  const actual = toPositiveFinite(product.actualPrice);

  if (catalogType === 'FIXED') {
    return offer > 0 ? offer : 0;
  }

  if (model === 'COMMISSION') {
    if (dealFee > 0) return dealFee;
    return offer > 0 ? offer : 0;
  }

  // Normal MARGIN deal: offerPrice stores Admin's "User Cashback (₹)".
  if (actual > 0 && offer > 0 && offer < actual) {
    return Math.max(0, actual - offer);
  }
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
  if (price === null || mrp <= 0 || price <= 0 || price >= mrp) return 0;
  return Math.round(((mrp - price) / mrp) * 100);
}
