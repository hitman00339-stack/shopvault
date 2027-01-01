import { useEffect, useMemo, useState } from 'react';
import { getLiveSiteOrigin } from '../../lib/constants';
import { getPublicMrp, getPublicVisiblePrice } from '../../lib/publicPrice';
import { Link, useNavigate } from 'react-router-dom';
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  Copy,
  Edit3,
  ExternalLink,
  FileText,
  Layers,
  LayoutGrid,
  List,
  Plus,
  Save,
  Send,
  Share2,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { DualImageCrossfade, MorphingCTA } from '../../components/motion';
import {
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
import {
  createSharedFixedCatalog,
  fetchAdminFixedCatalog,
  fetchAdminFixedCatalogPdfData,
  fetchBrands,
  fetchFixedCatalogSettings,
  formatINR,
  toggleProductVisibility,
  updateFixedCatalogSettings,
  type AdminFixedCatalogProduct,
} from '../../lib/api';
import {
  DEFAULT_TELEGRAM_CHANNEL_URL,
  loadCachedTelegramUrl,
  sanitizeExternalUrl,
} from '../../lib/constants';
import { useCategories } from '../../hooks/useCategories';
import { dedupeById } from '../../hooks/useInfiniteScroll';
import { queryKeys } from '../../lib/queryClient';
import { fetchVineAdminList } from '../../lib/vineHubApi';

export function FixedCatalogPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const PAGE_SIZE = 24;
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [sharing, setSharing] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [lastShareUrl, setLastShareUrl] = useState<string | null>(null);
  const [telegramDraft, setTelegramDraft] = useState<string>(() =>
    loadCachedTelegramUrl(),
  );
  const [telegramError, setTelegramError] = useState<string | null>(null);
  const [savingTelegram, setSavingTelegram] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const {
    data: catalogPages,
    isLoading,
    isError,
    error,
    hasNextPage: hasMore,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey: ['admin', 'fixed-catalog', 'infinite'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      fetchAdminFixedCatalog({ take: PAGE_SIZE, skip: pageParam }),
    getNextPageParam: (lastPage, allPages) => {
      if (!lastPage.hasMore) return undefined;
      const loaded = allPages.reduce((sum, p) => sum + p.products.length, 0);
      return loaded;
    },
    staleTime: 10 * 60 * 1000,
  });

  const { data: settingsData } = useQuery({
    queryKey: queryKeys.fixedCatalogSettings,
    queryFn: fetchFixedCatalogSettings,
    staleTime: 10 * 60 * 1000,
  });

  const { data: vineSummaryData } = useQuery({
    queryKey: ['vine', 'admin', 'summary-badge'],
    queryFn: () => fetchVineAdminList({ mode: 'jwt' }, { limit: 1, skip: 0 }),
    staleTime: 60_000,
    retry: 0,
  });

  const vineProductIdSet = useMemo(
    () => new Set(vineSummaryData?.publishedProductIds ?? []),
    [vineSummaryData?.publishedProductIds],
  );

  const activeTelegramUrl =
    sanitizeExternalUrl(settingsData?.telegramChannelUrl) ??
    loadCachedTelegramUrl() ??
    DEFAULT_TELEGRAM_CHANNEL_URL;

  useEffect(() => {
    if (settingsData?.telegramChannelUrl) {
      setTelegramDraft(settingsData.telegramChannelUrl);
    }
  }, [settingsData?.telegramChannelUrl]);

  const { categoryPills } = useCategories();
  const products = useMemo(
    () =>
      dedupeById(
        catalogPages?.pages.flatMap((page) => page.products) ?? [],
      ),
    [catalogPages],
  );
  const visibleProducts = useMemo(() => {
    if (selectedCategory === 'All') return products;
    return products.filter(
      (p) =>
        (p.category ?? '').trim().toLowerCase() ===
        selectedCategory.trim().toLowerCase(),
    );
  }, [products, selectedCategory]);
  const totalCount =
    catalogPages?.pages[0]?.totalCount ?? products.length;

  const prefetchFormDependencies = () => {
    void queryClient.prefetchQuery({
      queryKey: queryKeys.brands,
      queryFn: fetchBrands,
      staleTime: 10 * 60 * 1000,
    });
  };

  const handleSaveTelegram = async () => {
    if (savingTelegram) return;
    const trimmed = telegramDraft.trim();
    const candidate = trimmed || DEFAULT_TELEGRAM_CHANNEL_URL;
    if (!sanitizeExternalUrl(candidate)) {
      setTelegramError('Enter a valid URL starting with https:// or http://.');
      return;
    }
    setTelegramError(null);
    setSavingTelegram(true);
    try {
      const saved = await updateFixedCatalogSettings({
        telegramChannelUrl: candidate,
      });
      setTelegramDraft(saved.telegramChannelUrl);
      setToastTone('success');
      setToast('Telegram channel link saved for catalog UI & PDF exports.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to save Telegram URL.';
      setTelegramError(msg);
      setToastTone('danger');
      setToast(msg);
    } finally {
      setSavingTelegram(false);
    }
  };

  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const created = await createSharedFixedCatalog({
        title: 'ShopVault Fixed Catalog',
      });
      const origin = getLiveSiteOrigin();
      const url = `${origin}${created.url}`;
      setLastShareUrl(url);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setToastTone('success');
        setToast(`Fixed Catalog link copied (${created.count} items).`);
      } else {
        setToastTone('success');
        setToast(`Share link created: ${url}`);
      }
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error
          ? err.message
          : 'No visible Fixed Products available to share.',
      );
    } finally {
      setSharing(false);
    }
  };

  const handleCopyShareUrl = async () => {
    if (!lastShareUrl) return;
    try {
      await navigator.clipboard.writeText(lastShareUrl);
      setToastTone('success');
      setToast('Fixed Catalog link copied to clipboard.');
    } catch {
      setToastTone('danger');
      setToast('Copy failed.');
    }
  };

  const handleDownloadPdf = async () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const pdfData = await fetchAdminFixedCatalogPdfData();
      if (pdfData.products.length === 0) {
        setToastTone('danger');
        setToast('No visible Fixed Products available for PDF export.');
        return;
      }
      const { downloadFixedCatalogPdf } = await import(
        '../../lib/fixedCatalogPdf'
      );
      const result = await downloadFixedCatalogPdf({
        title: pdfData.title,
        generatedAt: pdfData.generatedAt,
        products: pdfData.products,
        telegramUrl: pdfData.telegramChannelUrl || activeTelegramUrl,
        sharedCatalogUrl: lastShareUrl ?? undefined,
      });
      setToastTone('success');
      setToast(
        `Downloaded ${result.filename} (${result.pageCount} pages, ${result.linkCount} links).`,
      );
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error
          ? err.message
          : 'Failed to generate Fixed Catalog PDF.',
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleToggleVisibility = async (product: AdminFixedCatalogProduct) => {
    const nextVisible = product.isVisible === false;
    try {
      await toggleProductVisibility(product.id, nextVisible);
      setToastTone('success');
      setToast(
        nextVisible
          ? `"${product.name}" is now visible.`
          : `"${product.name}" hidden from fixed catalog.`,
      );
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to toggle visibility.',
      );
    }
  };

  const handleCopyProductLink = async (product: AdminFixedCatalogProduct) => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : '';
    const link = `${origin}/fixed-product/${product.id}`;
    try {
      await navigator.clipboard.writeText(link);
      setToastTone('success');
      setToast(`Product link copied: ${link}`);
    } catch {
      setToastTone('danger');
      setToast('Copy failed.');
    }
  };

  const columns: TableColumn<AdminFixedCatalogProduct>[] = [
    {
      key: 'product',
      header: 'Product',
      align: 'left',
      render: (row) => (
        <div className="flex items-center gap-3 min-w-0">
          <div className="sv-admin-thumb">
            <img
              src={row.imageUrl}
              alt={row.name}
              loading="lazy"
              decoding="async"
            />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {row.name}
            </span>
            <span className="sv-micro text-ink-secondary truncate max-w-xs">
              {row.category || 'Electronics'}
              {row.description ? ` · ${row.description}` : ''}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'platform',
      header: 'Channel',
      align: 'left',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone="purple">Direct Store</Chip>
          {vineProductIdSet.has(row.id) && (
            <Link to="/admin/vine" className="no-underline">
              <Chip tone="purple">From Vine</Chip>
            </Link>
          )}
        </div>
      ),
    },
    {
      key: 'pricing',
      header: 'Selling Price',
      align: 'left',
      render: (row) =>
        row.pricingMode === 'REQUEST' ? (
          <Chip tone="info">Price on Request</Chip>
        ) : (() => {
          const vp = getPublicVisiblePrice(row) ?? 0;
          const mrp = getPublicMrp(row);
          return (
            <div className="flex items-baseline gap-2">
              <span className="sv-body font-semibold text-accent tabular-nums">
                {formatINR(vp)}
              </span>
              {mrp > vp && vp > 0 && (
                <span className="sv-micro text-ink-tertiary line-through tabular-nums">
                  {formatINR(mrp)}
                </span>
              )}
            </div>
          );
        })(),
    },
    {
      key: 'available',
      header: 'Available',
      align: 'right',
      render: (row) => (
        <span className="sv-body text-ink tabular-nums">{row.available}</span>
      ),
    },
    {
      key: 'visibility',
      header: 'Visibility',
      align: 'left',
      render: (row) => {
        const visible = row.isVisible !== false;
        return (
          <button
            type="button"
            role="switch"
            aria-checked={visible}
            aria-label={`Toggle visibility for ${row.name}`}
            onClick={() => void handleToggleVisibility(row)}
            className="sv-ios-switch-btn"
          >
            <span
              className={`sv-ios-switch-track ${
                visible ? 'sv-ios-switch-track--on' : ''
              }`.trim()}
              aria-hidden="true"
            >
              <span className="sv-ios-switch-thumb" />
            </span>
            <span
              className={`sv-label font-medium ${
                visible ? 'text-success' : 'text-ink-secondary'
              }`}
            >
              {visible ? 'Visible' : 'Hidden'}
            </span>
          </button>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<Copy className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={() => void handleCopyProductLink(row)}
          >
            Copy Link
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<Edit3 className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={() => navigate(`/admin/products/${row.id}/edit`)}
          >
            Edit
          </Button>
        </div>
      ),
    },
  ];

  return (
    <AppShell variant="admin" title="Fixed Catalog">
      <div className="flex flex-col gap-6 pb-20 md:pb-0">
        <header className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Layers className="w-5 h-5 text-accent" aria-hidden="true" />
              <h1 className="sv-h1 text-ink m-0">Fixed Catalog</h1>
              <Chip tone="purple">{totalCount} items</Chip>
            </div>
            <p className="sv-body text-ink-secondary m-0">
              Curated fixed-catalog products with visual PDF export, clickable hyperlinks, and Telegram CTA.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto shrink-0">
            <a
              href={activeTelegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="sv-btn sv-btn--secondary no-underline inline-flex items-center justify-center gap-2 flex-1 sm:flex-none"
            >
              <Send className="w-4 h-4 text-info" aria-hidden="true" />
              <span>Join Telegram Channel</span>
            </a>
            <Button
              type="button"
              variant="secondary"
              size="md"
              loading={sharing}
              leftIcon={<Share2 className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleShare()}
              className="flex-1 sm:flex-none"
            >
              Share Fixed Catalog
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              loading={downloadingPdf}
              leftIcon={<FileText className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleDownloadPdf()}
              className="flex-1 sm:flex-none"
            >
              Download PDF
            </Button>
            <MorphingCTA
              stateKey="fixed-catalog-add"
              label="Add Fixed Product"
              icon={<Plus className="w-4 h-4" aria-hidden="true" />}
              variant="primary"
              size="md"
              fullWidth={false}
              onMouseEnter={prefetchFormDependencies}
              onClick={() => navigate('/admin/products/new?type=FIXED')}
              className="w-full sm:w-auto"
            />
          </div>
        </header>

        <Card className="p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="flex-1 min-w-0">
            <Input
              label="Telegram Channel URL (used in UI & PDF links)"
              value={telegramDraft}
              onChange={(e) => {
                setTelegramDraft(e.target.value);
                if (telegramError) setTelegramError(null);
              }}
              placeholder="https://t.me/shopvault"
              type="url"
              error={telegramError ?? undefined}
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="primary"
              size="md"
              loading={savingTelegram}
              leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleSaveTelegram()}
            >
              Save Link
            </Button>
            <a
              href={activeTelegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="sv-btn sv-btn--secondary no-underline inline-flex items-center gap-1.5"
              aria-label="Open Telegram channel in new tab"
            >
              <span>Open</span>
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
            </a>
          </div>
        </Card>

        {lastShareUrl && (
          <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="sv-micro text-accent">Immutable Fixed Share Link</span>
              <span className="sv-label text-ink truncate">{lastShareUrl}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                onClick={() => void handleCopyShareUrl()}
              >
                Copy Link
              </Button>
              <a
                href={lastShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="sv-btn sv-btn--primary sv-btn--sm no-underline inline-flex items-center gap-1.5"
              >
                <span>Open</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
          </Card>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Filter fixed catalog by category"
            className="sv-filter-strip flex-1 min-w-0"
          >
            {categoryPills.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <Chip
                  key={cat}
                  interactive
                  active={active}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat}
                </Chip>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Catalog layout view"
            className="sv-view-toggle self-start sm:self-auto"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
              className={`sv-view-btn ${
                viewMode === 'grid' ? 'sv-view-btn--active' : ''
              }`.trim()}
            >
              <LayoutGrid className="w-4 h-4" aria-hidden="true" />
              <span>Cards</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'table'}
              onClick={() => setViewMode('table')}
              className={`sv-view-btn ${
                viewMode === 'table' ? 'sv-view-btn--active' : ''
              }`.trim()}
            >
              <List className="w-4 h-4" aria-hidden="true" />
              <span>Table</span>
            </button>
          </div>
        </div>

        {isLoading && products.length === 0 ? (
          <div className="sv-product-grid" aria-busy="true">
            {[0, 1, 2, 3].map((idx) => (
              <Card key={idx} className="p-3 flex flex-col gap-3">
                <Skeleton variant="card" />
                <Skeleton variant="heading" />
                <Skeleton variant="pill" />
              </Card>
            ))}
          </div>
        ) : isError ? (
          <Card role="alert" className="p-4 flex items-center justify-between gap-3">
            <span className="sv-body text-danger">
              {error instanceof Error
                ? error.message
                : 'Failed to load Fixed Catalog products.'}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                void queryClient.invalidateQueries({
                  queryKey: ['admin', 'fixed-catalog'],
                })
              }
            >
              Retry
            </Button>
          </Card>
        ) : visibleProducts.length === 0 ? (
          <EmptyState
            title={
              selectedCategory === 'All'
                ? 'No Fixed Products yet'
                : `No Fixed Products in ${selectedCategory}`
            }
            description={
              selectedCategory === 'All'
                ? 'Create a Fixed Product so it appears in your shareable Fixed Catalog and PDF export.'
                : 'Try selecting another category or add a new Fixed Product in this category.'
            }
            action={{
              label:
                selectedCategory === 'All'
                  ? 'Add Fixed Product'
                  : 'Show all categories',
              onClick: () =>
                selectedCategory === 'All'
                  ? navigate('/admin/products/new?type=FIXED')
                  : setSelectedCategory('All'),
            }}
          />
        ) : (
          <>
            {viewMode === 'table' && (
              <Table
                ariaLabel="Admin Fixed Catalog products"
                columns={columns}
                rows={visibleProducts}
                keyExtractor={(row) => row.id}
              />
            )}

            <div
              className={`sv-product-grid ${
                viewMode === 'table' ? 'md:hidden' : ''
              }`.trim()}
            >
              {visibleProducts.map((row) => {
                const isVisible = row.isVisible !== false;
                return (
                  <Card
                    key={row.id}
                    className="sv-product-card h-full min-w-0"
                    media={
                      <div className="sv-product-media">
                        <DualImageCrossfade src={row.imageUrl} alt={row.name} />
                        {!isVisible && (
                          <div className="sv-product-scrim">
                            <Chip tone="neutral">Hidden</Chip>
                          </div>
                        )}
                      </div>
                    }
                  >
                    <div className="flex flex-col gap-2 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Chip tone="neutral">{row.category || 'Electronics'}</Chip>
                          {vineProductIdSet.has(row.id) && (
                            <Link to="/admin/vine" className="no-underline">
                              <Chip tone="purple">From Vine</Chip>
                            </Link>
                          )}
                        </div>
                        <span className="sv-micro text-ink-secondary tabular-nums">
                          {row.available} units
                        </span>
                      </div>

                      <h2 className="sv-product-title text-ink line-clamp-2 m-0">
                        {row.name}
                      </h2>

                      <div className="flex flex-wrap items-baseline gap-1.5">
                        {row.pricingMode === 'REQUEST' ? (
                          <Chip tone="info">Price on Request</Chip>
                        ) : (() => {
                          const vp = getPublicVisiblePrice(row) ?? 0;
                          const mrp = getPublicMrp(row);
                          return (
                            <>
                              <span className="sv-body font-bold text-accent tabular-nums">
                                {formatINR(vp)}
                              </span>
                              {mrp > vp && vp > 0 && (
                                <span className="sv-micro text-ink-tertiary line-through tabular-nums">
                                  {formatINR(mrp)}
                                </span>
                              )}
                            </>
                          );
                        })()}
                      </div>

                      <div className="mt-auto pt-2 flex flex-col gap-2 border-t border-line">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isVisible}
                          aria-label={`Toggle visibility for ${row.name}`}
                          onClick={() => void handleToggleVisibility(row)}
                          className="sv-ios-switch-btn justify-between w-full"
                        >
                          <span
                            className={`sv-micro font-medium ${
                              isVisible ? 'text-success' : 'text-ink-secondary'
                            }`}
                          >
                            {isVisible ? 'Visible' : 'Hidden'}
                          </span>
                          <span
                            className={`sv-ios-switch-track ${
                              isVisible ? 'sv-ios-switch-track--on' : ''
                            }`.trim()}
                            aria-hidden="true"
                          >
                            <span className="sv-ios-switch-thumb" />
                          </span>
                        </button>

                        <div className="grid grid-cols-2 gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Copy link for ${row.name}`}
                            leftIcon={<Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                            onClick={() => void handleCopyProductLink(row)}
                            className="px-2"
                          >
                            Link
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            aria-label={`Edit ${row.name}`}
                            leftIcon={<Edit3 className="w-3.5 h-3.5" aria-hidden="true" />}
                            onClick={() => navigate(`/admin/products/${row.id}/edit`)}
                            className="px-2"
                          >
                            Edit
                          </Button>
                        </div>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>

            <InfiniteScrollSentinel
              hasMore={Boolean(hasMore)}
              isFetchingNextPage={isFetchingNextPage}
              onLoadMore={() => void fetchNextPage()}
              itemCount={products.length}
              variant={viewMode === 'table' ? 'list' : 'grid'}
            />
          </>
        )}
      </div>

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AppShell>
  );
}