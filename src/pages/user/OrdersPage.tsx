import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, Clock, IndianRupee, Wallet } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  BottomSheet,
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
  fetchProducts,
  fetchUserOrders,
  formatINR,
  requestOrderRefund,
  trackOrderById,
  type OrderTrackingResponse,
} from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import {
  OrderTrackingSearchBar,
  OrderTrackingSheet,
} from '../../components/shop/OrderTrackingSheet';
import { calculateOrderFinances } from '../../lib/utils';

const BuyNowSheet = lazy(() =>
  import('../../components/shop/BuyNowSheet').then((m) => ({
    default: m.BuyNowSheet,
  })),
);

const SubmitReviewSheet = lazy(() =>
  import('../../components/shop/SubmitReviewSheet').then((m) => ({
    default: m.SubmitReviewSheet,
  })),
);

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
  const queryClient = useQueryClient();
  const shouldReduceMotion = useReducedMotion();
  const fadeUpInitial = shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 16 };
  const fadeUpAnimate = shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 };

  const { data: orders = [], isLoading: ordersLoading } = useQuery({
    queryKey: queryKeys.userOrders,
    queryFn: fetchUserOrders,
  });

  const { data: products = [], isLoading: productsLoading } = useQuery({
    queryKey: queryKeys.products,
    queryFn: fetchProducts,
  });

  const loading = ordersLoading || productsLoading;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [reopenTarget, setReopenTarget] = useState<{
    orderId: string;
    product: Product;
  } | null>(null);
  const [reviewTarget, setReviewTarget] = useState<OrderSubmission | null>(null);
  const [refundTarget, setRefundTarget] = useState<OrderSubmission | null>(null);
  const [previewOrder, setPreviewOrder] = useState<OrderSubmission | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingResult, setTrackingResult] =
    useState<OrderTrackingResponse | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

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

  const payoutSummary = useMemo(() => {
    let totalEarned = 0;
    let pendingPayouts = 0;
    let paidCount = 0;

    for (const order of orders) {
      const product =
        productById[order.productId] ??
        order.product ??
        (order.offerPrice !== undefined
          ? { offerPrice: order.offerPrice }
          : undefined);
      const userPayout = calculateOrderFinances(
        order,
        product,
        order.mediatorCommission ?? 0,
      ).userPayout;
      const isPaid =
        order.userPayoutStatus === 'PAID' ||
        order.payoutStatus === 'PAID_TO_USER';

      if (isPaid) {
        totalEarned += userPayout;
        paidCount += 1;
      } else {
        pendingPayouts += userPayout;
      }
    }

    return { totalEarned, pendingPayouts, paidCount };
  }, [orders, productById]);

  const handleConfirmRefund = async () => {
    if (!refundTarget) return;
    try {
      const updated = await requestOrderRefund(refundTarget.id);
      queryClient.setQueryData<OrderSubmission[]>(
        queryKeys.userOrders,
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

  const handleTrackOrder = async (orderIdQuery: string) => {
    setTrackingLoading(true);
    try {
      const result = await trackOrderById(orderIdQuery);
      setTrackingResult(result);
    } catch {
      setToastTone('danger');
      setToast('Order not found. Please check the ID.');
    } finally {
      setTrackingLoading(false);
    }
  };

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
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="sv-label font-medium text-ink truncate max-w-44">
                {product?.name ?? 'Shop Product'}
              </span>
              <span className="sv-micro text-ink-secondary">
                #{order.orderId || order.id.slice(-6)} · {order.orderDate}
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
          aria-label={`Inspect screenshot for order ${order.orderId || order.id}`}
          className="sv-table-thumb p-0 border-0 cursor-pointer"
        >
          <img
            src={order.finalReviewScreenshotUrl || order.screenshotUrl}
            alt={`Order ${order.orderId || order.id} screenshot`}
          />
        </button>
      ),
    },
    {
      key: 'countdown',
      header: 'WINDOW',
      align: 'left',
      render: (order) => {
        const escrow = deriveEscrowOrderState(order, nowMs);
        if (escrow.code === 'WAIT_10_DAYS') {
          return (
            <span className="sv-label text-ink-secondary tabular-nums">
              {escrow.waitDaysRemaining}d until review unlocks
            </span>
          );
        }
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
      header: 'ESCROW STATE',
      align: 'left',
      render: (order) => {
        const escrow = deriveEscrowOrderState(order, nowMs);
        return <Chip tone={escrow.tone}>{escrow.label}</Chip>;
      },
    },
    {
      key: 'amount',
      header: 'PAYOUT & AMOUNT',
      align: 'right',
      render: (order) => {
        const product =
          productById[order.productId] ??
          order.product ??
          (order.offerPrice !== undefined
            ? { offerPrice: order.offerPrice }
            : undefined);
        const payoutAmount = calculateOrderFinances(
          order,
          product,
          order.mediatorCommission ?? 0,
        ).userPayout;
        const isPaid =
          order.userPayoutStatus === 'PAID' ||
          order.payoutStatus === 'PAID_TO_USER';
        return (
          <div className="flex flex-col items-end gap-1">
            <span className="sv-label text-ink-secondary tabular-nums whitespace-nowrap">
              Order Amount: {formatINR(order.orderAmount)}
            </span>
            <span className="sv-body font-bold text-accent tabular-nums whitespace-nowrap">
              Your Payout: {formatINR(payoutAmount)}
            </span>
            <Chip tone={isPaid ? 'success' : 'warning'}>
              {isPaid ? 'Payout Received' : 'Payout Pending'}
            </Chip>
          </div>
        );
      },
    },
    {
      key: 'action',
      header: 'ACTION',
      align: 'right',
      render: (order) => {
        const product = productById[order.productId];
        const escrow = deriveEscrowOrderState(order, nowMs);
        const isPast = new Date(order.deadline).getTime() <= nowMs;
        const isDeadlineMissed =
          order.mediatorVerification.status === 'pending' && isPast;

        return (
          <div className="inline-flex items-center justify-end gap-2">
            {escrow.canSubmitReview && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setReviewTarget(order)}
              >
                Submit Review
              </Button>
            )}
            {escrow.canRequestRefund && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRefundTarget(order)}
              >
                Request Refund
              </Button>
            )}
            {isDeadlineMissed && product && !escrow.canSubmitReview && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setReopenTarget({ orderId: order.id, product })}
              >
                Reopen
              </Button>
            )}
            {!escrow.canSubmitReview &&
              !escrow.canRequestRefund &&
              !(isDeadlineMissed && product) && (
                <span className="sv-micro text-ink-tertiary">—</span>
              )}
          </div>
        );
      },
    },
  ];

  return (
    <AppShell variant="user" title="My Orders & Payouts">
      <div className="sv-shop-container mx-auto flex flex-col gap-8">
        <OrderTrackingSearchBar
          loading={trackingLoading}
          onSearch={handleTrackOrder}
        />

        <header className="flex flex-col gap-1">
          <h1 className="sv-h1 text-ink">My Orders &amp; Payouts</h1>
          <p className="sv-body text-ink-secondary m-0">
            Track your earned payouts, pending settlements, escrow timers, and review proofs.
          </p>
        </header>

        {/* Financial Summary Cards */}
        <section
          aria-label="User payout summary"
          className="grid grid-cols-1 sm:grid-cols-3 gap-4"
        >
          {[
            {
              label: 'Total Earned (₹)',
              value: formatINR(payoutSummary.totalEarned),
              badgeClass: 'sv-kpi-icon-badge--success',
              icon: <IndianRupee className="w-4 h-4" aria-hidden="true" />,
              chip: <Chip tone="success">Received</Chip>,
            },
            {
              label: 'Pending Payouts (₹)',
              value: formatINR(payoutSummary.pendingPayouts),
              badgeClass: 'sv-kpi-icon-badge--warning',
              icon: <Wallet className="w-4 h-4" aria-hidden="true" />,
              chip: <Chip tone="warning">Pending</Chip>,
            },
            {
              label: 'Settled Orders',
              value: `${payoutSummary.paidCount} / ${orders.length}`,
              badgeClass: 'sv-kpi-icon-badge--accent',
              icon: <CheckCircle2 className="w-4 h-4" aria-hidden="true" />,
              chip: <Chip tone="neutral">Escrow</Chip>,
            },
          ].map((card, idx) => (
            <motion.div
              key={card.label}
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.28, delay: idx * 0.08 }}
              className="flex"
            >
              <Card className="w-full sv-kpi-card sv-glass flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`sv-kpi-icon-badge ${card.badgeClass}`}>
                      {card.icon}
                    </span>
                    <span className="sv-label text-ink-secondary truncate">
                      {card.label}
                    </span>
                  </div>
                  {card.chip}
                </div>
                <span className="sv-h1 font-bold text-ink tabular-nums">
                  {card.value}
                </span>
              </Card>
            </motion.div>
          ))}
        </section>

        {loading ? (
          <div
            className="grid grid-cols-1 md:grid-cols-2 gap-4"
            aria-busy="true"
            aria-label="Loading orders"
          >
            {[0, 1, 2, 3].map((idx) => (
              <Card key={idx} className="flex flex-col gap-3">
                <Skeleton variant="heading" />
                <Skeleton variant="text" />
                <Skeleton variant="pill" />
              </Card>
            ))}
          </div>
        ) : orders.length === 0 ? (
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
                const escrow = deriveEscrowOrderState(order, nowMs);
                const isPast = new Date(order.deadline).getTime() <= nowMs;
                const isDeadlineMissed =
                  order.mediatorVerification.status === 'pending' && isPast;

                return (
                  <Card key={order.id} className="flex flex-col gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => setPreviewOrder(order)}
                        aria-label={`Inspect screenshot for order ${order.orderId || order.id}`}
                        className="sv-order-thumb p-0 border-0 cursor-pointer"
                      >
                        <img
                          src={order.finalReviewScreenshotUrl || order.screenshotUrl}
                          alt={`Order ${order.orderId || order.id} screenshot`}
                          loading="lazy"
                          decoding="async"
                        />
                      </button>

                      <div className="flex flex-col gap-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Chip tone={escrow.tone}>{escrow.label}</Chip>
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
                          Order #{order.orderId || order.id.slice(-6)} · Mediator:{' '}
                          {order.mediatorName}
                        </span>
                        {escrow.code === 'WAIT_10_DAYS' && (
                          <span className="sv-micro text-ink-secondary">
                            {escrow.waitDaysRemaining} days remaining before review submission
                          </span>
                        )}
                        {order.mediatorVerification.status === 'pending' &&
                          !isDeadlineMissed && (
                            <span className="sv-label text-warning inline-flex items-center gap-1 pt-1 tabular-nums">
                              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>
                                {formatTickingCountdown(order.deadline, nowMs)}
                              </span>
                            </span>
                          )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-line">
                      <div className="flex flex-col gap-1">
                        <span className="sv-label text-ink-secondary tabular-nums">
                          Order Amount: {formatINR(order.orderAmount)}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="sv-h2 font-bold text-accent tabular-nums">
                            Your Payout:{' '}
                            {formatINR(
                              calculateOrderFinances(
                                order,
                                product ??
                                  order.product ??
                                  (order.offerPrice !== undefined
                                    ? { offerPrice: order.offerPrice }
                                    : undefined),
                                order.mediatorCommission ?? 0,
                              ).userPayout,
                            )}
                          </span>
                          <Chip
                            tone={
                              order.userPayoutStatus === 'PAID' ||
                              order.payoutStatus === 'PAID_TO_USER'
                                ? 'success'
                                : 'warning'
                            }
                          >
                            {order.userPayoutStatus === 'PAID' ||
                            order.payoutStatus === 'PAID_TO_USER'
                              ? 'Payout Received'
                              : 'Payout Pending'}
                          </Chip>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {escrow.canSubmitReview && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => setReviewTarget(order)}
                          >
                            Submit Review
                          </Button>
                        )}
                        {escrow.canRequestRefund && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setRefundTarget(order)}
                          >
                            Request Refund
                          </Button>
                        )}
                        {isDeadlineMissed && product && !escrow.canSubmitReview && (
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
              queryClient.setQueryData<OrderSubmission[]>(
                queryKeys.userOrders,
                (prev = []) => {
                  const exists = prev.some((o) => o.id === ord.id);
                  return exists
                    ? prev.map((o) => (o.id === ord.id ? ord : o))
                    : [ord, ...prev];
                },
              );
              void queryClient.invalidateQueries({
                queryKey: queryKeys.userOrders,
              });
              setToast(msg);
            }}
          />
        </Suspense>
      )}

      {reviewTarget && (
        <Suspense fallback={null}>
          <SubmitReviewSheet
            order={reviewTarget}
            product={productById[reviewTarget.productId]}
            onClose={() => setReviewTarget(null)}
            onSubmitted={(updated, msg) => {
              queryClient.setQueryData<OrderSubmission[]>(
                queryKeys.userOrders,
                (prev = []) =>
                  prev.map((o) => (o.id === updated.id ? updated : o)),
              );
              void queryClient.invalidateQueries({
                queryKey: queryKeys.userOrders,
              });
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
            ? `Order #${refundTarget.orderId || refundTarget.id.slice(-6)} (${formatINR(refundTarget.orderAmount)})`
            : ''
        }
        consequence="Are you sure? Funds will be returned to your saved bank account."
        confirmLabel="Confirm Refund Request"
        onConfirm={handleConfirmRefund}
      />

      <BottomSheet
        open={Boolean(previewOrder)}
        onClose={() => setPreviewOrder(null)}
        title={
          previewOrder
            ? `Order #${previewOrder.orderId || previewOrder.id.slice(-6)} Proof`
            : 'Order Screenshot'
        }
      >
        {previewOrder && (
          <div className="flex flex-col gap-4">
            <img
              src={previewOrder.screenshotUrl}
              alt={`Submitted screenshot for order ${previewOrder.orderId || previewOrder.id}`}
              loading="lazy"
              decoding="async"
              className="sv-sample-img"
            />
            {previewOrder.finalReviewScreenshotUrl && (
              <div className="flex flex-col gap-2">
                <span className="sv-micro text-ink-secondary">
                  FINAL REVIEW SCREENSHOT
                </span>
                <img
                  src={previewOrder.finalReviewScreenshotUrl}
                  alt="Final review proof"
                  loading="lazy"
                  decoding="async"
                  className="sv-sample-img"
                />
              </div>
            )}
            <div className="flex flex-col gap-1">
              <span className="sv-label text-ink">
                Mediator: {previewOrder.mediatorName} · Amount:{' '}
                {formatINR(previewOrder.orderAmount)}
              </span>
              <span className="sv-micro text-ink-secondary">
                {previewOrder.reviewerProfileName}
                {previewOrder.userEmail ? ` · ${previewOrder.userEmail}` : ''}
              </span>
              {previewOrder.reviewLink && (
                <a
                  href={previewOrder.reviewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sv-label text-accent no-underline"
                >
                  Open Review Link →
                </a>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      <OrderTrackingSheet
        tracking={trackingResult}
        onClose={() => setTrackingResult(null)}
      />

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AppShell>
  );
}
