import { lazy, Suspense, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Search } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ProductCard } from '../../components/shop/ProductCard';
import {
  Card,
  Chip,
  EmptyState,
  Input,
  Skeleton,
  Toast,
} from '../../components/ui';
import { extractProductCategoryPills } from '../../data/categories';
import type {
  DealCategory,
  OrderSubmission,
  Product,
} from '../../data/products';
import { fetchMediatorProducts } from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useDebounce } from '../../lib/useDebounce';

const BuyNowSheet = lazy(() =>
  import('../../components/shop/BuyNowSheet').then((m) => ({
    default: m.BuyNowSheet,
  })),
);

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

  const [selectedCategory, setSelectedCategory] =
    useState<CategoryFilter>('ALL');
  const [selectedProductCategory, setSelectedProductCategory] =
    useState<string>('All');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 250);
  const [buyProduct, setBuyProduct] = useState<Product | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const {
    data: products = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.mediatorProducts,
    queryFn: fetchMediatorProducts,
  });

  const productCategories = useMemo(
    () => extractProductCategoryPills(products),
    [products],
  );

  const filteredProducts = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (p.status === 'paused') return false;
      if (
        selectedCategory !== 'ALL' &&
        (p.dealCategory ?? 'STANDARD') !== selectedCategory
      ) {
        return false;
      }
      if (
        selectedProductCategory !== 'All' &&
        (p.category ?? 'Electronics').trim() !== selectedProductCategory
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
  }, [products, selectedCategory, selectedProductCategory, debouncedSearch]);

  return (
    <AppShell variant="mediator" title="Mediator Deals">
      <div className="flex flex-col gap-3 pb-20 md:pb-8">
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
          className="sv-category-strip"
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

        {isLoading ? (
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
        ) : isError ? (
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
            title="No active deals found"
            description="No active mediator drops match the selected category or search."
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
                  className="flex"
                >
                  <ProductCard
                    product={product}
                    mediatorCommission={product.commissionAmount ?? 0}
                    ctaLabel="Place Order"
                    onBuyNow={(selected) => setBuyProduct(selected)}
                    className="w-full"
                  />
                </motion.div>
              ))}
            </AnimatePresence>
          </motion.div>
        )}
      </div>

      {buyProduct && (
        <Suspense fallback={null}>
          <BuyNowSheet
            open={Boolean(buyProduct)}
            product={buyProduct}
            products={products}
            onClose={() => setBuyProduct(null)}
            onSubmitted={(created, msg) => {
              queryClient.setQueryData<OrderSubmission[]>(
                queryKeys.mediatorOrders,
                (prev = []) => [created, ...prev],
              );
              void queryClient.invalidateQueries({
                queryKey: queryKeys.mediatorOrders,
              });
              setBuyProduct(null);
              setToast(msg);
            }}
          />
        </Suspense>
      )}

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
