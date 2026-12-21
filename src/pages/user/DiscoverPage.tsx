import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Bookmark,
  Clock,
  ExternalLink,
  Layers,
  LayoutGrid,
  List,
  MapPin,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { FixedProductCard } from '../../components/shop/FixedProductCard';
import { FixedProductDetailModal } from '../../components/shop/FixedProductDetailModal';
import { ProductCard } from '../../components/shop/ProductCard';
import { BuyNowSheet } from '../../components/shop/BuyNowSheet';
import { RequestPriceCard } from '../../components/shop/RequestPriceCard';
import { SourceBadge } from '../../components/shop/SourceBadge';
import {
  AuroraMeshBackground,
  BentoStagger,
  BentoTile,
  GlassDrawer,
  HorizontalLookbook,
  MagneticCursor,
  SplitTextReveal,
} from '../../components/motion';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
  Skeleton,
  Table,
  Toast,
  type TableColumn,
} from '../../components/ui';
import {
  matchesProductCategory,
} from '../../data/categories';
import { useCategories } from '../../hooks/useCategories';
import { DISCOVER_LOCATIONS } from '../../data/deals';
import type {
  DirectOrder,
  OrderSubmission,
  PriceRequest,
  Product,
} from '../../data/products';
import {
  createPriceRequest,
  fetchMyPriceRequests,
  fetchProductCheckoutFee,
  fetchProducts,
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

const DirectCheckoutSheet = lazy(() =>
  import('../../components/shop/DirectCheckoutSheet').then((m) => ({
    default: m.DirectCheckoutSheet,
  })),
);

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

  const [fixedLimit, setFixedLimit] = useState(24);
  const [requestLimit, setRequestLimit] = useState(24);
  const [feedLimit, setFeedLimit] = useState(24);
  const [catalogSegment, setCatalogSegment] = useState<
    'ALL' | 'NORMAL' | 'FIXED' | 'REQUEST'
  >('ALL');
  const { categoryPills: productCategories } = useCategories();

  const {
    data: products = [],
    isLoading: productsLoading,
    isError: productsError,
    error: productsErrorObj,
    refetch: refetchProducts,
  } = useQuery({
    queryKey: [...queryKeys.products, 'FIXED', fixedLimit],
    queryFn: () => fetchProducts({ pricingMode: 'FIXED', take: fixedLimit }),
  });

  const { data: requestProducts = [] } = useQuery({
    queryKey: [...queryKeys.products, 'REQUEST', requestLimit],
    queryFn: () => fetchProducts({ pricingMode: 'REQUEST', take: requestLimit }),
  });

  const { data: fixedCatalogProducts = [] } = useQuery({
    queryKey: [...queryKeys.products, 'CATALOG_FIXED'],
    queryFn: () => fetchProducts({ catalogType: 'FIXED', take: 48 }),
  });

  const [selectedProductCategory, setSelectedProductCategory] =
    useState<string>('All');

  const { data: unifiedPage, isLoading: unifiedLoading } = useQuery({
    queryKey: [
      ...queryKeys.products,
      'discover-unified',
      catalogSegment,
      selectedProductCategory,
      feedLimit,
    ],
    queryFn: () =>
      fetchProductsPaginated({
        page: 1,
        limit: feedLimit,
        category:
          selectedProductCategory === 'All'
            ? undefined
            : selectedProductCategory,
        catalogType:
          catalogSegment === 'FIXED'
            ? 'FIXED'
            : catalogSegment === 'NORMAL'
              ? 'NORMAL'
              : undefined,
        pricingMode:
          catalogSegment === 'REQUEST'
            ? 'REQUEST'
            : catalogSegment === 'NORMAL'
              ? 'FIXED'
              : undefined,
      }),
    placeholderData: (prev) => prev,
  });

  const { data: myRequests = [] } = useQuery({
    queryKey: queryKeys.myPriceRequests,
    queryFn: () => fetchMyPriceRequests({ take: 50 }),
  });

  const { data: orders = [], isLoading: ordersLoading } = useQuery({
    queryKey: queryKeys.userOrders,
    queryFn: () => fetchUserOrders({ take: 100 }),
  });

  const loading = productsLoading || ordersLoading;
  const productsErrorMessage =
    productsErrorObj instanceof Error && productsErrorObj.message
      ? productsErrorObj.message
      : 'Could not reach the server. Please try again.';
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
  const [buyQuote, setBuyQuote] = useState<PriceRequest | null>(null);
  const [buySheetOpen, setBuySheetOpen] = useState(false);
  const [fixedInspectProduct, setFixedInspectProduct] = useState<Product | null>(
    null,
  );
  const [directBuyTarget, setDirectBuyTarget] = useState<{
    product: Product;
    quote?: PriceRequest | null;
  } | null>(null);
  const [openingProductId, setOpeningProductId] = useState<string | null>(null);
  const [requestingId, setRequestingId] = useState<string | null>(null);
  const [requestErrors, setRequestErrors] = useState<Record<string, string>>({});
  const [quotesDrawerOpen, setQuotesDrawerOpen] = useState(false);
  const [inspectItem, setInspectItem] = useState<{
    id: string;
    name: string;
    imageUrl: string;
    category?: string;
    sourcePlatform?: string;
    isRequest?: boolean;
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

  const visibleCatalog = useMemo(
    () =>
      products.filter(
        (p) => p.status !== 'paused' && p.pricingMode !== 'REQUEST',
      ),
    [products],
  );

  const visibleSpecialCatalog = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return requestProducts.filter((p) => {
      if (p.status === 'paused') return false;
      if (!matchesProductCategory(p, selectedProductCategory)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category ?? '').toLowerCase().includes(q)
      );
    });
  }, [requestProducts, selectedProductCategory, debouncedQuery]);

  const visibleDirectFixedCatalog = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return fixedCatalogProducts.filter((p) => {
      if (p.status === 'paused' || p.pricingMode === 'REQUEST') return false;
      if (!matchesProductCategory(p, selectedProductCategory)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category ?? '').toLowerCase().includes(q)
      );
    });
  }, [fixedCatalogProducts, selectedProductCategory, debouncedQuery]);

  const myRequestByProductId = useMemo(
    () => new Map(myRequests.map((r) => [r.productId, r])),
    [myRequests],
  );

  const mixedFeedItems = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return (unifiedPage?.items ?? []).filter((p) => {
      if (p.status === 'paused') return false;
      if (
        catalogSegment === 'NORMAL' &&
        selectedCategory !== 'ALL' &&
        (p.dealCategory ?? 'STANDARD') !== selectedCategory
      ) {
        return false;
      }
      if (!matchesProductCategory(p, selectedProductCategory)) return false;
      if (activeFilter === 'Amazon' && p.sourcePlatform !== 'amazon')
        return false;
      if (activeFilter === 'Flipkart' && p.sourcePlatform !== 'flipkart')
        return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sourcePlatform.toLowerCase().includes(q) ||
        (p.category ?? '').toLowerCase().includes(q)
      );
    });
  }, [
    unifiedPage,
    catalogSegment,
    selectedCategory,
    selectedProductCategory,
    activeFilter,
    debouncedQuery,
  ]);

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

  const handleBuyNow = (product: Product, quote?: PriceRequest | null) => {
    if (product.catalogType === 'FIXED') {
      setDirectBuyTarget({ product, quote: quote ?? null });
      return;
    }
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
    setBuyQuote(quote ?? null);
    setBuyProduct(product);
    setBuySheetOpen(true);
  };

  const handleRequestPrice = async (productId: string) => {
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
      void queryClient.invalidateQueries({ queryKey: queryKeys.products });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to submit price request.';
      setRequestErrors((prev) => ({ ...prev, [productId]: msg }));
      setToastTone('danger');
      setToast(msg);
    } finally {
      setRequestingId(null);
    }
  };

  const handleInspect = (product: Product) => {
    setRecentIds(recordRecentProductId(product.id));
    setInspectItem({
      id: product.id,
      name: product.name,
      imageUrl: product.imageUrl,
      category: product.category,
      sourcePlatform: product.sourcePlatform,
      isRequest: product.pricingMode === 'REQUEST',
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
              <a
                href={product.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 sv-micro text-accent no-underline"
              >
                <span>Order link</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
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
            {formatINR(
              (product.dealModel ?? product.adminEarningType) === 'COMMISSION'
                ? Math.max(0, product.dealFee || 0)
                : Math.max(0, product.actualPrice - product.offerPrice),
            )}
          </span>
        </div>
      ),
    },
    {
      key: 'price',
      header: 'ORIGINAL PRICE',
      align: 'right',
      render: ({ product }) => (
        <span className="sv-body font-medium text-ink tabular-nums">
          {formatINR(product.actualPrice)}
        </span>
      ),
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
      <div className="sv-shop-container relative z-10 mx-auto flex flex-col gap-2 sm:gap-3">
        {/* Top Row: Category Pills + Compact Search/Filter/View Controls */}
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

        {loading ? (
          <div
            className="sv-product-grid"
            aria-busy="true"
            aria-label="Loading products"
          >
            {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
              <Card key={idx} className="flex flex-col gap-3">
                <Skeleton variant="card" />
                <Skeleton variant="heading" />
                <Skeleton variant="pill" />
              </Card>
            ))}
          </div>
        ) : productsError && products.length === 0 ? (
          <EmptyState
            title="Unable to load deals"
            description={productsErrorMessage}
            action={{
              label: 'Retry',
              onClick: () => void refetchProducts(),
            }}
          />
        ) : (
          <div className="sv-content-crossfade flex flex-col gap-4 sm:gap-6">
            <section aria-label="Shop catalog" className="flex flex-col gap-2 sm:gap-3">
              {/* Catalog Segment Pills */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Filter catalog type"
                  className="sv-filter-strip"
                >
                  {(
                    [
                      { id: 'ALL', label: 'All' },
                      { id: 'NORMAL', label: 'Direct Buy (Normal)' },
                      { id: 'FIXED', label: 'Fixed Store' },
                      { id: 'REQUEST', label: 'Request Price' },
                    ] as const
                  ).map((seg) => (
                    <Chip
                      key={seg.id}
                      interactive
                      active={catalogSegment === seg.id}
                      onClick={() => {
                        setCatalogSegment(seg.id);
                        setFeedLimit(24);
                      }}
                    >
                      {seg.label}
                    </Chip>
                  ))}
                </div>
                {myRequests.length > 0 && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setQuotesDrawerOpen(true)}
                  >
                    My Quotes ({myRequests.length})
                  </Button>
                )}
              </div>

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

              {catalogSegment === 'ALL' && viewMode === 'grid' ? (
                mixedFeedItems.length === 0 && !unifiedLoading ? (
                  <EmptyState
                    title="No matching products"
                    description="No deals or Fixed Store items match your current category, search, or filter."
                    action={{
                      label: 'Reset filters',
                      onClick: () => {
                        setCatalogSegment('ALL');
                        setActiveFilter('All');
                        setSelectedCategory('ALL');
                        setSelectedProductCategory('All');
                        setQuery('');
                      },
                    }}
                  />
                ) : (
                  <>
                    <motion.div
                      layout={!shouldReduceMotion}
                      className="sv-product-grid"
                    >
                      {mixedFeedItems.map((item) => {
                        if (
                          item.catalogType === 'FIXED' &&
                          item.pricingMode !== 'REQUEST'
                        ) {
                          return (
                            <FixedProductCard
                              key={item.id}
                              product={item}
                              onInspect={(prod) => setFixedInspectProduct(prod)}
                              onBuyNow={(prod) =>
                                setDirectBuyTarget({ product: prod })
                              }
                              className="w-full"
                            />
                          );
                        }
                        if (item.pricingMode === 'REQUEST') {
                          const req =
                            myRequestByProductId.get(item.id) ??
                            item.myRequest ??
                            null;
                          return (
                            <RequestPriceCard
                              key={item.id}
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
                              viewerRole="user"
                              requesting={requestingId === item.id}
                              requestError={requestErrors[item.id] ?? null}
                              onRequestPrice={(pid) =>
                                void handleRequestPrice(pid)
                              }
                              onRetry={(pid) => void handleRequestPrice(pid)}
                              onPreload={() => preloadProduct(item)}
                              onAcceptAndBuy={(_prod, quote) =>
                                handleBuyNow(item, quote)
                              }
                              onInspect={() => handleInspect(item)}
                              className="w-full"
                            />
                          );
                        }
                        return (
                          <ProductCard
                            key={item.id}
                            product={item}
                            saved={savedIds.includes(item.id)}
                            isOpening={openingProductId === item.id}
                            onToggleSave={handleToggleSave}
                            onPreload={preloadProduct}
                            onBuyNow={(p) => handleBuyNow(p)}
                            onInspect={handleInspect}
                            className="w-full"
                          />
                        );
                      })}
                    </motion.div>

                    {unifiedPage?.hasMore && feedLimit < 100 && (
                      <div className="flex justify-center pt-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setFeedLimit((prev) => Math.min(prev + 24, 100))
                          }
                        >
                          Load More Products
                        </Button>
                      </div>
                    )}
                  </>
                )
              ) : catalogSegment === 'FIXED' ? (
                visibleDirectFixedCatalog.length === 0 ? (
                  <EmptyState
                    title="No Fixed Store products"
                    description="No direct-order fixed catalog items match your current filter."
                    action={{
                      label: 'Show all',
                      onClick: () => {
                        setCatalogSegment('ALL');
                        setSelectedProductCategory('All');
                      },
                    }}
                  />
                ) : (
                  <BentoStagger className="sv-product-grid">
                    {visibleDirectFixedCatalog.map((item) => (
                      <BentoTile key={item.id} className="flex">
                        <FixedProductCard
                          product={item}
                          onInspect={(prod) => setFixedInspectProduct(prod)}
                          onBuyNow={(prod) =>
                            setDirectBuyTarget({ product: prod })
                          }
                          className="w-full"
                        />
                      </BentoTile>
                    ))}
                  </BentoStagger>
                )
              ) : catalogSegment === 'REQUEST' ? (
                visibleSpecialCatalog.length === 0 ? (
                  <EmptyState
                    title="No Request-Price products"
                    description="No Price-on-Request products match your current filter."
                    action={{
                      label: 'Show all',
                      onClick: () => {
                        setCatalogSegment('ALL');
                        setSelectedProductCategory('All');
                      },
                    }}
                  />
                ) : (
                  <BentoStagger className="sv-product-grid">
                    {visibleSpecialCatalog.map((item) => {
                      const req =
                        myRequestByProductId.get(item.id) ??
                        item.myRequest ??
                        null;
                      return (
                        <BentoTile key={item.id} className="flex">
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
                            viewerRole="user"
                            requesting={requestingId === item.id}
                            requestError={requestErrors[item.id] ?? null}
                            onRequestPrice={(pid) =>
                              void handleRequestPrice(pid)
                            }
                            onRetry={(pid) => void handleRequestPrice(pid)}
                            onPreload={() => preloadProduct(item)}
                            onAcceptAndBuy={(_prod, quote) =>
                              handleBuyNow(item, quote)
                            }
                            onInspect={() => handleInspect(item)}
                            className="w-full"
                          />
                        </BentoTile>
                      );
                    })}
                  </BentoStagger>
                )
              ) : filteredProducts.length === 0 ? (
                visibleDirectFixedCatalog.length === 0 &&
                visibleSpecialCatalog.length === 0 ? (
                  <EmptyState
                    title={
                      selectedCategory === 'EXCHANGE'
                        ? 'No exchange deals'
                        : selectedCategory === 'EMPTY_BOX'
                          ? 'No empty box deals'
                          : selectedCategory === 'STANDARD'
                            ? 'No standard deals'
                            : 'No matching products'
                    }
                    description={
                      selectedCategory === 'EXCHANGE'
                        ? 'No exchange deals available right now. Check back later.'
                        : selectedCategory === 'EMPTY_BOX'
                          ? 'No empty box deals available right now. Check back later.'
                          : selectedCategory === 'STANDARD'
                            ? 'No standard deals available right now. Check back later.'
                            : 'No shop listings match your current category, search, or filter.'
                    }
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
                ) : null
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
                          className="flex"
                        >
                          <ProductCard
                            product={product}
                            saved={savedIds.includes(product.id)}
                            isOpening={openingProductId === product.id}
                            onToggleSave={handleToggleSave}
                            onPreload={preloadProduct}
                            onBuyNow={(p) => handleBuyNow(p)}
                            onInspect={handleInspect}
                            className="w-full"
                          />
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </motion.div>
                  {products.length >= fixedLimit && fixedLimit < 100 && (
                    <div className="flex justify-center pt-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          setFixedLimit((prev) => Math.min(prev + 24, 100))
                        }
                      >
                        Load More Deals
                      </Button>
                    </div>
                  )}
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
                                <a
                                  href={product.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 sv-micro text-accent no-underline"
                                >
                                  <span>Order link</span>
                                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                </a>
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
                                ORIGINAL MRP
                              </span>
                              <span className="sv-h2 font-semibold text-ink tabular-nums">
                                {formatINR(product.actualPrice)}
                              </span>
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

            {/* Direct Store • Fixed Catalog Section */}
            {catalogSegment === 'NORMAL' && visibleDirectFixedCatalog.length > 0 && (
              <section
                aria-label="Direct Store Fixed Catalog"
                className="flex flex-col gap-3 pt-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <Layers className="w-4 h-4 text-accent" aria-hidden="true" />
                      <SplitTextReveal
                        as="h2"
                        text="Direct Store • Fixed Catalog"
                        className="sv-h2 text-ink m-0"
                      />
                    </div>
                    <span className="sv-label text-ink-secondary">
                      Shop directly on ShopVault — instant checkout with no external order form or 10-day wait.
                    </span>
                  </div>
                  <Chip tone="purple">{visibleDirectFixedCatalog.length} items</Chip>
                </div>

                <BentoStagger className="sv-product-grid">
                  {visibleDirectFixedCatalog.map((item) => (
                    <BentoTile key={item.id} className="flex">
                      <FixedProductCard
                        product={item}
                        onInspect={(prod) => setFixedInspectProduct(prod)}
                        onBuyNow={(prod) =>
                          setDirectBuyTarget({ product: prod })
                        }
                        className="w-full"
                      />
                    </BentoTile>
                  ))}
                </BentoStagger>
              </section>
            )}

            {/* Special Deals • Request Price Section */}
            {catalogSegment === 'NORMAL' && visibleSpecialCatalog.length > 0 && (
              <section
                aria-label="Special Deals Request Price"
                className="flex flex-col gap-3 pt-2"
              >
                <div className="sv-special-section-banner sv-hero-aurora flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-accent" aria-hidden="true" />
                      <SplitTextReveal
                        as="h2"
                        text="Special Deals • Request Price"
                        className="sv-h2 text-ink m-0"
                      />
                    </div>
                    <span className="sv-label text-ink-secondary">
                      Request a private quote from Admin. Quoted offers appear only for your account.
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setQuotesDrawerOpen(true)}
                  >
                    My Quotes ({myRequests.length})
                  </Button>
                </div>

                <HorizontalLookbook
                  title="Quick Quote Picks"
                  items={visibleSpecialCatalog.slice(0, 5).map((item) => {
                    const req =
                      myRequestByProductId.get(item.id) ??
                      item.myRequest ??
                      null;
                    return {
                      id: item.id,
                      title: item.name,
                      imageUrl: item.imageUrl,
                      category: item.category,
                      badgeText:
                        req?.status === 'QUOTED'
                          ? `Your Private Offer: ${formatINR(req.quotedOfferPrice ?? 0)}`
                          : 'Price on Request',
                      actionLabel:
                        req?.status === 'QUOTED'
                          ? 'Accept & Buy'
                          : req?.status === 'PENDING'
                            ? 'Requested ✓'
                            : 'Request This',
                      onAction: () => {
                        if (req?.status === 'QUOTED') {
                          handleBuyNow(item, req);
                        } else if (!req || req.status === 'REJECTED') {
                          void handleRequestPrice(item.id);
                        }
                      },
                    };
                  })}
                />

                <BentoStagger className="sv-product-grid">
                  {visibleSpecialCatalog.map((item) => {
                    const req =
                      myRequestByProductId.get(item.id) ??
                      item.myRequest ??
                      null;
                    return (
                      <BentoTile key={item.id} className="flex">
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
                          viewerRole="user"
                          requesting={requestingId === item.id}
                          requestError={requestErrors[item.id] ?? null}
                          onRequestPrice={(pid) => void handleRequestPrice(pid)}
                          onRetry={(pid) => void handleRequestPrice(pid)}
                          onPreload={() => preloadProduct(item)}
                          onAcceptAndBuy={(_prod, quote) =>
                            handleBuyNow(item, quote)
                          }
                          onInspect={() => handleInspect(item)}
                          className="w-full"
                        />
                      </BentoTile>
                    );
                  })}
                </BentoStagger>

                {requestProducts.length >= requestLimit &&
                  requestLimit < 100 && (
                    <div className="flex justify-center">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          setRequestLimit((prev) => Math.min(prev + 24, 100))
                        }
                      >
                        Load More Special Deals
                      </Button>
                    </div>
                  )}
              </section>
            )}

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

      {myRequests.length > 0 && (
        <Button
          type="button"
          variant="primary"
          size="md"
          data-cart-target="true"
          onClick={() => setQuotesDrawerOpen(true)}
          leftIcon={<Sparkles className="w-4 h-4" aria-hidden="true" />}
          className="sv-quote-trigger-pill rounded-full"
        >
          My Quotes ({myRequests.length})
        </Button>
      )}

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
            description="Tap Request This on any special item to receive a private quote from Admin."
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
                        alt={req.product.name ?? 'Special item'}
                      />
                    </div>
                  )}
                  <div className="flex flex-col min-w-0 flex-1">
                    <span className="sv-label font-semibold text-ink line-clamp-2">
                      {req.product?.name ?? 'Special Deal'}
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
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      fullWidth
                      onClick={() => {
                        setQuotesDrawerOpen(false);
                        const match = requestProducts.find(
                          (p) => p.id === req.productId,
                        );
                        if (match) {
                          handleBuyNow(match, req);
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
            <div className="flex flex-wrap items-center gap-2">
              {inspectItem.category && (
                <Chip tone="neutral">{inspectItem.category}</Chip>
              )}
              {inspectItem.isRequest && (
                <Chip tone="info">Price on Request</Chip>
              )}
            </div>
          </motion.div>
        )}
      </BottomSheet>

      <BuyNowSheet
        open={buySheetOpen}
        product={buyProduct}
        priceRequest={buyQuote}
        onOpened={clearOpeningTimer}
        onClose={() => {
          clearOpeningTimer();
          setBuySheetOpen(false);
          setBuyProduct(null);
          setBuyQuote(null);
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
          void queryClient.invalidateQueries({
            queryKey: queryKeys.myPriceRequests,
          });
          setToastTone('success');
          setToast(message);
        }}
      />

      <FixedProductDetailModal
        open={Boolean(fixedInspectProduct)}
        product={fixedInspectProduct}
        onClose={() => setFixedInspectProduct(null)}
        onBuyNow={(prod) => {
          setFixedInspectProduct(null);
          setDirectBuyTarget({ product: prod });
        }}
      />

      {directBuyTarget && (
        <Suspense fallback={null}>
          <DirectCheckoutSheet
            open={Boolean(directBuyTarget)}
            product={directBuyTarget.product}
            priceRequest={directBuyTarget.quote ?? null}
            onClose={() => setDirectBuyTarget(null)}
            onOrderPlaced={(order: DirectOrder) => {
              setDirectBuyTarget(null);
              setToast(
                `Order #${order.orderNumber} placed for ${order.productName}.`,
              );
              void queryClient.invalidateQueries({
                queryKey: [...queryKeys.products, 'CATALOG_FIXED'],
              });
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
    </AppShell>
  );
}
