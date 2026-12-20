import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Share2, Tag } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Table,
  Toast,
  type TableColumn,
} from '../../components/ui';
import type { Brand, OrderSubmission, Product } from '../../data/products';
import {
  fetchBrands,
  fetchProducts,
  fetchUserOrders,
  formatINR,
} from '../../lib/api';
import { resolveOrderDisplayProduct } from '../../lib/utils';

interface SellerOrderRow {
  id: string;
  brandName: string;
  productName: string;
  orderDate: string;
  reviewDate: string;
  amount: number;
}

interface BrandGroup {
  brandId: string;
  brandName: string;
  rows: SellerOrderRow[];
  totalAmount: number;
}

export function SellersPage() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchUserOrders({ take: 100 }).catch(() => []),
      fetchProducts({ take: 100 }).catch(() => []),
      fetchBrands().catch(() => []),
    ]).then(([ords, prods, brandList]) => {
      if (!active) return;
      setOrders(ords);
      setProducts(prods);
      setBrands(brandList);
    });
    return () => {
      active = false;
    };
  }, []);

  const brandGroups: BrandGroup[] = useMemo(() => {
    const prodById = new Map(products.map((p) => [p.id, p]));
    const brandById = new Map(brands.map((b) => [b.id, b.name]));

    const completed = orders.filter(
      (o) =>
        Boolean(o.finalReviewScreenshotUrl) ||
        o.reviewApprovalStatus === 'APPROVED' ||
        o.status === 'approved',
    );

    const groups = new Map<string, BrandGroup>();
    for (const order of completed) {
      const prod = prodById.get(order.productId);
      const brandId =
        prod?.brandId ?? order.product?.brand?.id ?? 'unassigned';
      const { productName, brandName: resolvedBrand } =
        resolveOrderDisplayProduct(
          order,
          prod,
          brandId !== 'unassigned' ? { name: brandById.get(brandId) } : undefined,
        );
      const brandName = resolvedBrand || '—';
      const reviewDate = order.reviewSubmittedAt
        ? order.reviewSubmittedAt.slice(0, 10)
        : order.mediatorVerification.verifiedAt
          ? order.mediatorVerification.verifiedAt.slice(0, 10)
          : order.orderDate;

      const row: SellerOrderRow = {
        id: order.id,
        brandName,
        productName,
        orderDate: order.orderDate,
        reviewDate,
        amount: order.orderAmount,
      };

      const existing = groups.get(brandId);
      if (existing) {
        existing.rows.push(row);
        existing.totalAmount += order.orderAmount;
      } else {
        groups.set(brandId, {
          brandId,
          brandName,
          rows: [row],
          totalAmount: order.orderAmount,
        });
      }
    }

    return Array.from(groups.values());
  }, [orders, products, brands]);

  const handleShareBrand = async (group: BrandGroup) => {
    const lines = [
      `ShopVault Seller Report — ${group.brandName}`,
      ...group.rows.map(
        (r, i) =>
          `${i + 1}. ${r.productName} | Ordered: ${r.orderDate} | Reviewed: ${r.reviewDate} | Amount: ${formatINR(r.amount)}`,
      ),
      `Total (${group.rows.length} orders): ${formatINR(group.totalAmount)}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setToast(`Copied ${group.brandName} seller summary to clipboard.`);
    } catch {
      setToast('Unable to access clipboard. Please copy manually.');
    }
  };

  const columns: TableColumn<SellerOrderRow>[] = [
    {
      key: 'brandName',
      header: 'Brand Name',
      align: 'left',
      render: (r) => (
        <span className="sv-body font-semibold text-ink">{r.brandName}</span>
      ),
    },
    {
      key: 'productName',
      header: 'Product',
      align: 'left',
      render: (r) => (
        <span className="sv-label text-ink truncate max-w-xs block">
          {r.productName}
        </span>
      ),
    },
    {
      key: 'orderDate',
      header: 'Order Date',
      align: 'left',
      render: (r) => (
        <span className="sv-label text-ink-secondary tabular-nums">
          {r.orderDate}
        </span>
      ),
    },
    {
      key: 'reviewDate',
      header: 'Review Date',
      align: 'left',
      render: (r) => (
        <span className="sv-label text-ink-secondary tabular-nums">
          {r.reviewDate}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (r) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(r.amount)}
        </span>
      ),
    },
  ];

  return (
    <AppShell variant="user" title="Seller Reports">
      <div className="sv-shop-container mx-auto flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="sv-h1 text-ink">Seller Reports</h1>
          <p className="sv-body text-ink-secondary m-0">
            Completed and reviewed orders grouped by brand, ready to share with sellers.
          </p>
        </header>

        {brandGroups.length === 0 ? (
          <EmptyState
            title="No completed seller reports yet"
            description="Once your orders are verified and reviewed, grouped brand summaries will appear here."
            action={{
              label: 'View Order History',
              onClick: () => navigate('/user/orders'),
            }}
          />
        ) : (
          <div className="flex flex-col gap-8">
            {brandGroups.map((group) => (
              <section
                key={group.brandId}
                aria-label={`${group.brandName} seller report`}
                className="flex flex-col gap-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Tag className="w-4 h-4 text-accent" aria-hidden="true" />
                    <h2 className="sv-h2 text-ink">{group.brandName}</h2>
                    <Chip tone="success">
                      {group.rows.length} orders · {formatINR(group.totalAmount)}
                    </Chip>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Share2 className="w-4 h-4" />}
                    onClick={() => handleShareBrand(group)}
                  >
                    Share with Seller
                  </Button>
                </div>

                <Table
                  ariaLabel={`${group.brandName} completed orders`}
                  columns={columns}
                  rows={group.rows}
                  keyExtractor={(r) => r.id}
                />

                <div className="sv-mobile-cards">
                  {group.rows.map((r) => (
                    <Card key={r.id} className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="sv-label font-semibold text-ink">
                          {r.brandName}
                        </span>
                        <span className="sv-body font-semibold text-ink tabular-nums">
                          {formatINR(r.amount)}
                        </span>
                      </div>
                      <span className="sv-body text-ink">{r.productName}</span>
                      <div className="flex items-center justify-between gap-2 sv-micro text-ink-secondary pt-2 border-t border-line">
                        <span>Ordered: {r.orderDate}</span>
                        <span>Reviewed: {r.reviewDate}</span>
                      </div>
                    </Card>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
