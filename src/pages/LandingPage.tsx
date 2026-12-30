import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronRight, Lock, Moon, RefreshCw, Sun } from 'lucide-react';
import { PublicProductCard } from '../components/shop/PublicProductCard';
import {
  CatalogSegmentTabs,
  FixedStoreBanner,
} from '../components/shop/FixedStoreDiscovery';
import { BuyNowSheet } from '../components/shop/BuyNowSheet';
import {
  AuroraMeshBackground,
  MagneticCursor,
  SplitTextReveal,
} from '../components/motion';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  InfiniteScrollSentinel,
  Logo,
  Skeleton,
  Toast,
} from '../components/ui';
import type { DealCategory, Product } from '../data/products';
import { matchesProductCategory } from '../data/categories';
import { useCategories } from '../hooks/useCategories';
import { dedupeById } from '../hooks/useInfiniteScroll';
import {
  loadMarketplaceCache,
  saveMarketplaceCache,
  useWakeupRetry,
} from '../hooks/useWakeupRetry';
import { fetchProductsPaginated } from '../lib/api';
import { getAuthToken } from '../lib/apiClient';
import { queryKeys } from '../lib/queryClient';
import { useTheme } from '../lib/theme';

const LOCKED_PREVIEW_SLOTS = [
  { id: 'slot-1', tag: 'AMZ', label: 'Audio & ANC Drop' },
  { id: 'slot-2', tag: 'FLK', label: 'Creator Desk Gear' },
  { id: 'slot-3', tag: 'AMZ', label: 'Fast Charging Tech' },
  { id: 'slot-4', tag: 'FLK', label: 'Smart Accessories' },
];

type CategoryTab = 'ALL' | DealCategory;

const CATEGORY_PILLS: Array<{ id: CategoryTab; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'STANDARD', label: 'Standard' },
  { id: 'EXCHANGE', label: 'Exchange Deals' },
  { id: 'EMPTY_BOX', label: 'Empty Boxes' },
];

const PAGE_SIZE = 24;

