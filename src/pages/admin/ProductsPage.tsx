import { lazy, Suspense, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import {
  Download,
  Edit3,
  FileText,
  Layers,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Share2,
  Tag,
  Trash2,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { MorphingCTA } from '../../components/motion';
import { SourceBadge } from '../../components/shop/SourceBadge';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  ConfirmSheet,
  EmptyState,
  InfiniteScrollSentinel,
  Input,
  Skeleton,
  Table,
  Toast,
  type ChipTone,
  type TableColumn,
} from '../../components/ui';
import type { Product, ProductStatus } from '../../data/products';
import {
  createSharedFixedCatalog,
  createSharedSpecialCatalog,
  deleteProduct,
  fetchAdminFixedCatalogPdfData,
  fetchBrands,
  fetchProductsPaginated,
  formatINR,
  toggleProductVisibility,
  updateProduct,
} from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { dedupeById } from '../../hooks/useInfiniteScroll';

const ExportSheet = lazy(() =>
  import('../../components/admin/ExportSheet').then((m) => ({
    default: m.ExportSheet,
  })),
);

type ProductFilter =
  | 'All'
  | 'Active'
  | 'Paused'
  | 'Sold out'
  | 'Amazon'
  | 'Flipkart';

type CatalogFilter = 'All' | 'Normal' | 'Fixed';

const CATALOG_FILTERS: CatalogFilter[] = ['All', 'Normal', 'Fixed'];

const FILTERS: ProductFilter[] = [
  'All',
  'Active',
  'Paused',
  'Sold out',
  'Amazon',
  'Flipkart',
];

function statusTone(status: ProductStatus): ChipTone {
  switch (status) {
    case 'active':
      return 'success';
    case 'paused':
      return 'warning';
    case 'sold_out':
      return 'danger';
  }
}

function statusLabel(status: ProductStatus): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'paused':
      return 'Paused';
    case 'sold_out':
      return 'Sold out';
  }
}

