import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Bookmark,
  Clock,
  ExternalLink,
  LayoutGrid,
  List,
  MapPin,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  CatalogSegmentTabs,
  FixedStoreBanner,
} from '../../components/shop/FixedStoreDiscovery';
import { ProductCard } from '../../components/shop/ProductCard';
import { BuyNowSheet } from '../../components/shop/BuyNowSheet';
import { SourceBadge } from '../../components/shop/SourceBadge';
import {
  getPublicDiscountPercent,
  getPublicMrp,
  getPublicVisiblePrice,
} from '../../lib/publicPrice';
import {
  AuroraMeshBackground,
  MagneticCursor,
} from '../../components/motion';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  InfiniteScrollSentinel,
  Input,
  Skeleton,
  Table,
  Toast,
  type TableColumn,
} from '../../components/ui';
import { matchesProductCategory } from '../../data/categories';
import { buildDealProductOrderUrl } from '../../lib/dealProductUrl';
import { useCategories } from '../../hooks/useCategories';
import { dedupeById } from '../../hooks/useInfiniteScroll';
import {
  loadMarketplaceCache,
  saveMarketplaceCache,
  useWakeupRetry,
} from '../../hooks/useWakeupRetry';
import { DISCOVER_LOCATIONS } from '../../data/deals';
import type { OrderSubmission, Product } from '../../data/products';
import {
  fetchMyPriceRequests,
  fetchProductCheckoutFee,
  fetchProductsPaginated,
  fetchUserOrders,
  formatINR,
  loadRecentProductIds,
  loadSavedProductIds,
  recordRecentProductId,
  toggleSavedProductId,
} from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useDebounce } from '../../lib/useDebounce';

type DealCategoryFilter = 'ALL' | 'STANDARD' | 'EXCHANGE' | 'EMPTY_BOX';

const DEAL_CATEGORY_PILLS: Array<{ id: DealCategoryFilter; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'STANDARD', label: 'Standard' },
  { id: 'EXCHANGE', label: 'Exchange Deals' },
  { id: 'EMPTY_BOX', label: 'Empty Boxes' },
];

type ShopFilter =
  | 'All'
  | 'Amazon'
  | 'Flipkart'
  | 'Under ₹2000'
  | 'Under ₹5000'
  | 'Available now';

type ViewMode = 'grid' | 'table';

const SHOP_FILTERS: ShopFilter[] = [
  'All',
  'Amazon',
  'Flipkart',
  'Under ₹2000',
  'Under ₹5000',
  'Available now',
];

export interface DiscoverPageProps {
  onOpenBuyNow?: (product: Product) => void;
}

