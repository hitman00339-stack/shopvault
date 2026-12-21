import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Layers, Search, Sparkles } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { FixedProductCard } from '../../components/shop/FixedProductCard';
import { FixedProductDetailModal } from '../../components/shop/FixedProductDetailModal';
import { ProductCard } from '../../components/shop/ProductCard';
import { BuyNowSheet } from '../../components/shop/BuyNowSheet';
import { RequestPriceCard } from '../../components/shop/RequestPriceCard';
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
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
  Skeleton,
  Toast,
} from '../../components/ui';
import {
  matchesProductCategory,
} from '../../data/categories';
import { useCategories } from '../../hooks/useCategories';
import type {
  DealCategory,
  DirectOrder,
  OrderSubmission,
  PriceRequest,
  Product,
} from '../../data/products';
import {
  createPriceRequest,
  fetchMediatorProducts,
  fetchMediatorProductsPaginated,
  fetchMyPriceRequests,
  fetchProductCheckoutFee,
  formatINR,
} from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useDebounce } from '../../lib/useDebounce';

const DirectCheckoutSheet = lazy(() =>
  import('../../components/shop/DirectCheckoutSheet').then((m) => ({
    default: m.DirectCheckoutSheet,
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

  const [fixedLimit, setFixedLimit] = useState(24);
  const [requestLimit, setRequestLimit] = useState(24);
  const [feedLimit, setFeedLimit] = useState(24);
  const [catalogSegment, setCatalogSegment] = useState<
    'ALL' | 'NORMAL' | 'FIXED' | 'REQUEST'
  >('ALL');
  const { categoryPills: productCategories } = useCategories();
  const [selectedCategory, setSelectedCategory] =
    useState<CategoryFilter>('ALL');
  const [selectedProductCategory, setSelectedProductCategory] =
    useState<string>('All');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 250);
  const [buyProduct, setBuyProduct] = useState<Product | null>(null);
  const [buyQuote, setBuyQuote] = useState<PriceRequest | null>(null);
  const [buySheetOpen, setBuySheetOpen] = useState(false);
  const [openingProductId, setOpeningProductId] = useState<string | null>(null);
  const [requestingId, setRequestingId] = useState<string | null>(null);
  const [requestErrors, setRequestErrors] = useState<Record<string, string>>({});
  const [quotesDrawerOpen, setQuotesDrawerOpen] = useState(false);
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

  const openBuySheet = (selected: Product, quote: PriceRequest | null) => {
    setOpeningProductId(selected.id);
    if (openingToastTimerRef.current) {
      window.clearTimeout(openingToastTimerRef.current);
    }
    openingToastTimerRef.current = window.setTimeout(() => {
      setToastTone('success');
      setToast('Opening order form...');
      openingToastTimerRef.current = null;
    }, 400);
    setBuyQuote(quote);
    setBuyProduct(selected);
    setBuySheetOpen(true);
  };

  const {
    data: products = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: [...queryKeys.mediatorProducts, 'FIXED', fixedLimit],
    queryFn: () =>
      fetchMediatorProducts({ pricingMode: 'FIXED', take: fixedLimit }),
  });

  const { data: requestProducts = [] } = useQuery({
    queryKey: [...queryKeys.mediatorProducts, 'REQUEST', requestLimit],
    queryFn: () =>
      fetchMediatorProducts({ pricingMode: 'REQUEST', take: requestLimit }),
  });

  const { data: fixedCatalogProducts = [] } = useQuery({
    queryKey: [...queryKeys.mediatorProducts, 'CATALOG_FIXED'],
    queryFn: () =>
      fetchMediatorProducts({ catalogType: 'FIXED', take: 48 }),
  });

  const { data: unifiedPage, isLoading: unifiedLoading } = useQuery({
    queryKey: [
      ...queryKeys.mediatorProducts,
      'unified',
      catalogSegment,
      selectedProductCategory,
      feedLimit,
    ],
    queryFn: () =>
      fetchMediatorProductsPaginated({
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

  const myRequestMap = useMemo(
    () => new Map(myRequests.map((r) => [r.productId, r])),
    [myRequests],
  );

  const [fixedInspectProduct, setFixedInspectProduct] = useState<Product | null>(
    null,
  );
  const [directBuyTarget, setDirectBuyTarget] = useState<{
    product: Product;
    quote?: PriceRequest | null;
  } | null>(null);

  const mixedFeedItems = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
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
    debouncedSearch,
  ]);

  const filteredProducts = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (p.status === 'paused' || p.pricingMode === 'REQUEST') return false;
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

  const filteredRequestProducts = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return requestProducts.filter((p) => {
      if (p.status === 'paused') return false;
      if (!matchesProductCategory(p, selectedProductCategory)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category ?? '').toLowerCase().includes(q)
      );
    });
  }, [requestProducts, selectedProductCategory, debouncedSearch]);

  const filteredDirectFixedCatalog = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return fixedCatalogProducts.filter((p) => {
      if (p.status === 'paused' || p.pricingMode === 'REQUEST') return false;
      if (!matchesProductCategory(p, selectedProductCategory)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category ?? '').toLowerCase().includes(q)
      );
    });
  }, [fixedCatalogProducts, selectedProductCategory, debouncedSearch]);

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
      setToast('Price request submitted to Admin.');
      void queryClient.invalidateQueries({ queryKey: queryKeys.myPriceRequests });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.mediatorProducts,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to request private quote.';
      setRequestErrors((prev) => ({ ...prev, [productId]: msg }));
      setToastTone('danger');
      setToast(msg);
    } finally {
      setRequestingId(null);
    }
  };

  return (
    <AppShell variant="mediator" title="Mediator Deals">
      <AuroraMeshBackground className="relative">
      <MagneticCursor />
      <div className="relative z-10 flex flex-col gap-4 pb-20 md:pb-8">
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

        {/* Catalog Segment Toggle (All / Normal / Fixed / Request) */}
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
        ) : catalogSegment === 'ALL' ? (
          mixedFeedItems.length === 0 && !unifiedLoading ? (
            <EmptyState
              title="No matching products found"
              description="No active deals or Fixed Store items match your selected category or search."
              action={{
                label: 'Reset Filters',
                onClick: () => {
                  setCatalogSegment('ALL');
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
                      myRequestMap.get(item.id) ?? item.myRequest ?? null;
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
                        viewerRole="mediator"
                        requesting={requestingId === item.id}
                        requestError={requestErrors[item.id] ?? null}
                        onRequestPrice={(pid) => void handleRequestPrice(pid)}
                        onRetry={(pid) => void handleRequestPrice(pid)}
                        onPreload={() => preloadProduct(item)}
                        onAcceptAndBuy={(_prod, quote) => {
                          if (item.catalogType === 'FIXED') {
                            setDirectBuyTarget({ product: item, quote });
                          } else {
                            openBuySheet({ ...item, myRequest: quote }, quote);
                          }
                        }}
                        className="w-full"
                      />
                    );
                  }
                  return (
                    <ProductCard
                      key={item.id}
                      product={item}
                      mediatorCommission={item.commissionAmount ?? 0}
                      showCommission
                      ctaLabel="Place Order"
                      isOpening={openingProductId === item.id}
                      onPreload={preloadProduct}
                      onBuyNow={(selected) => openBuySheet(selected, null)}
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
          filteredDirectFixedCatalog.length === 0 ? (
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
              {filteredDirectFixedCatalog.map((item) => (
                <BentoTile key={item.id} className="flex">
                  <FixedProductCard
                    product={item}
                    onInspect={(prod) => setFixedInspectProduct(prod)}
                    onBuyNow={(prod) => setDirectBuyTarget({ product: prod })}
                    className="w-full"
                  />
                </BentoTile>
              ))}
            </BentoStagger>
          )
        ) : catalogSegment === 'REQUEST' ? (
          filteredRequestProducts.length === 0 ? (
            <EmptyState
              title="No Request-Price products"
              description="No Price-on-Request items match your current filter."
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
              {filteredRequestProducts.map((item) => {
                const req =
                  myRequestMap.get(item.id) ?? item.myRequest ?? null;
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
                      viewerRole="mediator"
                      requesting={requestingId === item.id}
                      requestError={requestErrors[item.id] ?? null}
                      onRequestPrice={(pid) => void handleRequestPrice(pid)}
                      onRetry={(pid) => void handleRequestPrice(pid)}
                      onPreload={() => preloadProduct(item)}
                      onAcceptAndBuy={(_prod, quote) => {
                        if (item.catalogType === 'FIXED') {
                          setDirectBuyTarget({ product: item, quote });
                        } else {
                          openBuySheet({ ...item, myRequest: quote }, quote);
                        }
                      }}
                      className="w-full"
                    />
                  </BentoTile>
                );
              })}
            </BentoStagger>
          )
        ) : filteredProducts.length === 0 ? (
          <EmptyState
            title="No active fixed-price deals found"
            description="No active fixed-price mediator drops match the selected category or search."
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
                    className="flex"
                  >
                    <ProductCard
                      product={product}
                      mediatorCommission={product.commissionAmount ?? 0}
                      showCommission
                      ctaLabel="Place Order"
                      isOpening={openingProductId === product.id}
                      onPreload={preloadProduct}
                      onBuyNow={(selected) => openBuySheet(selected, null)}
                      className="w-full"
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>

            {products.length >= fixedLimit && fixedLimit < 100 && (
              <div className="flex justify-center pt-1">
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
        )}

        {/* Direct Store • Fixed Catalog Section */}
        {catalogSegment === 'NORMAL' && filteredDirectFixedCatalog.length > 0 && (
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
                  Direct website orders — no external review link or 10-day escrow hold.
                </span>
              </div>
              <Chip tone="purple">{filteredDirectFixedCatalog.length} items</Chip>
            </div>

            <BentoStagger className="sv-product-grid">
              {filteredDirectFixedCatalog.map((item) => (
                <BentoTile key={item.id} className="flex">
                  <FixedProductCard
                    product={item}
                    onInspect={(prod) => setFixedInspectProduct(prod)}
                    onBuyNow={(prod) => setDirectBuyTarget({ product: prod })}
                    className="w-full"
                  />
                </BentoTile>
              ))}
            </BentoStagger>
          </section>
        )}

        {/* Special Deals • Request Price Section */}
        {catalogSegment === 'NORMAL' && filteredRequestProducts.length > 0 && (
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
                  Request a private mediator quote from Admin before placing an order.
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
              title="Mediator Quick Quote Picks"
              items={filteredRequestProducts.slice(0, 5).map((item) => {
                const req =
                  myRequestMap.get(item.id) ?? item.myRequest ?? null;
                const isQuoted = req?.status === 'QUOTED';
                return {
                  id: item.id,
                  title: item.name,
                  imageUrl: item.imageUrl,
                  category: item.category,
                  badgeText: isQuoted
                    ? `Your Private Offer: ${formatINR(req.quotedOfferPrice ?? 0)}`
                    : 'Price on Request',
                  actionLabel: isQuoted
                    ? 'Accept & Buy'
                    : req?.status === 'PENDING'
                      ? 'Requested ✓'
                      : 'Request This',
                  onAction: () => {
                    if (isQuoted) {
                      setBuyQuote(req);
                      setBuyProduct({ ...item, myRequest: req });
                    } else if (!req || req.status === 'REJECTED') {
                      void handleRequestPrice(item.id);
                    }
                  },
                };
              })}
            />

            <BentoStagger className="sv-product-grid">
              {filteredRequestProducts.map((item) => {
                const req =
                  myRequestMap.get(item.id) ?? item.myRequest ?? null;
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
                      viewerRole="mediator"
                      requesting={requestingId === item.id}
                      requestError={requestErrors[item.id] ?? null}
                      onRequestPrice={(pid) => void handleRequestPrice(pid)}
                      onRetry={(pid) => void handleRequestPrice(pid)}
                      onPreload={() => preloadProduct(item)}
                      onAcceptAndBuy={(_prod, quote) => {
                        if (item.catalogType === 'FIXED') {
                          setDirectBuyTarget({ product: item, quote });
                        } else {
                          openBuySheet({ ...item, myRequest: quote }, quote);
                        }
                      }}
                      className="w-full"
                    />
                  </BentoTile>
                );
              })}
            </BentoStagger>

            {requestProducts.length >= requestLimit && requestLimit < 100 && (
              <div className="flex justify-center pt-1">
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
      </div>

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
        subtitle="Mediator quote offers"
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
            title="No quote requests yet"
            description="Request a quote on any special catalog item to unlock private pricing."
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
                        alt={req.product.name ?? 'Special deal'}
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
                    {typeof req.quotedMediatorCommission === 'number' &&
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
                        const match = requestProducts.find(
                          (p) => p.id === req.productId,
                        );
                        if (match) {
                          if (match.catalogType === 'FIXED') {
                            setDirectBuyTarget({ product: match, quote: req });
                          } else {
                            setBuyQuote(req);
                            setBuyProduct({ ...match, myRequest: req });
                          }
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

      <BuyNowSheet
        open={buySheetOpen}
        product={buyProduct}
        priceRequest={buyQuote}
        products={products}
        onOpened={clearOpeningTimer}
        onClose={() => {
          clearOpeningTimer();
          setBuySheetOpen(false);
          setBuyProduct(null);
          setBuyQuote(null);
        }}
        onSubmitted={(created, msg) => {
          queryClient.setQueryData<OrderSubmission[]>(
            queryKeys.mediatorOrders,
            (prev = []) => [created, ...prev],
          );
          void queryClient.invalidateQueries({
            queryKey: queryKeys.mediatorOrders,
          });
          void queryClient.invalidateQueries({
            queryKey: queryKeys.myPriceRequests,
          });
          setBuySheetOpen(false);
          setBuyProduct(null);
          setBuyQuote(null);
          setToastTone('success');
          setToast(msg);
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
                queryKey: [...queryKeys.mediatorProducts, 'CATALOG_FIXED'],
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
