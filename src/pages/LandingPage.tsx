import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ChevronRight, Lock, Moon, Sun } from 'lucide-react';
import { PublicProductCard } from '../components/shop/PublicProductCard';
import { BuyNowSheet } from '../components/shop/BuyNowSheet';
import {
  AuroraMeshBackground,
  MagneticCursor,
  SplitTextReveal,
} from '../components/motion';
import { Button, Card, Chip, EmptyState, Logo, Skeleton, Toast } from '../components/ui';
import type { DealCategory, Product } from '../data/products';
import { matchesProductCategory } from '../data/categories';
import { useCategories } from '../hooks/useCategories';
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

export function LandingPage() {
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();
  const [selectedCategory, setSelectedCategory] = useState<CategoryTab>('ALL');
  const [selectedProductCategory, setSelectedProductCategory] =
    useState<string>('All');
  const [limit, setLimit] = useState(24);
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

  // Main landing feed strictly serves NORMAL direct-buy deals only
  const {
    data: normalPage,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: [
      ...queryKeys.products,
      'landing-normal',
      selectedProductCategory,
      limit,
    ],
    queryFn: () =>
      fetchProductsPaginated({
        page: 1,
        limit,
        catalogType: 'NORMAL',
        category:
          selectedProductCategory === 'All'
            ? undefined
            : selectedProductCategory,
      }),
    placeholderData: (prev) => prev,
  });

  const products = normalPage?.items ?? [];
  const loading = isLoading && products.length === 0;
  const errorMessage =
    error instanceof Error && error.message
      ? error.message
      : 'Unable to reach the server. Please try again.';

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

      <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-3 sm:py-4 flex flex-col gap-4">
        <section className="sv-hero-aurora flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-1 min-w-0">
            <span className="sv-micro text-accent">ShapVault Live Marketplace</span>
            <SplitTextReveal
              as="h1"
              text="The quiet place for loud deals."
              className="sv-h1 text-ink m-0"
            />
          </div>
          <Chip tone="neutral" className="shrink-0 self-start sm:self-center">
            {liveOffers.length} Live Drops
          </Chip>
        </section>

        {/* Separate Clickable Entry to Fixed Store (Price on Request) */}
        <Link
          to="/fixed-store"
          className="no-underline block"
          aria-label="Open Fixed Store — Price on Request"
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
                </div>
                <span className="sv-micro text-ink-secondary">
                  Browse our separate private-quote catalog
                </span>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 sv-label font-semibold text-accent shrink-0">
              <span>Explore</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </span>
          </Card>
        </Link>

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
                    onClick={() => {
                      setSelectedProductCategory(cat);
                      setLimit(24);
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
          )}

          {loading ? (
            <div
              className="sv-product-grid"
              aria-busy="true"
              aria-label="Loading active live offers"
            >
              {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                <Card key={idx} className="flex flex-col gap-3">
                  <Skeleton variant="card" />
                  <Skeleton variant="heading" />
                  <Skeleton variant="pill" />
                </Card>
              ))}
            </div>
          ) : isError && products.length === 0 ? (
            <EmptyState
              title="Unable to load live offers"
              description={errorMessage}
              action={{
                label: 'Retry',
                onClick: () => void refetch(),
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

          {!loading && normalPage?.hasMore && limit < 100 && (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setLimit((prev) => Math.min(prev + 24, 100))}
              >
                Load More Deals
              </Button>
            </div>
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
