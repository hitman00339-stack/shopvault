import { lazy, Suspense, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Plus } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { DealDetailModal } from '../../components/admin/DealDetailModal';
import {
  Button,
  Card,
  Chip,
  ConfirmSheet,
  EmptyState,
  Skeleton,
  Table,
  Toast,
  type TableColumn,
} from '../../components/ui';
import {
  DEFAULT_PRODUCT_IMAGE,
  type OrderSubmission,
  type Product,
} from '../../data/products';
import {
  deriveEscrowOrderState,
  fetchMediatorOrders,
  fetchMediatorProducts,
  requestOrderRefund,
} from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { queryKeys } from '../../lib/queryClient';
import { formatINR } from '../../lib/utils';

const SubmitReviewSheet = lazy(() =>
  import('../../components/shop/SubmitReviewSheet').then((m) => ({
    default: m.SubmitReviewSheet,
  })),
);

function getCompactStatusChipLabel(order: OrderSubmission): {
  label: string;
  tone: ReturnType<typeof deriveEscrowOrderState>['tone'];
} {
  const escrow = deriveEscrowOrderState(order);
  const isPaid =
    order.mediatorPayoutStatus === 'PAID' ||
    order.payoutStatus === 'COMMISSION_PAID';

  if (escrow.code === 'WAIT_10_DAYS') {
    return { label: '10-Day Wait', tone: escrow.tone };
  }
  if (escrow.code === 'PENDING_REVIEW') {
    return { label: 'Pending Review', tone: escrow.tone };
  }
  if (escrow.code === 'REVIEW_APPROVED') {
    return {
      label: isPaid ? 'Payout Paid' : 'Payout Pending',
      tone: isPaid ? 'success' : 'warning',
    };
  }
  return { label: escrow.label, tone: escrow.tone };
}

