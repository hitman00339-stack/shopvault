import { lazy, Suspense, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { Lock, Moon, Sparkles, Sun } from 'lucide-react';
import { RequestPriceCard } from '../../components/shop/RequestPriceCard';
import {
  AuroraMeshBackground,
  BentoStagger,
  BentoTile,
  HorizontalLookbook,
  MagneticCursor,
  SplitTextReveal,
} from '../../components/motion';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  InfiniteScrollSentinel,
  Logo,
  Skeleton,
  Toast,
} from '../../components/ui';
import type { PriceRequest, Product } from '../../data/products';
import {
  createPriceRequest,
  fetchMyPriceRequests,
  fetchSharedSpecialCatalog,
  formatINR,
  loadSession,
} from '../../lib/api';
import { getAuthToken } from '../../lib/apiClient';
import { queryKeys } from '../../lib/queryClient';
import { dedupeById } from '../../hooks/useInfiniteScroll';
import { useTheme } from '../../lib/theme';

const BuyNowSheet = lazy(() =>
  import('../../components/shop/BuyNowSheet').then((m) => ({
    default: m.BuyNowSheet,
  })),
);

/**
 * Public read-only Special Catalog page (/shared/special/:shareId).
 * No login required. Strictly displays NO fixed prices, NO Brand names, NO commissions, NO admin fields.
 */
