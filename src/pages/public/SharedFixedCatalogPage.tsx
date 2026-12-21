import { lazy, Suspense, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  FileText,
  Layers,
  Lock,
  Moon,
  Send,
  Share2,
  Sun,
} from 'lucide-react';
import {
  AuroraMeshBackground,
  BentoStagger,
  BentoTile,
  MagneticCursor,
  SplitTextReveal,
} from '../../components/motion';
import { FixedProductCard } from '../../components/shop/FixedProductCard';
import { FixedProductDetailModal } from '../../components/shop/FixedProductDetailModal';
import { RequestPriceCard } from '../../components/shop/RequestPriceCard';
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
  fetchFixedCatalogSettings,
  fetchMyPriceRequests,
  fetchSharedFixedCatalog,
  loadSession,
  type PublicFixedCatalogItem,
} from '../../lib/api';
import {
  DEFAULT_TELEGRAM_CHANNEL_URL,
  loadCachedTelegramUrl,
  sanitizeExternalUrl,
} from '../../lib/constants';
import { getAuthToken } from '../../lib/apiClient';
import { useCategories } from '../../hooks/useCategories';
import { queryKeys } from '../../lib/queryClient';
import { useTheme } from '../../lib/theme';

const DirectCheckoutSheet = lazy(() =>
  import('../../components/shop/DirectCheckoutSheet').then((m) => ({
    default: m.DirectCheckoutSheet,
  })),
);

/**
 * Public Fixed Catalog page (/shared/fixed-catalog/:shareId).
 * No login required. Direct website ordering with zero brand names,
 * zero external source URLs/platforms, zero review/rating/escrow forms,
 * and zero internal commission/profit fields.
 */