export function LandingPage() {
  const queryClient = useQueryClient();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();
  const [selectedCategory, setSelectedCategory] = useState<CategoryTab>('ALL');
  const [selectedProductCategory, setSelectedProductCategory] =
    useState<string>('All');
  const { categoryPills: productCategories } = useCategories();
  const [buyProduct, setBuyProduct] = useState<Product | null>(null);
  const [buySheetOpen, setBuySheetOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');
  const openingToastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (openingToastTimerRef.current) {
        window.clearTimeout(openingToastTimerRef.current);
      }
    };
  }, []);

  const clearOpeningTimer = () => {
    if (openingToastTimerRef.current) {
      window.clearTimeout(openingToastTimerRef.current);
      openingToastTimerRef.current = null;
    }
  };

  const openBuySheet = (p: Product) => {
    if (openingToastTimerRef.current) {
      window.clearTimeout(openingToastTimerRef.current);
    }
    openingToastTimerRef.current = window.setTimeout(() => {
      setToastTone('success');
      setToast('Opening order form...');
      openingToastTimerRef.current = null;
    }, 400);
    setBuyProduct(p);
    setBuySheetOpen(true);
  };

  const isLoggedIn = Boolean(getAuthToken());

  // Main landing feed strictly serves NORMAL direct-buy deals only with infinite scroll
  const {
    data: normalPages,
    isLoading,
    isFetching,
    isError,
    refetch,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey: [
      ...queryKeys.products,
      'landing-normal',
      selectedProductCategory,
      'infinite',
    ],
    initialPageParam: 1,
    retry: 0,
    queryFn: ({ pageParam }) =>
      fetchProductsPaginated({
        page: pageParam,
        limit: PAGE_SIZE,
        catalogType: 'NORMAL',
        category:
          selectedProductCategory === 'All'
            ? undefined
            : selectedProductCategory,
      }),
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? lastPage.page + 1 : undefined,
  });

  const { data: fixedCountData } = useQuery({
    queryKey: [...queryKeys.products, 'fixed-store-count'],
    queryFn: () =>
      fetchProductsPaginated({ page: 1, limit: 1, catalogType: 'FIXED' }),
    staleTime: 10 * 60 * 1000,
    retry: 0,
  });

  const fixedCount = fixedCountData?.total ?? 0;

  const cacheKey = `landing-normal:${selectedProductCategory}`;
  const [cachedSnapshot, setCachedSnapshot] = useState(() =>
    loadMarketplaceCache<Product>(cacheKey),
  );

  useEffect(() => {
    setCachedSnapshot(loadMarketplaceCache<Product>(cacheKey));
  }, [cacheKey]);

  const liveFetchedProducts = useMemo(
    () => dedupeById(normalPages?.pages.flatMap((p) => p.items) ?? []),
    [normalPages],
  );

  useEffect(() => {
    if (normalPages?.pages?.[0]) {
      const total = normalPages.pages[0].total ?? liveFetchedProducts.length;
      saveMarketplaceCache(cacheKey, liveFetchedProducts, total);
      setCachedSnapshot({
        items: liveFetchedProducts,
        total,
        savedAt: Date.now(),
      });
    }
  }, [cacheKey, liveFetchedProducts, normalPages]);

  const products =
    liveFetchedProducts.length > 0
      ? liveFetchedProducts
      : cachedSnapshot?.items ?? [];

  const wakeup = useWakeupRetry({
    isError,
    isFetching,
    onRetry: () => void refetch(),
  });

  const loading = isLoading && products.length === 0;
  const showWakeupSkeleton =
    loading || (isError && products.length === 0 && !wakeup.exhausted);

  // Defense in depth: guarantee Fixed/Request items never enter the main feed
  const liveOffers = useMemo(
    () =>
      products.filter(
        (p) =>
          p.status !== 'paused' &&
          p.catalogType !== 'FIXED' &&
          p.pricingMode !== 'REQUEST',
      ),
    [products],
  );

  const filteredOffers = useMemo(() => {
    return liveOffers.filter((p) => {
      if (
        selectedCategory !== 'ALL' &&
        (p.dealCategory ?? 'STANDARD') !== selectedCategory
      ) {
        return false;
      }
      return matchesProductCategory(p, selectedProductCategory);
    });
  }, [liveOffers, selectedCategory, selectedProductCategory]);

  const totalLiveCount =
    normalPages?.pages[0]?.total ??
    (liveFetchedProducts.length === 0 ? cachedSnapshot?.total : undefined) ??
    liveOffers.length;

  return (
    <AuroraMeshBackground className="relative min-h-dvh bg-canvas text-ink flex flex-col overflow-x-clip">
      <MagneticCursor />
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

            <Link
              to="/signup?role=mediator"
              className="no-underline hidden sm:inline-flex"
            >
              <Button variant="ghost" size="sm">
                Become a Mediator
              </Button>
            </Link>

            <Link to="/login" className="no-underline">
              <Button variant="secondary" size="sm" className="sv-btn-glass">
                Login
              </Button>
            </Link>

            <Link to="/signup" className="no-underline">
              <Button variant="primary" size="sm" className="sv-btn-lift">
                Register Now →
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-3 sm:py-4 flex flex-col gap-4 sv-marketplace-pb">
        <section className="sv-hero-aurora flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-1 min-w-0">
            <span className="sv-micro text-accent">ShopVault Live Marketplace</span>
            <SplitTextReveal
              as="h1"
              text="The quiet place for loud deals."
              className="sv-h1 text-ink m-0"
            />
          </div>
          <Chip tone="success" className="sv-live-pill shrink-0 self-start sm:self-center">
            {totalLiveCount} Live Drops
          </Chip>
        </section>

        <CatalogSegmentTabs
          activeTab="shop"
          shopTo="/"
          fixedTo="/fixed-store"
          fixedCount={fixedCount}
        />

        <FixedStoreBanner to="/fixed-store" availableCount={fixedCount} />

        <section id="live-offers" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Filter deals by category"
              className="sv-category-strip"
            >
              {CATEGORY_PILLS.map((pill) => {
                const active = selectedCategory === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setSelectedCategory(pill.id)}
                    aria-pressed={active}
                    className={`sv-category-pill ${
                      active ? 'sv-category-pill--active' : ''
                    }`.trim()}
                  >
                    <span>{pill.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <Link
                to="/signup?role=mediator"
                className="sv-tap-link sv-label font-medium text-ink-secondary no-underline sm:hidden"
              >
                Become a Mediator
              </Link>
              <Link
                to={isLoggedIn ? '/user/discover' : '/signup'}
                className="sv-tap-link gap-1 sv-label font-semibold text-accent no-underline shrink-0"
              >
                <span>{isLoggedIn ? 'Open Shop' : 'View All'}</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {productCategories.length > 1 && (
            <div
              role="group"
              aria-label="Filter deals by product category"
              className="sv-filter-strip"
            >
              {productCategories.map((cat) => {
                const active = selectedProductCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedProductCategory(cat)}
                    aria-pressed={active}
                    className={`sv-category-pill ${
                      active ? 'sv-category-pill--active' : ''
                    }`.trim()}
                  >
                    <span>{cat}</span>
                  </button>
                );
              })}
            </div>
          )}

          {wakeup.isWaking && (
            <div
              className="sv-wakeup-bar"
              role="status"
              aria-live="polite"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 sv-label font-medium text-ink">
                  <RefreshCw
                    className={`w-4 h-4 text-accent shrink-0 ${
                      isFetching && !shouldReduceMotion ? 'animate-spin' : ''
                    }`.trim()}
                    aria-hidden="true"
                  />
                  <span>
                    {isFetching
                      ? 'Connecting to live offers…'
                      : `Starting server… retrying in ${wakeup.secondsLeft}s`}
                  </span>
                </span>
                <span className="sv-micro text-ink-secondary tabular-nums shrink-0">
                  Attempt {wakeup.retryAttempt}/{wakeup.maxRetries}
                </span>
              </div>
              <div className="sv-wakeup-track" aria-hidden="true">
                <div
                  className="sv-wakeup-fill"
                  style={{ width: `${wakeup.progressPct}%` }}
                />
              </div>
              {products.length > 0 && (
                <span className="sv-micro text-ink-secondary">
                  Showing last saved offers while live drops refresh.
                </span>
              )}
            </div>
          )}

          {showWakeupSkeleton ? (
            <div
              className="sv-product-grid"
              aria-busy="true"
              aria-label="Loading active live offers"
            >
              {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                <Card key={idx} className="sv-product-card flex flex-col gap-3">
                  <Skeleton variant="card" />
                  <Skeleton variant="heading" />
                  <Skeleton variant="pill" />
                </Card>
              ))}
            </div>
          ) : isError && wakeup.exhausted && products.length === 0 ? (
            <EmptyState
              title="Offers are taking longer than usual"
              description="The server is still starting up. Tap retry to load the latest live drops."
              action={{
                label: 'Retry',
                onClick: () => wakeup.triggerManualRetry(),
              }}
            />
          ) : liveOffers.length === 0 && selectedProductCategory === 'All' ? (
            <div
              className="sv-product-grid"
              aria-label="Upcoming locked deals preview"
            >
              {LOCKED_PREVIEW_SLOTS.map((slot) => (
                <Card
                  key={slot.id}
                  className="sv-product-card"
                  media={
                    <div className="sv-locked-preview-media">
                      <div className="sv-brand-float">
                        <span className="sv-public-badge">{slot.tag}</span>
                      </div>
                      <div className="sv-stock-float">
                        <span className="sv-public-badge sv-public-badge--stock">
                          Dropping soon
                        </span>
                      </div>
                      <div className="sv-locked-preview-overlay">
                        <span className="sv-locked-icon-circle" aria-hidden="true">
                          <Lock className="w-4 h-4 sm:w-5 sm:h-5" />
                        </span>
                        <span className="sv-micro sm:sv-label font-medium text-ink">
                          New deals dropping soon. Register to unlock.
                        </span>
                      </div>
                    </div>
                  }
                >
                  <div className="flex flex-col gap-2 flex-1">
                    <h3 className="sv-product-title text-ink">{slot.label}</h3>
                    <div
                      className="flex items-center gap-2 pt-1"
                      aria-hidden="true"
                    >
                      <span className="sv-locked-price-bar" />
                    </div>
                    <div className="mt-auto pt-2">
                      <Link to="/signup" className="no-underline block w-full">
                        <Button
                          variant="primary"
                          fullWidth
                          className="sv-btn-lift"
                        >
                          Register to Unlock
                        </Button>
                      </Link>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          ) : filteredOffers.length === 0 ? (
            <EmptyState
              title={
                selectedCategory === 'EXCHANGE'
                  ? 'No exchange deals'
                  : selectedCategory === 'EMPTY_BOX'
                    ? 'No empty box deals'
                    : selectedCategory === 'STANDARD'
                      ? 'No standard deals'
                      : 'No matching live offers'
              }
              description="Try another deal category to see available drops."
              action={{
                label: 'Show all offers',
                onClick: () => {
                  setSelectedCategory('ALL');
                  setSelectedProductCategory('All');
                },
              }}
            />
          ) : (
            <motion.div layout={!shouldReduceMotion} className="sv-product-grid">
              <AnimatePresence mode="popLayout">
                {filteredOffers.map((product) => (
                  <motion.div
                    key={product.id}
                    layout={!shouldReduceMotion}
                    initial={
                      shouldReduceMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: 10, scale: 0.98 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={
                      shouldReduceMotion
                        ? { opacity: 0 }
                        : { opacity: 0, scale: 0.96 }
                    }
                    transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
                    className="flex min-w-0"
                  >
                    <PublicProductCard
                      product={product}
                      onBuyNow={openBuySheet}
                      className="w-full"
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>
          )}

          {!showWakeupSkeleton && (
            <InfiniteScrollSentinel
              hasMore={Boolean(hasNextPage)}
              isFetchingNextPage={isFetchingNextPage}
              onLoadMore={() => void fetchNextPage()}
              itemCount={products.length}
              variant="grid"
            />
          )}
        </section>
      </main>

      <BuyNowSheet
        open={buySheetOpen}
        product={buyProduct}
        onOpened={clearOpeningTimer}
        onClose={() => {
          clearOpeningTimer();
          setBuySheetOpen(false);
          setBuyProduct(null);
        }}
        onSubmitted={(_order, message) => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.userOrders });
          setToastTone('success');
          setToast(message);
        }}
      />

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AuroraMeshBackground>
  );
}
