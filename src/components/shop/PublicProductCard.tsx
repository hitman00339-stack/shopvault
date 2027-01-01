import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ExternalLink, Lock } from 'lucide-react';
import { Button, Card, Chip } from '../ui';
import { DualImageCrossfade, TiltCard } from '../motion';
import { SourceBadge } from './SourceBadge';
import type { Product } from '../../data/products';
import { formatINR } from '../../lib/api';
import { getAuthToken } from '../../lib/apiClient';
import { buildDealProductOrderUrl } from '../../lib/dealProductUrl';
import {
  getPublicDiscountPercent,
  getPublicMrp,
  getPublicVisiblePrice,
} from '../../lib/publicPrice';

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
  const shouldReduceMotion = useReducedMotion();
  const [isOpeningLocal, setIsOpeningLocal] = useState(false);
  const openingTimerRef = useRef<number | null>(null);
  const isLoggedIn = Boolean(getAuthToken());

  useEffect(() => {
    return () => {
      if (openingTimerRef.current) window.clearTimeout(openingTimerRef.current);
    };
  }, []);

  const handleBuyClick = () => {
    if (isOpeningLocal) return;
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
  const stockText = isSoldOut
    ? 'SOLD OUT'
    : isLowStock
      ? `ONLY ${product.available} LEFT`
      : `${product.available} SLOTS LEFT`;
  const isCommission =
    String(product.dealModel ?? product.adminEarningType ?? '').toUpperCase() ===
    'COMMISSION';
  const rawVisiblePrice = getPublicVisiblePrice(product);
  const isPriceOnRequest = rawVisiblePrice === null;
  const visiblePrice = rawVisiblePrice ?? 0;
  const mrpPrice = getPublicMrp(product);
  const hasMrpDiscount =
    !isPriceOnRequest &&
    mrpPrice > visiblePrice &&
    mrpPrice > 0 &&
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
  const dealFee = !isCommission && Number(product.dealFee ?? 0) > 0 ? Number(product.dealFee) : 0;
  const orderUrl = isLoggedIn ? buildDealProductOrderUrl(product) : '';

  return (
    <TiltCard disabled={isSoldOut} cursorMode="view" className="h-full">
      <Card
        className={`sv-product-card sv-product-card--qc h-full ${className}`.trim()}
        data-product-id={product.id}
        media={
          <div className="sv-product-media" data-cursor="view">
            <DualImageCrossfade src={product.imageUrl} alt={product.name} />

            <SourceBadge
              platform={product.sourcePlatform}
              overImage
              className="sv-source-float"
            />

            <div className="sv-stock-float">
              <span className={`sv-deal-badge ${dealBadge.cls}`}>
                {dealBadge.label}
              </span>
            </div>

            {isLoggedIn && discountPct > 0 && !isSoldOut && (
              <span className="sv-discount-float tabular-nums">
                {discountPct}% OFF
              </span>
            )}

            {!isLoggedIn && (
              <div className="sv-public-lock-overlay flex-col gap-2">
                <Chip tone="neutral" className="sv-glass font-semibold">
                  <Lock className="w-3 h-3" aria-hidden="true" />
                  <span>Protected</span>
                </Chip>
                <Link
                  to="/signup"
                  className="sv-public-unlock-pill"
                  aria-label={`Register to unlock ${product.name}`}
                >
                  <span>Register to Unlock</span>
                </Link>
              </div>
            )}
          </div>
        }
      >
        <div className="flex flex-col gap-2 flex-1 min-w-0">
          <div className="sv-meta-row">
            <span className={`sv-slot-badge ${slotBadgeClass}`}>
              {stockText}
            </span>
            {isLoggedIn && <span className="sv-type-chip">{dealTypeLabel}</span>}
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

          <div
            className={`flex flex-wrap items-baseline gap-1.5 sm:gap-2 pt-0.5 ${
              !isLoggedIn ? 'sv-price-blurred' : ''
            }`.trim()}
            aria-hidden={!isLoggedIn || undefined}
          >
            <span className="sv-price-main text-accent tabular-nums">
              {isPriceOnRequest ? 'Price on Request' : formatINR(visiblePrice)}
            </span>
            {hasMrpDiscount && (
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

          {isLoggedIn && dealFee > 0 && (
            <span className="sv-deal-fee-chip tabular-nums">
              Deal Fee: {formatINR(dealFee)}
            </span>
          )}

          <div className="mt-auto pt-2 flex flex-col gap-1.5">
            {!isLoggedIn ? (
              <Link to="/signup" className="no-underline block w-full">
                <Button variant="primary" fullWidth className="sv-qc-cta">
                  Register to Claim
                </Button>
              </Link>
            ) : isSoldOut ? (
              <Button variant="secondary" fullWidth disabled className="sv-qc-cta">
                Sold out
              </Button>
            ) : (
              <motion.button
                type="button"
                disabled={isOpeningLocal}
                aria-busy={isOpeningLocal || undefined}
                whileTap={
                  shouldReduceMotion || isOpeningLocal
                    ? undefined
                    : { scale: 0.98 }
                }
                transition={{ duration: 0.14 }}
                onClick={handleBuyClick}
                className={`sv-btn sv-btn--primary sv-btn--full sv-qc-cta ${
                  isOpeningLocal ? 'sv-btn--opening' : ''
                }`.trim()}
              >
                {isOpeningLocal && (
                  <span className="sv-spinner" aria-hidden="true" />
                )}
                <span>{isOpeningLocal ? 'Opening...' : 'Buy Now'}</span>
              </motion.button>
            )}

            {orderUrl && (
              <a
                href={orderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="sv-card-ext-link inline-flex"
              >
                <span>Open Deal</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </Card>
    </TiltCard>
  );
}
