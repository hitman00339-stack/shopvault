import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Lock,
  Moon,
  Share2,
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
import { buildDealProductOrderUrl } from '../../lib/dealProductUrl';
import { useTheme } from '../../lib/theme';

/**
 * Canonical public product deep-link page (/product/:id).
 * Works directly on refresh via SPA rewrite and preserves strict privacy rules:
 * - Never displays Brand name, Admin Profit, or Seller Commission.
 * - Fixed/Request products never expose unquoted prices.
 */
export function PublicProductDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { theme, toggle } = useTheme();
  const isLoggedIn = Boolean(getAuthToken());
  const [copied, setCopied] = useState(false);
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
  const isCommission =
    product && (product.dealModel ?? product.adminEarningType) === 'COMMISSION';
  const netCost = product
    ? isCommission
      ? Math.max(0, product.dealFee || 0)
      : Math.max(0, (product.actualPrice ?? 0) - (product.offerPrice ?? 0))
    : 0;
  const actualPrice = product?.actualPrice ?? 0;
  const discountPct =
    !isRequestOnly && actualPrice > 0 && actualPrice > netCost
      ? Math.round(((actualPrice - netCost) / actualPrice) * 100)
      : 0;
  const dealFee =
    product && !isFixedCatalog && !isCommission && Number(product.dealFee ?? 0) > 0
      ? Number(product.dealFee)
      : 0;
  const externalOrderUrl =
    product && !isFixedCatalog && isLoggedIn
      ? buildDealProductOrderUrl(product)
      : '';

  return (
    <div className="min-h-dvh bg-canvas text-ink flex flex-col">
      <header className="sv-glass sticky top-0 z-20 border-b border-line">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              to={isLoggedIn ? '/user/discover' : '/'}
              className="sv-tap-link sv-label text-ink-secondary no-underline shrink-0"
              aria-label="Back to marketplace"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Marketplace</span>
            </Link>
            <Link to="/" className="no-underline text-ink shrink-0" aria-label="ShopVault home">
              <Logo size="sm" />
            </Link>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggle}
              className="sv-icon-btn sv-btn-glass"
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            {!isLoggedIn && (
              <Link to="/signup" className="no-underline">
                <Button variant="primary" size="sm">Register</Button>
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sv-marketplace-pb">
        {isLoading ? (
          <Card className="p-5 grid grid-cols-1 md:grid-cols-2 gap-6">
            <Skeleton variant="card" />
            <div className="flex flex-col gap-3">
              <Skeleton variant="heading" />
              <Skeleton variant="text" />
              <Skeleton variant="pill" />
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
          <Card className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="sv-product-media">
              <DualImageCrossfade src={product.imageUrl} alt={product.name} />
              {!isFixedCatalog && (
                <SourceBadge
                  platform={product.sourcePlatform}
                  overImage
                  className="sv-source-float"
                />
              )}
              {isRequestOnly && (
                <span className="sv-por-glass-pill sv-glass">
                  <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Price on Request</span>
                </span>
              )}
            </div>

            <div className="flex flex-col gap-4 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                {product.category && <Chip tone="neutral">{product.category}</Chip>}
                {!isFixedCatalog && (
                  <Chip tone={product.dealCategory === 'EXCHANGE' ? 'warning' : product.dealCategory === 'EMPTY_BOX' ? 'info' : 'success'}>
                    {product.dealCategory === 'EXCHANGE'
                      ? 'Exchange Deal'
                      : product.dealCategory === 'EMPTY_BOX'
                        ? 'Empty Box'
                        : 'Standard Deal'}
                  </Chip>
                )}
                {!isFixedCatalog && (
                  <span className="sv-type-chip">
                    {product.dealType === 'both'
                      ? 'Review + Rating'
                      : product.dealType === 'rating'
                        ? 'Rating'
                        : 'Review'}
                  </span>
                )}
              </div>

              <h1 className="sv-h1 text-ink m-0 break-words">{product.name}</h1>

              <span className="sv-micro text-ink-tertiary tabular-nums">
                Product ID: {product.id}
              </span>

              {isRequestOnly ? (
                <div className="flex flex-col gap-2">
                  <span className="sv-price-main text-ink-secondary">
                    Price on Request
                  </span>
                  <p className="sv-label text-ink-secondary m-0">
                    Open Fixed Store to request your private quote from Admin.
                  </p>
                </div>
              ) : isFixedCatalog ? (
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="sv-price-main text-accent tabular-nums">
                    {formatINR(product.offerPrice ?? 0)}
                  </span>
                  {actualPrice > (product.offerPrice ?? 0) && (
                    <span className="sv-label text-ink-tertiary line-through tabular-nums">
                      {formatINR(actualPrice)}
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <div
                    className={`flex flex-wrap items-baseline gap-2 ${
                      !isLoggedIn ? 'sv-price-blurred' : ''
                    }`.trim()}
                    aria-hidden={!isLoggedIn || undefined}
                  >
                    <span className="sv-price-main text-accent tabular-nums">
                      {formatINR(netCost)}
                    </span>
                    {actualPrice > netCost && (
                      <span className="sv-label text-ink-tertiary line-through tabular-nums">
                        {formatINR(actualPrice)}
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
                </div>
              )}

              {product.description && (
                <p className="sv-body text-ink-secondary m-0 whitespace-pre-line leading-relaxed">
                  {product.description}
                </p>
              )}

              <div className="flex flex-col gap-2 mt-auto pt-2">
                {isFixedCatalog || isRequestOnly ? (
                  <Link
                    to={isLoggedIn ? `/fixed-product/${encodeURIComponent(product.id)}` : '/fixed-store'}
                    className="no-underline block w-full"
                  >
                    <Button variant="primary" fullWidth className="sv-qc-cta">
                      {isRequestOnly ? 'Request Private Offer in Fixed Store' : 'View in Fixed Store'}
                    </Button>
                  </Link>
                ) : !isLoggedIn ? (
                  <Link to="/signup" className="no-underline block w-full">
                    <Button variant="primary" fullWidth className="sv-qc-cta">
                      Register to Claim Deal
                    </Button>
                  </Link>
                ) : (
                  <div className="flex flex-col gap-2">
                    <Link to="/user/discover" className="no-underline block w-full">
                      <Button variant="primary" fullWidth className="sv-qc-cta">
                        Open in Marketplace
                      </Button>
                    </Link>
                    {externalOrderUrl && (
                      <a
                        href={externalOrderUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="sv-card-ext-link inline-flex justify-center min-h-11"
                      >
                        <span>Open Deal Link</span>
                        <ExternalLink className="w-4 h-4" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    className="flex-1 min-h-11"
                    leftIcon={copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    onClick={() => void handleCopyShareLink()}
                  >
                    {copied ? 'Link Copied' : 'Copy Product Link'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="flex-1 min-h-11 border border-line"
                    leftIcon={<Share2 className="w-4 h-4" />}
                    onClick={handleShareWhatsApp}
                  >
                    Share on WhatsApp
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        )}
      </main>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
