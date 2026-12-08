import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Clock, ExternalLink, Heart } from 'lucide-react';
import { Button, Card, Chip } from '../ui';
import { SourceBadge } from './SourceBadge';
import { formatINR, loadSession } from '../../lib/api';
import type { Product } from '../../data/products';

function formatRemainingDuration(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const hms = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return days > 0 ? `${days}d ${hms}` : hms;
}

export interface ProductCardProps {
  product: Product;
  mediatorCommission?: number;
  ctaLabel?: string;
  saved?: boolean;
  onToggleSave?: (id: string) => void;
  onBuyNow?: (product: Product) => void;
  onInspect?: (product: Product) => void;
  isOpening?: boolean;
  className?: string;
}

export function ProductCard({
  product,
  mediatorCommission,
  ctaLabel,
  saved = false,
  onToggleSave,
  onBuyNow,
  onInspect,
  isOpening = false,
  className = '',
}: ProductCardProps) {
  const shouldReduceMotion = useReducedMotion();
  const isMediatorUser = (loadSession()?.role ?? '').toLowerCase() === 'mediator';
  const isSoldOut =
    (product.status ?? '').toLowerCase() === 'sold_out' ||
    product.available <= 0;
  const isLowStock = !isSoldOut && product.available <= 5;
  const slotBadgeClass = isSoldOut
    ? 'sv-slot-badge--out'
    : isLowStock
      ? 'sv-slot-badge--low'
      : 'sv-slot-badge--ok';
  const slotBadgeText = isSoldOut
    ? 'SOLD OUT'
    : isLowStock
      ? `ONLY ${product.available} LEFT!`
      : `${product.available} SLOTS LEFT`;
  const isCommission =
    (product.dealModel ?? product.adminEarningType) === 'COMMISSION';
  const netCost = isCommission
    ? Math.max(0, product.dealFee || 0)
    : Math.max(0, product.actualPrice - product.offerPrice);

  const [nowMs, setNowMs] = useState(() => Date.now());

  const dealEndTimestamp = product.dealEndsAt
    ? new Date(product.dealEndsAt).getTime()
    : NaN;
  const hasTimer = Number.isFinite(dealEndTimestamp);

  useEffect(() => {
    if (!hasTimer || isSoldOut) return;
    setNowMs(Date.now());
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [hasTimer, isSoldOut, product.dealEndsAt]);

  const remainingMs = hasTimer ? dealEndTimestamp - nowMs : 0;
  const isExpired = hasTimer && remainingMs <= 0;

  return (
    <motion.div
      whileHover={
        shouldReduceMotion || isSoldOut ? undefined : { scale: 1.02, y: -2 }
      }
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
        <div className="flex flex-col gap-1.5 sm:gap-2 flex-1">
          {/* Deal Category tag for Exchange / Empty Box */}
          {(product.dealCategory === 'EXCHANGE' ||
            product.dealCategory === 'EMPTY_BOX') && (
            <div className="hidden sm:block">
              <Chip tone="info">
                {product.dealCategory === 'EXCHANGE'
                  ? 'Exchange Deal'
                  : 'Empty Box'}
              </Chip>
            </div>
          )}

          {/* Title */}
          <h3 className="sv-product-title text-ink">{product.name}</h3>

          {/* High-Visibility Slot Availability Badge (Mobile & Desktop) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`sv-slot-badge ${slotBadgeClass}`}>
              {slotBadgeText}
            </span>
          </div>

          {/* Custom Deal Timer (hidden on mobile for compact Blinkit density) */}
          {!isSoldOut && hasTimer && (
            <div className="hidden sm:flex flex-col gap-1">
              <span
                className={`sv-fomo-timer tabular-nums ${
                  isExpired ? 'sv-fomo-timer--expired' : ''
                }`.trim()}
              >
                <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>
                  {isExpired
                    ? 'Offer Expired'
                    : `Offer ends in ${formatRemainingDuration(remainingMs)}`}
                </span>
              </span>
            </div>
          )}

          {/* Bold Price */}
          <div className="flex flex-wrap items-baseline gap-1.5 sm:gap-2 pt-0.5">
            <span className="sv-body sm:sv-h2 font-bold text-accent tabular-nums">
              {formatINR(netCost)}
            </span>
            <span className="sv-micro text-ink-tertiary line-through tabular-nums">
              {formatINR(product.actualPrice)}
            </span>
          </div>

          {/* Mediator-only Commission Badge (Strictly hidden from Users & non-mediators) */}
          {isMediatorUser && typeof mediatorCommission === 'number' && (
            <div className="pt-0.5">
              <Chip tone="success" className="font-semibold">
                Your Commission: {formatINR(mediatorCommission)}
              </Chip>
            </div>
          )}

          {/* Actions pinned at bottom */}
          <div className="mt-auto pt-1 sm:pt-2 flex flex-col gap-1">
            {isSoldOut ? (
              <Button variant="secondary" size="sm" fullWidth disabled>
                Sold out
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                fullWidth
                loading={isOpening}
                disabled={isOpening}
                onClick={() => onBuyNow?.(product)}
              >
                {isOpening
                  ? 'Loading...'
                  : (ctaLabel ?? (isMediatorUser ? 'Place Order' : 'Buy Now'))}
              </Button>
            )}

            <a
              href={product.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="sv-card-ext-link hidden sm:inline-flex"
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
