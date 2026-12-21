import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Edit3,
  ExternalLink,
  FileText,
  Layers,
  Plus,
  Share2,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { MorphingCTA } from '../../components/motion';
import {
  Button,
  Card,
  Chip,
  EmptyState,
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
  formatINR,
  toggleProductVisibility,
  type AdminFixedCatalogProduct,
} from '../../lib/api';
import { useCategories } from '../../hooks/useCategories';
import { queryKeys } from '../../lib/queryClient';

export function FixedCatalogPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [limit, setLimit] = useState(24);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [sharing, setSharing] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [lastShareUrl, setLastShareUrl] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const {
    data,
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: queryKeys.adminFixedCatalog(limit, 0),
    queryFn: () => fetchAdminFixedCatalog({ take: limit, skip: 0 }),
    staleTime: 10 * 60 * 1000,
    placeholderData: (prev) => prev,
  });

  const { categoryPills } = useCategories();
  const products = data?.products ?? [];
  const visibleProducts = useMemo(() => {
    if (selectedCategory === 'All') return products;
    return products.filter(
      (p) =>
        (p.category ?? '').trim().toLowerCase() ===
        selectedCategory.trim().toLowerCase(),
    );
  }, [products, selectedCategory]);
  const totalCount = data?.totalCount ?? products.length;
  const hasMore = Boolean(data?.hasMore);

  const prefetchFormDependencies = () => {
    void queryClient.prefetchQuery({
      queryKey: queryKeys.brands,
      queryFn: fetchBrands,
      staleTime: 10 * 60 * 1000,
    });
  };

  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const created = await createSharedFixedCatalog({
        title: 'ShopVault Fixed Catalog',
      });
      const isLocal =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' ||
          window.location.hostname === '127.0.0.1');
      const origin = isLocal
        ? window.location.origin
        : 'https://shopvault-two.vercel.app';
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
      const filename = await downloadFixedCatalogPdf({
        title: pdfData.title,
        generatedAt: pdfData.generatedAt,
        products: pdfData.products,
      });
      setToastTone('success');
      setToast(`Downloaded ${filename} (${pdfData.products.length} items).`);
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
      render: () => <Chip tone="purple">Direct Store</Chip>,
    },
    {
      key: 'pricing',
      header: 'Selling Price',
      align: 'left',
      render: (row) =>
        row.pricingMode === 'REQUEST' ? (
          <Chip tone="info">Price on Request</Chip>
        ) : (
          <div className="flex items-baseline gap-2">
            <span className="sv-body font-semibold text-accent tabular-nums">
              {formatINR(row.offerPrice)}
            </span>
            {row.actualPrice > row.offerPrice && (
              <span className="sv-micro text-ink-tertiary line-through tabular-nums">
                {formatINR(row.actualPrice)}
              </span>
            )}
          </div>
        ),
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
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-accent" aria-hidden="true" />
              <h1 className="sv-h1 text-ink m-0">Fixed Catalog</h1>
              <Chip tone="purple">{totalCount} items</Chip>
            </div>
            <p className="sv-body text-ink-secondary m-0">
              Curated fixed-catalog products with immutable public link sharing and read-only PDF export.
            </p>
          </div>

          <div className="flex flex-wrap md:flex-nowrap items-center gap-2 w-full md:w-auto shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="md"
              loading={sharing}
              leftIcon={<Share2 className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleShare()}
              className="flex-1 md:flex-none"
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
              className="flex-1 md:flex-none"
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
              className="w-full md:w-auto"
            />
          </div>
        </header>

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

        <div
          role="group"
          aria-label="Filter fixed catalog by category"
          className="sv-filter-strip"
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

        {isLoading && products.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-busy="true">
            {[0, 1, 2, 3].map((idx) => (
              <Card key={idx} className="p-4 flex flex-col gap-3">
                <Skeleton variant="heading" />
                <Skeleton variant="text" />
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
            <Table
              ariaLabel="Admin Fixed Catalog products"
              columns={columns}
              rows={visibleProducts}
              keyExtractor={(row) => row.id}
            />

            <div className="sv-mobile-cards">
              {visibleProducts.map((row) => (
                <Card key={row.id} className="flex flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <div className="sv-admin-thumb sv-admin-thumb--lg shrink-0">
                      <img
                        src={row.imageUrl}
                        alt={row.name}
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <Chip tone="purple">Direct Store</Chip>
                        <Chip tone="neutral">{row.category || 'Electronics'}</Chip>
                      </div>
                      <h2 className="sv-body font-semibold text-ink m-0">
                        {row.name}
                      </h2>
                      {row.description && (
                        <span className="sv-micro text-ink-secondary line-clamp-2">
                          {row.description}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {row.pricingMode === 'REQUEST' ? (
                      <Chip tone="info">Price on Request</Chip>
                    ) : (
                      <div className="flex items-baseline gap-2">
                        <span className="sv-h2 font-semibold text-accent tabular-nums m-0">
                          {formatINR(row.offerPrice)}
                        </span>
                        {row.actualPrice > row.offerPrice && (
                          <span className="sv-label text-ink-tertiary line-through tabular-nums">
                            {formatINR(row.actualPrice)}
                          </span>
                        )}
                      </div>
                    )}
                    <span className="sv-label text-ink-secondary tabular-nums">
                      {row.available} units
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={row.isVisible !== false}
                      aria-label={`Toggle visibility for ${row.name}`}
                      onClick={() => void handleToggleVisibility(row)}
                      className="sv-ios-switch-btn"
                    >
                      <span
                        className={`sv-ios-switch-track ${
                          row.isVisible !== false ? 'sv-ios-switch-track--on' : ''
                        }`.trim()}
                        aria-hidden="true"
                      >
                        <span className="sv-ios-switch-thumb" />
                      </span>
                      <span className="sv-label text-ink-secondary">
                        {row.isVisible !== false ? 'Visible' : 'Hidden'}
                      </span>
                    </button>
                    <div className="sv-mobile-action-row pt-2 border-t border-line w-full">
                      <Button
                        type="button"
                        variant="ghost"
                        leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                        onClick={() => void handleCopyProductLink(row)}
                      >
                        Copy Link
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        leftIcon={<Edit3 className="w-4 h-4" aria-hidden="true" />}
                        onClick={() => navigate(`/admin/products/${row.id}/edit`)}
                      >
                        Edit
                      </Button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>

            {hasMore && (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setLimit((prev) => Math.min(prev + 24, 200))}
                >
                  Load More Fixed Products
                </Button>
              </div>
            )}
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
