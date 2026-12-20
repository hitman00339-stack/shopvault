import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Download,
  Edit3,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Share2,
  Tag,
  Trash2,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { SourceBadge } from '../../components/shop/SourceBadge';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  ConfirmSheet,
  EmptyState,
  Input,
  Table,
  Toast,
  type ChipTone,
  type TableColumn,
} from '../../components/ui';
import type { Product, ProductStatus } from '../../data/products';
import {
  createSharedSpecialCatalog,
  deleteProduct,
  fetchProducts,
  formatINR,
  toggleProductVisibility,
  updateProduct,
} from '../../lib/api';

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
  const [products, setProducts] = useState<Product[]>([]);
  const [limit, setLimit] = useState(24);
  const [sharingSpecial, setSharingSpecial] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ProductFilter>('All');
  const [mobileMenuProduct, setMobileMenuProduct] = useState<Product | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(
    (location.state as { toast?: string } | null)?.toast ?? null,
  );

  useEffect(() => {
    let active = true;
    fetchProducts({ take: limit })
      .then((list) => {
        if (active) setProducts(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [limit]);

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

  const handleToggleVisibility = async (product: Product) => {
    const currentlyVisible = product.isVisible !== false;
    const nextVisible = !currentlyVisible;
    try {
      const updated = await toggleProductVisibility(product.id, nextVisible);
      setProducts((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p)),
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
      setProducts((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p)),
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
      setProducts((prev) => prev.filter((p) => p.id !== id));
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
            <img src={row.imageUrl} alt={row.name} />
          </div>
          <span className="sv-body font-medium text-ink truncate max-w-xs">
            {row.name}
          </span>
        </div>
      ),
    },
    {
      key: 'source',
      header: 'Source',
      align: 'left',
      render: (row) => <SourceBadge platform={row.sourcePlatform} />,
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
          <Chip tone="info">Private Quote</Chip>
        ) : (
          <span className="sv-label text-ink-tertiary line-through">
            {formatINR(row.actualPrice)}
          </span>
        ),
    },
    {
      key: 'offer',
      header: 'Offer / Deal Fee',
      align: 'right',
      render: (row) =>
        row.pricingMode === 'REQUEST' ? (
          <Chip tone="neutral">Price on Request</Chip>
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
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h1 className="sv-h1 text-ink">Shop Products</h1>
            <p className="sv-body text-ink-secondary m-0">
              Manage Amazon and Flipkart sourced listings, inventory counts, and offer pricing.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              loading={sharingSpecial}
              leftIcon={<Share2 className="w-4 h-4" />}
              onClick={() => void handleShareSpecialCatalog()}
            >
              Share Special Catalog
            </Button>
            <Button
              variant="secondary"
              leftIcon={<Tag className="w-4 h-4" />}
              onClick={() => navigate('/admin/brands')}
            >
              Brands
            </Button>
            <Button
              variant="secondary"
              leftIcon={<Download className="w-4 h-4" />}
              onClick={() => setExportOpen(true)}
            >
              Export
            </Button>
            <div className="hidden md:inline-flex">
              <Button
                variant="primary"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={() => navigate('/admin/products/new')}
              >
                Add product
              </Button>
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

          <div
            role="group"
            aria-label="Filter products"
            className="flex flex-wrap items-center gap-2"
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

        {filtered.length === 0 ? (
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
                      <img src={row.imageUrl} alt={row.name} />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <SourceBadge platform={row.sourcePlatform} />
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
                </Card>
              ))}
            </div>
            {products.length >= limit && limit < 100 && (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setLimit((prev) => Math.min(prev + 24, 100))}
                >
                  Load More Products
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Mobile FAB */}
      <Button
        variant="primary"
        className="sv-fab-mobile rounded-full"
        leftIcon={<Plus className="w-4 h-4" />}
        onClick={() => navigate('/admin/products/new')}
      >
        Add product
      </Button>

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
