import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Lock } from 'lucide-react';
import { Button, Card, Chip } from '../ui';
import { DualImageCrossfade, TiltCard } from '../motion';
import { SourceBadge } from './SourceBadge';
import type { Product } from '../../data/products';
import { formatINR } from '../../lib/api';
import { getAuthToken } from '../../lib/apiClient';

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
  const isRequestOnly = product.pricingMode === 'REQUEST';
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
    (product.dealModel ?? product.adminEarningType) === 'COMMISSION';
  const netCost = isCommission
    ? Math.max(0, product.dealFee || 0)
    : Math.max(0, product.actualPrice - product.offerPrice);

  return (
    <TiltCard
      disabled={isSoldOut}
      cursorMode={isRequestOnly ? 'request' : 'view'}
      className="h-full"
    >
      <Card
        className={`sv-product-card h-full ${className}`.trim()}
        media={
          <div
            className="sv-product-media"
            data-cursor={isRequestOnly ? 'request' : 'view'}
          >
            <DualImageCrossfade src={product.imageUrl} alt={product.name} />

            <SourceBadge
              platform={product.sourcePlatform}
              overImage
              className="sv-source-float"
            />

            <div className="sv-stock-float">
              {isRequestOnly ? (
                <Chip tone="neutral" className="sv-glass font-semibold">
                  Price on Request
                </Chip>
              ) : (
                <span className={`sv-slot-badge ${slotBadgeClass}`}>
                  {stockText}
                </span>
              )}
            </div>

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
        <div className="flex flex-col gap-2 flex-1">
          <h3 className="sv-product-title text-ink">{product.name}</h3>

          {!isRequestOnly && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`sv-slot-badge ${slotBadgeClass}`}>
                {stockText}
              </span>
            </div>
          )}

          {isRequestOnly ? (
            <div className="pt-1">
              <Chip tone="info">Private Quote</Chip>
            </div>
          ) : (
            <div
              className={`flex flex-wrap items-baseline gap-2 pt-1 ${
                !isLoggedIn ? 'sv-price-blurred' : ''
              }`.trim()}
              aria-hidden={!isLoggedIn || undefined}
            >
              <span className="sv-h2 font-semibold text-accent tabular-nums">
                {formatINR(netCost)}
              </span>
              <span className="sv-micro text-ink-tertiary line-through tabular-nums">
                {formatINR(product.actualPrice)}
              </span>
            </div>
          )}

          <div className="mt-auto pt-2">
            {!isLoggedIn ? (
              <Link to="/signup" className="no-underline block w-full">
                <Button variant="primary" fullWidth>
                  {isRequestOnly ? 'Login to Request' : 'Register to Claim'}
                </Button>
              </Link>
            ) : isSoldOut ? (
              <Button variant="secondary" fullWidth disabled>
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
                    : { scale: 0.96 }
                }
                transition={{ duration: 0.14 }}
                onClick={handleBuyClick}
                className={`sv-btn sv-btn--primary sv-btn--full ${
                  isOpeningLocal ? 'sv-btn--opening' : ''
                }`.trim()}
              >
                {isOpeningLocal && (
                  <span className="sv-spinner" aria-hidden="true" />
                )}
                <span>
                  {isOpeningLocal
                    ? 'Opening...'
                    : isRequestOnly
                      ? 'Request This'
                      : 'Buy Now'}
                </span>
              </motion.button>
            )}
          </div>
        </div>
      </Card>
    </TiltCard>
  );
}
