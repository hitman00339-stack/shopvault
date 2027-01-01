import { lazy, Suspense, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  Copy,
  Lock,
  Moon,
  Share2,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { DualImageCrossfade } from '../../components/motion';
import { SourceBadge } from '../../components/shop/SourceBadge';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Logo,
  Skeleton,
  Toast,
} from '../../components/ui';
import { fetchProductById, formatINR } from '../../lib/api';
import { getAuthToken } from '../../lib/apiClient';
import { buildProductShareUrl } from '../../lib/constants';
import {
  getPublicDiscountPercent,
  getPublicMrp,
  getPublicVisiblePrice,
} from '../../lib/publicPrice';
import { useTheme } from '../../lib/theme';

const BuyNowSheet = lazy(() =>
  import('../../components/shop/BuyNowSheet').then((m) => ({
    default: m.BuyNowSheet,
  })),
);

/**
 * Canonical public product deep-link page (/product/:id).
 * Mobile-first, token-only UI with crisp offer/MRP hierarchy, non-overlapping
 * badge bar, copyable product ID, and sticky glass bottom CTA.
 * Preserves strict privacy rules: never exposes Brand, Mediator, Admin Profit,
 * or Seller Commission.
 */
export function PublicProductDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();
  const isLoggedIn = Boolean(getAuthToken());

  const [copied, setCopied] = useState(false);
  const [idCopied, setIdCopied] = useState(false);
  const [titleExpanded, setTitleExpanded] = useState(false);
  const [buySheetOpen, setBuySheetOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const { data: product, isLoading, isError, refetch } = useQuery({
    queryKey: ['public-product', id],
    queryFn: () => fetchProductById(id),
    enabled: Boolean(id.trim()),
    staleTime: 5 * 60 * 1000,
  });

  const shareUrl = id ? buildProductShareUrl(id) : '';

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setToast('Product link copied!');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setToast(shareUrl);
    }
  };

  const handleCopyProductId = async () => {
    if (!product?.id) return;
    try {
      await navigator.clipboard.writeText(product.id);
      setIdCopied(true);
      setToast('Product ID copied!');
      window.setTimeout(() => setIdCopied(false), 2000);
    } catch {
      setToast(product.id);
    }
  };

  const handleShareWhatsApp = () => {
    if (!shareUrl || !product) return;
    const text = `Check out ${product.name} on ShopVault:\n${shareUrl}`;
    window.open(
      `https://wa.me/?text=${encodeURIComponent(text)}`,
      '_blank',
      'noopener,noreferrer',
    );
  };

  const isFixedCatalog = product?.catalogType === 'FIXED';
  const isRequestOnly = product?.pricingMode === 'REQUEST';
  const isCommission = Boolean(
    product &&
      String(product.dealModel ?? product.adminEarningType ?? '').toUpperCase() ===
        'COMMISSION',
  );
  const offerPrice = isRequestOnly ? 0 : (getPublicVisiblePrice(product) ?? 0);
  const actualPrice = isRequestOnly ? 0 : getPublicMrp(product);
  const hasMrpDiscount =
    !isRequestOnly &&
    actualPrice > offerPrice &&
    actualPrice > 0 &&
    offerPrice > 0;
  const discountPct = isRequestOnly ? 0 : getPublicDiscountPercent(product);
  const dealFee =
    product && !isRequestOnly && !isCommission && Number(product.dealFee ?? 0) > 0
      ? Number(product.dealFee)
      : 0;
  const availableUnits = Math.max(0, Number(product?.available ?? 0) || 0);
  const isOutOfStock =
    (product?.status ?? '').toLowerCase() === 'sold_out' || availableUnits <= 0;
  const showTitleToggle = Boolean(product && product.name.trim().length > 100);
  const dealCategoryLabel =
    product?.dealCategory === 'EXCHANGE'
      ? 'Exchange Deal'
      : product?.dealCategory === 'EMPTY_BOX'
        ? 'Empty Box'
        : 'Standard Deal';
  const dealTypeLabel =
    product?.dealType === 'both'
      ? 'Review + Rating'
      : product?.dealType === 'rating'
        ? 'Rating'
        : 'Review';

  const fadeUp = (delay = 0) =>
    shouldReduceMotion
      ? {
          initial: { opacity: 0 },
          animate: { opacity: 1 },
          transition: { duration: 0.2, delay },
        }
      : {
          initial: { opacity: 0, y: 8 },
          animate: { opacity: 1, y: 0 },
          transition: {
            duration: 0.28,
            delay,
            ease: [0.2, 0.8, 0.2, 1] as const,
          },
        };

  return (
    <div className="min-h-dvh bg-canvas text-ink flex flex-col">
      <header className="sv-glass sv-pdp-header">
        <div className="sv-pdp-header-inner">
          <div className="flex items-center gap-1 sm:gap-2 min-w-0">
            <Link
              to={isLoggedIn ? '/user/discover' : '/'}
              className="sv-pdp-back-btn sv-label"
              aria-label="Back to marketplace"
            >
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
              <span className="hidden sm:inline">Marketplace</span>
            </Link>
            <Link
              to="/"
              className="no-underline text-ink shrink-0"
              aria-label="ShopVault home"
            >
              <Logo size="sm" />
            </Link>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggle}
              className="sv-pdp-icon-action"
              aria-label={
                theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
              }
            >
              {theme === 'dark' ? (
                <Sun className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Moon className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
            {!isLoggedIn && (
              <Link to="/signup" className="no-underline shrink-0">
                <Button variant="primary" size="sm" className="min-h-11 px-3">
                  Register
                </Button>
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="sv-pdp-main">
        {isLoading ? (
          <Card className="p-4 sm:p-6 sv-pdp-grid">
            <Skeleton variant="card" />
            <div className="flex flex-col gap-3">
              <Skeleton variant="pill" />
              <Skeleton variant="heading" />
              <Skeleton variant="text" />
              <Skeleton variant="card" />
            </div>
          </Card>
        ) : isError || !product ? (
          <EmptyState
            title="Product not found"
            description="This product link may be inactive or unavailable."
            action={{
              label: isError ? 'Retry' : 'Browse Marketplace',
              onClick: () => {
                if (isError) void refetch();
                else window.location.assign('/');
              },
            }}
          />
        ) : (
          <div className="sv-pdp-grid">
            {/* Hero Image — clean frame, zero overlapping badges inside */}
            <motion.div className="sv-pdp-media-wrap" {...fadeUp(0)}>
              <div className="sv-pdp-media">
                <DualImageCrossfade src={product.imageUrl} alt={product.name} />
              </div>
            </motion.div>

            {/* Right / Stacked Info Column */}
            <div className="flex flex-col gap-4 min-w-0">
              {/* Non-overlapping Badge Bar */}
              <motion.div className="sv-pdp-badges" {...fadeUp(0.04)}>
                {!isFixedCatalog && (
                  <SourceBadge platform={product.sourcePlatform} />
                )}
                {product.category && (
                  <Chip tone="neutral">{product.category}</Chip>
                )}
                {!isFixedCatalog && (
                  <Chip
                    tone={
                      product.dealCategory === 'EXCHANGE'
                        ? 'warning'
                        : product.dealCategory === 'EMPTY_BOX'
                          ? 'info'
                          : 'success'
                    }
                  >
                    {dealCategoryLabel}
                  </Chip>
                )}
                {!isFixedCatalog && (
                  <span className="sv-type-chip">{dealTypeLabel}</span>
                )}
                {!isRequestOnly && discountPct > 0 && (
                  <span className="sv-pdp-discount-chip">
                    {discountPct}% OFF
                  </span>
                )}
                {isRequestOnly && (
                  <Chip tone="neutral">
                    <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>Price on Request</span>
                  </Chip>
                )}
                {isCommission && !isRequestOnly && (
                  <Chip tone="success">Full Refund Deal</Chip>
                )}
              </motion.div>

              {/* Title */}
              <motion.div className="flex flex-col gap-1" {...fadeUp(0.07)}>
                <h1
                  className={`sv-pdp-title ${
                    showTitleToggle && !titleExpanded
                      ? 'sv-pdp-title--clamped'
                      : ''
                  }`.trim()}
                >
                  {product.name}
                </h1>
                {showTitleToggle && (
                  <button
                    type="button"
                    className="sv-pdp-toggle-title"
                    onClick={() => setTitleExpanded((prev) => !prev)}
                    aria-expanded={titleExpanded}
                  >
                    {titleExpanded ? 'Show less' : 'Show full title'}
                  </button>
                )}
              </motion.div>

              {/* Crisp Price Card (never blurred) */}
              <motion.section
                className="sv-pdp-price-card"
                aria-label="Product pricing"
                {...fadeUp(0.1)}
              >
                {isRequestOnly ? (
                  <div className="flex flex-col gap-1">
                    <span className="sv-micro text-ink-secondary">Price</span>
                    <span className="sv-pdp-offer-price sv-pdp-offer-price--neutral">
                      Price on Request
                    </span>
                    <p className="sv-label text-ink-secondary m-0">
                      Open Fixed Store to request your private quote from Admin.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <span className="sv-micro text-ink-secondary">
                      Offer Price
                    </span>
                    <div className="sv-pdp-offer-row">
                      <span className="sv-pdp-offer-price">
                        {formatINR(offerPrice)}
                      </span>
                      {hasMrpDiscount && (
                        <span
                          className="sv-pdp-mrp"
                          aria-label={`Original price ${formatINR(actualPrice)}`}
                        >
                          {formatINR(actualPrice)}
                        </span>
                      )}
                      {discountPct > 0 && (
                        <span className="sv-pdp-discount-chip">
                          {discountPct}% OFF
                        </span>
                      )}
                    </div>
                    {dealFee > 0 && (
                      <span className="sv-deal-fee-chip tabular-nums">
                        Deal Fee: {formatINR(dealFee)}
                      </span>
                    )}
                    {isCommission && !isFixedCatalog && (
                      <span className="sv-label text-ink-secondary">
                        Commission deal · Full refund terms apply after review.
                      </span>
                    )}
                  </div>
                )}

                <div className="sv-pdp-stock-row">
                  <Chip
                    tone={
                      isOutOfStock
                        ? 'danger'
                        : availableUnits <= 5
                          ? 'warning'
                          : 'success'
                    }
                  >
                    {isOutOfStock
                      ? 'Out of stock'
                      : availableUnits <= 5
                        ? `Only ${availableUnits} left`
                        : `${availableUnits} units available`}
                  </Chip>
                  <span className="sv-micro text-ink-tertiary inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    ShopVault Verified
                  </span>
                </div>
              </motion.section>

              {/* Subtle Copyable Product ID */}
              <motion.section
                className="sv-pdp-id-row"
                aria-label="Product identifier"
                {...fadeUp(0.13)}
              >
                <span className="sv-pdp-mono-id">PRODUCT ID: {product.id}</span>
                <button
                  type="button"
                  className="sv-pdp-id-copy-btn"
                  onClick={() => void handleCopyProductId()}
                  aria-label={idCopied ? 'Product ID copied' : 'Copy product ID'}
                  title={idCopied ? 'Copied' : 'Copy ID'}
                >
                  {idCopied ? (
                    <Check className="w-4 h-4 text-accent" aria-hidden="true" />
                  ) : (
                    <Copy className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </motion.section>

              {/* Description / Review Instructions */}
              {(product.description?.trim() ||
                (!isFixedCatalog && product.reviewInstructions?.trim())) && (
                <motion.section
                  className="sv-pdp-section-card"
                  aria-label="Product details"
                  {...fadeUp(0.16)}
                >
                  <h2 className="sv-h2 text-ink m-0">Product Details</h2>
                  {product.description?.trim() && (
                    <p className="sv-body text-ink-secondary m-0 whitespace-pre-line leading-relaxed">
                      {product.description.trim()}
                    </p>
                  )}
                  {!isFixedCatalog && product.reviewInstructions?.trim() && (
                    <div className="pt-2 border-t border-line flex flex-col gap-1">
                      <span className="sv-micro text-ink-secondary">
                        Deal Instructions
                      </span>
                      <p className="sv-label text-ink-secondary m-0 whitespace-pre-line leading-relaxed">
                        {product.reviewInstructions.trim()}
                      </p>
                    </div>
                  )}
                </motion.section>
              )}

              {/* How to Order — 3-step guide */}
              <motion.section
                className="sv-pdp-section-card"
                aria-label="How to order"
                {...fadeUp(0.19)}
              >
                <h2 className="sv-h2 text-ink m-0">How to Order</h2>
                <ol className="sv-pdp-steps">
                  <li className="sv-pdp-step">
                    <span className="sv-pdp-step-num" aria-hidden="true">
                      1
                    </span>
                    <span className="sv-body text-ink-secondary">
                      {isRequestOnly
                        ? 'Tap Request Price below to request your private offer from Admin.'
                        : 'Tap Buy Now below and complete the order form (Order No + Screenshot).'}
                    </span>
                  </li>
                  <li className="sv-pdp-step">
                    <span className="sv-pdp-step-num" aria-hidden="true">
                      2
                    </span>
                    <span className="sv-body text-ink-secondary">
                      Wait for Admin verification and 10-day escrow window.
                    </span>
                  </li>
                  <li className="sv-pdp-step">
                    <span className="sv-pdp-step-num" aria-hidden="true">
                      3
                    </span>
                    <span className="sv-body text-ink-secondary">
                      Submit Review/Rating proof after 10 days to get your
                      payout/refund.
                    </span>
                  </li>
                </ol>
              </motion.section>
            </div>
          </div>
        )}
      </main>

      {/* Sticky Glass Bottom CTA Bar */}
      {product && !isLoading && !isError && (
        <div
          className="sv-glass sv-pdp-cta-bar"
          role="region"
          aria-label="Purchase actions"
        >
          <div className="sv-pdp-cta-inner">
            <div className="sv-pdp-cta-price">
              {isRequestOnly ? (
                <span className="sv-label text-ink font-semibold">
                  Price on Request
                </span>
              ) : (
                <>
                  <span className="sv-pdp-cta-price-main">
                    {formatINR(offerPrice)}
                  </span>
                  {hasMrpDiscount && (
                    <span className="sv-pdp-cta-price-mrp">
                      {formatINR(actualPrice)}
                    </span>
                  )}
                </>
              )}
            </div>

            <div className="sv-pdp-cta-actions">
              <button
                type="button"
                className="sv-pdp-icon-action"
                onClick={() => void handleCopyShareLink()}
                aria-label={copied ? 'Product link copied' : 'Copy product link'}
                title={copied ? 'Copied' : 'Copy link'}
              >
                {copied ? (
                  <Check className="w-4 h-4 text-accent" aria-hidden="true" />
                ) : (
                  <Copy className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                className="sv-pdp-icon-action"
                onClick={handleShareWhatsApp}
                aria-label="Share product on WhatsApp"
                title="Share on WhatsApp"
              >
                <Share2 className="w-4 h-4" aria-hidden="true" />
              </button>

              <motion.div
                className="sv-pdp-primary-btn flex"
                whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
              >
                {isFixedCatalog || isRequestOnly ? (
                  <Link
                    to={
                      isLoggedIn
                        ? `/fixed-product/${encodeURIComponent(product.id)}`
                        : '/fixed-store'
                    }
                    className="no-underline flex w-full"
                  >
                    <Button variant="primary" fullWidth className="min-h-13">
                      {isRequestOnly ? 'Request Price' : 'View & Buy'}
                    </Button>
                  </Link>
                ) : !isLoggedIn ? (
                  <Link to="/login" className="no-underline flex w-full">
                    <Button variant="primary" fullWidth className="min-h-13">
                      Login to Buy
                    </Button>
                  </Link>
                ) : (
                  <Button
                    variant="primary"
                    fullWidth
                    className="min-h-13"
                    disabled={isOutOfStock}
                    onClick={() => setBuySheetOpen(true)}
                  >
                    {isOutOfStock ? 'Out of Stock' : 'Buy Now'}
                  </Button>
                )}
              </motion.div>
            </div>
          </div>
        </div>
      )}

      {isLoggedIn && product && !isFixedCatalog && !isRequestOnly && buySheetOpen && (
        <Suspense fallback={null}>
          <BuyNowSheet
            product={product}
            open={buySheetOpen}
            onClose={() => setBuySheetOpen(false)}
            onSubmitted={(_order, msg) => {
              setBuySheetOpen(false);
              setToast(msg || 'Order submitted successfully!');
              void refetch();
            }}
          />
        </Suspense>
      )}

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
