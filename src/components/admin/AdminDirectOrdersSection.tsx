import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Eye,
  Layers,
  MapPin,
  Phone,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
  Skeleton,
  Table,
  type TableColumn,
} from '../ui';
import {
  DEFAULT_PRODUCT_IMAGE,
  type DirectOrder,
  type DirectOrderStatus,
} from '../../data/products';
import { fetchAdminDirectOrders, updateDirectOrderStatus } from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useDebounce } from '../../lib/useDebounce';
import { formatINR, formatSubmittedAt } from '../../lib/utils';

const STATUS_FILTERS: Array<{ id: 'ALL' | DirectOrderStatus; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'PLACED', label: 'Placed' },
  { id: 'CONFIRMED', label: 'Confirmed' },
  { id: 'DELIVERED', label: 'Delivered' },
  { id: 'CANCELLED', label: 'Cancelled' },
];

const DIRECT_STATUS_META: Record<
  DirectOrderStatus,
  { label: string; tone: 'warning' | 'info' | 'success' | 'danger' }
> = {
  PLACED: { label: 'Placed', tone: 'warning' },
  CONFIRMED: { label: 'Confirmed', tone: 'info' },
  DELIVERED: { label: 'Delivered', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
};

export interface AdminDirectOrdersSectionProps {
  onNotify: (message: string, tone?: 'success' | 'danger') => void;
}

export function AdminDirectOrdersSection({
  onNotify,
}: AdminDirectOrdersSectionProps) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<'ALL' | DirectOrderStatus>(
    'ALL',
  );
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const debouncedSearch = useDebounce(search, 250);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [detailOrder, setDetailOrder] = useState<DirectOrder | null>(null);

  const queryParams = useMemo(
    () => ({
      status: statusFilter,
      search: debouncedSearch.trim() || undefined,
      submittedStartDate: startDate || undefined,
      submittedEndDate: endDate || undefined,
      take: 200,
      skip: 0,
    }),
    [statusFilter, debouncedSearch, startDate, endDate],
  );

  const {
    data: orders = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: [
      ...queryKeys.adminDirectOrders(statusFilter, 200),
      debouncedSearch.trim(),
      startDate,
      endDate,
    ],
    queryFn: () => fetchAdminDirectOrders(queryParams),
    placeholderData: (prev) => prev,
  });

  const stats = useMemo(() => {
    let placed = 0;
    let activeVolume = 0;
    let delivered = 0;
    for (const o of orders) {
      if (o.status === 'PLACED') placed += 1;
      if (o.status === 'DELIVERED') delivered += 1;
      if (o.status !== 'CANCELLED') activeVolume += o.totalAmount;
    }
    return {
      total: orders.length,
      placed,
      delivered,
      activeVolume,
    };
  }, [orders]);

  const handleStatusChange = async (
    order: DirectOrder,
    nextStatus: DirectOrderStatus,
  ) => {
    if (order.status === nextStatus || updatingId) return;
    setUpdatingId(order.id);
    try {
      const updated = await updateDirectOrderStatus(order.id, nextStatus);
      onNotify(
        `Order #${updated.orderNumber} updated to ${DIRECT_STATUS_META[updated.status]?.label ?? updated.status}.`,
        'success',
      );
      if (detailOrder?.id === updated.id) {
        setDetailOrder(updated);
      }
      void queryClient.invalidateQueries({
        queryKey: ['direct-orders', 'admin'],
      });
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Failed to update direct order status.',
        'danger',
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const columns: TableColumn<DirectOrder>[] = [
    {
      key: 'submitted',
      header: 'Order Date / Time',
      align: 'left',
      render: (row) => (
        <span className="sv-label text-ink-secondary whitespace-nowrap">
          {formatSubmittedAt(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'orderNumber',
      header: 'Order ID',
      align: 'left',
      render: (row) => (
        <div className="flex flex-col gap-0.5 whitespace-nowrap">
          <span className="sv-label font-semibold text-ink tabular-nums">
            #{row.orderNumber}
          </span>
          <Chip tone="purple">{row.orderedByRole}</Chip>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      align: 'left',
      render: (row) => (
        <div className="flex flex-col gap-0.5 min-w-0 max-w-xs">
          <span className="sv-body font-medium text-ink truncate">
            {row.customerName}
          </span>
          {row.user?.email && (
            <span className="sv-micro text-ink-secondary truncate">
              {row.user.email}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Phone & Address',
      align: 'left',
      render: (row) => (
        <div className="flex flex-col gap-0.5 max-w-xs">
          <span className="sv-label font-medium text-ink tabular-nums whitespace-nowrap">
            {row.phone}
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
      key: 'product',
      header: 'Product',
      align: 'left',
      render: (row) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="sv-table-thumb shrink-0">
            <img
              src={row.productImage || DEFAULT_PRODUCT_IMAGE}
              alt={row.productName}
              loading="lazy"
              decoding="async"
            />
          </div>
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {row.productName}
            </span>
            <span className="sv-micro text-ink-secondary truncate">
              {row.category || 'Fixed Catalog'}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'qtyPrice',
      header: 'Qty × Price',
      align: 'right',
      render: (row) => (
        <span className="sv-label text-ink-secondary tabular-nums whitespace-nowrap">
          {row.quantity} × {formatINR(row.unitPrice)}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-semibold text-accent tabular-nums whitespace-nowrap">
          {formatINR(row.totalAmount)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'left',
      render: (row) => (
        <select
          aria-label={`Status for order ${row.orderNumber}`}
          value={row.status}
          disabled={updatingId === row.id}
          onChange={(e) =>
            void handleStatusChange(row, e.target.value as DirectOrderStatus)
          }
          onClick={(e) => e.stopPropagation()}
          className="sv-select py-1.5 text-sm min-w-28"
        >
          <option value="PLACED">Placed</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="DELIVERED">Delivered</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (row) => (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          leftIcon={<Eye className="w-3.5 h-3.5" aria-hidden="true" />}
          onClick={(e) => {
            e.stopPropagation();
            setDetailOrder(row);
          }}
        >
          Details
        </Button>
      ),
    },
  ];

  return (
    <section
      aria-label="Direct Store Orders"
      className="flex flex-col gap-5"
    >
      <div className="sv-kpi-grid">
        <Card className="p-4 flex flex-col gap-1">
          <span className="sv-micro text-ink-secondary">Direct Orders</span>
          <span className="sv-h1 text-ink tabular-nums">{stats.total}</span>
        </Card>
        <Card className="p-4 flex flex-col gap-1">
          <span className="sv-micro text-ink-secondary">Awaiting Action (Placed)</span>
          <span className="sv-h1 text-warning tabular-nums">{stats.placed}</span>
        </Card>
        <Card className="p-4 flex flex-col gap-1">
          <span className="sv-micro text-ink-secondary">Delivered</span>
          <span className="sv-h1 text-success tabular-nums">{stats.delivered}</span>
        </Card>
        <Card className="p-4 flex flex-col gap-1">
          <span className="sv-micro text-ink-secondary">Active Order Volume</span>
          <span className="sv-h1 text-accent tabular-nums">
            {formatINR(stats.activeVolume)}
          </span>
        </Card>
      </div>

      <Card className="p-4 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="sv-filter-strip" role="group" aria-label="Filter direct orders by status">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={statusFilter === f.id}
                onClick={() => setStatusFilter(f.id)}
                className={`sv-category-pill ${
                  statusFilter === f.id ? 'sv-category-pill--active' : ''
                }`.trim()}
              >
                <span>{f.label}</span>
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={() => void refetch()}
          >
            Refresh
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-6">
            <Input
              label="Search direct orders"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Order #, customer name, phone, address, product..."
              leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
            />
          </div>
          <div className="md:col-span-3 flex flex-col gap-1">
            <label htmlFor="sv-do-start" className="sv-micro text-ink-secondary">
              Submitted From
            </label>
            <input
              id="sv-do-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="sv-select"
            />
          </div>
          <div className="md:col-span-3 flex flex-col gap-1">
            <label htmlFor="sv-do-end" className="sv-micro text-ink-secondary">
              Submitted To
            </label>
            <input
              id="sv-do-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="sv-select"
            />
          </div>
        </div>
      </Card>

      {isLoading ? (
        <div className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="p-4 flex flex-col gap-2">
              <Skeleton variant="heading" />
              <Skeleton variant="text" />
            </Card>
          ))}
        </div>
      ) : isError ? (
        <EmptyState
          title="Unable to load direct orders"
          description={
            error instanceof Error
              ? error.message
              : 'Could not reach the server for Direct Store orders.'
          }
          action={{ label: 'Retry', onClick: () => void refetch() }}
        />
      ) : orders.length === 0 ? (
        <EmptyState
          title="No direct catalog orders yet"
          description="Direct website orders placed on Fixed Catalog products will appear here immediately."
          action={
            statusFilter !== 'ALL' || search || startDate || endDate
              ? {
                  label: 'Reset Filters',
                  onClick: () => {
                    setStatusFilter('ALL');
                    setSearch('');
                    setStartDate('');
                    setEndDate('');
                  },
                }
              : undefined
          }
        />
      ) : (
        <>
          <Table
            ariaLabel="Direct catalog orders table"
            columns={columns}
            rows={orders}
            keyExtractor={(r) => r.id}
            onRowClick={(r) => setDetailOrder(r)}
          />

          <div className="sv-mobile-cards">
            {orders.map((row) => {
              const meta =
                DIRECT_STATUS_META[row.status] ?? DIRECT_STATUS_META.PLACED;
              return (
                <Card key={row.id} className="flex flex-col gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="sv-admin-thumb shrink-0">
                      <img
                        src={row.productImage || DEFAULT_PRODUCT_IMAGE}
                        alt={row.productName}
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="sv-label font-semibold text-ink tabular-nums">
                          #{row.orderNumber}
                        </span>
                        <Chip tone={meta.tone}>{meta.label}</Chip>
                        <Chip tone="purple">{row.orderedByRole}</Chip>
                      </div>
                      <h3 className="sv-body font-semibold text-ink m-0">
                        {row.productName}
                      </h3>
                      <span className="sv-micro text-ink-secondary">
                        {formatSubmittedAt(row.createdAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <span className="sv-h2 font-bold text-accent tabular-nums">
                      {formatINR(row.totalAmount)}
                    </span>
                    <span className="sv-label text-ink-secondary tabular-nums">
                      {row.quantity} × {formatINR(row.unitPrice)}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1 pt-2 border-t border-line">
                    <span className="sv-label font-medium text-ink">
                      {row.customerName} · {row.phone}
                    </span>
                    <span className="sv-micro text-ink-secondary">
                      {row.deliveryAddress}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                    <select
                      aria-label={`Update status for ${row.orderNumber}`}
                      value={row.status}
                      disabled={updatingId === row.id}
                      onChange={(e) =>
                        void handleStatusChange(
                          row,
                          e.target.value as DirectOrderStatus,
                        )
                      }
                      className="sv-select flex-1"
                    >
                      <option value="PLACED">Placed</option>
                      <option value="CONFIRMED">Confirmed</option>
                      <option value="DELIVERED">Delivered</option>
                      <option value="CANCELLED">Cancelled</option>
                    </select>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      leftIcon={<Eye className="w-3.5 h-3.5" aria-hidden="true" />}
                      onClick={() => setDetailOrder(row)}
                    >
                      Details
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}

      <BottomSheet
        open={Boolean(detailOrder)}
        onClose={() => setDetailOrder(null)}
        title={detailOrder ? `Direct Order #${detailOrder.orderNumber}` : 'Order Details'}
      >
        {detailOrder && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3 p-3 rounded-md bg-canvas border border-line">
              <div className="sv-admin-thumb shrink-0">
                <img
                  src={detailOrder.productImage || DEFAULT_PRODUCT_IMAGE}
                  alt={detailOrder.productName}
                />
              </div>
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="sv-body font-semibold text-ink">
                  {detailOrder.productName}
                </span>
                <span className="sv-micro text-ink-secondary">
                  <Layers className="w-3 h-3 inline mr-1" aria-hidden="true" />
                  Direct Catalog · {detailOrder.quantity} ×{' '}
                  {formatINR(detailOrder.unitPrice)} ={' '}
                  <strong className="text-accent">
                    {formatINR(detailOrder.totalAmount)}
                  </strong>
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="sv-label text-ink-secondary">Customer</span>
                <span className="sv-body font-medium text-ink">
                  {detailOrder.customerName} ({detailOrder.orderedByRole})
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="sv-label text-ink-secondary flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                  Phone
                </span>
                <span className="sv-body font-medium text-ink tabular-nums">
                  {detailOrder.phone}
                </span>
              </div>
              {detailOrder.user?.email && (
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-label text-ink-secondary">Account</span>
                  <span className="sv-label text-ink">
                    {detailOrder.user.email}
                  </span>
                </div>
              )}
              <div className="flex flex-col gap-1 pt-1">
                <span className="sv-label text-ink-secondary flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  Delivery Address
                </span>
                <p className="sv-body text-ink m-0 p-3 rounded-md bg-canvas border border-line">
                  {detailOrder.deliveryAddress}
                </p>
              </div>
              {detailOrder.note && (
                <div className="flex flex-col gap-1">
                  <span className="sv-label text-ink-secondary">Customer Note</span>
                  <p className="sv-body text-ink m-0 p-3 rounded-md bg-canvas border border-line">
                    {detailOrder.note}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1.5 pt-2 border-t border-line">
              <label
                htmlFor="sv-detail-direct-status"
                className="sv-label text-ink"
              >
                Order Status
              </label>
              <select
                id="sv-detail-direct-status"
                value={detailOrder.status}
                disabled={updatingId === detailOrder.id}
                onChange={(e) =>
                  void handleStatusChange(
                    detailOrder,
                    e.target.value as DirectOrderStatus,
                  )
                }
                className="sv-select"
              >
                <option value="PLACED">Placed</option>
                <option value="CONFIRMED">Confirmed</option>
                <option value="DELIVERED">Delivered</option>
                <option value="CANCELLED">Cancelled (Restores Stock)</option>
              </select>
            </div>
          </div>
        )}
      </BottomSheet>
    </section>
  );
}