export function SharedFixedCatalogPage() {
  const { shareId = '' } = useParams<{ shareId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggle } = useTheme();
  const isLoggedIn = Boolean(getAuthToken());
  const session = loadSession();
  const viewerRole: 'user' | 'mediator' =
    session?.role === 'mediator' ? 'mediator' : 'user';

  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [requestingId, setRequestingId] = useState<string | null>(null);
  const [inspectItem, setInspectItem] = useState<PublicFixedCatalogItem | null>(
    null,
  );
  const [buyTarget, setBuyTarget] = useState<{
    product: PublicFixedCatalogItem;
    quote?: PriceRequest | null;
  } | null>(null);
  const [copiedItemId, setCopiedItemId] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const {
    data: catalog,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.fixedCatalog(shareId),
    queryFn: () => fetchSharedFixedCatalog(shareId),
    enabled: Boolean(shareId),
    staleTime: 10 * 60 * 1000,
  });

  const { data: myRequests = [] } = useQuery({
    queryKey: queryKeys.myPriceRequests,
    queryFn: () => fetchMyPriceRequests({ take: 100 }),
    enabled: isLoggedIn,
  });

  const { data: catalogSettings } = useQuery({
    queryKey: queryKeys.fixedCatalogSettings,
    queryFn: fetchFixedCatalogSettings,
    staleTime: 10 * 60 * 1000,
    enabled: !catalog?.telegramChannelUrl,
  });

  const telegramChannelUrl =
    sanitizeExternalUrl(catalog?.telegramChannelUrl) ??
    sanitizeExternalUrl(catalogSettings?.telegramChannelUrl) ??
    loadCachedTelegramUrl() ??
    DEFAULT_TELEGRAM_CHANNEL_URL;

  const requestByProductId = useMemo(
    () => new Map(myRequests.map((r) => [r.productId, r])),
    [myRequests],
  );

  const { categoryPills: apiCategoryPills } = useCategories();

  const categories = useMemo(() => {
    const items = catalog?.products ?? [];
    const seen = new Set<string>(['all']);
    const list: string[] = ['All'];
    for (const pill of apiCategoryPills) {
      const k = pill.trim().toLowerCase();
      if (k && !seen.has(k)) {
        seen.add(k);
        list.push(pill);
      }
    }
    for (const p of items) {
      const clean = (p.category ?? '').trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        list.push(clean);
      }
    }
    return list;
  }, [apiCategoryPills, catalog]);

  const filteredProducts = useMemo(() => {
    const items = catalog?.products ?? [];
    if (selectedCategory === 'All') return items;
    return items.filter(
      (p) =>
        (p.category ?? '').trim().toLowerCase() ===
        selectedCategory.trim().toLowerCase(),
    );
  }, [catalog, selectedCategory]);

  const handleCopyProductLink = async (productId: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const link = `${origin}/fixed-product/${productId}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedItemId(productId);
      setToastTone('success');
      setToast('Direct product link copied.');
      window.setTimeout(() => {
        setCopiedItemId((prev) => (prev === productId ? null : prev));
      }, 2000);
    } catch {
      setToastTone('danger');
      setToast('Copy failed.');
    }
  };

  const hasQuoteItems = useMemo(
    () => (catalog?.products ?? []).some((p) => p.pricingMode === 'REQUEST'),
    [catalog],
  );

  const handleRequestPrice = async (productId: string) => {
    if (!isLoggedIn) {
      setToastTone('success');
      setToast('Please sign in to request your private offer.');
      navigate(
        `/login?next=${encodeURIComponent(`/shared/fixed-catalog/${shareId}`)}`,
      );
      return;
    }
    if (requestingId) return;
    setRequestingId(productId);
    try {
      await createPriceRequest(productId);
      setToastTone('success');
      setToast('Private quote request sent to Admin.');
      void queryClient.invalidateQueries({ queryKey: queryKeys.myPriceRequests });
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to send price request.',
      );
    } finally {
      setRequestingId(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (downloadingPdf || !catalog || catalog.products.length === 0) return;
    setDownloadingPdf(true);
    try {
      const isLocal =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' ||
          window.location.hostname === '127.0.0.1');
      const liveSharedUrl = isLocal
        ? window.location.href
        : `https://shopvault-two.vercel.app/shared/fixed-catalog/${encodeURIComponent(shareId)}`;
      const { downloadFixedCatalogPdf } = await import(
        '../../lib/fixedCatalogPdf'
      );
      const result = await downloadFixedCatalogPdf({
        title: catalog.title,
        generatedAt: catalog.createdAt,
        products: catalog.products,
        isShared: true,
        telegramUrl: telegramChannelUrl,
        sharedCatalogUrl: liveSharedUrl,
      });
      setToastTone('success');
      setToast(
        `Downloaded ${result.filename} (${result.pageCount} pages, ${result.linkCount} links).`,
      );
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to download catalog PDF.',
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <AuroraMeshBackground className="min-h-dvh bg-canvas text-ink flex flex-col">
      <MagneticCursor />

      <header className="sv-glass sticky top-0 z-20 border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-3 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Link
              to="/"
              className="sv-tap-link gap-2 no-underline text-ink shrink-0"
              aria-label="ShopVault home"
            >
              <Logo size="md" />
            </Link>
            <Chip tone="purple" className="shrink-0">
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

            <a
              href={telegramChannelUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="sv-btn sv-btn--secondary sv-btn--sm no-underline hidden sm:inline-flex items-center gap-1.5"
            >
              <Send className="w-4 h-4 text-info" aria-hidden="true" />
              <span>Telegram</span>
            </a>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={downloadingPdf}
              disabled={!catalog || catalog.products.length === 0}
              leftIcon={<FileText className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleDownloadPdf()}
            >
              Download PDF
            </Button>

            {isLoggedIn ? (
              <Link
                to={viewerRole === 'mediator' ? '/mediator/shop' : '/user/discover'}
                className="no-underline hidden sm:inline-flex"
              >
                <Button variant="primary" size="sm">
                  Open Portal
                </Button>
              </Link>
            ) : hasQuoteItems ? (
              <Link
                to={`/login?next=${encodeURIComponent(`/shared/fixed-catalog/${shareId}`)}`}
                className="no-underline"
              >
                <Button variant="primary" size="sm">
                  Sign In
                </Button>
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-5 sm:py-6 flex flex-col gap-5">
        <section className="sv-hero-aurora flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone="purple">Direct Store</Chip>
            {catalog && (
              <Chip tone="neutral">{catalog.totalCount} products</Chip>
            )}
            {hasQuoteItems && !isLoggedIn && (
              <Chip tone="info">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign in for Price-on-Request quotes</span>
              </Chip>
            )}
          </div>
          <SplitTextReveal
            as="h1"
            text={catalog?.title || 'Fixed Catalog'}
            className="sv-h1 text-ink m-0"
          />
          <p className="sv-body text-ink-secondary m-0">
            Order directly on ShopVault with transparent prices and instant checkout. Tap any product for details.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <a
              href={telegramChannelUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="sv-btn sv-btn--secondary sv-btn--sm no-underline inline-flex items-center gap-2"
            >
              <Send className="w-4 h-4 text-info" aria-hidden="true" />
              <span>Join Telegram Channel</span>
            </a>
          </div>
        </section>

        {categories.length > 1 && (
          <div
            role="group"
            aria-label="Filter catalog by category"
            className="sv-category-strip"
          >
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={selectedCategory === cat}
                onClick={() => setSelectedCategory(cat)}
                className={`sv-category-pill ${
                  selectedCategory === cat ? 'sv-category-pill--active' : ''
                }`.trim()}
              >
                <span>{cat}</span>
              </button>
            ))}
          </div>
        )}

        {isLoading ? (
          <div className="sv-product-grid" aria-busy="true">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
              <Card key={idx} className="flex flex-col gap-3">
                <Skeleton variant="card" />
                <Skeleton variant="heading" />
                <Skeleton variant="pill" />
              </Card>
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            title="Fixed catalog unavailable"
            description={
              error instanceof Error
                ? error.message
                : 'This fixed catalog link is invalid or unavailable.'
            }
            action={{ label: 'Retry', onClick: () => void refetch() }}
          />
        ) : !catalog || filteredProducts.length === 0 ? (
          <EmptyState
            title="No fixed catalog products"
            description="No items match the current selection in this read-only catalog."
            action={{
              label:
                selectedCategory !== 'All'
                  ? 'Show all products'
                  : 'Go to ShopVault',
              onClick: () =>
                selectedCategory !== 'All'
                  ? setSelectedCategory('All')
                  : navigate('/'),
            }}
          />
        ) : (
          <BentoStagger className="sv-product-grid">
            {filteredProducts.map((item) => {
              const req = isLoggedIn
                ? requestByProductId.get(item.id) ?? null
                : null;
              const isItemRequest = item.pricingMode === 'REQUEST';

              return (
                <BentoTile key={item.id} className="flex flex-col gap-1.5 min-w-0">
                  {isItemRequest ? (
                    <RequestPriceCard
                      product={{
                        id: item.id,
                        name: item.name,
                        imageUrl: item.imageUrl,
                        category: item.category,
                        available: item.available,
                        status: item.status,
                        myRequest: req,
                      }}
                      myRequest={req}
                      viewerRole={viewerRole}
                      requesting={requestingId === item.id}
                      onRequestPrice={(pid) => void handleRequestPrice(pid)}
                      onAcceptAndBuy={(_prod, quote) => {
                        setBuyTarget({
                          product: item,
                          quote,
                        });
                      }}
                      className="w-full flex-1"
                    />
                  ) : (
                    <FixedProductCard
                      product={item}
                      onInspect={(prod) => setInspectItem(prod)}
                      onBuyNow={(prod) => setBuyTarget({ product: prod })}
                      className="w-full flex-1"
                    />
                  )}
                  <div className="flex items-center justify-between gap-2 px-1">
                    <Link
                      to={`/fixed-product/${item.id}`}
                      className="sv-micro text-ink-secondary inline-flex items-center gap-1 no-underline hover:text-ink"
                    >
                      <Share2 className="w-3 h-3" aria-hidden="true" />
                      <span>Open product page</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => void handleCopyProductLink(item.id)}
                      className="sv-micro text-accent bg-transparent border-0 cursor-pointer inline-flex items-center gap-1 p-0"
                    >
                      {copiedItemId === item.id ? (
                        <>
                          <Check className="w-3 h-3" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" aria-hidden="true" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>
                  </div>
                </BentoTile>
              );
            })}
          </BentoStagger>
        )}
      </main>

      <footer className="relative z-10 border-t border-line py-4 px-4 sm:px-6 md:px-10">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="sv-micro text-ink-secondary m-0">
            ShopVault Fixed Catalog — direct website checkout with transparent pricing and live availability.
          </p>
          <a
            href={telegramChannelUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="sv-micro font-semibold text-accent inline-flex items-center gap-1.5 no-underline shrink-0"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Join Telegram Channel</span>
          </a>
        </div>
      </footer>

      <FixedProductDetailModal
        open={Boolean(inspectItem)}
        product={inspectItem}
        onClose={() => setInspectItem(null)}
        onBuyNow={(prod) => {
          setInspectItem(null);
          setBuyTarget({ product: prod });
        }}
      />

      {buyTarget && (
        <Suspense fallback={null}>
          <DirectCheckoutSheet
            open={Boolean(buyTarget)}
            product={buyTarget.product}
            priceRequest={buyTarget.quote ?? null}
            onClose={() => setBuyTarget(null)}
            onOrderPlaced={(order: DirectOrder) => {
              setBuyTarget(null);
              setToastTone('success');
              setToast(
                `Order #${order.orderNumber} placed for ${order.productName}.`,
              );
              void queryClient.invalidateQueries({
                queryKey: queryKeys.fixedCatalog(shareId),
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
