import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Check,
  CheckCircle2,
  Lock,
  RotateCcw,
  Send,
  ShoppingBag,
  XCircle,
} from 'lucide-react';
import { Card, Chip } from '../ui';
import {
  DualImageCrossfade,
  MorphingCTA,
  OdometerPrice,
  TiltCard,
  useFlyToCart,
} from '../motion';
import type { PriceRequest } from '../../data/products';
import { formatINR } from '../../lib/utils';

export interface RequestPriceCardProps {
  product: {
    id: string;
    name: string;
    imageUrl: string;
    category?: string;
    available?: number;
    status?: string;
    myRequest?: PriceRequest | null;
  };
  myRequest?: PriceRequest | null;
  viewerRole?: 'user' | 'mediator';
  requesting?: boolean;
  requestError?: string | null;
  onRequestPrice?: (productId: string) => void;
  onRetry?: (productId: string) => void;
  onPreload?: () => void;
  onAcceptAndBuy?: (
    product: RequestPriceCardProps['product'],
    request: PriceRequest,
  ) => void;
  onInspect?: (product: RequestPriceCardProps['product']) => void;
  className?: string;
}

/**
 * Private Quote (Price-on-Request) product card.
 * Strict privacy: never displays Brand name, Seller Commission, or Admin Profit.
 */
