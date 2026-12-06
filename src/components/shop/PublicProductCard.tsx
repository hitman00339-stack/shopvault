import { Link } from 'react-router-dom';
import { Button, Card } from '../ui';
import type { Product } from '../../data/products';
import { formatINR } from '../../lib/api';
import { getAuthToken } from '../../lib/apiClient';

export interface PublicProductCardProps {
  product: Product;
  brandLabel?: string;
  onBuyNow?: (product: Product) => void;
  className?: string;
}

export function PublicProductCard({
  product,
  brandLabel,
  onBuyNow,
  className = '',
}: PublicProductCardProps) {
  const isLoggedIn = Boolean(getAuthToken());
  const isSoldOut = product.status === 'sold_out' || product.available === 0;
  const badgeText =
    brandLabel ?? (product.sourcePlatform === 'amazon' ? 'AMZ' : 'FLK');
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

          <div className="sv-brand-float">
            <span className="sv-public-badge">{badgeText}</span>
          </div>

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
          <span className="sv-h2 font-semibold text-ink tabular-nums">
            {formatINR(product.offerPrice)}
          </span>
          <span className="sv-micro text-ink-tertiary line-through tabular-nums">
            {formatINR(product.actualPrice)}
          </span>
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
