import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  Lock,
  Moon,
  Search,
  Sparkles,
  Sun,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { CatalogSegmentTabs } from '../../components/shop/FixedStoreDiscovery';
import { RequestPriceCard } from '../../components/shop/RequestPriceCard';
import {
  AuroraMeshBackground,
  GlassDrawer,
  MagneticCursor,
  SplitTextReveal,
} from '../../components/motion';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  InfiniteScrollSentinel,
  Input,
  Logo,
  Skeleton,
  Toast,
} from '../../components/ui';
import { matchesProductCategory } from '../../data/categories';
import type {
  DirectOrder,
  OrderSubmission,
  PriceRequest,
  Product,
} from '../../data/products';
import { useCategories } from '../../hooks/useCategories';
import { dedupeById } from '../../hooks/useInfiniteScroll';
import { useDebounce } from '../../lib/useDebounce';
import {
  createPriceRequest,
  fetchMediatorProductsPaginated,
  fetchMyPriceRequests,
  fetchProductCheckoutFee,
  fetchProductsPaginated,
  formatINR,
  loadSession,
} from '../../lib/api';
import { getAuthToken } from '../../lib/apiClient';
import { queryKeys } from '../../lib/queryClient';
import { useTheme } from '../../lib/theme';

const BuyNowSheet = lazy(() =>
  import('../../components/shop/BuyNowSheet').then((m) => ({
    default: m.BuyNowSheet,
  })),
);

const DirectCheckoutSheet = lazy(() =>
  import('../../components/shop/DirectCheckoutSheet').then((m) => ({
    default: m.DirectCheckoutSheet,
  })),
);

export interface FixedStorePageProps {
  mode: 'public' | 'user' | 'mediator';
}

/**
 * Dedicated Fixed Store / Request-Price page.
 * Completely separated from the main Normal deals feed.
 * Strict privacy: renders strictly RequestPriceCard — no brand names,
 * no unquoted price numbers, and no internal commissions.
 */