export function RequestPriceCard({
  product,
  myRequest,
  viewerRole = 'user',
  requesting = false,
  requestError = null,
  onRequestPrice,
  onRetry,
  onPreload,
  onAcceptAndBuy,
  onInspect,
  className = '',
}: RequestPriceCardProps) {
  const shouldReduceMotion = useReducedMotion();
  const { triggerFly } = useFlyToCart();
  const btnWrapRef = useRef<HTMLDivElement>(null);
  const [isOpeningLocal, setIsOpeningLocal] = useState(false);
  const [isRequestingLocal, setIsRequestingLocal] = useState(false);
  const openTimerRef = useRef<number | null>(null);
  const reqTimerRef = useRef<number | null>(null);
  const preloadedRef = useRef(false);

  useEffect(() => {
    if (!requesting && isRequestingLocal) {
      if (reqTimerRef.current) {
        window.clearTimeout(reqTimerRef.current);
        reqTimerRef.current = null;
      }
      setIsRequestingLocal(false);
    }
  }, [requesting, isRequestingLocal]);

  useEffect(() => {
    return () => {
      if (openTimerRef.current) window.clearTimeout(openTimerRef.current);
      if (reqTimerRef.current) window.clearTimeout(reqTimerRef.current);
    };
  }, []);

  const isBusyRequesting = requesting || isRequestingLocal;
  const activeRequest = myRequest ?? product.myRequest ?? null;
  const reqStatus = activeRequest?.status ?? null;
  const isSoldOut =
    (product.status ?? '').toLowerCase() === 'sold_out' ||
    (typeof product.available === 'number' && product.available <= 0);
  const categoryLabel = (product.category ?? '').trim();
  const ordersHref =
    viewerRole === 'mediator' ? '/mediator/orders' : '/user/orders';

  const triggerPreload = () => {
    if (preloadedRef.current || !onPreload) return;
    preloadedRef.current = true;
    onPreload();
  };

  const handleRequestClick = () => {
    if (isBusyRequesting) return;
    setIsRequestingLocal(true);
    reqTimerRef.current = window.setTimeout(() => {
      setIsRequestingLocal(false);
      reqTimerRef.current = null;
    }, 800);
    triggerFly(product.imageUrl, btnWrapRef.current);
    onRequestPrice?.(product.id);
  };

  const handleAcceptClick = () => {
    if (!activeRequest || isOpeningLocal) return;
    setIsOpeningLocal(true);
    openTimerRef.current = window.setTimeout(() => {
      setIsOpeningLocal(false);
      openTimerRef.current = null;
    }, 650);
    onAcceptAndBuy?.(product, activeRequest);
  };

  return (
    <TiltCard
      disabled={isSoldOut}
      cursorMode="request"
      className={`h-full ${className}`.trim()}
    >
      <motion.div
        layout={!shouldReduceMotion}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        onMouseEnter={triggerPreload}
        onTouchStart={triggerPreload}
        className="h-full"
      >
        <Card
          className="sv-product-card sv-product-card--qc h-full min-w-0"
          data-product-id={product.id}
          media={
            <div
              className="sv-product-media"
              data-cursor="request"
              onClick={onInspect ? () => onInspect(product) : undefined}
            >
              <DualImageCrossfade
                src={product.imageUrl}
                alt={product.name}
              />
              {categoryLabel && (
                <span className="sv-cat-float hidden sm:inline-flex">
                  {categoryLabel}
                </span>
              )}
              <span className="sv-por-glass-pill sv-glass">
                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Price on Request</span>
              </span>
              {isSoldOut && (
                <div className="sv-product-scrim">
                  <Chip tone="danger">Sold out</Chip>
                </div>
              )}
            </div>
          }
        >
          <div className="flex flex-col gap-2 flex-1 min-w-0">
            <h3 className="sv-product-title text-ink">
              <Link
                to={`/product/${encodeURIComponent(product.id)}`}
                className="text-inherit no-underline hover:text-accent"
              >
                {product.name}
              </Link>
            </h3>

            {categoryLabel && (
              <span className="sv-micro text-ink-tertiary truncate sm:hidden">
                {categoryLabel}
              </span>
            )}

            {!reqStatus && (
              <span className="sv-label font-semibold text-ink-secondary">
                Price on Request
              </span>
            )}

            {reqStatus === 'PENDING' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip tone="warning">Requested ✓ — Awaiting Admin Quote</Chip>
              </div>
            )}

            {reqStatus === 'QUOTED' && activeRequest && (
              <motion.div
                initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={
                  shouldReduceMotion
                    ? { duration: 0.16 }
                    : { type: 'spring', stiffness: 420, damping: 24 }
                }
                className="sv-private-quote-box sv-private-quote-box--pro"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-micro text-accent font-bold">
                    Your Private Offer
                  </span>
                  <Chip tone="success">Quoted</Chip>
                </div>
                <span className="sv-price-main text-accent">
                  <OdometerPrice
                    amount={activeRequest.quotedOfferPrice ?? 0}
                  />
                </span>
                {(activeRequest.quotedDealFee ?? 0) > 0 && (
                  <span className="sv-label text-ink-secondary tabular-nums">
                    Deal Fee: {formatINR(activeRequest.quotedDealFee ?? 0)} · Net:{' '}
                    {formatINR(
                      Math.max(
                        0,
                        (activeRequest.quotedOfferPrice ?? 0) -
                          (activeRequest.quotedDealFee ?? 0),
                      ),
                    )}
                  </span>
                )}
                {viewerRole === 'mediator' &&
                  typeof activeRequest.quotedMediatorCommission === 'number' &&
                  activeRequest.quotedMediatorCommission > 0 && (
                    <span className="sv-label font-semibold text-accent tabular-nums">
                      Your Commission:{' '}
                      {formatINR(activeRequest.quotedMediatorCommission)}
                    </span>
                  )}
                {activeRequest.adminNote && (
                  <span className="sv-micro text-ink-secondary">
                    Note: {activeRequest.adminNote}
                  </span>
                )}
              </motion.div>
            )}

            {reqStatus === 'ACCEPTED' && (
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone="success">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Order Placed</span>
                </Chip>
                <Link
                  to={ordersHref}
                  className="sv-label font-medium text-accent no-underline"
                >
                  View Orders
                </Link>
              </div>
            )}

            {reqStatus === 'REJECTED' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip tone="danger">
                  <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Request Declined</span>
                </Chip>
              </div>
            )}

            {requestError && (
              <div role="alert" className="flex flex-wrap items-center gap-2">
                <span className="sv-micro text-danger">{requestError}</span>
                {onRetry && (
                  <button
                    type="button"
                    onClick={() => onRetry(product.id)}
                    className="sv-micro font-medium text-accent bg-transparent border-0 p-0 cursor-pointer underline"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            <div ref={btnWrapRef} className="mt-auto pt-1 flex flex-col gap-1">
              {isSoldOut ? (
                <MorphingCTA
                  stateKey="sold-out"
                  label="Sold out"
                  variant="secondary"
                  disabled
                  className="sv-qc-cta"
                />
              ) : reqStatus === 'QUOTED' && activeRequest ? (
                <MorphingCTA
                  stateKey="quoted"
                  label="Accept & Buy Now"
                  loadingLabel="Opening..."
                  icon={<ShoppingBag className="w-4 h-4" aria-hidden="true" />}
                  variant="primary"
                  loading={isOpeningLocal}
                  cursorMode="request"
                  onMouseEnter={triggerPreload}
                  onTouchStart={triggerPreload}
                  onClick={handleAcceptClick}
                  className="sv-qc-cta"
                />
              ) : reqStatus === 'ACCEPTED' ? (
                <Link to={ordersHref} className="no-underline block w-full">
                  <MorphingCTA
                    stateKey="accepted"
                    label="View in Orders"
                    icon={<CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
                    variant="secondary"
                    className="sv-qc-cta"
                  />
                </Link>
              ) : reqStatus === 'REJECTED' ? (
                <MorphingCTA
                  stateKey="rejected"
                  label="Request Again"
                  loadingLabel="Sending..."
                  icon={<RotateCcw className="w-4 h-4" aria-hidden="true" />}
                  variant="ghost"
                  loading={isBusyRequesting}
                  onClick={handleRequestClick}
                  className="sv-qc-cta"
                />
              ) : reqStatus === 'PENDING' ? (
                <MorphingCTA
                  stateKey="pending"
                  label="Requested ✓"
                  icon={<Check className="w-4 h-4" aria-hidden="true" />}
                  variant="secondary"
                  disabled
                  className="sv-qc-cta"
                />
              ) : (
                <MorphingCTA
                  stateKey="idle"
                  label="Request This"
                  loadingLabel="Sending..."
                  icon={<Send className="w-4 h-4" aria-hidden="true" />}
                  variant="primary"
                  loading={isBusyRequesting}
                  cursorMode="request"
                  onClick={handleRequestClick}
                  className="sv-qc-cta"
                />
              )}
            </div>
          </div>
        </Card>
      </motion.div>
    </TiltCard>
  );
}
