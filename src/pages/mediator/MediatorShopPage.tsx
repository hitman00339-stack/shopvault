import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Lock, Search } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ProductCard } from '../../components/shop/ProductCard';
import { BuyNowSheet } from '../../components/shop/BuyNowSheet';
import {
  AuroraMeshBackground,
  MagneticCursor,
} from '../../components/motion';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
  Skeleton,
  Toast,
} from '../../components/ui';
import { matchesProductCategory } from '../../data/categories';
import { useCategories } from '../../hooks/useCategories';
import type { DealCategory, OrderSubmission, Product } from '../../data/products';
import {
  fetchMediatorProductsPaginated,
  fetchMyPriceRequests,
  fetchProductCheckoutFee,
} from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useDebounce } from '../../lib/useDebounce';

type CategoryFilter = 'ALL' | DealCategory;

const CATEGORY_PILLS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'ALL', label: 'All Deals' },
  { id: 'STANDARD', label: 'Standard' },
  { id: 'EXCHANGE', label: 'Exchange Deals' },
  { id: 'EMPTY_BOX', label: 'Empty Boxes' },
];

export function MediatorShopPage() {
  const queryClient = useQueryClient();
  const shouldReduceMotion = useReducedMotion();

  const [normalLimit, setNormalLimit] = useState(24);
  const { categoryPills: productCategories } = useCategories();
  const [selectedCategory, setSelectedCategory] =
    useState<CategoryFilter>('ALL');
  const [selectedProductCategory, setSelectedProductCategory] =
    useState<string>('All');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 250);
  const [buyProduct, setBuyProduct] = useState<Product | null>(null);
  const [buySheetOpen, setBuySheetOpen] = useState(false);
  const [openingProductId, setOpeningProductId] = useState<string | null>(null);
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
    setOpeningProductId(null);
  };

  const preloadProduct = (product: Product) => {
    void queryClient.prefetchQuery({
      queryKey: ['product-checkout-fee', product.id],
      queryFn: () => fetchProductCheckoutFee(product.id),
      staleTime: 60 * 1000,
    });
  };

  const openBuySheet = (selected: Product) => {
    setOpeningProductId(selected.id);
    if (openingToastTimerRef.current) {
      window.clearTimeout(openingToastTimerRef.current);
    }
    openingToastTimerRef.current = window.setTimeout(() => {
      setToastTone('success');
      setToast('Opening order form...');
      openingToastTimerRef.current = null;
    }, 400);
    setBuyProduct(selected);
    setBuySheetOpen(true);
  };

  // Main Mediator shop strictly fetches NORMAL direct-buy deals only
  const {
    data: normalPage,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: [
      ...queryKeys.mediatorProducts,
      'normal-shop',
      selectedProductCategory,
      normalLimit,
    ],
    queryFn: () =>
      fetchMediatorProductsPaginated({
        page: 1,
        limit: normalLimit,
        catalogType: 'NORMAL',
        category:
          selectedProductCategory === 'All'
            ? undefined
            : selectedProductCategory,
      }),
    placeholderData: (prev) => prev,
  });

  const { data: myRequests = [] } = useQuery({
    queryKey: queryKeys.myPriceRequests,
    queryFn: () => fetchMyPriceRequests({ take: 50 }),
  });

  const products = normalPage?.items ?? [];

  // Defense in depth: exclude Fixed/Request items from main shop feed
  const filteredProducts = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (
        p.status === 'paused' ||
        p.catalogType === 'FIXED' ||
        p.pricingMode === 'REQUEST'
      ) {
        return false;
      }
      if (
        selectedCategory !== 'ALL' &&
        (p.dealCategory ?? 'STANDARD') !== selectedCategory
      ) {
        return false;
      }
      if (!matchesProductCategory(p, selectedProductCategory)) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sourcePlatform.toLowerCase().includes(q) ||
        (p.category ?? '').toLowerCase().includes(q)
      );
    });
  }, [products, selectedCategory, selectedProductCategory, debouncedSearch]);

  return (
    <AppShell variant="mediator" title="Mediator Deals">
      <AuroraMeshBackground className="relative">
        <MagneticCursor />
        <div className="relative z-10 flex flex-col gap-4 pb-20 md:pb-8">
          {/* Separate Entry Card for Fixed Store (Price on Request) */}
          <Link
            to="/mediator/fixed-store"
            className="no-underline block"
            aria-label="Open Fixed Store — Request Price"
          >
            <Card className="p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3 border-line hover:bg-canvas transition-colors">
              <div className="flex items-center gap-3 min-w-0">
                <span className="sv-task-icon sv-task-icon--deals shrink-0">
                  <Lock className="w-4 h-4 text-accent" aria-hidden="true" />
                </span>
                <div className="flex flex-col min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="sv-body font-semibold text-ink">
                      Fixed Store • Price on Request
                    </span>
                    <Chip tone="info">Request Price</Chip>
                    {myRequests.length > 0 && (
                      <Chip tone="success">{myRequests.length} Quotes</Chip>
                    )}
                  </div>
                  <span className="sv-micro text-ink-secondary">
                    Separate catalog — tap to request private mediator quotes
                  </span>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 sv-label font-semibold text-accent shrink-0">
                <span>Open</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </span>
            </Card>
          </Link>

          <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="sv-h2 text-ink truncate">Available Deals</h1>
              <Chip tone="success">{filteredProducts.length} active</Chip>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="w-full sm:w-60">
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onClear={() => setSearch('')}
                  placeholder="Search deals..."
                  aria-label="Search mediator deals"
                  leftIcon={<Search className="w-4 h-4" />}
                />
              </div>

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
            </div>
          </header>

          {/* Horizontal Scrollable Dynamic Product Category Pills */}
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
                  onClick={() => {
                    setSelectedProductCategory(cat);
                    setNormalLimit(24);
                  }}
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

          {isLoading && products.length === 0 ? (
            <div
              className="sv-product-grid"
              aria-busy="true"
              aria-label="Loading deals"
            >
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <Card key={idx} className="flex flex-col gap-3">
                  <Skeleton variant="card" />
                  <Skeleton variant="heading" />
                  <Skeleton variant="pill" />
                </Card>
              ))}
            </div>
          ) : isError && products.length === 0 ? (
            <EmptyState
              title="Unable to load deals"
              description={
                error instanceof Error
                  ? error.message
                  : 'Failed to load mediator deals.'
              }
              action={{
                label: 'Retry',
                onClick: () => void refetch(),
              }}
            />
          ) : filteredProducts.length === 0 ? (
            <EmptyState
              title="No active direct-buy deals found"
              description="No active mediator deals match the selected category or search."
              action={{
                label: 'Reset Filters',
                onClick: () => {
                  setSelectedCategory('ALL');
                  setSelectedProductCategory('All');
                  setSearch('');
                },
              }}
            />
          ) : (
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
                          : { opacity: 0, y: 10, scale: 0.98 }
                      }
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={
                        shouldReduceMotion
                          ? { opacity: 0 }
                          : { opacity: 0, scale: 0.96 }
                      }
                      transition={{ duration: 0.22 }}
                      className="flex min-w-0"
                    >
                      <ProductCard
                        product={product}
                        mediatorCommission={product.commissionAmount ?? 0}
                        showCommission
                        ctaLabel="Place Order"
                        isOpening={openingProductId === product.id}
                        onPreload={preloadProduct}
                        onBuyNow={openBuySheet}
                        className="w-full"
                      />
                    </motion.div>
                  ))}
                </AnimatePresence>
              </motion.div>

              {normalPage?.hasMore && normalLimit < 100 && (
                <div className="flex justify-center pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setNormalLimit((prev) => Math.min(prev + 24, 100))
                    }
                  >
                    Load More Deals
                  </Button>
                </div>
              )}
            </>
          )}
        </div>

        <BuyNowSheet
          open={buySheetOpen}
          product={buyProduct}
          products={filteredProducts}
          onOpened={clearOpeningTimer}
          onClose={() => {
            clearOpeningTimer();
            setBuySheetOpen(false);
            setBuyProduct(null);
          }}
          onSubmitted={(created, msg) => {
            queryClient.setQueryData<OrderSubmission[]>(
              queryKeys.mediatorOrders,
              (prev = []) => [created, ...prev],
            );
            void queryClient.invalidateQueries({
              queryKey: queryKeys.mediatorOrders,
            });
            setBuySheetOpen(false);
            setBuyProduct(null);
            setToastTone('success');
            setToast(msg);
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
