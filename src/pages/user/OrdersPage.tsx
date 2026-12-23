import { lazy, Suspense, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, Clock, IndianRupee, Layers } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { DirectOrdersSection } from '../../components/shop/DirectOrdersSection';
import { DealDetailModal } from '../../components/admin/DealDetailModal';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  ConfirmSheet,
  EmptyState,
  InfiniteScrollSentinel,
  Skeleton,
  Table,
  Toast,
  type TableColumn,
} from '../../components/ui';
import { dedupeById } from '../../hooks/useInfiniteScroll';
import {
  DEFAULT_PRODUCT_IMAGE,
  withQuotedOrderPricing,
  type OrderSubmission,
  type Product,
} from '../../data/products';
import {
  deriveEscrowOrderState,
  fetchMyDirectOrders,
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
import {
  calculateOrderFinances,
  getFinalScreenshotLabel,
  getFinalSubmissionType,
  getTenDayProgress,
  resolveOrderDisplayProduct,
} from '../../lib/utils';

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

  const ORDERS_PAGE_SIZE = 100;

  const {
    data: ordersPages,
    isLoading: ordersLoading,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey: [...queryKeys.userOrders, 'infinite'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      fetchUserOrders({ take: ORDERS_PAGE_SIZE, skip: pageParam }),
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length >= ORDERS_PAGE_SIZE
        ? allPages.reduce((sum, page) => sum + page.length, 0)
        : undefined,
  });

  const orders = useMemo(
    () => dedupeById(ordersPages?.pages.flatMap((page) => page) ?? []),
    [ordersPages],
  );

  const { data: products = [], isLoading: productsLoading } = useQuery({
    queryKey: queryKeys.products,
    queryFn: () => fetchProducts({ take: 100 }),
  });

  const { data: directOrders = [], isLoading: directOrdersLoading } = useQuery({
    queryKey: queryKeys.myDirectOrders,
    queryFn: fetchMyDirectOrders,
  });

  const loading = ordersLoading || productsLoading || directOrdersLoading;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [reopenTarget, setReopenTarget] = useState<{
    orderId: string;
    product: Product;
  } | null>(null);
  const [reviewTarget, setReviewTarget] = useState<OrderSubmission | null>(null);
  const [refundTarget, setRefundTarget] = useState<OrderSubmission | null>(null);
  const [previewOrder, setPreviewOrder] = useState<OrderSubmission | null>(null);
  const [trackingOrder, setTrackingOrder] = useState<OrderSubmission | null>(null);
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
    let completedCount = 0;
    let inProgressCount = 0;

    for (const order of orders) {
      const product = withQuotedOrderPricing(
        order,
        productById[order.productId] ?? order.product,
      );
      const userPayout = calculateOrderFinances(
        order,
        product,
        0,
      ).userPayout;
      const isPaid =
        order.userPayoutStatus === 'PAID' ||
        order.payoutStatus === 'PAID_TO_USER';
      const isRejected =
        order.adminVerificationStatus === 'REJECTED' ||
        order.refundStatus === 'APPROVED';
      const isCompleted =
        isPaid || order.reviewApprovalStatus === 'APPROVED';

      if (isCompleted) {
        completedCount += 1;
      } else if (!isRejected) {
        inProgressCount += 1;
      }

      if (isPaid) {
        totalEarned += userPayout;
        paidCount += 1;
      } else if (!isRejected) {
        pendingPayouts += userPayout;
      }
    }

    return {
      totalEarned,
      pendingPayouts,
      paidCount,
      completedCount,
      inProgressCount,
    };
  }, [orders, productById]);

  const handleConfirmRefund = async () => {
    if (!refundTarget) return;
    try {
      const updated = await requestOrderRefund(refundTarget.id);
      queryClient.setQueryData<OrderSubmission[]>(
        queryKeys.userOrders,
        (prev = []) => prev.map((o) => (o.id === updated.id ? updated : o)),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.userOrders });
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
        const { productName, productImage } = resolveOrderDisplayProduct(
          order,
          product,
        );
        return (
          <div className="flex items-center gap-3 min-w-0">
            <div className="sv-table-thumb">
              <img
                src={productImage || DEFAULT_PRODUCT_IMAGE}
                alt={productName}
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="sv-label font-medium text-ink truncate max-w-44">
                {productName}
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
          aria-label={`Inspect ${order.finalReviewScreenshotUrl ? getFinalScreenshotLabel(order) : 'Order Screenshot'} for order ${order.orderId || order.id}`}
          className="sv-table-thumb p-0 border-0 cursor-pointer"
        >
          <img
            src={order.finalReviewScreenshotUrl || order.screenshotUrl}
            alt={
              order.finalReviewScreenshotUrl
                ? getFinalScreenshotLabel(order)
                : `Order ${order.orderId || order.id} screenshot`
            }
          />
        </button>
      ),
    },
    {
      key: 'countdown',
      header: 'ESCROW & 10-DAY WAIT',
      align: 'left',
      render: (order) => {
        const escrow = deriveEscrowOrderState(order, nowMs);
        const progress = getTenDayProgress(order, nowMs);
        const isPast = new Date(order.deadline).getTime() <= nowMs;
        const isDeadlineMissed =
          order.mediatorVerification.status === 'pending' && isPast;
        const isHalted =
          order.adminVerificationStatus === 'REJECTED' ||
          order.refundStatus === 'APPROVED';
        const showProgress =
          !isHalted &&
          (escrow.code === 'WAIT_10_DAYS' ||
            escrow.code === 'AWAITING_ADMIN' ||
            escrow.code === 'PENDING_REVIEW');

        return (
          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip tone={escrow.tone}>{escrow.label}</Chip>
              {isDeadlineMissed && <Chip tone="danger">Deadline Passed</Chip>}
            </div>

            {showProgress && (
              <div className="sv-wait-progress-wrap">
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-micro text-ink-secondary tabular-nums">
                    Day {progress.elapsedDays} of {progress.totalDays}
                  </span>
                  <span className="sv-micro text-ink-tertiary tabular-nums">
                    {progress.percent}%
                  </span>
                </div>
                <div className="sv-wait-progress-track" aria-hidden="true">
                  <div
                    className={`sv-wait-progress-fill ${
                      progress.isComplete ? 'sv-wait-progress-fill--done' : ''
                    }`.trim()}
                    style={
                      { '--sv-progress': `${progress.percent}%` } as CSSProperties
                    }
                  />
                </div>
              </div>
            )}

            {order.mediatorVerification.status === 'pending' &&
              !isDeadlineMissed && (
                <span className="sv-micro text-warning inline-flex items-center gap-1 tabular-nums">
                  <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{formatTickingCountdown(order.deadline, nowMs)}</span>
                </span>
              )}
          </div>
        );
      },
    },
    {
      key: 'amount',
      header: 'AMOUNT & PAYOUT',
      align: 'right',
      render: (order) => {
        const product = withQuotedOrderPricing(
          order,
          productById[order.productId] ?? order.product,
        );
        const payoutAmount = calculateOrderFinances(
          order,
          product,
          0,
        ).userPayout;
        const isPaid =
          order.userPayoutStatus === 'PAID' ||
          order.payoutStatus === 'PAID_TO_USER';
        return (
          <div className="flex flex-col items-end gap-1">
            <span className="sv-body font-bold text-ink tabular-nums whitespace-nowrap">
              {formatINR(order.orderAmount)}
            </span>
            <span className="sv-body font-bold text-accent tabular-nums whitespace-nowrap">
              Payout: {formatINR(payoutAmount)}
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
          <div
            className="inline-flex items-center justify-end gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            {escrow.canSubmitReview && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setReviewTarget(order)}
              >
                {order.reviewApprovalStatus === 'REJECTED'
                  ? 'Resubmit Review/Rating'
                  : 'Submit Review/Rating'}
              </Button>
            )}
            {escrow.code === 'WAIT_10_DAYS' && !order.finalReviewScreenshotUrl && (
              <Button
                variant="secondary"
                size="sm"
                disabled
                title="Review/Rating unlocks after the 10-day wait period"
              >
                Available after 10-day wait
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
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Clock className="w-3.5 h-3.5" aria-hidden="true" />}
              onClick={() => setTrackingOrder(order)}
            >
              Track Order
            </Button>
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
          aria-label="User orders and payout summary"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
        >
          {[
            {
              label: 'Total Orders',
              value: String(orders.length),
              sub: `${payoutSummary.paidCount} settled`,
              badgeClass: 'sv-kpi-icon-badge--accent',
              icon: <Layers className="w-4 h-4" aria-hidden="true" />,
              chip: <Chip tone="neutral">All</Chip>,
            },
            {
              label: 'In Progress',
              value: String(payoutSummary.inProgressCount),
              sub: 'Active escrow window',
              badgeClass: 'sv-kpi-icon-badge--warning',
              icon: <Clock className="w-4 h-4" aria-hidden="true" />,
              chip: <Chip tone="info">Tracking</Chip>,
            },
            {
              label: 'Completed',
              value: String(payoutSummary.completedCount),
              sub: `${payoutSummary.paidCount} paid out`,
              badgeClass: 'sv-kpi-icon-badge--success',
              icon: <CheckCircle2 className="w-4 h-4" aria-hidden="true" />,
              chip: <Chip tone="success">Done</Chip>,
            },
            {
              label: 'Total Payout',
              value: formatINR(payoutSummary.totalEarned),
              sub: `Pending: ${formatINR(payoutSummary.pendingPayouts)}`,
              badgeClass: 'sv-kpi-icon-badge--success',
              icon: <IndianRupee className="w-4 h-4" aria-hidden="true" />,
              chip: <Chip tone="success">Earned</Chip>,
            },
          ].map((card, idx) => (
            <motion.div
              key={card.label}
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.26, delay: shouldReduceMotion ? 0 : idx * 0.06 }}
              className="flex"
            >
              <Card className="w-full sv-kpi-card sv-glass flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`sv-kpi-icon-badge ${card.badgeClass}`}>
                      {card.icon}
                    </span>
                    <span className="sv-label text-ink-secondary truncate">
                      {card.label}
                    </span>
                  </div>
                  <div className="hidden sm:block shrink-0">{card.chip}</div>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="sv-h1 font-bold text-ink tabular-nums">
                    {card.value}
                  </span>
                  <span className="sv-micro text-ink-secondary tabular-nums truncate">
                    {card.sub}
                  </span>
                </div>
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
              <Card key={idx} className="sv-order-mobile-card flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <Skeleton variant="card" className="w-16 h-16 shrink-0" />
                  <div className="flex flex-col gap-2 flex-1">
                    <Skeleton variant="heading" />
                    <Skeleton variant="text" />
                  </div>
                </div>
                <Skeleton variant="text" />
                <Skeleton variant="pill" />
              </Card>
            ))}
          </div>
        ) : orders.length === 0 && directOrders.length === 0 ? (
          <EmptyState
            title="No orders yet. Time to grab your first deal!"
            description="Orders you submit through Buy Now within the 20-hour window will appear here."
            action={{
              label: 'Browse Deals',
              onClick: () => navigate('/user/discover'),
            }}
          />
        ) : (
          <>
            {orders.length > 0 && (
              <>
            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.26 }}
            >
              <Table
                ariaLabel="Order submissions"
                columns={columns}
                rows={orders}
                keyExtractor={(order) => order.id}
                onRowClick={(order) => setTrackingOrder(order)}
              />
            </motion.div>

            <div className="sv-mobile-cards">
              {orders.map((order, idx) => {
                const product = productById[order.productId];
                const escrow = deriveEscrowOrderState(order, nowMs);
                const progress = getTenDayProgress(order, nowMs);
                const isPast = new Date(order.deadline).getTime() <= nowMs;
                const isDeadlineMissed =
                  order.mediatorVerification.status === 'pending' && isPast;
                const isPaid =
                  order.userPayoutStatus === 'PAID' ||
                  order.payoutStatus === 'PAID_TO_USER';
                const userPayout = calculateOrderFinances(
                  order,
                  withQuotedOrderPricing(order, product ?? order.product),
                  0,
                ).userPayout;
                const isHalted =
                  order.adminVerificationStatus === 'REJECTED' ||
                  order.refundStatus === 'APPROVED';

                const { productName, productImage } =
                  resolveOrderDisplayProduct(order, product);

                return (
                  <motion.div
                    key={order.id}
                    initial={fadeUpInitial}
                    animate={fadeUpAnimate}
                    transition={{
                      duration: 0.24,
                      delay: shouldReduceMotion ? 0 : Math.min(idx, 10) * 0.05,
                    }}
                  >
                    <Card className="sv-order-mobile-card flex flex-col gap-3.5">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="sv-order-thumb shrink-0">
                          <img
                            src={productImage || DEFAULT_PRODUCT_IMAGE}
                            alt={productName}
                            loading="lazy"
                            decoding="async"
                          />
                        </div>

                        <div className="flex flex-col gap-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Chip tone={escrow.tone}>{escrow.label}</Chip>
                            <Chip tone="neutral">
                              {order.dealType === 'rating' ? 'Rating' : 'Review'}
                            </Chip>
                            {(Boolean(order.priceRequestId) ||
                              typeof order.quotedOfferPrice === 'number') && (
                              <Chip tone="info">Private Quote</Chip>
                            )}
                            {isDeadlineMissed && (
                              <Chip tone="danger">Deadline Passed</Chip>
                            )}
                          </div>
                          <h2 className="sv-body font-semibold text-ink m-0">
                            {productName}
                          </h2>
                          <span className="sv-micro text-ink-secondary tabular-nums">
                            Order #{order.orderId || order.id.slice(-6)} ·{' '}
                            {order.orderDate} · Mediator: {order.mediatorName}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 p-3 rounded-md bg-canvas border border-line">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <span className="sv-micro text-ink-secondary">
                            Order Amount
                          </span>
                          <span className="sv-h2 font-bold text-ink tabular-nums">
                            {formatINR(order.orderAmount)}
                          </span>
                        </div>
                        <div className="flex flex-col items-end gap-0.5 min-w-0">
                          <span className="sv-micro text-ink-secondary">
                            Your Payout
                          </span>
                          <span className="sv-h2 font-bold text-accent tabular-nums">
                            {formatINR(userPayout)}
                          </span>
                          <Chip tone={isPaid ? 'success' : 'warning'}>
                            {isPaid ? 'Payout Received' : 'Payout Pending'}
                          </Chip>
                        </div>
                      </div>

                      {!isHalted && (
                        <div className="sv-wait-progress-wrap">
                          <div className="flex items-center justify-between gap-2">
                            <span className="sv-micro text-ink-secondary tabular-nums">
                              10-Day Wait · Day {progress.elapsedDays} of{' '}
                              {progress.totalDays}
                            </span>
                            <span className="sv-micro text-ink-secondary tabular-nums">
                              {progress.percent}%
                            </span>
                          </div>
                          <div className="sv-wait-progress-track" aria-hidden="true">
                            <div
                              className={`sv-wait-progress-fill ${
                                progress.isComplete
                                  ? 'sv-wait-progress-fill--done'
                                  : ''
                              }`.trim()}
                              style={
                                {
                                  '--sv-progress': `${progress.percent}%`,
                                } as CSSProperties
                              }
                            />
                          </div>
                        </div>
                      )}

                      {order.mediatorVerification.status === 'pending' &&
                        !isDeadlineMissed && (
                          <span className="sv-micro text-warning inline-flex items-center gap-1 tabular-nums">
                            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {formatTickingCountdown(order.deadline, nowMs)}
                            </span>
                          </span>
                        )}

                      <div className="flex flex-col gap-2 pt-1">
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="primary"
                            size="md"
                            fullWidth
                            leftIcon={<Clock className="w-4 h-4" aria-hidden="true" />}
                            onClick={() => setTrackingOrder(order)}
                          >
                            Track Order
                          </Button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {order.screenshotUrl && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setPreviewOrder(order)}
                            >
                              View Proof
                            </Button>
                          )}
                          {escrow.canSubmitReview && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setReviewTarget(order)}
                            >
                              {order.reviewApprovalStatus === 'REJECTED'
                                ? 'Resubmit Review/Rating'
                                : 'Submit Review/Rating'}
                            </Button>
                          )}
                          {escrow.code === 'WAIT_10_DAYS' &&
                            !order.finalReviewScreenshotUrl && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled
                                title="Review/Rating unlocks after the 10-day wait period"
                              >
                                Available after 10-day wait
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
                  </motion.div>
                );
              })}
            </div>
            <InfiniteScrollSentinel
              hasMore={Boolean(hasNextPage)}
              isFetchingNextPage={isFetchingNextPage}
              onLoadMore={() => void fetchNextPage()}
              itemCount={orders.length}
              variant="list"
            />
              </>
            )}

            <DirectOrdersSection orders={directOrders} />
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
                  {getFinalScreenshotLabel(previewOrder).toUpperCase()}
                </span>
                <img
                  src={previewOrder.finalReviewScreenshotUrl}
                  alt={getFinalScreenshotLabel(previewOrder)}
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
              {getFinalSubmissionType(previewOrder) === 'REVIEW' &&
                previewOrder.reviewLink && (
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

      {/* Vertical Timeline Modal strictly scoped to viewerRole="user" */}
      <DealDetailModal
        open={Boolean(trackingOrder)}
        onClose={() => setTrackingOrder(null)}
        order={trackingOrder}
        product={trackingOrder ? productById[trackingOrder.productId] : undefined}
        viewerRole="user"
      />

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AppShell>
  );
}