export function ProductsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const PAGE_SIZE = 24;
  const [catalogFilter, setCatalogFilter] = useState<CatalogFilter>('All');
  const [sharingSpecial, setSharingSpecial] = useState(false);
  const [sharingFixed, setSharingFixed] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ProductFilter>('All');
  const [mobileMenuProduct, setMobileMenuProduct] = useState<Product | null>(
    null,
  );
  const [mobileAddSheetOpen, setMobileAddSheetOpen] = useState(false);
  const [mobileHeaderMenuOpen, setMobileHeaderMenuOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(
    (location.state as { toast?: string } | null)?.toast ?? null,
  );

  const apiCatalogParam =
    catalogFilter === 'Normal'
      ? 'NORMAL'
      : catalogFilter === 'Fixed'
        ? 'FIXED'
        : undefined;

  const adminProductsInfiniteKey = [
    ...queryKeys.adminProducts(catalogFilter, PAGE_SIZE),
    'infinite',
  ] as const;

  const {
    data: productsData,
    isLoading: productsLoading,
    hasNextPage: hasMoreProducts,
    isFetchingNextPage: isFetchingNextProducts,
    fetchNextPage: fetchNextProducts,
  } = useInfiniteQuery({
    queryKey: adminProductsInfiniteKey,
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      fetchProductsPaginated({
        page: pageParam,
        limit: PAGE_SIZE,
        ...(apiCatalogParam ? { catalogType: apiCatalogParam } : {}),
      }),
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? lastPage.page + 1 : undefined,
    staleTime: 10 * 60 * 1000,
  });

  const products = useMemo(
    () => dedupeById(productsData?.pages.flatMap((page) => page.items) ?? []),
    [productsData],
  );

  const prefetchFormDependencies = () => {
    void queryClient.prefetchQuery({
      queryKey: queryKeys.brands,
      queryFn: fetchBrands,
      staleTime: 10 * 60 * 1000,
    });
  };

  const handleShareFixedCatalog = async () => {
    if (sharingFixed) return;
    setSharingFixed(true);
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
      const url = `${origin}/shared/fixed-catalog/${created.shareId}`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setToast(`Fixed Catalog link (${created.count} items) copied!`);
      } else {
        setToast(`Fixed Catalog link: ${url}`);
      }
    } catch (err) {
      setToast(
        err instanceof Error
          ? err.message
          : 'Failed to create fixed catalog share link.',
      );
    } finally {
      setSharingFixed(false);
    }
  };

  const handleDownloadFixedPdf = async () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const payload = await fetchAdminFixedCatalogPdfData();
      if (payload.products.length === 0) {
        setToast('No visible Fixed Products available to export.');
        return;
      }
      const { downloadFixedCatalogPdf } = await import(
        '../../lib/fixedCatalogPdf'
      );
      const filename = await downloadFixedCatalogPdf({
        title: payload.title,
        generatedAt: payload.generatedAt,
        products: payload.products,
      });
      setToast(`Downloaded ${filename} (${payload.products.length} items).`);
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to generate Fixed PDF.',
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleShareSpecialCatalog = async () => {
    if (sharingSpecial) return;
    setSharingSpecial(true);
    try {
      const created = await createSharedSpecialCatalog();
      const isLocal =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' ||
          window.location.hostname === '127.0.0.1');
      const origin = isLocal
        ? window.location.origin
        : 'https://shopvault-two.vercel.app';
      const url = `${origin}/shared/special/${created.shareId}`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setToast(`Special catalog link (${created.count} items) copied!`);
      } else {
        setToast(`Special catalog link: ${url}`);
      }
    } catch (err) {
      setToast(
        err instanceof Error
          ? err.message
          : 'Failed to create special catalog link.',
      );
    } finally {
      setSharingSpecial(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (filter === 'Active' && p.status !== 'active') return false;
      if (filter === 'Paused' && p.status !== 'paused') return false;
      if (filter === 'Sold out' && p.status !== 'sold_out' && p.available > 0)
        return false;
      if (filter === 'Amazon' && p.sourcePlatform !== 'amazon') return false;
      if (filter === 'Flipkart' && p.sourcePlatform !== 'flipkart') return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q);
    });
  }, [products, filter, query]);

  const updateInfiniteProductCache = (updater: (items: Product[]) => Product[]) => {
    queryClient.setQueryData<
      InfiniteData<{ items: Product[]; total: number; page: number; hasMore: boolean }>
    >(adminProductsInfiniteKey, (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        pages: prev.pages.map((page) => ({
          ...page,
          items: updater(page.items),
        })),
      };
    });
  };

  const handleToggleVisibility = async (product: Product) => {
    const currentlyVisible = product.isVisible !== false;
    const nextVisible = !currentlyVisible;
    try {
      const updated = await toggleProductVisibility(product.id, nextVisible);
      updateInfiniteProductCache((items) =>
        items.map((p) => (p.id === updated.id ? updated : p)),
      );
      setToast(
        nextVisible
          ? `"${product.name}" is now visible to Users & Mediators.`
          : `"${product.name}" hidden from catalog.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to toggle visibility.',
      );
    }
  };

  const handleTogglePause = async (product: Product) => {
    const nextStatus: ProductStatus =
      product.status === 'paused'
        ? product.available <= 0
          ? 'sold_out'
          : 'active'
        : 'paused';
    try {
      const updated = await updateProduct(product.id, {
        ...product,
        status: nextStatus,
      });
      updateInfiniteProductCache((items) =>
        items.map((p) => (p.id === updated.id ? updated : p)),
      );
      setToast(
        nextStatus === 'paused'
          ? `"${product.name}" paused.`
          : `"${product.name}" resumed.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update product status.',
      );
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteProduct(id);
      updateInfiniteProductCache((items) => items.filter((p) => p.id !== id));
      setToast('Product removed from catalog.');
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to delete product.',
      );
    }
  };

  const columns: TableColumn<Product>[] = [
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
          <div className="flex items-center gap-2 min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {row.name}
            </span>
            {row.catalogType === 'FIXED' && (
              <Chip tone="purple" className="shrink-0">
                Fixed
              </Chip>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'source',
      header: 'Source',
      align: 'left',
      render: (row) =>
        row.catalogType === 'FIXED' ||
        (row.sourcePlatform !== 'amazon' && row.sourcePlatform !== 'flipkart') ? (
          <Chip tone="purple">Direct Store</Chip>
        ) : (
          <SourceBadge platform={row.sourcePlatform} />
        ),
    },
    {
      key: 'available',
      header: 'Available',
      align: 'right',
      render: (row) => (
        <span className="sv-body text-ink">{row.available}</span>
      ),
    },
    {
      key: 'mrp',
      header: 'MRP',
      align: 'right',
      render: (row) =>
        row.pricingMode === 'REQUEST' ? (
          <Chip tone="info">Price on Request</Chip>
        ) : row.catalogType === 'FIXED' && row.actualPrice <= 0 ? (
          <span className="sv-label text-ink-secondary">—</span>
        ) : (
          <span className="sv-label text-ink-tertiary line-through">
            {formatINR(row.actualPrice)}
          </span>
        ),
    },
    {
      key: 'offer',
      header: 'Selling / Offer',
      align: 'right',
      render: (row) =>
        row.pricingMode === 'REQUEST' ? (
          <Chip tone="neutral">Quote Per Request</Chip>
        ) : row.catalogType === 'FIXED' ? (
          <span className="sv-body font-semibold text-accent tabular-nums">
            {formatINR(row.offerPrice)}
          </span>
        ) : (
          <span className="sv-body font-semibold text-accent tabular-nums">
            {(row.dealModel ?? row.adminEarningType) === 'COMMISSION'
              ? formatINR(Math.max(0, row.dealFee || 0))
              : formatINR(Math.max(0, row.actualPrice - row.offerPrice))}
          </span>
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
            onClick={() => handleToggleVisibility(row)}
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
      key: 'status',
      header: 'Status',
      align: 'left',
      render: (row) => (
        <Chip tone={statusTone(row.status)}>{statusLabel(row.status)}</Chip>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="sv-row-actions sv-glass inline-flex items-center gap-1 rounded-md px-2 py-1 border border-line">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(`/admin/products/${row.id}/edit`)}
          >
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => handleTogglePause(row)}
          >
            {row.status === 'paused' ? 'Resume' : 'Pause'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-danger"
            onClick={() => setDeleteTarget(row)}
          >
            Delete
          </Button>
        </div>
      ),
    },
  ];

  return (
    <AppShell variant="admin" title="Products">
      <div className="flex flex-col gap-6 pb-20 md:pb-0">
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-3 md:gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <h1 className="sv-h1 text-ink">Shop Products</h1>
              <p className="sv-body text-ink-secondary m-0">
                Manage Amazon and Flipkart sourced listings, inventory counts, and offer pricing.
              </p>
            </div>
            <button
              type="button"
              className="sv-icon-btn md:hidden shrink-0"
              aria-label="More catalog actions"
              onClick={() => setMobileHeaderMenuOpen(true)}
            >
              <MoreVertical className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div className="sv-mobile-action-row md:hidden">
            <Button
              variant="secondary"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => navigate('/admin/products/new?type=NORMAL')}
            >
              Add Normal
            </Button>
            <Button
              variant="primary"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => navigate('/admin/products/new?type=FIXED')}
            >
              Add Fixed
            </Button>
          </div>

          <div className="hidden md:flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Layers className="w-4 h-4" />}
              onClick={() => navigate('/admin/fixed-catalog')}
            >
              Fixed Catalog
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={sharingFixed}
              leftIcon={<Share2 className="w-4 h-4" />}
              onClick={() => void handleShareFixedCatalog()}
            >
              Share Fixed Catalog
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={downloadingPdf}
              leftIcon={<FileText className="w-4 h-4" />}
              onClick={() => void handleDownloadFixedPdf()}
            >
              Download PDF
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={sharingSpecial}
              leftIcon={<Share2 className="w-4 h-4" />}
              onClick={() => void handleShareSpecialCatalog()}
            >
              Share Special
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Tag className="w-4 h-4" />}
              onClick={() => navigate('/admin/brands')}
            >
              Brands
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="w-4 h-4" />}
              onClick={() => setExportOpen(true)}
            >
              Export
            </Button>
            <div className="inline-flex items-center gap-2">
              <MorphingCTA
                stateKey="add-normal-product"
                label="Add Normal Product"
                icon={<Plus className="w-4 h-4" aria-hidden="true" />}
                variant="secondary"
                size="md"
                fullWidth={false}
                onMouseEnter={prefetchFormDependencies}
                onClick={() => navigate('/admin/products/new?type=NORMAL')}
              />
              <MorphingCTA
                stateKey="add-fixed-product"
                label="Add Fixed Product"
                icon={<Plus className="w-4 h-4" aria-hidden="true" />}
                variant="primary"
                size="md"
                fullWidth={false}
                onMouseEnter={prefetchFormDependencies}
                onClick={() => navigate('/admin/products/new?type=FIXED')}
              />
            </div>
          </div>
        </header>

        {/* Search + Filter Chips */}
        <div className="flex flex-col gap-3">
          <div className="max-w-md">
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery('')}
              placeholder="Search products by name"
              aria-label="Search catalog products"
            />
          </div>

          <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-2 md:gap-3">
            <div
              role="group"
              aria-label="Filter by catalog type"
              className="sv-filter-strip"
            >
              {CATALOG_FILTERS.map((cf) => (
                <Chip
                  key={cf}
                  interactive
                  active={catalogFilter === cf}
                  onClick={() => setCatalogFilter(cf)}
                >
                  {cf}
                </Chip>
              ))}
            </div>

            <span className="h-4 w-px bg-line hidden md:inline-block" aria-hidden="true" />

            <div
              role="group"
              aria-label="Filter products"
              className="sv-filter-strip"
            >
              {FILTERS.map((f) => (
                <Chip
                  key={f}
                  interactive
                  active={filter === f}
                  onClick={() => setFilter(f)}
                >
                  {f}
                </Chip>
              ))}
            </div>
          </div>
        </div>

        {productsLoading && products.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-busy="true">
            {[0, 1, 2, 3].map((idx) => (
              <Card key={idx} className="p-4 flex flex-col gap-3">
                <Skeleton variant="heading" />
                <Skeleton variant="text" />
                <Skeleton variant="pill" />
              </Card>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No matching products"
            description="No products match the selected filter or search query."
            action={{
              label: 'Reset filters',
              onClick: () => {
                setFilter('All');
                setQuery('');
              },
            }}
          />
        ) : (
          <>
            <Table
              ariaLabel="Shop products catalog"
              columns={columns}
              rows={filtered}
              keyExtractor={(row) => row.id}
            />

            <div className="sv-mobile-cards">
              {filtered.map((row) => (
                <Card key={row.id} className="flex flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <div className="sv-admin-thumb sv-admin-thumb--lg">
                      <img
                        src={row.imageUrl}
                        alt={row.name}
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {row.catalogType === 'FIXED' ||
                          (row.sourcePlatform !== 'amazon' &&
                            row.sourcePlatform !== 'flipkart') ? (
                            <Chip tone="purple">Direct Store</Chip>
                          ) : (
                            <SourceBadge platform={row.sourcePlatform} />
                          )}
                        </div>
                        <button
                          type="button"
                          className="sv-icon-btn shrink-0"
                          aria-label={`Actions for ${row.name}`}
                          onClick={() => setMobileMenuProduct(row)}
                        >
                          <MoreVertical className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </div>
                      <h2 className="sv-body font-semibold text-ink m-0">
                        {row.name}
                      </h2>
                    </div>
                  </div>

                  <div className="flex items-baseline gap-2">
                    {row.pricingMode === 'REQUEST' ? (
                      <Chip tone="info">Price on Request</Chip>
                    ) : row.catalogType === 'FIXED' ? (
                      <>
                        <span className="sv-h2 text-accent font-semibold tabular-nums">
                          {formatINR(row.offerPrice)}
                        </span>
                        {row.actualPrice > row.offerPrice && (
                          <span className="sv-label text-ink-tertiary line-through tabular-nums">
                            {formatINR(row.actualPrice)}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="sv-h2 text-accent font-semibold tabular-nums">
                          {(row.dealModel ?? row.adminEarningType) === 'COMMISSION'
                            ? formatINR(Math.max(0, row.dealFee || 0))
                            : formatINR(Math.max(0, row.actualPrice - row.offerPrice))}
                        </span>
                        <span className="sv-label text-ink-tertiary line-through tabular-nums">
                          {formatINR(row.actualPrice)}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={row.isVisible !== false}
                      aria-label={`Toggle visibility for ${row.name}`}
                      onClick={() => handleToggleVisibility(row)}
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
                      <span
                        className={`sv-label font-medium ${
                          row.isVisible !== false ? 'text-success' : 'text-ink-secondary'
                        }`}
                      >
                        {row.isVisible !== false ? 'Visible' : 'Hidden'}
                      </span>
                    </button>
                    <div className="flex items-center gap-2">
                      <span className="sv-label text-ink-secondary">
                        {row.available} units
                      </span>
                      <Chip tone={statusTone(row.status)}>
                        {statusLabel(row.status)}
                      </Chip>
                    </div>
                  </div>

                  <div className="sv-mobile-action-row pt-2 border-t border-line">
                    <Button
                      variant="secondary"
                      leftIcon={<Edit3 className="w-4 h-4" />}
                      onClick={() => navigate(`/admin/products/${row.id}/edit`)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      leftIcon={
                        row.status === 'paused' ? (
                          <Play className="w-4 h-4" />
                        ) : (
                          <Pause className="w-4 h-4" />
                        )
                      }
                      onClick={() => handleTogglePause(row)}
                    >
                      {row.status === 'paused' ? 'Resume' : 'Pause'}
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
            <InfiniteScrollSentinel
              hasMore={Boolean(hasMoreProducts)}
              isFetchingNextPage={isFetchingNextProducts}
              onLoadMore={() => void fetchNextProducts()}
              itemCount={products.length}
              variant="list"
            />
          </>
        )}
      </div>

      {/* Mobile FAB */}
      <Button
        variant="primary"
        className="sv-fab-mobile rounded-full"
        leftIcon={<Plus className="w-4 h-4" />}
        onClick={() => setMobileAddSheetOpen(true)}
      >
        Add product
      </Button>

      <BottomSheet
        open={mobileHeaderMenuOpen}
        onClose={() => setMobileHeaderMenuOpen(false)}
        title="Catalog Actions"
      >
        <div className="flex flex-col gap-2">
          <Button
            variant="secondary"
            fullWidth
            leftIcon={<Layers className="w-4 h-4" />}
            onClick={() => {
              setMobileHeaderMenuOpen(false);
              navigate('/admin/fixed-catalog');
            }}
          >
            Open Fixed Catalog
          </Button>
          <Button
            variant="secondary"
            fullWidth
            loading={sharingFixed}
            leftIcon={<Share2 className="w-4 h-4" />}
            onClick={() => {
              setMobileHeaderMenuOpen(false);
              void handleShareFixedCatalog();
            }}
          >
            Share Fixed Catalog
          </Button>
          <Button
            variant="secondary"
            fullWidth
            loading={downloadingPdf}
            leftIcon={<FileText className="w-4 h-4" />}
            onClick={() => {
              setMobileHeaderMenuOpen(false);
              void handleDownloadFixedPdf();
            }}
          >
            Download Fixed PDF
          </Button>
          <Button
            variant="secondary"
            fullWidth
            loading={sharingSpecial}
            leftIcon={<Share2 className="w-4 h-4" />}
            onClick={() => {
              setMobileHeaderMenuOpen(false);
              void handleShareSpecialCatalog();
            }}
          >
            Share Special Catalog
          </Button>
          <Button
            variant="secondary"
            fullWidth
            leftIcon={<Tag className="w-4 h-4" />}
            onClick={() => {
              setMobileHeaderMenuOpen(false);
              navigate('/admin/brands');
            }}
          >
            Manage Brands
          </Button>
          <Button
            variant="secondary"
            fullWidth
            leftIcon={<Download className="w-4 h-4" />}
            onClick={() => {
              setMobileHeaderMenuOpen(false);
              setExportOpen(true);
            }}
          >
            Export Data
          </Button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={mobileAddSheetOpen}
        onClose={() => setMobileAddSheetOpen(false)}
        title="Add Product"
      >
        <div className="flex flex-col gap-3">
          <Button
            variant="secondary"
            fullWidth
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => {
              setMobileAddSheetOpen(false);
              navigate('/admin/products/new?type=NORMAL');
            }}
          >
            Add Normal Product
          </Button>
          <Button
            variant="primary"
            fullWidth
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => {
              setMobileAddSheetOpen(false);
              navigate('/admin/products/new?type=FIXED');
            }}
          >
            Add Fixed Product
          </Button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={Boolean(mobileMenuProduct)}
        onClose={() => setMobileMenuProduct(null)}
        title={mobileMenuProduct ? mobileMenuProduct.name : 'Product actions'}
      >
        {mobileMenuProduct && (
          <div className="flex flex-col gap-2">
            <Button
              variant="secondary"
              fullWidth
              leftIcon={<Edit3 className="w-4 h-4" />}
              onClick={() => {
                const pid = mobileMenuProduct.id;
                setMobileMenuProduct(null);
                navigate(`/admin/products/${pid}/edit`);
              }}
            >
              Edit product
            </Button>
            <Button
              variant="secondary"
              fullWidth
              leftIcon={
                mobileMenuProduct.status === 'paused' ? (
                  <Play className="w-4 h-4" />
                ) : (
                  <Pause className="w-4 h-4" />
                )
              }
              onClick={() => {
                const target = mobileMenuProduct;
                setMobileMenuProduct(null);
                handleTogglePause(target);
              }}
            >
              {mobileMenuProduct.status === 'paused'
                ? 'Resume product'
                : 'Pause product'}
            </Button>
            <Button
              variant="danger"
              fullWidth
              leftIcon={<Trash2 className="w-4 h-4" />}
              onClick={() => {
                const target = mobileMenuProduct;
                setMobileMenuProduct(null);
                setDeleteTarget(target);
              }}
            >
              Delete product
            </Button>
          </div>
        )}
      </BottomSheet>

      <ConfirmSheet
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete product"
        targetLabel={deleteTarget ? deleteTarget.name : ''}
        consequence="Removing this listing permanently deletes it from the local shop catalog."
        confirmLabel="Confirm delete"
        onConfirm={() => {
          if (deleteTarget) handleDelete(deleteTarget.id);
        }}
      />

      {exportOpen && (
        <Suspense fallback={null}>
          <ExportSheet
            open={exportOpen}
            onClose={() => setExportOpen(false)}
            onExported={(msg) => setToast(msg)}
          />
        </Suspense>
      )}

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
