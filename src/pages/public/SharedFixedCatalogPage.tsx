import { lazy, Suspense, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FileText, Layers, Lock, Moon, Sun } from 'lucide-react';
import {
  AuroraMeshBackground,
  BentoStagger,
  BentoTile,
  MagneticCursor,
  SplitTextReveal,
} from '../../components/motion';
import { RequestPriceCard } from '../../components/shop/RequestPriceCard';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Logo,
  Skeleton,
  Toast,
} from '../../components/ui';
import type { PriceRequest, Product } from '../../data/products';
import {
  createPriceRequest,
  fetchMyPriceRequests,
  fetchSharedFixedCatalog,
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

/**
 * Public read-only Fixed Catalog page (/shared/fixed-catalog/:shareId).
 * No login required. Strictly displays NO brand names, NO public price numbers,
 * NO seller commission, and NO admin profit.
 * Logged-in requesters can tap "Request This" and view their own private quote only.
 */
export function SharedFixedCatalogPage() {
  const { shareId = '' } = useParams<{ shareId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggle } = useTheme();
  const isLoggedIn = Boolean(getAuthToken());
  const session = loadSession();
  const viewerRole: 'user' | 'mediator' =
    session?.role === 'mediator' ? 'mediator' : 'user';

  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [requestingId, setRequestingId] = useState<string | null>(null);
  const [buyTarget, setBuyTarget] = useState<{
    product: Product;
    quote: PriceRequest;
  } | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const {
    data: catalog,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.fixedCatalog(shareId),
    queryFn: () => fetchSharedFixedCatalog(shareId),
    enabled: Boolean(shareId),
    staleTime: 10 * 60 * 1000,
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

  const categories = useMemo(() => {
    const items = catalog?.products ?? [];
    const seen = new Set<string>();
    const list: string[] = ['All'];
    for (const p of items) {
      const clean = (p.category ?? '').trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        list.push(clean);
      }
    }
    return list;
  }, [catalog]);

  const filteredProducts = useMemo(() => {
    const items = catalog?.products ?? [];
    if (selectedCategory === 'All') return items;
    return items.filter(
      (p) =>
        (p.category ?? '').trim().toLowerCase() ===
        selectedCategory.trim().toLowerCase(),
    );
  }, [catalog, selectedCategory]);

  const handleRequestPrice = async (productId: string) => {
    if (!isLoggedIn) {
      setToastTone('success');
      setToast('Please sign in to request your private offer.');
      navigate(
        `/login?next=${encodeURIComponent(`/shared/fixed-catalog/${shareId}`)}`,
      );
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
        err instanceof Error ? err.message : 'Failed to send price request.',
      );
    } finally {
      setRequestingId(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (downloadingPdf || !catalog || catalog.products.length === 0) return;
    setDownloadingPdf(true);
    try {
      const { downloadFixedCatalogPdf } = await import(
        '../../lib/fixedCatalogPdf'
      );
      const filename = await downloadFixedCatalogPdf({
        title: catalog.title,
        generatedAt: catalog.createdAt,
        products: catalog.products,
      });
      setToastTone('success');
      setToast(`Downloaded ${filename}.`);
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to download catalog PDF.',
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <AuroraMeshBackground className="min-h-dvh bg-canvas text-ink flex flex-col">
      <MagneticCursor />

      <header className="sv-glass sticky top-0 z-20 border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-3 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Link
              to="/"
              className="sv-tap-link gap-2 no-underline text-ink shrink-0"
              aria-label="ShopVault home"
            >
              <Logo size="md" />
            </Link>
            <Chip tone="purple" className="shrink-0">
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Fixed Catalog</span>
            </Chip>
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

            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={downloadingPdf}
              disabled={!catalog || catalog.products.length === 0}
              leftIcon={<FileText className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleDownloadPdf()}
            >
              Download PDF
            </Button>

            {isLoggedIn ? (
              <Link
                to={viewerRole === 'mediator' ? '/mediator/shop' : '/user/discover'}
                className="no-underline hidden sm:inline-flex"
              >
                <Button variant="primary" size="sm">
                  Open Portal
                </Button>
              </Link>
            ) : (
              <Link
                to={`/login?next=${encodeURIComponent(`/shared/fixed-catalog/${shareId}`)}`}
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

      <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-5 sm:py-6 flex flex-col gap-5">
        <section className="sv-hero-aurora flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone="success">Price on Request</Chip>
            {catalog && (
              <Chip tone="neutral">{catalog.totalCount} products</Chip>
            )}
            {!isLoggedIn && (
              <Chip tone="info">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign in to request private pricing</span>
              </Chip>
            )}
          </div>
          <SplitTextReveal
            as="h1"
            text={catalog?.title || 'Fixed Catalog'}
            className="sv-h1 text-ink m-0"
          />
          <p className="sv-body text-ink-secondary m-0">
            Curated Price-on-Request products. Tap &ldquo;Request This&rdquo; to receive your private offer directly from Admin.
          </p>
        </section>

        {categories.length > 1 && (
          <div
            role="group"
            aria-label="Filter catalog by category"
            className="sv-category-strip"
          >
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={selectedCategory === cat}
                onClick={() => setSelectedCategory(cat)}
                className={`sv-category-pill ${
                  selectedCategory === cat ? 'sv-category-pill--active' : ''
                }`.trim()}
              >
                <span>{cat}</span>
              </button>
            ))}
          </div>
        )}

        {isLoading ? (
          <div className="sv-product-grid" aria-busy="true">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
              <Card key={idx} className="flex flex-col gap-3">
                <Skeleton variant="card" />
                <Skeleton variant="heading" />
                <Skeleton variant="pill" />
              </Card>
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            title="Fixed catalog unavailable"
            description={
              error instanceof Error
                ? error.message
                : 'This fixed catalog link is invalid or unavailable.'
            }
            action={{ label: 'Retry', onClick: () => void refetch() }}
          />
        ) : !catalog || filteredProducts.length === 0 ? (
          <EmptyState
            title="No fixed catalog products"
            description="No items match the current selection in this read-only catalog."
            action={{
              label:
                selectedCategory !== 'All'
                  ? 'Show all products'
                  : 'Go to ShopVault',
              onClick: () =>
                selectedCategory !== 'All'
                  ? setSelectedCategory('All')
                  : navigate('/'),
            }}
          />
        ) : (
          <BentoStagger className="sv-product-grid">
            {filteredProducts.map((item) => {
              const req = isLoggedIn
                ? requestByProductId.get(item.id) ?? null
                : null;
              return (
                <BentoTile key={item.id} className="flex flex-col gap-1.5 min-w-0">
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
                          sourceUrl:
                            quote.product?.sourceUrl ||
                            item.sourceUrl ||
                            'https://www.amazon.in/',
                          available: item.available,
                          actualPrice: quote.quotedMrp ?? 0,
                          offerPrice: quote.quotedOfferPrice ?? 0,
                          pricingMode: 'REQUEST',
                          catalogType: 'FIXED',
                          myRequest: quote,
                          status: item.status as Product['status'],
                          brandId: null,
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
                    className="w-full flex-1"
                  />
                  {item.sourceUrl && (
                    <a
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sv-micro text-ink-secondary inline-flex items-center gap-1 px-1 no-underline"
                    >
                      <span>
                        View on{' '}
                        {item.sourcePlatform === 'flipkart'
                          ? 'Flipkart'
                          : 'Amazon'}
                      </span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  )}
                </BentoTile>
              );
            })}
          </BentoStagger>
        )}
      </main>

      <footer className="relative z-10 border-t border-line py-4 px-4 sm:px-6 md:px-10">
        <div className="max-w-7xl mx-auto">
          <p className="sv-micro text-ink-secondary m-0">
            This is a read-only catalog generated by ShopVault. Price numbers remain hidden until Admin quotes your request.
          </p>
        </div>
      </footer>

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