export function FixedStorePage({ mode }: FixedStorePageProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();
  const isLoggedIn = Boolean(getAuthToken());
  const session = loadSession();
  const viewerRole: 'user' | 'mediator' =
    mode === 'mediator' || session?.role === 'mediator' ? 'mediator' : 'user';

  const PAGE_SIZE = 24;
  const { categoryPills } = useCategories();
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 250);
  const [requestingId, setRequestingId] = useState<string | null>(null);
  const [requestErrors, setRequestErrors] = useState<Record<string, string>>({});
  const [quotesDrawerOpen, setQuotesDrawerOpen] = useState(false);
  const [buyProduct, setBuyProduct] = useState<Product | null>(null);
  const [buyQuote, setBuyQuote] = useState<PriceRequest | null>(null);
  const [buySheetOpen, setBuySheetOpen] = useState(false);
  const [directBuyTarget, setDirectBuyTarget] = useState<{
    product: Product;
    quote: PriceRequest;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');
  const openingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (openingTimerRef.current) window.clearTimeout(openingTimerRef.current);
    };
  }, []);

  const backHref =
    mode === 'mediator'
      ? '/mediator/shop'
      : mode === 'user'
        ? '/user/discover'
        : '/';
  const backLabel =
    mode === 'mediator'
      ? 'Back to Deals'
      : mode === 'user'
        ? 'Back to Discover'
        : 'Back to Home';

  const {
    data: catalogPages,
    isLoading,
    isError,
    error,
    refetch,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey: [
      ...(mode === 'mediator'
        ? queryKeys.mediatorProducts
        : queryKeys.products),
      'fixed-store',
      selectedCategory,
      'infinite',
    ],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      const params = {
        page: pageParam,
        limit: PAGE_SIZE,
        catalogType: 'FIXED' as const,
        category: selectedCategory === 'All' ? undefined : selectedCategory,
      };
      return mode === 'mediator'
        ? fetchMediatorProductsPaginated(params)
        : fetchProductsPaginated(params);
    },
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? lastPage.page + 1 : undefined,
  });

  const { data: myRequests = [] } = useQuery({
    queryKey: queryKeys.myPriceRequests,
    queryFn: () => fetchMyPriceRequests({ take: 100 }),
    enabled: isLoggedIn,
  });

  const requestByProductId = useMemo(
    () => new Map(myRequests.map((r) => [r.productId, r])),
    [myRequests],
  );

  const totalFixedItems = catalogPages?.pages[0]?.total ?? 0;

  const allItems = useMemo(
    () => dedupeById(catalogPages?.pages.flatMap((p) => p.items) ?? []),
    [catalogPages],
  );

  const items = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return allItems.filter((p) => {
      if (p.status === 'paused') return false;
      if (p.catalogType !== 'FIXED' && p.pricingMode !== 'REQUEST') return false;
      if (!matchesProductCategory(p, selectedCategory)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category ?? '').toLowerCase().includes(q)
      );
    });
  }, [allItems, selectedCategory, debouncedSearch]);

  const preloadProduct = (product: Product) => {
    if (!isLoggedIn) return;
    void queryClient.prefetchQuery({
      queryKey: ['product-checkout-fee', product.id],
      queryFn: () => fetchProductCheckoutFee(product.id),
      staleTime: 60 * 1000,
    });
  };

  const handleRequestPrice = async (productId: string) => {
    if (!isLoggedIn) {
      navigate(
        `/login?next=${encodeURIComponent(mode === 'public' ? '/fixed-store' : `/${mode}/fixed-store`)}`,
      );
      return;
    }
    if (requestingId) return;
    setRequestingId(productId);
    setRequestErrors((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
    try {
      await createPriceRequest(productId);
      setToastTone('success');
      setToast('Price request sent! Admin will share a private quote soon.');
      void queryClient.invalidateQueries({ queryKey: queryKeys.myPriceRequests });
      void queryClient.invalidateQueries({
        queryKey: mode === 'mediator' ? queryKeys.mediatorProducts : queryKeys.products,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to send price request.';
      setRequestErrors((prev) => ({ ...prev, [productId]: msg }));
      setToastTone('danger');
      setToast(msg);
    } finally {
      setRequestingId(null);
    }
  };

  const handleAcceptAndBuy = (product: Product, quote: PriceRequest) => {
    if (product.catalogType === 'FIXED') {
      setDirectBuyTarget({ product, quote });
      return;
    }
    setBuyQuote(quote);
    setBuyProduct({ ...product, myRequest: quote });
    setBuySheetOpen(true);
  };

  const body = (
    <AuroraMeshBackground className="relative min-h-full">
      <MagneticCursor />
      <div className="sv-shop-container relative z-10 mx-auto w-full flex flex-col gap-5 pb-24 md:pb-10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to={backHref}
            className="sv-btn sv-btn--ghost inline-flex items-center gap-2 px-0 no-underline"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>{backLabel}</span>
          </Link>

          {isLoggedIn && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<Sparkles className="w-4 h-4 text-accent" aria-hidden="true" />}
              onClick={() => setQuotesDrawerOpen(true)}
            >
              My Quotes ({myRequests.length})
            </Button>
          )}
        </div>

        <header className="sv-hero-aurora flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone="neutral">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Private Quote</span>
            </Chip>
            {catalogPages?.pages[0] && (
              <Chip tone="info">{totalFixedItems} items</Chip>
            )}
          </div>
          <SplitTextReveal
            as="h1"
            text="Fixed Store — Price on Request"
            className="sv-h1 text-ink m-0"
          />
          <p className="sv-body text-ink-secondary m-0">
            Request private offers — pick &amp; request, admin quotes, buy
          </p>
        </header>

        <CatalogSegmentTabs
          activeTab="fixed"
          shopTo={backHref}
          fixedTo={mode === 'public' ? '/fixed-store' : `/${mode}/fixed-store`}
          fixedCount={totalFixedItems}
        />

        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="w-full sm:w-64 shrink-0">
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
              placeholder="Search Fixed Store..."
              aria-label="Search Fixed Store products"
              leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
            />
          </div>
          <div
            role="group"
            aria-label="Filter Fixed Store by category"
            className="sv-filter-strip flex-1 min-w-0"
          >
            {categoryPills.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedCategory(cat)}
                  className={`sv-category-pill ${
                    active ? 'sv-category-pill--active' : ''
                  }`.trim()}
                >
                  <span>{cat}</span>
                </button>
              );
            })}
          </div>
        </div>

        {isLoading && items.length === 0 ? (
          <div
            className="sv-product-grid w-full"
            aria-busy="true"
            aria-label="Loading Fixed Store products"
          >
            {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
              <Card key={idx} className="flex flex-col gap-3">
                <Skeleton variant="card" />
                <Skeleton variant="heading" />
                <Skeleton variant="pill" />
              </Card>
            ))}
          </div>
        ) : isError && items.length === 0 ? (
          <EmptyState
            title="Unable to load Fixed Store"
            description={
              error instanceof Error
                ? error.message
                : 'Could not reach the server. Please try again.'
            }
            action={{ label: 'Retry', onClick: () => void refetch() }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title={
              selectedCategory === 'All'
                ? 'No Fixed Store items right now'
                : `No Fixed Store items in ${selectedCategory}`
            }
            description={
              selectedCategory === 'All'
                ? 'Private Price-on-Request products will appear here once Admin publishes them.'
                : 'Try selecting another category or check back soon.'
            }
            action={{
              label:
                selectedCategory === 'All'
                  ? backLabel
                  : 'Show all categories',
              onClick: () =>
                selectedCategory === 'All'
                  ? navigate(backHref)
                  : setSelectedCategory('All'),
            }}
          />
        ) : (
          <>
            <div className="sv-product-grid w-full">
              {items.map((item, idx) => {
                const req = isLoggedIn
                  ? requestByProductId.get(item.id) ?? item.myRequest ?? null
                  : null;
                return (
                  <motion.div
                    key={item.id}
                    initial={
                      shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }
                    }
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.24,
                      delay: shouldReduceMotion ? 0 : Math.min(idx * 0.03, 0.24),
                      ease: [0.2, 0.8, 0.2, 1],
                    }}
                    className="flex min-w-0 w-full"
                  >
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
                      requestError={requestErrors[item.id] ?? null}
                      onRequestPrice={(pid) => void handleRequestPrice(pid)}
                      onRetry={(pid) => void handleRequestPrice(pid)}
                      onPreload={() => preloadProduct(item)}
                      onAcceptAndBuy={(_prod, quote) =>
                        handleAcceptAndBuy(item, quote)
                      }
                      className="w-full"
                    />
                  </motion.div>
                );
              })}
            </div>

            <InfiniteScrollSentinel
              hasMore={Boolean(hasNextPage)}
              isFetchingNextPage={isFetchingNextPage}
              onLoadMore={() => void fetchNextPage()}
              itemCount={allItems.length}
              variant="grid"
            />
          </>
        )}
      </div>

      <GlassDrawer
        open={quotesDrawerOpen}
        onClose={() => setQuotesDrawerOpen(false)}
        title="My Private Quotes"
        subtitle="Only visible to you"
        progressPercent={
          myRequests.length > 0
            ? (myRequests.filter(
                (r) => r.status === 'QUOTED' || r.status === 'ACCEPTED',
              ).length /
                myRequests.length) *
              100
            : 0
        }
      >
        {myRequests.length === 0 ? (
          <EmptyState
            title="No price requests yet"
            description="Tap Request This on any Fixed Store item to receive a private quote from Admin."
          />
        ) : (
          <div className="flex flex-col gap-3">
            {myRequests.map((req) => (
              <Card key={req.id} className="p-3 flex flex-col gap-2">
                <div className="flex items-center gap-3">
                  {req.product?.imageUrl && (
                    <div className="sv-ledger-thumb shrink-0">
                      <img
                        src={req.product.imageUrl}
                        alt={req.product.name ?? 'Requested item'}
                      />
                    </div>
                  )}
                  <div className="flex flex-col min-w-0 flex-1">
                    <span className="sv-label font-semibold text-ink line-clamp-2">
                      {req.product?.name ?? 'Fixed Store Item'}
                    </span>
                    <span className="sv-micro text-ink-secondary">
                      {req.status}
                    </span>
                  </div>
                </div>
                {req.status === 'QUOTED' && (
                  <div className="sv-private-quote-box">
                    <span className="sv-micro text-accent">
                      Your Private Offer
                    </span>
                    <span className="sv-body font-bold text-ink tabular-nums">
                      {formatINR(req.quotedOfferPrice ?? 0)}
                    </span>
                    {(req.quotedDealFee ?? 0) > 0 && (
                      <span className="sv-micro text-ink-secondary tabular-nums">
                        Deal Fee: {formatINR(req.quotedDealFee ?? 0)}
                      </span>
                    )}
                    {viewerRole === 'mediator' &&
                      typeof req.quotedMediatorCommission === 'number' &&
                      req.quotedMediatorCommission > 0 && (
                        <span className="sv-micro font-semibold text-accent tabular-nums">
                          Your Commission:{' '}
                          {formatINR(req.quotedMediatorCommission)}
                        </span>
                      )}
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      fullWidth
                      onClick={() => {
                        setQuotesDrawerOpen(false);
                        const match = items.find((p) => p.id === req.productId);
                        if (match) {
                          handleAcceptAndBuy(match, req);
                        }
                      }}
                    >
                      Accept &amp; Buy Now
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </GlassDrawer>

      {buySheetOpen && (
        <Suspense fallback={null}>
          <BuyNowSheet
            open={buySheetOpen}
            product={buyProduct}
            priceRequest={buyQuote}
            onClose={() => {
              setBuySheetOpen(false);
              setBuyProduct(null);
              setBuyQuote(null);
            }}
            onSubmitted={(order: OrderSubmission, message: string) => {
              const targetKey =
                mode === 'mediator'
                  ? queryKeys.mediatorOrders
                  : queryKeys.userOrders;
              queryClient.setQueryData<OrderSubmission[]>(
                targetKey,
                (prev = []) => [order, ...prev.filter((o) => o.id !== order.id)],
              );
              void queryClient.invalidateQueries({ queryKey: targetKey });
              void queryClient.invalidateQueries({
                queryKey: queryKeys.myPriceRequests,
              });
              setBuySheetOpen(false);
              setBuyProduct(null);
              setBuyQuote(null);
              setToastTone('success');
              setToast(message);
            }}
          />
        </Suspense>
      )}

      {directBuyTarget && (
        <Suspense fallback={null}>
          <DirectCheckoutSheet
            open={Boolean(directBuyTarget)}
            product={directBuyTarget.product}
            priceRequest={directBuyTarget.quote}
            onClose={() => setDirectBuyTarget(null)}
            onOrderPlaced={(order: DirectOrder) => {
              setDirectBuyTarget(null);
              setToastTone('success');
              setToast(
                `Order #${order.orderNumber} placed for ${order.productName}.`,
              );
              void queryClient.invalidateQueries({
                queryKey: queryKeys.myDirectOrders,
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

  if (mode === 'user' || mode === 'mediator') {
    return (
      <AppShell variant={mode} title="Fixed Store">
        {body}
      </AppShell>
    );
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink flex flex-col overflow-x-clip">
      <header className="sv-glass sticky top-0 z-20 border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-4">
          <Link
            to="/"
            className="sv-tap-link gap-2 sm:gap-3 min-w-0 no-underline text-ink"
            aria-label="ShopVault home"
          >
            <Logo size="md" />
          </Link>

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
            {isLoggedIn ? (
              <Link
                to={
                  viewerRole === 'mediator'
                    ? '/mediator/shop'
                    : '/user/discover'
                }
                className="no-underline"
              >
                <Button variant="primary" size="sm">
                  Open Portal
                </Button>
              </Link>
            ) : (
              <Link to="/login" className="no-underline">
                <Button variant="primary" size="sm">
                  Sign In
                </Button>
              </Link>
            )}
          </div>
        </div>
      </header>
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-4 sm:py-6">
        {body}
      </main>
    </div>
  );
}
