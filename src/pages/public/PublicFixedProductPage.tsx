import { lazy, Suspense, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  Copy,
  Layers,
  Lock,
  Moon,
  Send,
  ShoppingBag,
  Sun,
} from 'lucide-react';
import {
  AuroraMeshBackground,
  MagneticCursor,
  OdometerPrice,
} from '../../components/motion';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Logo,
  Skeleton,
  Toast,
} from '../../components/ui';
import type { DirectOrder, PriceRequest } from '../../data/products';
import {
  createPriceRequest,
  fetchMyPriceRequests,
  fetchPublicFixedProduct,
  loadSession,
} from '../../lib/api';
import {
  getPublicDiscountPercent,
  getPublicMrp,
  getPublicVisiblePrice,
} from '../../lib/publicPrice';
import { getAuthToken } from '../../lib/apiClient';
import { queryKeys } from '../../lib/queryClient';
import { useTheme } from '../../lib/theme';
import { formatINR } from '../../lib/utils';

const DirectCheckoutSheet = lazy(() =>
  import('../../components/shop/DirectCheckoutSheet').then((m) => ({
    default: m.DirectCheckoutSheet,
  })),
);

/**
 * Standalone public Fixed Product detail page (/fixed-product/:productId).
 * Allows anyone (guest or signed-in user/mediator) to inspect product details,
 * copy the product URL, or place a direct website order with zero review/order-form steps.
 */