export function DiscoverPage({ onOpenBuyNow }: DiscoverPageProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const shouldReduceMotion = useReducedMotion();
  const [savedIds, setSavedIds] = useState<string[]>(() =>
    loadSavedProductIds(),
  );
  const [recentIds, setRecentIds] = useState<string[]>(() =>
    loadRecentProductIds(),
  );

  const PAGE_SIZE = 24;
  const [selectedProductCategory, setSelectedProductCategory] =
    useState<string>('All');
  const { categoryPills: productCategories } = useCategories();

  // Main Discover feed strictly fetches NORMAL direct-buy deals only with infinite scroll
  const {
    data: normalPages,
    isLoading: productsLoading,
    isFetching: productsFetching,
    isError: productsError,
    refetch: refetchProducts,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey: [
      ...queryKeys.products,
      'discover-normal',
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

  const { data: myRequests = [] } = useQuery({
    queryKey: queryKeys.myPriceRequests,
    queryFn: () => fetchMyPriceRequests({ take: 50 }),
  });

  const { data: orders = [], isLoading: ordersLoading } = useQuery({
    queryKey: queryKeys.userOrders,
    queryFn: () => fetchUserOrders({ take: 100 }),
  });

  const cacheKey = `discover-normal:${selectedProductCategory}`;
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
    isError: productsError,
    isFetching: productsFetching,
    onRetry: () => void refetchProducts(),
  });

  const loading = productsLoading && products.length === 0 ? true : ordersLoading && products.length === 0;
  const showWakeupSkeleton =
    loading || (productsError && products.length === 0 && !wakeup.exhausted);

  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query, 300);
  const [selectedCategory, setSelectedCategory] =
    useState<DealCategoryFilter>('ALL');
  const [activeFilter, setActiveFilter] = useState<ShopFilter>('All');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [location, setLocation] = useState(DISCOVER_LOCATIONS[0]);
  const [locationSheetOpen, setLocationSheetOpen] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [buyProduct, setBuyProduct] = useState<Product | null>(null);
  const [buySheetOpen, setBuySheetOpen] = useState(false);
  const [openingProductId, setOpeningProductId] = useState<string | null>(null);
  const [inspectItem, setInspectItem] = useState<{
    id: string;
    name: string;
    imageUrl: string;
    category?: string;
  } | null>(null);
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

  const locationBtnRef = useRef<HTMLButtonElement>(null);
  const filterBtnRef = useRef<HTMLButtonElement>(null);

  const orderedProductIds = useMemo(
    () => new Set(orders.map((o) => o.productId)),
    [orders],
  );

  // Defense in depth: guarantee Fixed/Request items never enter the main Normal feed
  const visibleCatalog = useMemo(
    () =>
      products.filter(
        (p) =>
          p.status !== 'paused' &&
          p.catalogType !== 'FIXED' &&
          p.pricingMode !== 'REQUEST',
      ),
    [products],
  );

  const filteredProducts = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return visibleCatalog.filter((p) => {
      if (
        selectedCategory !== 'ALL' &&
        (p.dealCategory ?? 'STANDARD') !== selectedCategory
      ) {
        return false;
      }
      if (!matchesProductCategory(p, selectedProductCategory)) {
        return false;
      }
      if (activeFilter === 'Amazon' && p.sourcePlatform !== 'amazon')
        return false;
      if (activeFilter === 'Flipkart' && p.sourcePlatform !== 'flipkart')
        return false;
      if (
        activeFilter === 'Under ₹2000' &&
        ((p.dealModel ?? p.adminEarningType) === 'COMMISSION'
          ? p.actualPrice
          : p.offerPrice) >= 2000
      )
        return false;
      if (
        activeFilter === 'Under ₹5000' &&
        ((p.dealModel ?? p.adminEarningType) === 'COMMISSION'
          ? p.actualPrice
          : p.offerPrice) >= 5000
      )
        return false;
      if (
        activeFilter === 'Available now' &&
        (p.status === 'sold_out' || p.available === 0)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sourcePlatform.toLowerCase().includes(q) ||
        (p.category ?? '').toLowerCase().includes(q)
      );
    });
  }, [
    visibleCatalog,
    selectedCategory,
    selectedProductCategory,
    activeFilter,
    debouncedQuery,
  ]);

  const indexedRows = useMemo(
    () => filteredProducts.map((product, index) => ({ product, index: index + 1 })),
    [filteredProducts],
  );

  const savedProducts = useMemo(
    () => visibleCatalog.filter((p) => savedIds.includes(p.id)),
    [visibleCatalog, savedIds],
  );

  const recentProducts = useMemo(
    () =>
      recentIds
        .map((id) => visibleCatalog.find((p) => p.id === id))
        .filter((p): p is Product => Boolean(p)),
    [visibleCatalog, recentIds],
  );

  const handleToggleSave = (id: string) => {
    setSavedIds(toggleSavedProductId(id));
  };

  const clearOpeningTimer = () => {
    if (openingToastTimerRef.current) {
      window.clearTimeout(openingToastTimerRef.current);
      openingToastTimerRef.current = null;
    }
    setOpeningProductId(null);
  };

  const preloadProduct = (product: Product) => {
    void queryClient.prefetchQuery({
      queryKey: ['product-checkout-fee', product.id],
      queryFn: () => fetchProductCheckoutFee(product.id),
      staleTime: 60 * 1000,
    });
  };

  const handleBuyNow = (product: Product) => {
    setOpeningProductId(product.id);
    setRecentIds(recordRecentProductId(product.id));
    if (onOpenBuyNow) {
      onOpenBuyNow(product);
      window.requestAnimationFrame(() => setOpeningProductId(null));
      return;
    }
    if (openingToastTimerRef.current) {
      window.clearTimeout(openingToastTimerRef.current);
    }
    openingToastTimerRef.current = window.setTimeout(() => {
      setToastTone('success');
      setToast('Opening order form...');
      openingToastTimerRef.current = null;
    }, 400);
    setBuyProduct(product);
    setBuySheetOpen(true);
  };

  const handleInspect = (product: Product) => {
    setRecentIds(recordRecentProductId(product.id));
    setInspectItem({
      id: product.id,
      name: product.name,
      imageUrl: product.imageUrl,
      category: product.category,
    });
  };

  const hasActiveFilter = activeFilter !== 'All';

  const tableColumns: TableColumn<{ product: Product; index: number }>[] = [
    {
      key: 'index',
      header: '#',
      align: 'left',
      render: ({ index }) => (
        <span className="sv-label text-ink-secondary tabular-nums">{index}</span>
      ),
    },
    {
      key: 'product',
      header: 'PRODUCT',
      align: 'left',
      render: ({ product }) => (
        <div className="flex items-center gap-3 min-w-0">
          <div className="sv-table-thumb">
            <img src={product.imageUrl} alt={product.name} />
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <span className="sv-body font-semibold text-ink truncate max-w-xs">
              {product.name}
            </span>
            <div className="flex items-center gap-2">
              <SourceBadge platform={product.sourcePlatform} />
              {(() => {
                const orderUrl = buildDealProductOrderUrl(product);
                if (!orderUrl) return null;
                return (
                  <a
                    href={orderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 sv-micro text-accent no-underline"
                  >
                    <span>Order link</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                );
              })()}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'details',
      header: 'DEAL DETAILS',
      align: 'left',
      render: ({ product }) => (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1">
            {(product.dealType === 'review' || product.dealType === 'both') && (
              <Chip tone="neutral">Review</Chip>
            )}
            {(product.dealType === 'rating' || product.dealType === 'both') && (
              <Chip tone="neutral">Rating</Chip>
            )}
          </div>
          <span className="sv-micro text-ink-secondary">
            {product.available} slots ·{' '}
            {(() => {
              const vp = getPublicVisiblePrice(product);
              return vp === null ? 'Price on Request' : formatINR(vp);
            })()}
          </span>
        </div>
      ),
    },
    {
      key: 'price',
      header: 'OFFER / MRP',
      align: 'right',
      render: ({ product }) => {
        const rawVisible = getPublicVisiblePrice(product);
        if (rawVisible === null) {
          return (
            <span className="sv-label font-medium text-ink-secondary">
              Price on Request
            </span>
          );
        }
        const mrpPrice = getPublicMrp(product);
        const discountPct = getPublicDiscountPercent(product);
        return (
          <div className="flex flex-col items-end gap-0.5">
            <span className="sv-body font-semibold text-accent tabular-nums">
              {formatINR(rawVisible)}
            </span>
            {mrpPrice > rawVisible && rawVisible > 0 && (
              <span className="sv-micro text-ink-tertiary tabular-nums">
                <span className="line-through">{formatINR(mrpPrice)}</span>
                {discountPct > 0 ? ` · ${discountPct}% OFF` : ''}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'slots',
      header: 'AVAILABLE SLOTS',
      align: 'left',
      render: ({ product }) => {
        const isLowOrOut = product.available < 5 || product.status === 'sold_out';
        return (
          <div className="inline-flex items-center gap-2">
            <span
              className={`sv-avail-dot ${
                isLowOrOut ? 'sv-avail-dot--danger' : 'sv-avail-dot--ok'
              }`}
              aria-hidden="true"
            />
            <span className="sv-label text-ink tabular-nums">
              {product.available} left
            </span>
          </div>
        );
      },
    },
    {
      key: 'action',
      header: 'ACTION',
      align: 'right',
      render: ({ product }) => {
        const isOrdered = orderedProductIds.has(product.id);
        const isSoldOut =
          product.status === 'sold_out' || product.available === 0;

        if (isOrdered) {
          return (
            <Button variant="ghost" size="sm" disabled>
              Pending
            </Button>
          );
        }
        if (isSoldOut) {
          return (
            <Button variant="secondary" size="sm" disabled>
              Sold out
            </Button>
          );
        }
        const isOpening = openingProductId === product.id;
        return (
          <Button
            variant="primary"
            size="sm"
            loading={isOpening}
            disabled={isOpening}
            onClick={() => handleBuyNow(product)}
          >
            {isOpening ? 'Loading...' : 'Buy Now'}
          </Button>
        );
      },
    },
  ];

  return (
    <AppShell variant="user" title="Available Deals">
      <AuroraMeshBackground className="relative">
        <MagneticCursor />
        <div className="sv-shop-container relative z-10 mx-auto flex flex-col gap-3 sm:gap-4">
          <CatalogSegmentTabs
            activeTab="shop"
            shopTo="/user/discover"
            fixedTo="/user/fixed-store"
            fixedCount={fixedCount}
          />

          <FixedStoreBanner
            to="/user/fixed-store"
            availableCount={fixedCount}
            quotesCount={myRequests.length}
          />

          {/* Top Row: Deal Category Pills + Compact Search/Filter/View Controls */}
          <section
            aria-label="Category filters and search"
            className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 sm:gap-3"
          >
            <div
              role="group"
              aria-label="Filter deals by category"
              className="sv-category-strip"
            >
              {DEAL_CATEGORY_PILLS.map((pill) => {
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

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-36 sm:w-52">
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onClear={() => setQuery('')}
                  placeholder="Search deals..."
                  aria-label="Search shop products"
                />
              </div>

              <button
                ref={locationBtnRef}
                type="button"
                className="sv-location-pill"
                onClick={() => setLocationSheetOpen(true)}
                aria-label={`Change location, currently ${location}`}
              >
                <MapPin className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                <span className="truncate">{location}</span>
              </button>

              <button
                ref={filterBtnRef}
                type="button"
                onClick={() => setFilterSheetOpen(true)}
                className="sv-icon-btn sv-filter-btn"
                aria-label={
                  hasActiveFilter || selectedProductCategory !== 'All'
                    ? `Filter products (${activeFilter} active)`
                    : 'Filter products'
                }
              >
                <SlidersHorizontal className="w-5 h-5" aria-hidden="true" />
                {(hasActiveFilter || selectedProductCategory !== 'All') && (
                  <span className="sv-filter-dot" aria-hidden="true" />
                )}
              </button>

              <div
                className="sv-view-toggle"
                role="group"
                aria-label="Catalog layout view"
              >
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-pressed={viewMode === 'grid'}
                  aria-label="Grid View"
                  className={`sv-view-btn ${
                    viewMode === 'grid' ? 'sv-view-btn--active' : ''
                  }`.trim()}
                >
                  <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  aria-pressed={viewMode === 'table'}
                  aria-label="Table View"
                  className={`sv-view-btn ${
                    viewMode === 'table' ? 'sv-view-btn--active' : ''
                  }`.trim()}
                >
                  <List className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </div>
          </section>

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
                      productsFetching && !shouldReduceMotion ? 'animate-spin' : ''
                    }`.trim()}
                    aria-hidden="true"
                  />
                  <span>
                    {productsFetching
                      ? 'Connecting to live deals…'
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
                  Showing last saved deals while live drops refresh.
                </span>
              )}
            </div>
          )}

          {showWakeupSkeleton ? (
            <div
              className="sv-product-grid"
              aria-busy="true"
              aria-label="Loading products"
            >
              {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                <Card key={idx} className="sv-product-card flex flex-col gap-3">
                  <Skeleton variant="card" />
                  <Skeleton variant="heading" />
                  <Skeleton variant="pill" />
                </Card>
              ))}
            </div>
          ) : productsError && wakeup.exhausted && products.length === 0 ? (
            <EmptyState
              title="Deals are taking longer than usual"
              description="The server is still starting up. Tap retry to load the latest deals."
              action={{
                label: 'Retry',
                onClick: () => wakeup.triggerManualRetry(),
              }}
            />
          ) : (
            <div className="sv-content-crossfade flex flex-col gap-4 sm:gap-6">
              <section aria-label="Normal deals catalog" className="flex flex-col gap-3">
                {/* Dynamic Product Category Pills */}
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

                {(hasActiveFilter ||
                  selectedCategory !== 'ALL' ||
                  selectedProductCategory !== 'All' ||
                  query.trim()) && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {hasActiveFilter && <Chip tone="neutral">{activeFilter}</Chip>}
                      {selectedProductCategory !== 'All' && (
                        <Chip tone="neutral">{selectedProductCategory}</Chip>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setActiveFilter('All');
                        setSelectedCategory('ALL');
                        setSelectedProductCategory('All');
                        setQuery('');
                      }}
                    >
                      Clear filters
                    </Button>
                  </div>
                )}

                {filteredProducts.length === 0 ? (
                  <EmptyState
                    title={
                      selectedCategory === 'EXCHANGE'
                        ? 'No exchange deals'
                        : selectedCategory === 'EMPTY_BOX'
                          ? 'No empty box deals'
                          : selectedCategory === 'STANDARD'
                            ? 'No standard deals'
                            : 'No matching deals'
                    }
                    description="No direct-buy deals match your current category, search, or filter."
                    action={{
                      label: 'Reset filters',
                      onClick: () => {
                        setActiveFilter('All');
                        setSelectedCategory('ALL');
                        setSelectedProductCategory('All');
                        setQuery('');
                      },
                    }}
                  />
                ) : viewMode === 'grid' ? (
                  <>
                    <motion.div
                      layout={!shouldReduceMotion}
                      className="sv-product-grid"
                    >
                      <AnimatePresence mode="popLayout">
                        {filteredProducts.map((product) => (
                          <motion.div
                            key={product.id}
                            layout={!shouldReduceMotion}
                            initial={
                              shouldReduceMotion
                                ? { opacity: 0 }
                                : { opacity: 0, y: 12, scale: 0.98 }
                            }
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={
                              shouldReduceMotion
                                ? { opacity: 0 }
                                : { opacity: 0, scale: 0.96 }
                            }
                            transition={{
                              duration: 0.24,
                              ease: [0.2, 0.8, 0.2, 1],
                            }}
                            className="flex min-w-0"
                          >
                            <ProductCard
                              product={product}
                              saved={savedIds.includes(product.id)}
                              isOpening={openingProductId === product.id}
                              onToggleSave={handleToggleSave}
                              onPreload={preloadProduct}
                              onBuyNow={handleBuyNow}
                              onInspect={handleInspect}
                              className="w-full"
                            />
                          </motion.div>
                        ))}
                      </AnimatePresence>
                    </motion.div>

                    <InfiniteScrollSentinel
                      hasMore={Boolean(hasNextPage)}
                      isFetchingNextPage={isFetchingNextPage}
                      onLoadMore={() => void fetchNextPage()}
                      itemCount={products.length}
                      variant="grid"
                    />
                  </>
                ) : (
                  <>
                    <Table
                      ariaLabel="Available deals catalog table"
                      columns={tableColumns}
                      rows={indexedRows}
                      keyExtractor={({ product }) => product.id}
                    />

                    <div className="sv-mobile-cards">
                      {indexedRows.map(({ product, index }) => {
                        const isOrdered = orderedProductIds.has(product.id);
                        const isSoldOut =
                          product.status === 'sold_out' || product.available === 0;
                        const isLowOrOut =
                          product.available < 5 || product.status === 'sold_out';

                        return (
                          <Card key={product.id} className="flex flex-col gap-4">
                            <div className="flex items-start gap-3 min-w-0">
                              <span className="sv-micro text-ink-secondary pt-1 tabular-nums">
                                #{index}
                              </span>
                              <div className="sv-table-thumb">
                                <img
                                  src={product.imageUrl}
                                  alt={product.name}
                                  loading="lazy"
                                  decoding="async"
                                />
                              </div>
                              <div className="flex-1 min-w-0 flex flex-col gap-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <SourceBadge platform={product.sourcePlatform} />
                                  {(() => {
                                    const orderUrl = buildDealProductOrderUrl(product);
                                    if (!orderUrl) return null;
                                    return (
                                      <a
                                        href={orderUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 sv-micro text-accent no-underline"
                                      >
                                        <span>Order link</span>
                                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                      </a>
                                    );
                                  })()}
                                </div>
                                <h3 className="sv-body font-semibold text-ink m-0">
                                  {product.name}
                                </h3>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1">
                                {(product.dealType === 'review' ||
                                  product.dealType === 'both') && (
                                  <Chip tone="neutral">Review</Chip>
                                )}
                                {(product.dealType === 'rating' ||
                                  product.dealType === 'both') && (
                                  <Chip tone="neutral">Rating</Chip>
                                )}
                              </div>
                              <div className="inline-flex items-center gap-2">
                                <span
                                  className={`sv-avail-dot ${
                                    isLowOrOut
                                      ? 'sv-avail-dot--danger'
                                      : 'sv-avail-dot--ok'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="sv-label text-ink tabular-nums">
                                  {product.available} left
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-3 pt-3 border-t border-line">
                              <div className="flex flex-col">
                                <span className="sv-micro text-ink-tertiary">
                                  OFFER PRICE
                                </span>
                                <div className="flex flex-wrap items-baseline gap-1.5">
                                  {(() => {
                                    const vp = getPublicVisiblePrice(product);
                                    if (vp === null) {
                                      return (
                                        <span className="sv-label font-semibold text-ink-secondary">
                                          Price on Request
                                        </span>
                                      );
                                    }
                                    const mrp = getPublicMrp(product);
                                    const pct = getPublicDiscountPercent(product);
                                    return (
                                      <>
                                        <span className="sv-h2 font-semibold text-accent tabular-nums">
                                          {formatINR(vp)}
                                        </span>
                                        {mrp > vp && vp > 0 && (
                                          <span className="sv-micro text-ink-tertiary line-through tabular-nums">
                                            {formatINR(mrp)}
                                          </span>
                                        )}
                                        {pct > 0 && (
                                          <span className="sv-discount-pill tabular-nums">
                                            {pct}% OFF
                                          </span>
                                        )}
                                      </>
                                    );
                                  })()}
                                </div>
                              </div>

                              {isOrdered ? (
                                <Button variant="ghost" size="sm" disabled>
                                  Pending
                                </Button>
                              ) : isSoldOut ? (
                                <Button variant="secondary" size="sm" disabled>
                                  Sold out
                                </Button>
                              ) : (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  loading={openingProductId === product.id}
                                  disabled={openingProductId === product.id}
                                  onClick={() => handleBuyNow(product)}
                                >
                                  {openingProductId === product.id ? 'Loading...' : 'Buy Now'}
                                </Button>
                              )}
                            </div>
                          </Card>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>

              {/* Saved Section at Bottom */}
              {savedProducts.length > 0 && (
                <section aria-label="Saved products" className="flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Bookmark className="w-4 h-4 text-accent" aria-hidden="true" />
                      <h2 className="sv-h2 text-ink">Saved</h2>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => navigate('/user/saved')}
                    >
                      See all
                    </Button>
                  </div>
                  <div className="sv-product-grid">
                    {savedProducts.map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        saved
                        isOpening={openingProductId === product.id}
                        onToggleSave={handleToggleSave}
                        onBuyNow={handleBuyNow}
                        onInspect={handleInspect}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Recently Viewed Section at Bottom */}
              {recentProducts.length > 0 && (
                <section
                  aria-label="Recently viewed products"
                  className="flex flex-col gap-4"
                >
                  <div className="flex items-center gap-2">
                    <Clock
                      className="w-4 h-4 text-ink-secondary"
                      aria-hidden="true"
                    />
                    <h2 className="sv-h2 text-ink">Recently viewed</h2>
                  </div>
                  <div className="sv-product-grid">
                    {recentProducts.map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        saved={savedIds.includes(product.id)}
                        isOpening={openingProductId === product.id}
                        onToggleSave={handleToggleSave}
                        onBuyNow={handleBuyNow}
                        onInspect={handleInspect}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>

        {/* Filter BottomSheet */}
        <BottomSheet
          open={filterSheetOpen}
          onClose={() => setFilterSheetOpen(false)}
          title="Filter deals"
          triggerRef={filterBtnRef}
        >
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <span className="sv-micro text-ink-secondary">Category</span>
              <div
                role="group"
                aria-label="Store category filters"
                className="flex flex-wrap gap-2"
              >
                {productCategories.map((cat) => (
                  <Chip
                    key={cat}
                    interactive
                    active={selectedProductCategory === cat}
                    onClick={() => {
                      setSelectedProductCategory(cat);
                      setFilterSheetOpen(false);
                    }}
                  >
                    {cat}
                  </Chip>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="sv-micro text-ink-secondary">Platform &amp; Budget</span>
              <div
                role="group"
                aria-label="Product filters"
                className="flex flex-wrap gap-2"
              >
                {SHOP_FILTERS.map((f) => (
                  <Chip
                    key={f}
                    interactive
                    active={activeFilter === f}
                    onClick={() => {
                      setActiveFilter(f);
                      setFilterSheetOpen(false);
                    }}
                  >
                    {f}
                  </Chip>
                ))}
              </div>
            </div>

            {(hasActiveFilter || selectedProductCategory !== 'All') && (
              <Button
                variant="secondary"
                fullWidth
                onClick={() => {
                  setActiveFilter('All');
                  setSelectedProductCategory('All');
                  setFilterSheetOpen(false);
                }}
              >
                Reset filter
              </Button>
            )}
          </div>
        </BottomSheet>

        {/* Location Picker BottomSheet */}
        <BottomSheet
          open={locationSheetOpen}
          onClose={() => setLocationSheetOpen(false)}
          title="Select marketplace location"
          triggerRef={locationBtnRef}
        >
          <div className="flex flex-col gap-2">
            {DISCOVER_LOCATIONS.map((city) => (
              <Button
                key={city}
                variant={city === location ? 'primary' : 'secondary'}
                fullWidth
                className="justify-start"
                onClick={() => {
                  setLocation(city);
                  setLocationSheetOpen(false);
                }}
              >
                {city}
              </Button>
            ))}
          </div>
        </BottomSheet>

        <BottomSheet
          open={Boolean(inspectItem)}
          onClose={() => setInspectItem(null)}
          title={inspectItem ? inspectItem.name : 'Deal Preview'}
          variant="modal"
        >
          {inspectItem && (
            <motion.div
              layoutId={`inspect-${inspectItem.id}`}
              className="flex flex-col gap-4"
            >
              <img
                src={inspectItem.imageUrl}
                alt={inspectItem.name}
                className="sv-sample-img"
              />
              {inspectItem.category && (
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone="neutral">{inspectItem.category}</Chip>
                </div>
              )}
            </motion.div>
          )}
        </BottomSheet>

        <BuyNowSheet
          open={buySheetOpen}
          product={buyProduct}
          onOpened={clearOpeningTimer}
          onClose={() => {
            clearOpeningTimer();
            setBuySheetOpen(false);
            setBuyProduct(null);
          }}
          onSubmitted={(order, message) => {
            queryClient.setQueryData<OrderSubmission[]>(
              queryKeys.userOrders,
              (prev = []) => [
                order,
                ...prev.filter((o) => o.id !== order.id),
              ],
            );
            void queryClient.invalidateQueries({
              queryKey: queryKeys.userOrders,
            });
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
    </AppShell>
  );
}
