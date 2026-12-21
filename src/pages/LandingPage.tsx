import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronRight, Layers, Lock, Moon, Sparkles, Sun } from 'lucide-react';
import { FixedProductCard } from '../components/shop/FixedProductCard';
import { FixedProductDetailModal } from '../components/shop/FixedProductDetailModal';
import { PublicProductCard } from '../components/shop/PublicProductCard';
import { BuyNowSheet } from '../components/shop/BuyNowSheet';
import { RequestPriceCard } from '../components/shop/RequestPriceCard';
import {
  AuroraMeshBackground,
  BentoStagger,
  BentoTile,
  HorizontalLookbook,
  MagneticCursor,
  SplitTextReveal,
} from '../components/motion';
import { Button, Card, Chip, EmptyState, Logo, Skeleton, Toast } from '../components/ui';
import type { DealCategory, DirectOrder, PriceRequest, Product } from '../data/products';
import {
  matchesProductCategory,
} from '../data/categories';
import { useCategories } from '../hooks/useCategories';
import {
  createPriceRequest,
  fetchMyPriceRequests,
  fetchProductCheckoutFee,
  fetchProducts,
  fetchProductsPaginated,
  formatINR,
  loadSession,
} from '../lib/api';
import { getAuthToken } from '../lib/apiClient';
import { queryKeys } from '../lib/queryClient';
import { useTheme } from '../lib/theme';

