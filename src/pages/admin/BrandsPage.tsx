import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronRight, Pencil, Phone, Plus, Tag } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { BrandDetailModal } from '../../components/admin/BrandDetailModal';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
  Skeleton,
  Table,
  Toast,
  type TableColumn,
} from '../../components/ui';
import type { Brand, OrderSubmission, Product } from '../../data/products';
import {
  createBrand,
  fetchAllOrders,
  fetchBrands,
  fetchProducts,
  formatINR,
  updateBrand,
} from '../../lib/api';

interface BrandRow {
  brand: Brand;
  productCount: number;
  orderCount: number;
  revenue: number;
}

export function BrandsPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newWhatsapp, setNewWhatsapp] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [editTarget, setEditTarget] = useState<Brand | null>(null);
  const [editName, setEditName] = useState('');
  const [editWhatsapp, setEditWhatsapp] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [selectedBrand, setSelectedBrand] = useState<Brand | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchBrands().catch(() => []),
      fetchProducts({ take: 100 }).catch(() => []),
      fetchAllOrders({ take: 100 }).catch(() => []),
    ]).then(([b, p, o]) => {
      if (!active) return;
      setBrands(b);
      setProducts(p);
      setOrders(o);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const rows: BrandRow[] = useMemo(() => {
    const productById = new Map(products.map((p) => [p.id, p]));
    return brands.map((brand) => {
      const brandProducts = products.filter((p) => p.brandId === brand.id);
      const brandOrders = orders.filter(
        (o) =>
          (productById.get(o.productId)?.brandId ??
            o.product?.brandId ??
            o.product?.brand?.id) === brand.id,
      );
      const revenue = brandOrders.reduce((s, o) => s + o.orderAmount, 0);
      return {
        brand,
        productCount: Math.max(brandProducts.length, brand.productCount ?? 0),
        orderCount: brandOrders.length,
        revenue,
      };
    });
  }, [brands, products, orders]);

  const handleAddBrand = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    const cleanPhone = newWhatsapp.replace(/\D/g, '');
    if (trimmed.length < 2) {
      setError('Brand name must be at least 2 characters.');
      return;
    }
    if (cleanPhone && cleanPhone.length < 10) {
      setError('Seller WhatsApp number must have at least 10 digits.');
      return;
    }
    if (brands.some((b) => b.name.toLowerCase() === trimmed.toLowerCase())) {
      setError('This brand already exists.');
      return;
    }
    setError(undefined);
    setAdding(true);
    try {
      const created = await createBrand(trimmed, cleanPhone || undefined);
      setBrands((prev) => [created, ...prev]);
      setNewName('');
      setNewWhatsapp('');
      setToastTone('success');
      setToast(`Brand "${trimmed}" added.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to add brand.';
      setError(msg);
      setToastTone('danger');
      setToast(msg);
    } finally {
      setAdding(false);
    }
  };

  const openEditModal = (brand: Brand) => {
    setEditTarget(brand);
    setEditName(brand.name);
    setEditWhatsapp(brand.sellerWhatsappNumber ?? '');
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    const trimmed = editName.trim();
    const cleanPhone = editWhatsapp.replace(/\D/g, '');
    if (trimmed.length < 2) {
      setToast('Brand name must be at least 2 characters.');
      return;
    }
    if (cleanPhone && cleanPhone.length < 10) {
      setToast('Seller WhatsApp number must have at least 10 digits.');
      return;
    }
    setEditSaving(true);
    try {
      const updated = await updateBrand(editTarget.id, {
        name: trimmed,
        sellerWhatsappNumber: cleanPhone,
      });
      setBrands((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      setToast(`Updated "${updated.name}".`);
      setEditTarget(null);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to update brand.');
    } finally {
      setEditSaving(false);
    }
  };

  const columns: TableColumn<BrandRow>[] = [
    {
      key: 'brand',
      header: 'Brand Name',
      align: 'left',
      render: (r) => (
        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />
          <span className="sv-body font-semibold text-ink">{r.brand.name}</span>
        </div>
      ),
    },
    {
      key: 'whatsapp',
      header: 'Seller WhatsApp',
      align: 'left',
      render: (r) => (
        <span className="sv-label text-ink-secondary tabular-nums">
          {r.brand.sellerWhatsappNumber || 'Not set'}
        </span>
      ),
    },
    {
      key: 'products',
      header: 'Products',
      align: 'right',
      render: (r) => <span className="sv-body text-ink">{r.productCount}</span>,
    },
    {
      key: 'orders',
      header: 'Orders',
      align: 'right',
      render: (r) => <span className="sv-body text-ink">{r.orderCount}</span>,
    },
    {
      key: 'revenue',
      header: 'Order Volume',
      align: 'right',
      render: (r) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(r.revenue)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Pencil className="w-4 h-4" aria-hidden="true" />}
            onClick={(e) => {
              e.stopPropagation();
              openEditModal(r.brand);
            }}
          >
            Edit
          </Button>
          <ChevronRight
            className="w-4 h-4 text-ink-tertiary shrink-0"
            aria-hidden="true"
          />
        </div>
      ),
    },
  ];

  return (
    <AppShell variant="admin" title="Brands">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="sv-h1 text-ink">Brands</h1>
          <p className="sv-body text-ink-secondary m-0">
            Internal brand directory and seller WhatsApp contacts for dispatch and settlement.
          </p>
        </header>

        <Card className="flex flex-col gap-4">
          <h2 className="sv-h2 text-ink">Add Brand</h2>
          <form
            onSubmit={handleAddBrand}
            noValidate
            className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start"
          >
            <div className="md:col-span-5">
              <Input
                label="Brand name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Bose"
                error={error}
                required
              />
            </div>
            <div className="md:col-span-5">
              <Input
                type="tel"
                label="Seller WhatsApp Number"
                leftIcon={<Phone className="w-4 h-4 text-ink-secondary" aria-hidden="true" />}
                value={newWhatsapp}
                onChange={(e) =>
                  setNewWhatsapp(e.target.value.replace(/\D/g, '').slice(0, 15))
                }
                placeholder="e.g. 9876543210"
              />
            </div>
            <div className="md:col-span-2 md:pt-6">
              <Button
                type="submit"
                variant="primary"
                fullWidth
                loading={adding}
                disabled={adding}
                leftIcon={<Plus className="w-4 h-4" />}
              >
                {adding ? 'Adding...' : 'Add Brand'}
              </Button>
            </div>
          </form>
        </Card>

        {loading ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            {[0, 1, 2].map((idx) => (
              <Card key={idx} className="p-4 flex flex-col gap-2">
                <Skeleton variant="heading" />
                <Skeleton variant="text" />
              </Card>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No brands configured"
            description="Create your first internal brand above to categorize shop products."
          />
        ) : (
          <>
            <Table
              ariaLabel="Internal brand directory"
              columns={columns}
              rows={rows}
              keyExtractor={(r) => r.brand.id}
              onRowClick={(r) => setSelectedBrand(r.brand)}
            />

            <div className="sv-mobile-cards">
              {rows.map((r) => (
                <Card
                  key={r.brand.id}
                  className="flex flex-col gap-3 sv-card-clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedBrand(r.brand)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedBrand(r.brand);
                    }
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="sv-h2 text-ink">{r.brand.name}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <Chip tone="neutral">{r.productCount} products</Chip>
                      <ChevronRight
                        className="w-4 h-4 text-ink-tertiary"
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 sv-label text-ink-secondary">
                    <span>WhatsApp: {r.brand.sellerWhatsappNumber || 'Not set'}</span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditModal(r.brand);
                      }}
                    >
                      Edit
                    </Button>
                  </div>
                  <div className="flex items-center justify-between gap-2 sv-label text-ink-secondary pt-2 border-t border-line">
                    <span>{r.orderCount} orders</span>
                    <span className="font-semibold text-ink tabular-nums">
                      {formatINR(r.revenue)}
                    </span>
                  </div>
                </Card>
              ))}
            </div>
          </>
        )}
      </div>

      <BottomSheet
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={editTarget ? `Edit ${editTarget.name}` : 'Edit Brand'}
      >
        {editTarget && (
          <form onSubmit={handleSaveEdit} className="flex flex-col gap-4">
            <Input
              label="Brand Name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
            <Input
              type="tel"
              label="Seller WhatsApp Number"
              value={editWhatsapp}
              onChange={(e) =>
                setEditWhatsapp(e.target.value.replace(/\D/g, '').slice(0, 15))
              }
              placeholder="e.g. 9876543210"
            />
            <div className="flex gap-2 pt-2">
              <Button type="submit" variant="primary" loading={editSaving}>
                {editSaving ? 'Saving...' : 'Save Changes'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setEditTarget(null)}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}
      </BottomSheet>

      <BrandDetailModal
        open={Boolean(selectedBrand)}
        brand={selectedBrand}
        onClose={() => setSelectedBrand(null)}
        onBrandUpdated={(updated) => {
          setBrands((prev) =>
            prev.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)),
          );
          setSelectedBrand((prev) =>
            prev && prev.id === updated.id ? { ...prev, ...updated } : prev,
          );
        }}
      />

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AppShell>
  );
}
