import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Clock, ExternalLink, Heart } from 'lucide-react';
import { Button, Card, Chip } from '../ui';
import { DualImageCrossfade, TiltCard } from '../motion';
import { SourceBadge } from './SourceBadge';
import { formatINR } from '../../lib/api';
import { buildDealProductOrderUrl } from '../../lib/dealProductUrl';
import {
  getPublicDiscountPercent,
  getPublicMrp,
  getPublicVisiblePrice,
} from '../../lib/publicPrice';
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
  showCommission?: boolean;
  ctaLabel?: string;
  saved?: boolean;
  onToggleSave?: (id: string) => void;
  onBuyNow?: (product: Product) => void;
  onPreload?: (product: Product) => void;
  onInspect?: (product: Product) => void;
  isOpening?: boolean;
  className?: string;
}

export function ProductCard({
  product,
  mediatorCommission,
  showCommission = false,
  ctaLabel,
  saved = false,
  onToggleSave,
  onBuyNow,
  onPreload,
  onInspect,
  isOpening = false,
  className = '',
}: ProductCardProps) {
  const shouldReduceMotion = useReducedMotion();
  const [isOpeningLocal, setIsOpeningLocal] = useState(false);
  const openingTimerRef = useRef<number | null>(null);
  const preloadedRef = useRef(false);
  const opening = isOpening || isOpeningLocal;

  useEffect(() => {
    if (!isOpening && isOpeningLocal) {
      if (openingTimerRef.current) {
        window.clearTimeout(openingTimerRef.current);
        openingTimerRef.current = null;
      }
      setIsOpeningLocal(false);
    }
  }, [isOpening, isOpeningLocal]);

  useEffect(() => {
    return () => {
      if (openingTimerRef.current) {
        window.clearTimeout(openingTimerRef.current);
      }
    };
  }, []);

  const triggerPreload = () => {
    if (preloadedRef.current || !onPreload) return;
    preloadedRef.current = true;
    onPreload(product);
  };

  const handleBuyClick = () => {
    if (opening) return;
    setIsOpeningLocal(true);
    openingTimerRef.current = window.setTimeout(() => {
      setIsOpeningLocal(false);
      openingTimerRef.current = null;
    }, 650);
    onBuyNow?.(product);
  };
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
    String(product.dealModel ?? product.adminEarningType ?? '').toUpperCase() ===
    'COMMISSION';
  const rawVisiblePrice = getPublicVisiblePrice(product);
  const isPriceOnRequest = rawVisiblePrice === null;
  const visiblePrice = rawVisiblePrice ?? 0;
  const actualPrice = getPublicMrp(product);
  const hasMrpDiscount =
    !isPriceOnRequest &&
    actualPrice > visiblePrice &&
    actualPrice > 0 &&
    visiblePrice > 0;
  const discountPct = isPriceOnRequest ? 0 : getPublicDiscountPercent(product);
  const dealBadge =
    product.dealCategory === 'EXCHANGE'
      ? { label: 'Exchange', cls: 'sv-deal-badge--warning' }
      : product.dealCategory === 'EMPTY_BOX'
        ? { label: 'Empty Box', cls: 'sv-deal-badge--info' }
        : { label: 'Standard', cls: 'sv-deal-badge--standard' };
  const dealTypeLabel =
    product.dealType === 'both'
      ? 'Review + Rating'
      : product.dealType === 'rating'
        ? 'Rating'
        : 'Review';
  const dealFee =
    !isCommission && Number(product.dealFee ?? 0) > 0
      ? Number(product.dealFee)
      : 0;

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
    <TiltCard disabled={isSoldOut} cursorMode="view" className="h-full">
      <div
        className="h-full"
        onMouseEnter={triggerPreload}
        onTouchStart={triggerPreload}
      >
      <Card
        className={`sv-product-card sv-product-card--qc h-full ${className}`.trim()}
        data-product-id={product.id}
        media={
          <div
            className="sv-product-media"
            data-cursor="view"
            onClick={onInspect ? () => onInspect(product) : undefined}
          >
            <DualImageCrossfade src={product.imageUrl} alt={product.name} />

            <SourceBadge
              platform={product.sourcePlatform}
              overImage
              className="sv-source-float"
            />

            {isLowStock ? (
              <Chip
                className={`${
                  onToggleSave ? 'sv-hot-bottom-float' : 'sv-hot-float'
                } sv-low-stock-badge`}
              >
                Only {product.available} left!
              </Chip>
            ) : !isSoldOut ? (
              <Chip
                className={`${
                  onToggleSave ? 'sv-hot-bottom-float' : 'sv-hot-float'
                } sv-chip--hot`}
              >
                HOT
              </Chip>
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
        <div className="flex flex-col gap-2 flex-1 min-w-0">
          <div className="sv-meta-row">
            <span className={`sv-deal-badge ${dealBadge.cls}`}>
              {dealBadge.label}
            </span>
            <span className="sv-type-chip">{dealTypeLabel}</span>
          </div>

          <h3 className="sv-product-title text-ink">
            <Link
              to={`/product/${encodeURIComponent(product.id)}`}
              className="text-inherit no-underline hover:text-accent"
            >
              {product.name}
            </Link>
          </h3>

          {product.category && (
            <span className="sv-micro text-ink-tertiary truncate">
              {product.category}
            </span>
          )}

          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className={`sv-slot-badge ${slotBadgeClass}`}>
              {slotBadgeText}
            </span>
            {!isSoldOut && hasTimer && (
              <span
                className={`sv-timer-pill tabular-nums ${
                  isExpired ? 'sv-timer-pill--expired' : ''
                }`.trim()}
              >
                <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>
                  {isExpired
                    ? 'Expired'
                    : formatRemainingDuration(remainingMs)}
                </span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-baseline gap-1.5 sm:gap-2 pt-0.5 min-w-0">
            <span className="sv-price-main text-accent tabular-nums">
              {isPriceOnRequest ? 'Price on Request' : formatINR(visiblePrice)}
            </span>
            {hasMrpDiscount && (
              <span className="sv-micro text-ink-tertiary line-through tabular-nums">
                {formatINR(actualPrice)}
              </span>
            )}
            {discountPct > 0 && (
              <span className="sv-discount-pill tabular-nums">
                {discountPct}% OFF
              </span>
            )}
          </div>

          {dealFee > 0 && (
            <span className="sv-deal-fee-chip tabular-nums">
              Deal Fee: {formatINR(dealFee)}
            </span>
          )}

          {showCommission && typeof mediatorCommission === 'number' && (
            <div className="pt-0.5">
              <Chip tone="success" className="font-semibold">
                Your Commission: {formatINR(mediatorCommission)}
              </Chip>
            </div>
          )}

          <div className="mt-auto pt-1 sm:pt-2 flex flex-col gap-1">
            {isSoldOut ? (
              <Button variant="secondary" fullWidth disabled className="sv-qc-cta">
                Sold out
              </Button>
            ) : (
              <motion.button
                type="button"
                disabled={opening}
                aria-busy={opening || undefined}
                whileTap={
                  shouldReduceMotion || opening ? undefined : { scale: 0.98 }
                }
                transition={{ duration: 0.14 }}
                onClick={handleBuyClick}
                className={`sv-btn sv-btn--primary sv-btn--full sv-qc-cta ${
                  opening ? 'sv-btn--opening' : ''
                }`.trim()}
              >
                {opening && <span className="sv-spinner" aria-hidden="true" />}
                <span>{opening ? 'Opening...' : (ctaLabel ?? 'Buy Now')}</span>
              </motion.button>
            )}

            {(() => {
              const orderUrl = buildDealProductOrderUrl(product);
              if (!orderUrl) return null;
              return (
                <a
                  href={orderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sv-card-ext-link inline-flex"
                >
                  <span>Open Deal</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              );
            })()}
          </div>
        </div>
      </Card>
      </div>
    </TiltCard>
  );
}