export function MyOrdersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user: currentMediator } = useAuth();

  const [scope, setScope] = useState<'placed' | 'all'>('placed');
  const [trackingOrder, setTrackingOrder] = useState<OrderSubmission | null>(
    null,
  );
  const [reviewTarget, setReviewTarget] = useState<OrderSubmission | null>(
    null,
  );
  const [refundTarget, setRefundTarget] = useState<OrderSubmission | null>(
    null,
  );
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const {
    data: orders = [],
    isLoading: ordersLoading,
    isError: ordersError,
    refetch: refetchOrders,
  } = useQuery({
    queryKey: queryKeys.mediatorOrders,
    queryFn: fetchMediatorOrders,
  });

  const { data: products = [], isLoading: productsLoading } = useQuery({
    queryKey: queryKeys.mediatorProducts,
    queryFn: fetchMediatorProducts,
  });

  const loading = ordersLoading || productsLoading;

  const productById = useMemo(
    () =>
      products.reduce<Record<string, Product>>((acc, p) => {
        acc[p.id] = p;
        return acc;
      }, {}),
    [products],
  );

  const visibleOrders = useMemo(() => {
    if (!currentMediator) return [];
    const cleanName = currentMediator.name.trim().toLowerCase();
    const assigned = orders.filter(
      (o) =>
        o.userId === currentMediator.id ||
        o.mediatorName.trim().toLowerCase() === cleanName,
    );
    if (scope === 'all') return assigned;
    return assigned.filter(
      (o) =>
        o.userId === currentMediator.id ||
        (o.createdByRole ?? '').toLowerCase() === 'mediator',
    );
  }, [orders, currentMediator, scope]);

  const handleConfirmRefund = async () => {
    if (!refundTarget) return;
    try {
      const updated = await requestOrderRefund(refundTarget.id);
      queryClient.setQueryData<OrderSubmission[]>(
        queryKeys.mediatorOrders,
        (prev = []) => prev.map((o) => (o.id === updated.id ? updated : o)),
      );
      setToastTone('success');
      setToast('Refund requested. Funds will return to your saved bank account.');
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to request refund.',
      );
    }
  };

  const columns: TableColumn<OrderSubmission>[] = [
    {
      key: 'product',
      header: 'Product',
      align: 'left',
      render: (row) => {
        const prod = productById[row.productId];
        return (
          <div className="flex items-center gap-3 min-w-0 max-w-xs">
            <div className="sv-ledger-thumb">
              <img
                src={prod?.imageUrl ?? DEFAULT_PRODUCT_IMAGE}
                alt={prod?.name ?? 'Product'}
                loading="lazy"
                decoding="async"
              />
            </div>
            <span
              className="sv-body font-semibold text-ink truncate"
              title={prod?.name}
            >
              {prod?.name ?? 'Shop Product'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'orderId',
      header: 'Order ID',
      align: 'left',
      render: (row) => (
        <span className="sv-label font-semibold text-ink tabular-nums whitespace-nowrap">
          #{row.orderId || row.id.slice(-6)}
        </span>
      ),
    },
    {
      key: 'orderDate',
      header: 'Order Date',
      align: 'left',
      render: (row) => (
        <span className="sv-label text-ink-secondary tabular-nums whitespace-nowrap">
          {row.orderDate}
        </span>
      ),
    },
    {
      key: 'commission',
      header: 'Commission',
      align: 'right',
      render: (row) => {
        const commission = row.mediatorCommission ?? 0;
        const isPaid =
          row.mediatorPayoutStatus === 'PAID' ||
          row.payoutStatus === 'COMMISSION_PAID';
        return (
          <div className="inline-flex items-center justify-end gap-2 whitespace-nowrap">
            <span className="sv-body font-bold text-accent tabular-nums">
              {formatINR(commission)}
            </span>
            <Chip tone={isPaid ? 'success' : 'neutral'}>
              {isPaid ? 'Payout Paid' : 'Payout Pending'}
            </Chip>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      align: 'left',
      render: (row) => {
        const chip = getCompactStatusChipLabel(row);
        return <Chip tone={chip.tone}>{chip.label}</Chip>;
      },
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (row) => {
        const escrow = deriveEscrowOrderState(row);
        return (
          <div
            className="inline-flex items-center justify-end gap-1.5 flex-nowrap whitespace-nowrap"
            onClick={(e) => e.stopPropagation()}
          >
            {escrow.canSubmitReview && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setReviewTarget(row)}
              >
                Submit Review
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Clock className="w-3.5 h-3.5" aria-hidden="true" />}
              onClick={() => setTrackingOrder(row)}
            >
              Track Order
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <AppShell variant="mediator" title="My Orders">
      <div className="flex flex-col gap-3 pb-20 md:pb-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h1 className="sv-h2 text-ink truncate">My Orders</h1>
            <span className="sv-label text-ink-secondary">
              Track your order timelines, review readiness, and commission payouts.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Order view scope"
              className="flex items-center gap-1.5"
            >
              <Button
                type="button"
                variant={scope === 'placed' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setScope('placed')}
              >
                Placed by Me
              </Button>
              <Button
                type="button"
                variant={scope === 'all' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setScope('all')}
              >
                All Orders
              </Button>
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              onClick={() => navigate('/mediator/shop')}
            >
              Place Order
            </Button>
          </div>
        </header>

        {loading ? (
          <Card className="p-4 flex flex-col gap-3" aria-busy="true">
            <Skeleton variant="heading" />
            <Skeleton variant="text" />
            <Skeleton variant="text" />
            <Skeleton variant="text" />
          </Card>
        ) : ordersError ? (
          <EmptyState
            title="Unable to load orders"
            description="Could not fetch your mediator orders."
            action={{
              label: 'Retry',
              onClick: () => void refetchOrders(),
            }}
          />
        ) : visibleOrders.length === 0 ? (
          <EmptyState
            title={
              scope === 'placed'
                ? 'No orders placed by you yet'
                : 'No mediator orders found'
            }
            description="Browse active deals with guaranteed mediator commissions to place your first order."
            action={{
              label: 'Place New Order',
              onClick: () => navigate('/mediator/shop'),
            }}
          />
        ) : (
          <>
            <Table
              ariaLabel="Mediator order history and tracking"
              columns={columns}
              rows={visibleOrders}
              keyExtractor={(row) => row.id}
              onRowClick={(row) => setTrackingOrder(row)}
            />

            <div className="sv-mobile-cards">
              {visibleOrders.map((row) => {
                const prod = productById[row.productId];
                const escrow = deriveEscrowOrderState(row);
                const chip = getCompactStatusChipLabel(row);
                const isPaid =
                  row.mediatorPayoutStatus === 'PAID' ||
                  row.payoutStatus === 'COMMISSION_PAID';

                return (
                  <Card key={row.id} className="flex flex-col gap-3 p-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="sv-ledger-thumb shrink-0">
                          <img
                            src={prod?.imageUrl ?? DEFAULT_PRODUCT_IMAGE}
                            alt={prod?.name ?? 'Product'}
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="sv-body font-semibold text-ink truncate">
                            {prod?.name ?? 'Shop Product'}
                          </span>
                          <span className="sv-micro text-ink-secondary tabular-nums">
                            #{row.orderId || row.id.slice(-6)} · {row.orderDate}
                          </span>
                        </div>
                      </div>

                      <span className="sv-body font-bold text-accent tabular-nums shrink-0">
                        {formatINR(row.mediatorCommission ?? 0)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Chip tone={chip.tone}>{chip.label}</Chip>
                        <Chip tone={isPaid ? 'success' : 'neutral'}>
                          {isPaid ? 'Payout Paid' : 'Payout Pending'}
                        </Chip>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {escrow.canSubmitReview && (
                        <Button
                          variant="secondary"
                          size="sm"
                          fullWidth
                          onClick={() => setReviewTarget(row)}
                        >
                          Submit Review
                        </Button>
                      )}
                      <Button
                        variant="primary"
                        size="sm"
                        fullWidth
                        leftIcon={<Clock className="w-4 h-4" aria-hidden="true" />}
                        onClick={() => setTrackingOrder(row)}
                      >
                        Track Order
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Vertical Timeline Modal strictly scoped to viewerRole="mediator" (zero Admin Profit / Seller Commission leaks) */}
      <DealDetailModal
        open={Boolean(trackingOrder)}
        onClose={() => setTrackingOrder(null)}
        order={trackingOrder}
        product={trackingOrder ? productById[trackingOrder.productId] : undefined}
        viewerRole="mediator"
      />

      {reviewTarget && (
        <Suspense fallback={null}>
          <SubmitReviewSheet
            order={reviewTarget}
            product={productById[reviewTarget.productId]}
            onClose={() => setReviewTarget(null)}
            onSubmitted={(updated, msg) => {
              queryClient.setQueryData<OrderSubmission[]>(
                queryKeys.mediatorOrders,
                (prev = []) => prev.map((o) => (o.id === updated.id ? updated : o)),
              );
              setToastTone('success');
              setToast(msg);
            }}
          />
        </Suspense>
      )}

      <ConfirmSheet
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        title="Request Refund"
        targetLabel={
          refundTarget
            ? `Order #${refundTarget.orderId || refundTarget.id.slice(-6)}`
            : ''
        }
        consequence="Are you sure? Funds will be returned to your saved bank account."
        confirmLabel="Confirm Refund Request"
        onConfirm={handleConfirmRefund}
      />

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AppShell>
  );
}
