import { ExternalLink, Heart } from 'lucide-react';
import { Button, Card, Chip } from '../ui';
import { SourceBadge } from './SourceBadge';
import { formatINR } from '../../lib/api';
import type { Product } from '../../data/products';

export interface ProductCardProps {
  product: Product;
  saved?: boolean;
  onToggleSave?: (id: string) => void;
  onBuyNow?: (product: Product) => void;
  onInspect?: (product: Product) => void;
  className?: string;
}

export function ProductCard({
  product,
  saved = false,
  onToggleSave,
  onBuyNow,
  onInspect,
  className = '',
}: ProductCardProps) {
  const isSoldOut = product.status === 'sold_out' || product.available === 0;

  return (
    <Card
      className={`sv-product-card ${className}`.trim()}
      media={
        <div
          className="sv-product-media"
          onClick={onInspect ? () => onInspect(product) : undefined}
        >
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

          {!isSoldOut && (
            <Chip className="sv-hot-float sv-chip--hot">HOT</Chip>
          )}

          {onToggleSave && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSave(product.id);
              }}
              aria-label={
                saved
                  ? `Remove ${product.name} from saved`
                  : `Save ${product.name}`
              }
              aria-pressed={saved}
              className={`sv-heart-float sv-glass ${
                saved ? 'sv-heart-float--saved' : ''
              }`.trim()}
            >
              <Heart
                className="w-4 h-4"
                fill={saved ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            </button>
          )}

          {isSoldOut && (
            <div className="sv-product-scrim">
              <Chip tone="danger">Sold out</Chip>
            </div>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-2 flex-1">
        {/* Title in Label bold */}
        <h3 className="sv-product-title text-ink">{product.name}</h3>

        {/* Subtle availability caption */}
        <span className="sv-micro text-ink-secondary">
          {isSoldOut ? 'Out of stock' : `${product.available} left`}
        </span>

        {/* Price: Full Refund for Commission deals, or Offer Price + MRP for Margin deals */}
        <div className="flex flex-wrap items-baseline gap-2 pt-1">
          {(product.dealModel ?? product.adminEarningType) === 'COMMISSION' ? (
            <>
              <span className="sv-h2 font-semibold text-accent">
                Get Full Refund
              </span>
              <span className="sv-micro text-ink-secondary">
                Order {formatINR(product.actualPrice)}
              </span>
            </>
          ) : (
            <>
              <span className="sv-h2 font-semibold text-ink">
                {formatINR(product.offerPrice)}
              </span>
              <span className="sv-micro text-ink-tertiary line-through">
                {formatINR(product.actualPrice)}
              </span>
            </>
          )}
        </div>

        {/* Actions pinned at bottom */}
        <div className="mt-auto pt-2 flex flex-col gap-1">
          {isSoldOut ? (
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

          <a
            href={product.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="sv-tap-link justify-center gap-1 sv-label text-ink-secondary no-underline"
          >
            <span>Order link</span>
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>
      </div>
    </Card>
  );
}
