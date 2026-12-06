import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Table,
  Toast,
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
  fetchProducts,
  fetchUserOrders,
  formatINR,
} from '../../lib/api';

const BuyNowSheet = lazy(() =>
  import('../../components/shop/BuyNowSheet').then((m) => ({
    default: m.BuyNowSheet,
  })),
);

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

function verificationText(status: VerificationStatus, mediator: string): string {
  switch (status) {
    case 'verified':
      return `Verified by ${mediator}`;
    case 'rejected':
      return 'Rejected';
    case 'pending':
      return 'Pending Verification';
  }
}

function formatTickingCountdown(deadlineIso: string, nowMs: number): string {
  const diff = new Date(deadlineIso).getTime() - nowMs;
  if (diff <= 0) return 'Deadline passed';
  const totalSeconds = Math.floor(diff / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s left`;
}

export function OrdersPage() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [reopenTarget, setReopenTarget] = useState<{
    orderId: string;
    product: Product;
  } | null>(null);
  const [previewOrder, setPreviewOrder] = useState<OrderSubmission | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchUserOrders().catch(() => []),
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

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const productById = useMemo(() => {
    return products.reduce<Record<string, Product>>((acc, p) => {
      acc[p.id] = p;
      return acc;
    }, {});
  }, [products]);

  const columns: TableColumn<OrderSubmission>[] = [
    {
      key: 'product',
      header: 'ORDER & PRODUCT',
      align: 'left',
      render: (order) => {
        const product = productById[order.productId];
        return (
          <div className="flex items-center gap-3 min-w-0">
            <div className="sv-table-thumb">
              <img
                src={product?.imageUrl ?? DEFAULT_PRODUCT_IMAGE}
                alt={product?.name ?? 'Ordered product'}
              />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="sv-label font-medium text-ink truncate max-w-44">
                {product?.name ?? 'Shop Product'}
              </span>
              <span className="sv-micro text-ink-secondary">
                #{order.orderId} · {order.orderDate}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: 'mediator',
      header: 'MEDIATOR',
      align: 'left',
      render: (order) => (
        <div className="flex flex-col gap-1">
          <span className="sv-label text-ink whitespace-nowrap">
            {order.mediatorName}
          </span>
          <div>
            <Chip tone="neutral">
              {order.dealType === 'rating' ? 'Rating' : 'Review'}
            </Chip>
          </div>
        </div>
      ),
    },
    {
      key: 'screenshot',
      header: 'PROOF',
      align: 'left',
      render: (order) => (
        <button
          type="button"
          onClick={() => setPreviewOrder(order)}
          aria-label={`Inspect screenshot for order ${order.orderId}`}
          className="sv-table-thumb p-0 border-0 cursor-pointer"
        >
          <img
            src={order.screenshotUrl}
            alt={`Order ${order.orderId} screenshot`}
          />
        </button>
      ),
    },
    {
      key: 'countdown',
      header: 'WINDOW',
      align: 'left',
      render: (order) => {
        const isPast = new Date(order.deadline).getTime() <= nowMs;
        const isDeadlineMissed =
          order.mediatorVerification.status === 'pending' && isPast;

        if (isDeadlineMissed) {
          return <Chip tone="danger">Deadline Passed</Chip>;
        }
        if (order.mediatorVerification.status !== 'pending') {
          return (
            <span className="sv-label text-ink-secondary">
              Submitted{' '}
              {new Date(order.submittedAt).toLocaleDateString('en-GB', {
                day: '2-digit',
                month: 'short',
              })}
            </span>
          );
        }
        return (
          <span className="sv-label text-warning inline-flex items-center gap-2 tabular-nums">
            <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{formatTickingCountdown(order.deadline, nowMs)}</span>
          </span>
        );
      },
    },
    {
      key: 'verification',
      header: 'VERIFICATION',
      align: 'left',
      render: (order) => (
        <Chip tone={verificationTone(order.mediatorVerification.status)}>
          {verificationText(
            order.mediatorVerification.status,
            order.mediatorName,
          )}
        </Chip>
      ),
    },
    {
      key: 'amount',
      header: 'AMOUNT',
      align: 'right',
      render: (order) => (
        <span className="sv-body font-semibold text-ink tabular-nums whitespace-nowrap">
          {formatINR(order.orderAmount)}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'ACTION',
      align: 'right',
      render: (order) => {
        const product = productById[order.productId];
        const isPast = new Date(order.deadline).getTime() <= nowMs;
        const isDeadlineMissed =
          order.mediatorVerification.status === 'pending' && isPast;

        return isDeadlineMissed && product ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setReopenTarget({ orderId: order.id, product })}
          >
            Reopen
          </Button>
        ) : (
          <span className="sv-micro text-ink-tertiary">—</span>
        );
      },
    },
  ];

  return (
    <AppShell variant="user" title="Order History">
      <div className="sv-shop-container mx-auto flex flex-col gap-8">
        <header className="flex flex-col gap-1">
          <h1 className="sv-h1 text-ink">Order History</h1>
          <p className="sv-body text-ink-secondary m-0">
            Track submitted order amounts, mediator verification status, screenshots, and 20-hour windows.
          </p>
        </header>

        {orders.length === 0 ? (
          <EmptyState
            title="No orders submitted yet"
            description="Orders you submit through Buy Now within the 20-hour window will appear here."
            action={{
              label: 'Browse deals',
              onClick: () => navigate('/user/discover'),
            }}
          />
        ) : (
          <>
            <Table
              ariaLabel="Order submissions"
              columns={columns}
              rows={orders}
              keyExtractor={(order) => order.id}
            />

            <div className="sv-mobile-cards">
              {orders.map((order) => {
                const product = productById[order.productId];
                const isPast = new Date(order.deadline).getTime() <= nowMs;
                const isDeadlineMissed =
                  order.mediatorVerification.status === 'pending' && isPast;
                const verStatus = order.mediatorVerification.status;

                return (
                  <Card key={order.id} className="flex flex-col gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => setPreviewOrder(order)}
                        aria-label={`Inspect screenshot for order ${order.orderId}`}
                        className="sv-order-thumb p-0 border-0 cursor-pointer"
                      >
                        <img
                          src={order.screenshotUrl}
                          alt={`Order ${order.orderId} screenshot`}
                        />
                      </button>

                      <div className="flex flex-col gap-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Chip tone={verificationTone(verStatus)}>
                            {verificationText(verStatus, order.mediatorName)}
                          </Chip>
                          <Chip tone="neutral">
                            {order.dealType === 'rating' ? 'Rating' : 'Review'}
                          </Chip>
                          {isDeadlineMissed && (
                            <Chip tone="danger">Deadline Passed</Chip>
                          )}
                        </div>
                        <h2 className="sv-h2 text-ink">
                          {product?.name ?? 'Shop Product'}
                        </h2>
                        <span className="sv-label text-ink-secondary">
                          Order #{order.orderId} · Mediator: {order.mediatorName}
                        </span>
                        {order.userReviewText && (
                          <span className="sv-label text-ink truncate">
                            “{order.userReviewText}”
                          </span>
                        )}
                        {verStatus === 'pending' && !isDeadlineMissed && (
                          <span className="sv-label text-warning inline-flex items-center gap-1 pt-1 tabular-nums">
                            <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>
                              {formatTickingCountdown(order.deadline, nowMs)}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-3 border-t border-line">
                      <div className="flex flex-col">
                        <span className="sv-micro text-ink-tertiary">
                          ORDER AMOUNT
                        </span>
                        <span className="sv-h2 font-semibold text-ink tabular-nums">
                          {formatINR(order.orderAmount)}
                        </span>
                      </div>
                      {isDeadlineMissed && product && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setReopenTarget({ orderId: order.id, product })
                          }
                        >
                          Reopen
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          </>
        )}
      </div>

      {reopenTarget && (
        <Suspense fallback={null}>
          <BuyNowSheet
            product={reopenTarget.product}
            replacingOrderId={reopenTarget.orderId}
            onClose={() => setReopenTarget(null)}
            onSubmitted={(ord, msg) => {
              setOrders((prev) => {
                const exists = prev.some((o) => o.id === ord.id);
                return exists
                  ? prev.map((o) => (o.id === ord.id ? ord : o))
                  : [ord, ...prev];
              });
              fetchUserOrders()
                .then(setOrders)
                .catch(() => {});
              setToast(msg);
            }}
          />
        </Suspense>
      )}

      <BottomSheet
        open={Boolean(previewOrder)}
        onClose={() => setPreviewOrder(null)}
        title={previewOrder ? `Order #${previewOrder.orderId} Screenshot` : 'Order Screenshot'}
      >
        {previewOrder && (
          <div className="flex flex-col gap-4">
            <img
              src={previewOrder.screenshotUrl}
              alt={`Submitted screenshot for order ${previewOrder.orderId}`}
              className="sv-sample-img"
            />
            <div className="flex flex-col gap-1">
              <span className="sv-label text-ink">
                Mediator: {previewOrder.mediatorName} · Amount:{' '}
                {formatINR(previewOrder.orderAmount)}
              </span>
              <span className="sv-micro text-ink-secondary">
                {previewOrder.reviewerProfileName} · {previewOrder.userEmail}
              </span>
              {previewOrder.userReviewText && (
                <p className="sv-label text-ink m-0 pt-2">
                  Review: “{previewOrder.userReviewText}”
                </p>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
