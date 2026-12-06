import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  MoreVertical,
  ShieldAlert,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Table,
  type ChipTone,
  type TableColumn,
} from '../../components/ui';
import {
  DEFAULT_PRODUCT_IMAGE,
  type OrderSubmission,
  type Product,
  type VerificationStatus,
} from '../../data/products';
import {
  fetchMediatorOrders,
  fetchProducts,
  formatINR,
  loadSession,
} from '../../lib/api';

function verificationTone(status: VerificationStatus): ChipTone {
  switch (status) {
    case 'pending':
      return 'warning';
    case 'verified':
      return 'success';
    case 'rejected':
      return 'danger';
  }
}

function verificationLabel(status: VerificationStatus): string {
  switch (status) {
    case 'pending':
      return 'Pending Verification';
    case 'verified':
      return 'Verified';
    case 'rejected':
      return 'Rejected';
  }
}

function buildSparklinePoints(values: number[]): string {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);
  return values
    .map((v, idx) => {
      const x = (idx / Math.max(values.length - 1, 1)) * 120;
      const y = 24 - ((v - min) / span) * 18;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export function QueuePage() {
  const navigate = useNavigate();
  const currentMediator = loadSession();
  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<OrderSubmission | null>(
    null,
  );

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchMediatorOrders().catch(() => []),
      fetchProducts().catch(() => []),
    ]).then(([ords, prods]) => {
      if (!active) return;
      setOrders(ords);
      setProducts(prods);
    });
    return () => {
      active = false;
    };
  }, []);

  const productById = useMemo(() => {
    return products.reduce<Record<string, Product>>((acc, p) => {
      acc[p.id] = p;
      return acc;
    }, {});
  }, [products]);

  const assignedOrders = useMemo(() => {
    if (!currentMediator) return [];
    return orders.filter(
      (o) =>
        o.mediatorName.trim().toLowerCase() ===
        currentMediator.name.trim().toLowerCase(),
    );
  }, [orders, currentMediator]);

  const metrics = useMemo(() => {
    const pendingCount = assignedOrders.filter(
      (o) => o.mediatorVerification.status === 'pending',
    ).length;
    const verifiedCount = assignedOrders.filter(
      (o) => o.mediatorVerification.status === 'verified',
    ).length;
    const totalValue = assignedOrders.reduce((sum, o) => sum + o.orderAmount, 0);

    return [
      {
        label: 'Pending verification',
        value: String(pendingCount),
        tone: 'warning' as const,
        stroke: 'var(--warning)',
        sparkline: [5, 4, 6, 3, 4, 3, 2, Math.max(pendingCount, 1)],
      },
      {
        label: 'Verified orders',
        value: String(verifiedCount),
        tone: 'success' as const,
        stroke: 'var(--success)',
        sparkline: [2, 3, 4, 5, 5, 6, 7, Math.max(verifiedCount, 1)],
      },
      {
        label: 'Assigned volume',
        value: formatINR(totalValue),
        tone: 'danger' as const,
        stroke: 'var(--accent)',
        sparkline: [12, 16, 15, 19, 22, 24, 27, Math.max(assignedOrders.length * 4, 4)],
      },
    ];
  }, [assignedOrders]);

  const columns: TableColumn<OrderSubmission>[] = [
    {
      key: 'order',
      header: 'Order / Product',
      align: 'left',
      render: (row) => {
        const prod = productById[row.productId];
        return (
          <div className="flex items-center gap-3 min-w-0">
            <div className="sv-table-thumb">
              <img
                src={prod?.imageUrl ?? DEFAULT_PRODUCT_IMAGE}
                alt={prod?.name ?? 'Product'}
              />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="sv-body font-medium text-ink truncate max-w-xs">
                {prod?.name ?? 'Shop Product'}
              </span>
              <span className="sv-label text-ink-secondary truncate">
                #{row.orderId} · {row.reviewerProfileName}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: 'type',
      header: 'Deal Type',
      align: 'left',
      render: (row) => (
        <Chip tone="neutral">
          {row.dealType === 'rating' ? 'Rating' : 'Review'}
        </Chip>
      ),
    },
    {
      key: 'status',
      header: 'Verification',
      align: 'left',
      render: (row) => (
        <Chip tone={verificationTone(row.mediatorVerification.status)}>
          {verificationLabel(row.mediatorVerification.status)}
        </Chip>
      ),
    },
    {
      key: 'amount',
      header: 'Order Amount',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(row.orderAmount)}
        </span>
      ),
    },
    {
      key: 'date',
      header: 'Order Date',
      align: 'right',
      render: (row) => (
        <span className="sv-label text-ink-secondary tabular-nums">
          {row.orderDate}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (row) => (
        <Button
          variant={
            row.mediatorVerification.status === 'pending' ? 'primary' : 'ghost'
          }
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/mediator/case/${row.id}`);
          }}
        >
          {row.mediatorVerification.status === 'pending'
            ? 'Verify Order'
            : 'Inspect'}
        </Button>
      ),
    },
  ];

  return (
    <AppShell variant="mediator" title="Verification Queue">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="sv-h1 text-ink">Verification Queue</h1>
          <p className="sv-body text-ink-secondary m-0">
            Active user orders assigned to{' '}
            <strong className="font-semibold text-ink">
              {currentMediator?.name ?? 'Mediator'}
            </strong>
            . Verify screenshots and review submissions promptly.
          </p>
        </header>

        {/* Three Semantic Metric Cards */}
        <section
          aria-label="Queue metrics"
          className="grid grid-cols-1 sm:grid-cols-3 gap-4"
        >
          {metrics.map((metric, idx) => (
            <Card key={metric.label} className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {idx === 0 ? (
                    <Clock className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
                  ) : idx === 1 ? (
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  )}
                  <span className="sv-label text-ink-secondary truncate">
                    {metric.label}
                  </span>
                </div>
                <Chip tone={metric.tone}>Live</Chip>
              </div>
              <span className="sv-h1 text-ink">{metric.value}</span>
              <svg
                viewBox="0 0 120 28"
                role="img"
                aria-label={`${metric.label} trend`}
                className="w-full h-7 block"
              >
                <polyline
                  fill="none"
                  stroke={metric.stroke}
                  strokeOpacity="0.6"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={buildSparklinePoints(metric.sparkline)}
                />
              </svg>
            </Card>
          ))}
        </section>

        {/* Assigned Orders Desktop Table & Mobile Stacked Cards */}
        <section aria-label="Assigned verification queue">
          {assignedOrders.length === 0 ? (
            <EmptyState
              title="No active orders assigned"
              description={`Orders assigned to ${currentMediator?.name ?? 'your account'} via user Buy Now checkout will appear here.`}
            />
          ) : (
            <>
              <Table
                ariaLabel="Mediator assigned orders queue"
                columns={columns}
                rows={assignedOrders}
                keyExtractor={(row) => row.id}
                onRowClick={(row) => navigate(`/mediator/case/${row.id}`)}
              />

              <div className="sv-mobile-cards">
                {assignedOrders.map((row) => {
                  const prod = productById[row.productId];
                  return (
                    <Card key={row.id} className="flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="sv-table-thumb">
                            <img
                              src={row.screenshotUrl}
                              alt={`Order ${row.orderId} screenshot`}
                            />
                          </div>
                          <div className="flex flex-col gap-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="sv-micro text-ink-secondary">
                                #{row.orderId}
                              </span>
                              <Chip
                                tone={verificationTone(
                                  row.mediatorVerification.status,
                                )}
                              >
                                {verificationLabel(
                                  row.mediatorVerification.status,
                                )}
                              </Chip>
                            </div>
                            <h2 className="sv-h2 text-ink">
                              {prod?.name ?? 'Shop Product'}
                            </h2>
                          </div>
                        </div>

                        <button
                          type="button"
                          className="sv-icon-btn shrink-0"
                          aria-label={`Actions for order ${row.orderId}`}
                          onClick={() => setSelectedOrder(row)}
                        >
                          <MoreVertical className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-ink-secondary sv-label">
                        <span className="truncate">
                          {row.reviewerProfileName} · {row.orderDate}
                        </span>
                        <span className="font-semibold text-ink shrink-0">
                          {formatINR(row.orderAmount)}
                        </span>
                      </div>

                      <Button
                        variant={
                          row.mediatorVerification.status === 'pending'
                            ? 'primary'
                            : 'secondary'
                        }
                        fullWidth
                        onClick={() => navigate(`/mediator/case/${row.id}`)}
                      >
                        {row.mediatorVerification.status === 'pending'
                          ? 'Verify Order'
                          : 'Inspect order'}
                      </Button>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </section>
      </div>

      <BottomSheet
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={selectedOrder ? `Order #${selectedOrder.orderId}` : 'Order actions'}
      >
        {selectedOrder && (
          <div className="flex flex-col gap-2">
            <Button
              variant="primary"
              fullWidth
              onClick={() => {
                const oid = selectedOrder.id;
                setSelectedOrder(null);
                navigate(`/mediator/case/${oid}`);
              }}
            >
              Verify &amp; inspect order
            </Button>
            <Button
              variant="secondary"
              fullWidth
              onClick={() => {
                setSelectedOrder(null);
                navigate('/mediator/log');
              }}
            >
              Open activity log
            </Button>
          </div>
        )}
      </BottomSheet>
    </AppShell>
  );
}
