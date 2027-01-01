import { Link } from 'react-router-dom';
import { ShoppingBag } from 'lucide-react';
import { DualImageCrossfade, MorphingCTA, TiltCard } from '../motion';
import { Card, Chip } from '../ui';
import {
  getPublicDiscountPercent,
  getPublicMrp,
  getPublicVisiblePrice,
} from '../../lib/publicPrice';
import { formatINR } from '../../lib/utils';

export interface FixedProductCardItem {
  id: string;
  name: string;
  imageUrl: string;
  category?: string;
  description?: string;
  actualPrice?: number | null;
  offerPrice?: number | null;
  dealModel?: string | null;
  dealFee?: number | null;
  available: number;
  status?: string;
}

export interface FixedProductCardProps<T extends FixedProductCardItem = FixedProductCardItem> {
  product: T;
  onBuyNow?: (product: T) => void;
  onInspect?: (product: T) => void;
  className?: string;
}

/**
 * Direct-order Website Fixed Catalog card.
 * Displays ONLY: Product image, Product Name, subtle Category, Selling Price
 * (+ MRP strikethrough if > Selling Price), and Buy Now CTA.
 * Zero review/rating/slots/timer/sourcePlatform/URL/brand/commission fields.
 */
export function FixedProductCard<T extends FixedProductCardItem>({
  product,
  onBuyNow,
  onInspect,
  className = '',
}: FixedProductCardProps<T>) {
  const isOutOfStock =
    (product.status ?? '').toLowerCase() === 'sold_out' ||
    product.available <= 0;
  const rawSellingPrice = getPublicVisiblePrice(product);
  const sellingPrice = rawSellingPrice ?? 0;
  const mrpPrice = getPublicMrp(product);
  const showMrp = rawSellingPrice !== null && mrpPrice > sellingPrice && sellingPrice > 0;
  const discountPct = getPublicDiscountPercent(product);
  const cleanCategory = (product.category ?? '').trim();

  return (
    <TiltCard disabled={isOutOfStock} cursorMode="view" className="h-full w-full min-w-0">
      <Card
        className={`sv-product-card sv-product-card--qc h-full min-w-0 ${className}`.trim()}
        data-product-id={product.id}
        media={
          <div
            className="sv-product-media"
            data-cursor="view"
            onClick={onInspect ? () => onInspect(product) : undefined}
          >
            <DualImageCrossfade src={product.imageUrl} alt={product.name} />
            {cleanCategory && (
              <span className="sv-cat-float">{cleanCategory}</span>
            )}
            {isOutOfStock && (
              <div className="sv-product-scrim">
                <Chip tone="danger">Out of stock</Chip>
              </div>
            )}
          </div>
        }
      >
        <div className="flex flex-col gap-2 flex-1 min-w-0">
          <h3
            className="sv-product-title text-ink line-clamp-2 m-0"
          >
            {onInspect ? (
              <span
                onClick={() => onInspect(product)}
                className="cursor-pointer hover:text-accent"
              >
                {product.name}
              </span>
            ) : (
              <Link
                to={`/product/${encodeURIComponent(product.id)}`}
                className="text-inherit no-underline hover:text-accent"
              >
                {product.name}
              </Link>
            )}
          </h3>

          <div className="flex flex-wrap items-baseline gap-1.5 sm:gap-2 pt-0.5">
            <span className="sv-price-main text-accent tabular-nums">
              {formatINR(sellingPrice)}
            </span>
            {showMrp && (
              <span className="sv-micro text-ink-tertiary line-through tabular-nums">
                {formatINR(mrpPrice)}
              </span>
            )}
            {discountPct > 0 && (
              <span className="sv-discount-pill tabular-nums">
                {discountPct}% OFF
              </span>
            )}
          </div>

          <div className="mt-auto pt-1 sm:pt-2">
            <MorphingCTA
              stateKey={isOutOfStock ? 'out' : 'buy'}
              label={isOutOfStock ? 'Out of stock' : 'Buy Now'}
              icon={
                isOutOfStock ? undefined : (
                  <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                )
              }
              variant={isOutOfStock ? 'secondary' : 'primary'}
              disabled={isOutOfStock}
              onClick={() => onBuyNow?.(product)}
              cursorMode="view"
              className="sv-qc-cta"
            />
          </div>
        </div>
      </Card>
    </TiltCard>
  );
}
