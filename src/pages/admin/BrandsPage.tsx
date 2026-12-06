import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Tag } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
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
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchBrands().catch(() => []),
      fetchProducts().catch(() => []),
      fetchAllOrders().catch(() => []),
    ]).then(([b, p, o]) => {
      if (!active) return;
      setBrands(b);
      setProducts(p);
      setOrders(o);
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
        (o) => productById.get(o.productId)?.brandId === brand.id,
      );
      const revenue = brandOrders.reduce((s, o) => s + o.orderAmount, 0);
      return {
        brand,
        productCount: brandProducts.length,
        orderCount: brandOrders.length,
        revenue,
      };
    });
  }, [brands, products, orders]);

  const handleAddBrand = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (trimmed.length < 2) {
      setError('Brand name must be at least 2 characters.');
      return;
    }
    if (brands.some((b) => b.name.toLowerCase() === trimmed.toLowerCase())) {
      setError('This brand already exists.');
      return;
    }
    setError(undefined);
    try {
      const created = await createBrand(trimmed);
      setBrands((prev) => [created, ...prev]);
      setNewName('');
      setToast(`Brand "${trimmed}" added.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add brand.');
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
      key: 'id',
      header: 'Brand ID',
      align: 'left',
      render: (r) => (
        <span className="sv-micro text-ink-secondary">{r.brand.id}</span>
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
  ];

  return (
    <AppShell variant="admin" title="Brands">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="sv-h1 text-ink">Brands</h1>
          <p className="sv-body text-ink-secondary m-0">
            Internal brand directory for reporting and exports. Brand names remain hidden on customer product cards.
          </p>
        </header>

        <Card className="flex flex-col gap-4">
          <h2 className="sv-h2 text-ink">Add Brand</h2>
          <form
            onSubmit={handleAddBrand}
            noValidate
            className="flex flex-col sm:flex-row sm:items-start gap-3"
          >
            <div className="flex-1 min-w-0">
              <Input
                label="Brand name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Bose"
                error={error}
                required
              />
            </div>
            <div className="sm:pt-6 shrink-0">
              <Button
                type="submit"
                variant="primary"
                leftIcon={<Plus className="w-4 h-4" />}
              >
                Add Brand
              </Button>
            </div>
          </form>
        </Card>

        {rows.length === 0 ? (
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
            />

            <div className="sv-mobile-cards">
              {rows.map((r) => (
                <Card key={r.brand.id} className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="sv-h2 text-ink">{r.brand.name}</span>
                    <Chip tone="neutral">{r.productCount} products</Chip>
                  </div>
                  <div className="flex items-center justify-between gap-2 sv-label text-ink-secondary pt-2 border-t border-line">
                    <span>{r.orderCount} orders</span>
                    <span className="font-semibold text-ink">
                      {formatINR(r.revenue)}
                    </span>
                  </div>
                </Card>
              ))}
            </div>
          </>
        )}
      </div>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
