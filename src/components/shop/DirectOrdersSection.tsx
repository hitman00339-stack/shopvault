import { Layers, MapPin, PackageCheck, Phone } from 'lucide-react';
import { Card, Chip, Table, type TableColumn } from '../ui';
import {
  DEFAULT_PRODUCT_IMAGE,
  type DirectOrder,
  type DirectOrderStatus,
} from '../../data/products';
import { formatINR, formatSubmittedAt } from '../../lib/utils';

const DIRECT_STATUS_META: Record<
  DirectOrderStatus,
  { label: string; tone: 'warning' | 'info' | 'success' | 'danger' }
> = {
  PLACED: { label: 'Placed', tone: 'warning' },
  CONFIRMED: { label: 'Confirmed', tone: 'info' },
  DELIVERED: { label: 'Delivered', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
};

export interface DirectOrdersSectionProps {
  orders: DirectOrder[];
}

export function DirectOrdersSection({ orders }: DirectOrdersSectionProps) {
  if (orders.length === 0) return null;

  const columns: TableColumn<DirectOrder>[] = [
    {
      key: 'product',
      header: 'Product',
      align: 'left',
      render: (row) => (
        <div className="flex items-center gap-3 min-w-0">
          <div className="sv-table-thumb shrink-0">
            <img
              src={row.productImage || DEFAULT_PRODUCT_IMAGE}
              alt={row.productName}
              loading="lazy"
              decoding="async"
            />
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {row.productName}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip tone="purple">Direct Order / Fixed Catalog</Chip>
              {row.category && <Chip tone="neutral">{row.category}</Chip>}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'orderNumber',
      header: 'Order #',
      align: 'left',
      render: (row) => (
        <div className="flex flex-col gap-0.5">
          <span className="sv-label font-semibold text-ink tabular-nums">
            #{row.orderNumber}
          </span>
          <span className="sv-micro text-ink-secondary">
            {formatSubmittedAt(row.createdAt)}
          </span>
        </div>
      ),
    },
    {
      key: 'delivery',
      header: 'Delivery Details',
      align: 'left',
      render: (row) => (
        <div className="flex flex-col gap-0.5 max-w-xs">
          <span className="sv-label font-medium text-ink truncate">
            {row.customerName} · {row.phone}
          </span>
          <span
            className="sv-micro text-ink-secondary truncate"
            title={row.deliveryAddress}
          >
            {row.deliveryAddress}
          </span>
        </div>
      ),
    },
    {
      key: 'totalAmount',
      header: 'Total',
      align: 'right',
      render: (row) => (
        <div className="flex flex-col items-end gap-0.5">
          <span className="sv-body font-semibold text-accent tabular-nums">
            {formatINR(row.totalAmount)}
          </span>
          <span className="sv-micro text-ink-secondary tabular-nums">
            {row.quantity} × {formatINR(row.unitPrice)}
          </span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'left',
      render: (row) => {
        const meta = DIRECT_STATUS_META[row.status] ?? DIRECT_STATUS_META.PLACED;
        return <Chip tone={meta.tone}>{meta.label}</Chip>;
      },
    },
  ];

  return (
    <section
      aria-label="Direct Fixed Catalog Orders"
      className="flex flex-col gap-3 pt-4 border-t border-line"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-accent" aria-hidden="true" />
          <h2 className="sv-h2 text-ink m-0">
            Direct Store Orders
          </h2>
          <Chip tone="purple">{orders.length}</Chip>
        </div>
        <span className="sv-label text-ink-secondary">
          Fixed Catalog purchases — no review or 10-day wait required.
        </span>
      </div>

      <Table
        ariaLabel="Direct Fixed Catalog orders"
        columns={columns}
        rows={orders}
        keyExtractor={(o) => o.id}
      />

      <div className="sv-mobile-cards">
        {orders.map((order) => {
          const meta =
            DIRECT_STATUS_META[order.status] ?? DIRECT_STATUS_META.PLACED;
          return (
            <Card key={order.id} className="sv-order-mobile-card flex flex-col gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="sv-order-thumb shrink-0">
                  <img
                    src={order.productImage || DEFAULT_PRODUCT_IMAGE}
                    alt={order.productName}
                    loading="lazy"
                    decoding="async"
                  />
                </div>
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Chip tone="purple">Direct Order / Fixed Catalog</Chip>
                    <Chip tone={meta.tone}>{meta.label}</Chip>
                  </div>
                  <h3 className="sv-body font-semibold text-ink m-0">
                    {order.productName}
                  </h3>
                  <span className="sv-micro text-ink-secondary tabular-nums">
                    #{order.orderNumber} · {formatSubmittedAt(order.createdAt)}
                  </span>
                </div>
              </div>

              <div className="sv-order-amounts">
                <div className="flex flex-col gap-0.5">
                  <span className="sv-micro text-ink-secondary">Total</span>
                  <span className="sv-h2 font-bold text-accent tabular-nums">
                    {formatINR(order.totalAmount)}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 text-right">
                  <span className="sv-micro text-ink-secondary">Quantity</span>
                  <span className="sv-body font-semibold text-ink tabular-nums">
                    {order.quantity} × {formatINR(order.unitPrice)}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-1 pt-2 border-t border-line">
                <div className="flex items-center gap-1.5 sv-label text-ink">
                  <PackageCheck
                    className="w-3.5 h-3.5 text-ink-secondary shrink-0"
                    aria-hidden="true"
                  />
                  <span>{order.customerName}</span>
                  <span className="text-ink-tertiary">·</span>
                  <Phone
                    className="w-3.5 h-3.5 text-ink-secondary shrink-0"
                    aria-hidden="true"
                  />
                  <span className="tabular-nums">{order.phone}</span>
                </div>
                <div className="flex items-start gap-1.5 sv-micro text-ink-secondary">
                  <MapPin
                    className="w-3.5 h-3.5 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{order.deliveryAddress}</span>
                </div>
                {order.note && (
                  <span className="sv-micro text-ink-tertiary">
                    Note: {order.note}
                  </span>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
