import { Link } from 'react-router-dom';
import { Button, Card } from '../ui';
import { SourceBadge } from './SourceBadge';
import type { Product } from '../../data/products';
import { formatINR } from '../../lib/api';
import { getAuthToken } from '../../lib/apiClient';
import { getCommissionRefundDisplay } from '../../lib/utils';

export interface PublicProductCardProps {
  product: Product;
  onBuyNow?: (product: Product) => void;
  className?: string;
}

export function PublicProductCard({
  product,
  onBuyNow,
  className = '',
}: PublicProductCardProps) {
  const isLoggedIn = Boolean(getAuthToken());
  const isSoldOut = product.status === 'sold_out' || product.available === 0;
  const stockText = isSoldOut ? 'Sold out' : `${product.available} left`;

  return (
    <Card
      className={`sv-product-card ${className}`.trim()}
      media={
        <div className="sv-product-media">
          <img
            src={product.imageUrl}
            alt={product.name}
            loading="lazy"
            decoding="async"
          />

          <SourceBadge
            platform={product.sourcePlatform}
            overImage
            className="sv-source-float"
          />

          <div className="sv-stock-float">
            <span
              className={`sv-public-badge ${
                isSoldOut ? 'sv-public-badge--soldout' : 'sv-public-badge--stock'
              }`}
            >
              {stockText}
            </span>
          </div>

          {!isLoggedIn && (
            <div className="sv-public-lock-overlay">
              <Link
                to="/signup"
                className="sv-public-unlock-pill"
                aria-label={`Register to unlock ${product.name}`}
              >
                <span aria-hidden="true">🔒</span>
                <span>Register to Unlock</span>
              </Link>
            </div>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-2 flex-1">
        <h3 className="sv-product-title text-ink">{product.name}</h3>

        <div
          className={`flex flex-wrap items-baseline gap-2 pt-1 ${
            !isLoggedIn ? 'sv-price-blurred' : ''
          }`.trim()}
          aria-hidden={!isLoggedIn || undefined}
        >
          {(product.dealModel ?? product.adminEarningType) === 'COMMISSION' ? (
            (() => {
              const refund = getCommissionRefundDisplay(product);
              return (
                <div className="flex flex-col gap-0.5">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="sv-h2 font-semibold text-accent tabular-nums">
                      {refund.headline}
                    </span>
                    <span className="sv-micro text-ink-secondary tabular-nums">
                      Order {formatINR(product.actualPrice)}
                    </span>
                  </div>
                  {refund.dealFee > 0 && (
                    <span className="sv-micro text-ink-secondary tabular-nums">
                      ({formatINR(refund.dealFee)} fee deducted)
                    </span>
                  )}
                </div>
              );
            })()
          ) : (
            <>
              <span className="sv-h2 font-semibold text-ink tabular-nums">
                {formatINR(product.offerPrice)}
              </span>
              <span className="sv-micro text-ink-tertiary line-through tabular-nums">
                {formatINR(product.actualPrice)}
              </span>
            </>
          )}
        </div>

        <div className="mt-auto pt-2">
          {!isLoggedIn ? (
            <Link to="/signup" className="no-underline block w-full">
              <Button variant="primary" fullWidth>
                Register to Claim
              </Button>
            </Link>
          ) : isSoldOut ? (
            <Button variant="secondary" fullWidth disabled>
              Sold out
            </Button>
          ) : (
            <Button
              variant="primary"
              fullWidth
              onClick={() => onBuyNow?.(product)}
            >
              Buy Now
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
