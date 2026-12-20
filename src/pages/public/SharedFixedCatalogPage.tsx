import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { ExternalLink, FileText, Layers, Moon, Sun } from 'lucide-react';
import {
  AuroraMeshBackground,
  BentoStagger,
  BentoTile,
  DualImageCrossfade,
  MagneticCursor,
  SplitTextReveal,
  TiltCard,
} from '../../components/motion';
import { SourceBadge } from '../../components/shop/SourceBadge';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Logo,
  Skeleton,
  Toast,
} from '../../components/ui';
import { fetchSharedFixedCatalog } from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useTheme } from '../../lib/theme';
import { formatINR } from '../../lib/utils';

/**
 * Public read-only Fixed Catalog page (/shared/fixed-catalog/:shareId).
 * No login required. Strictly displays NO brand names, NO admin profit,
 * NO seller commission, and NO mediator commission.
 */
export function SharedFixedCatalogPage() {
  const { shareId = '' } = useParams<{ shareId: string }>();
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();

  const [selectedCategory, setSelectedCategory] = useState<string>('All');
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
              variant="primary"
              size="sm"
              loading={downloadingPdf}
              disabled={!catalog || catalog.products.length === 0}
              leftIcon={<FileText className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleDownloadPdf()}
            >
              Download PDF
            </Button>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-5 sm:py-6 flex flex-col gap-5">
        <section className="sv-hero-aurora flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone="success">Curated Fixed Selection</Chip>
            {catalog && (
              <Chip tone="neutral">{catalog.totalCount} products</Chip>
            )}
          </div>
          <SplitTextReveal
            as="h1"
            text={catalog?.title || 'Fixed Catalog'}
            className="sv-h1 text-ink m-0"
          />
          <p className="sv-body text-ink-secondary m-0">
            Curated products available for review/rating deals on ShopVault.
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
              const isCommission = item.dealModel === 'COMMISSION';
              const isSoldOut =
                item.status.toLowerCase() === 'sold_out' ||
                item.available <= 0;

              return (
                <BentoTile key={item.id} className="flex min-w-0">
                  <TiltCard
                    disabled={isSoldOut}
                    cursorMode="view"
                    className="h-full w-full min-w-0"
                  >
                    <motion.div
                      initial={shouldReduceMotion ? { opacity: 0 } : undefined}
                      animate={{ opacity: 1 }}
                      className="h-full min-w-0"
                    >
                      <Card
                        className="sv-product-card h-full min-w-0"
                        media={
                          <div className="sv-product-media" data-cursor="view">
                            <DualImageCrossfade
                              src={item.imageUrl}
                              alt={item.name}
                            />
                            <SourceBadge
                              platform={item.sourcePlatform}
                              overImage
                              className="sv-source-float"
                            />
                            <div className="sv-stock-float">
                              {isSoldOut ? (
                                <Chip tone="danger">Sold out</Chip>
                              ) : (
                                <Chip tone="success" className="sv-glass font-semibold">
                                  {item.available} slots
                                </Chip>
                              )}
                            </div>
                          </div>
                        }
                      >
                        <div className="flex flex-col gap-2 flex-1 min-w-0">
                          <h2 className="sv-product-title text-ink line-clamp-2 m-0">
                            {item.name}
                          </h2>

                          {item.category && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Chip tone="neutral">{item.category}</Chip>
                            </div>
                          )}

                          <div className="flex flex-wrap items-baseline gap-1.5 sm:gap-2 pt-0.5">
                            {isCommission ? (
                              <span className="sv-body sm:sv-h2 font-bold text-accent tabular-nums">
                                {item.dealFee > 0
                                  ? `Deal Fee ${formatINR(item.dealFee)}`
                                  : 'Full Refund'}
                              </span>
                            ) : (
                              <span className="sv-body sm:sv-h2 font-bold text-accent tabular-nums">
                                {formatINR(item.offerPrice)}
                              </span>
                            )}
                            {item.actualPrice > 0 && (
                              <span className="sv-micro text-ink-tertiary line-through tabular-nums">
                                {formatINR(item.actualPrice)}
                              </span>
                            )}
                          </div>

                          <div className="mt-auto pt-2 border-t border-line">
                            {item.sourceUrl ? (
                              <a
                                href={item.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="sv-btn sv-btn--secondary sv-btn--sm sv-btn--full no-underline inline-flex items-center justify-center gap-1.5"
                              >
                                <span className="truncate">
                                  View on{' '}
                                  {item.sourcePlatform === 'flipkart'
                                    ? 'Flipkart'
                                    : 'Amazon'}
                                </span>
                                <ExternalLink
                                  className="w-3.5 h-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                              </a>
                            ) : (
                              <Chip tone="neutral">
                                {item.sourcePlatform === 'flipkart'
                                  ? 'Flipkart'
                                  : 'Amazon'}
                              </Chip>
                            )}
                          </div>
                        </div>
                      </Card>
                    </motion.div>
                  </TiltCard>
                </BentoTile>
              );
            })}
          </BentoStagger>
        )}
      </main>

      <footer className="relative z-10 border-t border-line py-4 px-4 sm:px-6 md:px-10">
        <div className="max-w-7xl mx-auto">
          <p className="sv-micro text-ink-secondary m-0">
            This is a read-only catalog generated by ShopVault.
          </p>
        </div>
      </footer>

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AuroraMeshBackground>
  );
}