export function PublicFixedProductPage() {
  const { productId = '' } = useParams<{ productId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggle } = useTheme();
  const isLoggedIn = Boolean(getAuthToken());
  const session = loadSession();
  const viewerRole: 'user' | 'mediator' =
    session?.role === 'mediator' ? 'mediator' : 'user';

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const {
    data: product,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.fixedProduct(productId),
    queryFn: () => fetchPublicFixedProduct(productId),
    enabled: Boolean(productId),
    staleTime: 5 * 60 * 1000,
  });

  const { data: myRequests = [] } = useQuery({
    queryKey: queryKeys.myPriceRequests,
    queryFn: () => fetchMyPriceRequests({ take: 100 }),
    enabled: isLoggedIn && product?.pricingMode === 'REQUEST',
  });

  const activeRequest: PriceRequest | null = useMemo(
    () => myRequests.find((r) => r.productId === productId) ?? null,
    [myRequests, productId],
  );

  const isQuoteMode = product?.pricingMode === 'REQUEST';
  const isSoldOut =
    (product?.status ?? '').toLowerCase() === 'sold_out' ||
    (product?.available ?? 0) <= 0;
  const sellingPrice = isQuoteMode ? 0 : (getPublicVisiblePrice(product) ?? 0);
  const mrpPrice = isQuoteMode ? 0 : getPublicMrp(product);
  const hasMrpDiscount = !isQuoteMode && mrpPrice > sellingPrice && sellingPrice > 0;
  const savingsPct = isQuoteMode ? 0 : getPublicDiscountPercent(product);

  const handleCopyShareLink = async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const link = `${origin}/fixed-product/${productId}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setToastTone('success');
      setToast('Product share link copied.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setToastTone('danger');
      setToast('Copy failed.');
    }
  };

  const handleRequestPrice = async () => {
    if (!product) return;
    if (!isLoggedIn) {
      navigate(
        `/login?next=${encodeURIComponent(`/fixed-product/${product.id}`)}`,
      );
      return;
    }
    if (requesting) return;
    setRequesting(true);
    try {
      await createPriceRequest(product.id);
      setToastTone('success');
      setToast('Private quote request sent to Admin.');
      void queryClient.invalidateQueries({ queryKey: queryKeys.myPriceRequests });
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to request private price.',
      );
    } finally {
      setRequesting(false);
    }
  };

  const canBuyNow =
    Boolean(product) &&
    !isSoldOut &&
    (!isQuoteMode || activeRequest?.status === 'QUOTED');

  return (
    <AuroraMeshBackground className="min-h-dvh bg-canvas text-ink flex flex-col">
      <MagneticCursor />

      <header className="sv-glass sticky top-0 z-20 border-b border-line">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 md:px-10 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/"
              className="sv-tap-link gap-2 no-underline text-ink shrink-0"
              aria-label="ShopVault home"
            >
              <Logo size="md" />
            </Link>
            <Chip tone="purple">
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Fixed Catalog</span>
            </Chip>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggle}
              className="sv-icon-btn sv-btn-glass"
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

            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={
                copied ? (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )
              }
              onClick={() => void handleCopyShareLink()}
            >
              {copied ? 'Copied' : 'Share'}
            </Button>

            {isLoggedIn && (
              <Link
                to={viewerRole === 'mediator' ? '/mediator/shop' : '/user/discover'}
                className="no-underline hidden sm:inline-flex"
              >
                <Button variant="primary" size="sm">
                  Open Portal
                </Button>
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 md:px-10 py-6 pb-28 sm:pb-10 flex flex-col gap-6">
        <div>
          <Link
            to="/"
            className="sv-btn sv-btn--ghost inline-flex items-center gap-2 px-0 no-underline"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to ShopVault</span>
          </Link>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            <div className="md:col-span-6">
              <Skeleton variant="card" />
            </div>
            <div className="md:col-span-6 flex flex-col gap-4">
              <Skeleton variant="heading" />
              <Skeleton variant="text" />
              <Skeleton variant="text" />
              <Skeleton variant="pill" />
            </div>
          </div>
        ) : isError || !product ? (
          <EmptyState
            title="Product not found"
            description={
              error instanceof Error
                ? error.message
                : 'This fixed catalog product is unavailable or has been hidden.'
            }
            action={{ label: 'Retry', onClick: () => void refetch() }}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            <div className="md:col-span-6">
              <Card className="p-0 overflow-hidden">
                <div className="sv-detail-media rounded-none">
                  <img
                    src={product.imageUrl}
                    alt={product.name}
                    decoding="async"
                  />
                </div>
              </Card>
            </div>

            <div className="md:col-span-6 flex flex-col gap-5">
              <div className="flex flex-wrap items-center gap-2">
                {product.category && (
                  <Chip tone="neutral">{product.category}</Chip>
                )}
                {isSoldOut ? (
                  <Chip tone="danger">Out of stock</Chip>
                ) : product.available <= 5 ? (
                  <Chip tone="warning">Only {product.available} left</Chip>
                ) : (
                  <Chip tone="success">{product.available} in stock</Chip>
                )}
              </div>

              <h1 className="sv-h1 text-ink m-0">{product.name}</h1>

              {isQuoteMode ? (
                <div className="sv-private-quote-box">
                  {activeRequest?.status === 'QUOTED' ? (
                    <>
                      <span className="sv-micro text-accent">
                        Your Private Offer
                      </span>
                      <span className="sv-display text-ink tabular-nums">
                        <OdometerPrice
                          amount={activeRequest.quotedOfferPrice ?? 0}
                        />
                      </span>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <Lock
                          className="w-4 h-4 text-accent"
                          aria-hidden="true"
                        />
                        <span className="sv-h2 text-ink m-0">
                          Price on Request
                        </span>
                      </div>
                      <span className="sv-body text-ink-secondary">
                        {activeRequest?.status === 'PENDING'
                          ? 'Your price request is with Admin.'
                          : 'Request your private price directly from Admin.'}
                      </span>
                    </>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-baseline gap-3">
                  <span className="sv-display text-accent tabular-nums">
                    <OdometerPrice amount={sellingPrice} />
                  </span>
                  {hasMrpDiscount && (
                    <>
                      <span className="sv-h2 text-ink-tertiary line-through tabular-nums">
                        {formatINR(mrpPrice)}
                      </span>
                      <Chip tone="success">{savingsPct}% OFF</Chip>
                    </>
                  )}
                </div>
              )}

              <Card className="p-4 flex flex-col gap-2">
                <span className="sv-micro text-ink-secondary">
                  Product Details
                </span>
                <p className="sv-body text-ink m-0 whitespace-pre-line">
                  {product.description?.trim() ||
                    'Direct ShopVault catalog item. Place your order directly with delivery details — no external order steps.'}
                </p>
              </Card>

              <div className="hidden sm:flex flex-wrap items-center gap-3 pt-2">
                {canBuyNow ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    leftIcon={
                      <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                    }
                    onClick={() => setCheckoutOpen(true)}
                  >
                    Buy Now
                  </Button>
                ) : isQuoteMode && !isSoldOut ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    loading={requesting}
                    disabled={activeRequest?.status === 'PENDING'}
                    leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleRequestPrice()}
                  >
                    {activeRequest?.status === 'PENDING'
                      ? 'Requested'
                      : isLoggedIn
                        ? 'Request This'
                        : 'Sign in to Request Price'}
                  </Button>
                ) : (
                  <Button type="button" variant="secondary" size="lg" disabled>
                    Out of stock
                  </Button>
                )}

                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => void handleCopyShareLink()}
                >
                  Copy Product Link
                </Button>
              </div>
            </div>
          </div>
        )}
      </main>

      {product && (
        <div className="sv-floating-bar sm:hidden">
          <div className="flex flex-col">
            <span className="sv-micro text-ink-secondary">
              {isQuoteMode
                ? activeRequest?.status === 'QUOTED'
                  ? 'Your Private Offer'
                  : 'Pricing'
                : 'Selling Price'}
            </span>
            <span className="sv-h2 text-ink tabular-nums">
              {isQuoteMode
                ? activeRequest?.status === 'QUOTED'
                  ? formatINR(activeRequest.quotedOfferPrice ?? 0)
                  : 'Price on Request'
                : formatINR(sellingPrice)}
            </span>
          </div>
          {canBuyNow ? (
            <Button
              type="button"
              variant="primary"
              size="lg"
              leftIcon={<ShoppingBag className="w-4 h-4" aria-hidden="true" />}
              onClick={() => setCheckoutOpen(true)}
            >
              Buy Now
            </Button>
          ) : isQuoteMode && !isSoldOut ? (
            <Button
              type="button"
              variant="primary"
              size="lg"
              loading={requesting}
              disabled={activeRequest?.status === 'PENDING'}
              onClick={() => void handleRequestPrice()}
            >
              {activeRequest?.status === 'PENDING'
                ? 'Requested'
                : isLoggedIn
                  ? 'Request This'
                  : 'Sign In'}
            </Button>
          ) : (
            <Button type="button" variant="secondary" size="lg" disabled>
              Sold Out
            </Button>
          )}
        </div>
      )}

      {product && (
        <Suspense fallback={null}>
          <DirectCheckoutSheet
            open={checkoutOpen}
            product={product}
            priceRequest={isQuoteMode ? activeRequest : null}
            onClose={() => setCheckoutOpen(false)}
            onOrderPlaced={(order: DirectOrder) => {
              setCheckoutOpen(false);
              setToastTone('success');
              setToast(
                `Order #${order.orderNumber} placed for ${order.productName}.`,
              );
              void queryClient.invalidateQueries({
                queryKey: queryKeys.fixedProduct(productId),
              });
              void queryClient.invalidateQueries({
                queryKey: queryKeys.myPriceRequests,
              });
            }}
          />
        </Suspense>
      )}

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AuroraMeshBackground>
  );
}
