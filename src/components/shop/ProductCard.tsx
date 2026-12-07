import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Clock, ExternalLink, Heart } from 'lucide-react';
import { Button, Card, Chip } from '../ui';
import { SourceBadge } from './SourceBadge';
import { formatINR } from '../../lib/api';
import { getCommissionRefundDisplay } from '../../lib/utils';
import type { Product } from '../../data/products';

const FIVE_HOURS_MINUS_ONE_SEC = 4 * 3600 + 59 * 60 + 59; // 04:59:59

function formatCountdownClock(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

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
  const shouldReduceMotion = useReducedMotion();
  const isSoldOut = product.status === 'sold_out' || product.available === 0;
  const isLowStock = !isSoldOut && product.available <= 5;
  const [secondsLeft, setSecondsLeft] = useState(FIVE_HOURS_MINUS_ONE_SEC);

  useEffect(() => {
    if (isSoldOut) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) =>
        prev <= 1 ? FIVE_HOURS_MINUS_ONE_SEC : prev - 1,
      );
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isSoldOut]);

  return (
    <motion.div
      whileHover={shouldReduceMotion || isSoldOut ? undefined : { scale: 1.02 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className="h-full"
    >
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

            {isLowStock ? (
              <Chip className="sv-hot-float sv-low-stock-badge">
                Only {product.available} left!
              </Chip>
            ) : !isSoldOut ? (
              <Chip className="sv-hot-float sv-chip--hot">HOT</Chip>
            ) : null}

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
          {/* Deal Category tag for Exchange / Empty Box */}
          {(product.dealCategory === 'EXCHANGE' ||
            product.dealCategory === 'EMPTY_BOX') && (
            <div>
              <Chip tone="info">
                {product.dealCategory === 'EXCHANGE'
                  ? 'Exchange Deal'
                  : 'Empty Box'}
              </Chip>
            </div>
          )}

          {/* Title */}
          <h3 className="sv-product-title text-ink">{product.name}</h3>

          {/* Stock & FOMO Countdown */}
          <div className="flex flex-col gap-1">
            <span className="sv-micro text-ink-secondary">
              {isSoldOut ? 'Out of stock' : `${product.available} slots left`}
            </span>
            {!isSoldOut && (
              <span className="sv-fomo-timer tabular-nums">
                <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Offer ends in {formatCountdownClock(secondsLeft)}</span>
              </span>
            )}
          </div>

          {/* Price */}
          <div className="flex flex-wrap items-baseline gap-2 pt-1">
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
              className="sv-card-ext-link"
            >
              <span>View product</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      </Card>
    </motion.div>
  );
}