const DirectCheckoutSheet = lazy(() =>
  import('../components/shop/DirectCheckoutSheet').then((m) => ({
    default: m.DirectCheckoutSheet,
  })),
);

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
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();
  const [selectedCategory, setSelectedCategory] = useState<CategoryTab>('ALL');
  const [selectedProductCategory, setSelectedProductCategory] =
    useState<string>('All');
  const [catalogSegment, setCatalogSegment] = useState<
    'ALL' | 'NORMAL' | 'FIXED' | 'REQUEST'
  >('ALL');
  const [limit, setLimit] = useState(24);
  const { categoryPills: productCategories } = useCategories();
  const [buyProduct, setBuyProduct] = useState<Product | null>(null);
  const [buySheetOpen, setBuySheetOpen] = useState(false);
  const [fixedInspectProduct, setFixedInspectProduct] = useState<Product | null>(
    null,
  );
  const [directBuyTarget, setDirectBuyTarget] = useState<{
    product: Product;
    quote?: PriceRequest | null;
  } | null>(null);
  const [requestingId, setRequestingId] = useState<string | null>(null);
  const [requestErrors, setRequestErrors] = useState<Record<string, string>>({});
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
  const session = loadSession();
  const viewerRole = session?.role === 'mediator' ? 'mediator' : ('user' as const);

  const {
    data: products = [],
    isLoading: loading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: [...queryKeys.products, 'landing', limit],
    queryFn: () => fetchProducts({ catalogType: 'NORMAL', take: limit }),
  });

  const { data: unifiedPage, isLoading: unifiedLoading } = useQuery({
    queryKey: [
      ...queryKeys.products,
      'landing-unified',
      catalogSegment,
      selectedProductCategory,
      limit,
    ],
    queryFn: () =>
      fetchProductsPaginated({
        page: 1,
        limit,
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

  const { data: fixedCatalogRaw = [] } = useQuery({
    queryKey: [...queryKeys.products, 'landing-fixed-catalog'],
    queryFn: () => fetchProducts({ catalogType: 'FIXED', take: 48 }),
  });

  const { data: myRequests = [] } = useQuery({
    queryKey: queryKeys.myPriceRequests,
    queryFn: () => fetchMyPriceRequests({ take: 50 }),
    enabled: isLoggedIn,
  });

  const requestMap = useMemo(
    () => new Map(myRequests.map((r) => [r.productId, r])),
    [myRequests],
  );

  const errorMessage =
    error instanceof Error && error.message
      ? error.message
      : 'Unable to reach the server. Please try again.';

  const liveOffers = useMemo(
    () => products.filter((p) => p.status !== 'paused'),
    [products],
  );

  const liveFixedCatalog = useMemo(
    () => fixedCatalogRaw.filter((p) => p.status !== 'paused'),
    [fixedCatalogRaw],
  );

  const requestOffers = useMemo(
    () => [
      ...liveOffers.filter((p) => p.pricingMode === 'REQUEST'),
      ...liveFixedCatalog.filter((p) => p.pricingMode === 'REQUEST'),
    ],
    [liveOffers, liveFixedCatalog],
  );

  const directFixedOffers = useMemo(
    () =>
      liveFixedCatalog.filter(
        (p) =>
          p.pricingMode !== 'REQUEST' &&
          matchesProductCategory(p, selectedProductCategory),
      ),
    [liveFixedCatalog, selectedProductCategory],
  );

  const fixedLiveOffers = useMemo(
    () =>
      liveOffers.filter(
        (p) => p.catalogType !== 'FIXED' && p.pricingMode !== 'REQUEST',
      ),
    [liveOffers],
  );

  const mixedFeedItems = useMemo(
    () =>
      (unifiedPage?.items ?? []).filter((p) => {
        if (p.status === 'paused') return false;
        if (
          catalogSegment === 'NORMAL' &&
          selectedCategory !== 'ALL' &&
          (p.dealCategory ?? 'STANDARD') !== selectedCategory
        ) {
          return false;
        }
        return matchesProductCategory(p, selectedProductCategory);
      }),
    [unifiedPage, catalogSegment, selectedCategory, selectedProductCategory],
  );

  const filteredOffers = useMemo(() => {
    return fixedLiveOffers.filter((p) => {
      if (
        selectedCategory !== 'ALL' &&
        (p.dealCategory ?? 'STANDARD') !== selectedCategory
      ) {
        return false;
      }
      return matchesProductCategory(p, selectedProductCategory);
    });
  }, [fixedLiveOffers, selectedCategory, selectedProductCategory]);

  const handleRequestPrice = async (productId: string) => {
    if (!isLoggedIn) {
      navigate('/login');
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
      setToast('Private price request sent to Admin.');
      void queryClient.invalidateQueries({ queryKey: queryKeys.myPriceRequests });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to request private price.';
      setRequestErrors((prev) => ({ ...prev, [productId]: msg }));
      setToastTone('danger');
      setToast(msg);
    } finally {
      setRequestingId(null);
    }
  };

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
                  setLimit(24);
                }}
              >
                {seg.label}
              </Chip>
            ))}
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
          ) : liveOffers.length === 0 ? (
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
          ) : catalogSegment === 'ALL' ? (
            mixedFeedItems.length === 0 && !unifiedLoading ? (
              <EmptyState
                title="No matching products"
                description="Try another category or reset your filters to view active listings."
                action={{
                  label: 'Show all',
                  onClick: () => {
                    setCatalogSegment('ALL');
                    setSelectedCategory('ALL');
                    setSelectedProductCategory('All');
                  },
                }}
              />
            ) : (
              <motion.div layout={!shouldReduceMotion} className="sv-product-grid">
                {mixedFeedItems.map((product) => {
                  if (
                    product.catalogType === 'FIXED' &&
                    product.pricingMode !== 'REQUEST'
                  ) {
                    return (
                      <FixedProductCard
                        key={product.id}
                        product={product}
                        onInspect={(prod) => setFixedInspectProduct(prod)}
                        onBuyNow={(prod) =>
                          setDirectBuyTarget({ product: prod })
                        }
                        className="w-full"
                      />
                    );
                  }
                  if (product.pricingMode === 'REQUEST') {
                    const req = isLoggedIn
                      ? requestMap.get(product.id) ?? product.myRequest ?? null
                      : null;
                    return (
                      <RequestPriceCard
                        key={product.id}
                        product={{
                          id: product.id,
                          name: product.name,
                          imageUrl: product.imageUrl,
                          category: product.category,
                          available: product.available,
                          status: product.status,
                          myRequest: req,
                        }}
                        myRequest={req}
                        viewerRole={viewerRole}
                        requesting={requestingId === product.id}
                        requestError={requestErrors[product.id] ?? null}
                        onRequestPrice={(pid) => void handleRequestPrice(pid)}
                        onRetry={(pid) => void handleRequestPrice(pid)}
                        onAcceptAndBuy={(_prod, quote) => {
                          if (product.catalogType === 'FIXED') {
                            setDirectBuyTarget({ product, quote });
                          } else {
                            openBuySheet({ ...product, myRequest: quote });
                          }
                        }}
                        className="w-full"
                      />
                    );
                  }
                  return (
                    <PublicProductCard
                      key={product.id}
                      product={product}
                      onBuyNow={(p) => openBuySheet(p)}
                      className="w-full"
                    />
                  );
                })}
              </motion.div>
            )
          ) : catalogSegment === 'FIXED' ? (
            directFixedOffers.length === 0 ? (
              <EmptyState
                title="No Fixed Store items"
                description="No direct-order fixed catalog items match this category."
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
                {directFixedOffers.map((product) => (
                  <BentoTile key={product.id} className="flex">
                    <FixedProductCard
                      product={product}
                      onInspect={(prod) => setFixedInspectProduct(prod)}
                      onBuyNow={(prod) => setDirectBuyTarget({ product: prod })}
                      className="w-full"
                    />
                  </BentoTile>
                ))}
              </BentoStagger>
            )
          ) : catalogSegment === 'REQUEST' ? (
            requestOffers.length === 0 ? (
              <EmptyState
                title="No Request-Price products"
                description="No Price-on-Request products match this category."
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
                {requestOffers
                  .filter((p) =>
                    matchesProductCategory(p, selectedProductCategory),
                  )
                  .map((product) => {
                    const req = isLoggedIn
                      ? requestMap.get(product.id) ?? product.myRequest ?? null
                      : null;
                    return (
                      <BentoTile key={product.id} className="flex">
                        <RequestPriceCard
                          product={{
                            id: product.id,
                            name: product.name,
                            imageUrl: product.imageUrl,
                            category: product.category,
                            available: product.available,
                            status: product.status,
                            myRequest: req,
                          }}
                          myRequest={req}
                          viewerRole={viewerRole}
                          requesting={requestingId === product.id}
                          requestError={requestErrors[product.id] ?? null}
                          onRequestPrice={(pid) => void handleRequestPrice(pid)}
                          onRetry={(pid) => void handleRequestPrice(pid)}
                          onAcceptAndBuy={(_prod, quote) => {
                            if (product.catalogType === 'FIXED') {
                              setDirectBuyTarget({ product, quote });
                            } else {
                              openBuySheet({ ...product, myRequest: quote });
                            }
                          }}
                          className="w-full"
                        />
                      </BentoTile>
                    );
                  })}
              </BentoStagger>
            )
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
              description={
                selectedCategory === 'EXCHANGE'
                  ? 'No exchange deals available right now. Check back later.'
                  : 'Try another deal category to see available drops.'
              }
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
                    className="flex"
                  >
                    <PublicProductCard
                      product={product}
                      onBuyNow={(p) => openBuySheet(p)}
                      className="w-full"
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>
          )}

          {!loading && catalogSegment === 'NORMAL' && directFixedOffers.length > 0 && (
            <section
              aria-label="Direct Store Fixed Catalog"
              className="flex flex-col gap-3 pt-4"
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
                    Buy directly on ShopVault — instant order placement, no review form required.
                  </span>
                </div>
                <Chip tone="purple">{directFixedOffers.length} items</Chip>
              </div>

              <BentoStagger className="sv-product-grid">
                {directFixedOffers.map((product) => (
                  <BentoTile key={product.id} className="flex">
                    <FixedProductCard
                      product={product}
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

          {!loading && catalogSegment === 'NORMAL' && requestOffers.length > 0 && (
            <section
              aria-label="Special Deals — Request Price"
              className="flex flex-col gap-3 pt-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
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
                    Request a private custom quote directly from Admin.
                  </span>
                </div>
                <Chip tone="neutral">{requestOffers.length} drops</Chip>
              </div>

              <HorizontalLookbook
                title="Featured Request Picks"
                items={requestOffers.slice(0, 5).map((product) => {
                  const req = isLoggedIn
                    ? requestMap.get(product.id) ?? product.myRequest ?? null
                    : null;
                  const isQuoted = req?.status === 'QUOTED';
                  return {
                    id: product.id,
                    title: product.name,
                    imageUrl: product.imageUrl,
                    category: product.category,
                    badgeText: isQuoted
                      ? `Your Private Offer: ${formatINR(req.quotedOfferPrice ?? 0)}`
                      : 'Price on Request',
                    actionLabel: isQuoted
                      ? 'Accept & Buy'
                      : req?.status === 'PENDING'
                        ? 'Requested ✓'
                        : isLoggedIn
                          ? 'Request This'
                          : 'Login to Request',
                    onAction: () => {
                      if (isQuoted) {
                        if (product.catalogType === 'FIXED') {
                          setDirectBuyTarget({ product, quote: req });
                        } else {
                          openBuySheet({ ...product, myRequest: req });
                        }
                      } else if (!req || req.status === 'REJECTED') {
                        void handleRequestPrice(product.id);
                      }
                    },
                  };
                })}
              />

              <BentoStagger className="sv-product-grid">
                {requestOffers.map((product) => {
                  const req = isLoggedIn
                    ? requestMap.get(product.id) ?? product.myRequest ?? null
                    : null;
                  return (
                    <BentoTile key={product.id} className="flex">
                      <RequestPriceCard
                        product={{
                          id: product.id,
                          name: product.name,
                          imageUrl: product.imageUrl,
                          category: product.category,
                          available: product.available,
                          status: product.status,
                          myRequest: req,
                        }}
                        myRequest={req}
                        viewerRole={viewerRole}
                        requesting={requestingId === product.id}
                        requestError={requestErrors[product.id] ?? null}
                        onRequestPrice={(pid) => void handleRequestPrice(pid)}
                        onRetry={(pid) => void handleRequestPrice(pid)}
                        onPreload={() => {
                          if (!isLoggedIn) return;
                          void queryClient.prefetchQuery({
                            queryKey: ['product-checkout-fee', product.id],
                            queryFn: () => fetchProductCheckoutFee(product.id),
                            staleTime: 60 * 1000,
                          });
                        }}
                        onAcceptAndBuy={(_prod, quote) => {
                          if (product.catalogType === 'FIXED') {
                            setDirectBuyTarget({ product, quote });
                          } else {
                            openBuySheet({
                              ...product,
                              myRequest: quote,
                            });
                          }
                        }}
                        className="w-full"
                      />
                    </BentoTile>
                  );
                })}
              </BentoStagger>
            </section>
          )}

          {!loading &&
            (unifiedPage?.hasMore || (products.length >= limit && limit < 100)) && (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setLimit((prev) => Math.min(prev + 24, 100))}
                >
                  Load More Products
                </Button>
              </div>
            )}
        </section>
      </main>

      <BuyNowSheet
        open={buySheetOpen}
        product={buyProduct}
        priceRequest={buyProduct?.myRequest ?? null}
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
                queryKey: [...queryKeys.products, 'landing-fixed-catalog'],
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