export function SharedSpecialCatalogPage() {
  const { shareId = '' } = useParams<{ shareId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();

  const isLoggedIn = Boolean(getAuthToken());
  const session = loadSession();
  const viewerRole =
    session?.role === 'mediator' ? 'mediator' : ('user' as const);

  const PAGE_SIZE = 24;
  const [requestingId, setRequestingId] = useState<string | null>(null);
  const [buyTarget, setBuyTarget] = useState<{
    product: Product;
    quote: PriceRequest;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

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
    queryKey: [...queryKeys.specialCatalog(shareId), 'infinite'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      fetchSharedSpecialCatalog(shareId, { take: PAGE_SIZE, skip: pageParam }),
    getNextPageParam: (lastPage, allPages) => {
      if (!lastPage.hasMore) return undefined;
      return allPages.reduce((sum, p) => sum + p.products.length, 0);
    },
    enabled: Boolean(shareId),
  });

  const catalog = catalogPages?.pages[0]
    ? {
      ...catalogPages.pages[0],
      products: dedupeById(
        catalogPages.pages.flatMap((page) => page.products),
      ),
    }
    : undefined;

  const { data: myRequests = [] } = useQuery({
    queryKey: queryKeys.myPriceRequests,
    queryFn: () => fetchMyPriceRequests({ take: 100 }),
    enabled: isLoggedIn,
  });

  const requestByProductId = new Map(
    myRequests.map((r) => [r.productId, r]),
  );

  const handleRequestPrice = async (productId: string) => {
    if (!isLoggedIn) {
      setToastTone('danger');
      setToast('Please log in to request a private price quote.');
      navigate(`/login?next=${encodeURIComponent(`/shared/special/${shareId}`)}`);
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
        err instanceof Error ? err.message : 'Failed to request private quote.',
      );
    } finally {
      setRequestingId(null);
    }
  };

  const lookbookItems = (catalog?.products ?? []).slice(0, 6).map((item) => {
    const existingReq = requestByProductId.get(item.id);
    const isQuoted = existingReq?.status === 'QUOTED';
    return {
      id: item.id,
      title: item.name,
      imageUrl: item.imageUrl,
      category: item.category,
      badgeText: isQuoted
        ? `Your Private Offer: ${formatINR(existingReq.quotedOfferPrice ?? 0)}`
        : 'Price on Request',
      actionLabel: isQuoted
        ? 'Accept & Buy'
        : existingReq?.status === 'PENDING'
          ? 'Requested ✓'
          : isLoggedIn
            ? 'Request This'
            : 'Login to Request',
      onAction: () => {
        if (existingReq?.status === 'QUOTED') {
          setBuyTarget({
            product: {
              id: item.id,
              name: item.name,
              imageUrl: item.imageUrl,
              sourcePlatform: item.sourcePlatform,
              sourceUrl: existingReq.product?.sourceUrl || '',
              amazonAsin: existingReq.product?.amazonAsin ?? null,
              available: item.available,
              actualPrice: existingReq.quotedMrp ?? 0,
              offerPrice: existingReq.quotedOfferPrice ?? 0,
              pricingMode: 'REQUEST',
              myRequest: existingReq,
              status: item.status,
              brandId: '',
              dealType: item.dealType,
              dealCategory: item.dealCategory,
              category: item.category,
              reviewInstructions: '',
              createdAt: '',
              updatedAt: '',
            },
            quote: existingReq,
          });
          return;
        }
        if (existingReq?.status === 'PENDING') return;
        void handleRequestPrice(item.id);
      },
    };
  });

  return (
    <AuroraMeshBackground className="min-h-dvh bg-canvas text-ink flex flex-col">
      <MagneticCursor />
      <header className="sv-glass sticky top-0 z-20 border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/"
              className="sv-tap-link gap-2 no-underline text-ink shrink-0"
              aria-label="ShopVault home"
            >
              <Logo size="md" />
            </Link>
            <span className="sv-micro text-ink-secondary hidden sm:inline truncate">
              ShopVault Special Catalog
            </span>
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
            {isLoggedIn ? (
              <Link
                to={viewerRole === 'mediator' ? '/mediator/shop' : '/user/discover'}
                className="no-underline"
              >
                <Button variant="primary" size="sm">
                  Open Portal
                </Button>
              </Link>
            ) : (
              <Link
                to={`/login?next=${encodeURIComponent(`/shared/special/${shareId}`)}`}
                className="no-underline"
              >
                <Button variant="primary" size="sm">
                  Login to Request
                </Button>
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-6 md:px-10 py-6 flex flex-col gap-6">
        <section className="sv-hero-aurora flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone="neutral">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Private Quote Drop</span>
            </Chip>
            {!isLoggedIn && (
              <Chip tone="info">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign in to request private pricing</span>
              </Chip>
            )}
          </div>
          <SplitTextReveal
            as="h1"
            text={catalog?.title || 'ShopVault Special Catalog'}
            className="sv-h1 text-ink m-0"
          />
          <p className="sv-body text-ink-secondary m-0">
            Browse curated private-quote items. Tap &ldquo;Request This&rdquo; to receive your private offer directly from Admin.
          </p>
        </section>

        {!isLoading && lookbookItems.length > 0 && (
          <HorizontalLookbook
            title="Curated Special Highlights"
            items={lookbookItems}
          />
        )}

        {isLoading ? (
          <div className="sv-product-grid" aria-busy="true">
            {[0, 1, 2, 3].map((idx) => (
              <Card key={idx} className="flex flex-col gap-3">
                <Skeleton variant="card" />
                <Skeleton variant="heading" />
                <Skeleton variant="pill" />
              </Card>
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            title="Special catalog unavailable"
            description={
              error instanceof Error
                ? error.message
                : 'This special catalog link could not be loaded.'
            }
            action={{ label: 'Retry', onClick: () => void refetch() }}
          />
        ) : !catalog || catalog.products.length === 0 ? (
          <EmptyState
            title="No private-quote items right now"
            description="All items in this shared catalog are currently paused or unavailable."
            action={{ label: 'Go to ShopVault', onClick: () => navigate('/') }}
          />
        ) : (
          <>
            <BentoStagger className="sv-product-grid">
              {catalog.products.map((item) => {
                const req = isLoggedIn
                  ? requestByProductId.get(item.id) ?? null
                  : null;
                return (
                  <BentoTile key={item.id} className="flex">
                    <motion.div
                      className="w-full"
                      initial={shouldReduceMotion ? { opacity: 0 } : undefined}
                      animate={{ opacity: 1 }}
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
                        onRequestPrice={(pid) => void handleRequestPrice(pid)}
                        onAcceptAndBuy={(_prod, quote) => {
                          setBuyTarget({
                            product: {
                              id: item.id,
                              name: item.name,
                              imageUrl: item.imageUrl,
                              sourcePlatform: item.sourcePlatform,
                              sourceUrl: quote.product?.sourceUrl || '',
                              amazonAsin: quote.product?.amazonAsin ?? null,
                              available: item.available,
                              actualPrice: quote.quotedMrp ?? 0,
                              offerPrice: quote.quotedOfferPrice ?? 0,
                              pricingMode: 'REQUEST',
                              myRequest: quote,
                              status: item.status,
                              brandId: '',
                              dealType: item.dealType,
                              dealCategory: item.dealCategory,
                              category: item.category,
                              reviewInstructions: '',
                              createdAt: '',
                              updatedAt: '',
                            },
                            quote,
                          });
                        }}
                        className="w-full"
                      />
                    </motion.div>
                  </BentoTile>
                );
              })}
            </BentoStagger>

            <InfiniteScrollSentinel
              hasMore={Boolean(hasNextPage)}
              isFetchingNextPage={isFetchingNextPage}
              onLoadMore={() => void fetchNextPage()}
              itemCount={catalog.products.length}
              variant="grid"
            />
          </>
        )}
      </main>

      {buyTarget && (
        <Suspense fallback={null}>
          <BuyNowSheet
            open={Boolean(buyTarget)}
            product={buyTarget.product}
            priceRequest={buyTarget.quote}
            onClose={() => setBuyTarget(null)}
            onSubmitted={(_order, message) => {
              setBuyTarget(null);
              setToastTone('success');
              setToast(message);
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
