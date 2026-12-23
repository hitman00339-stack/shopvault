import { lazy, Suspense, useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Clock, IndianRupee, Layers, Plus } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { DirectOrdersSection } from '../../components/shop/DirectOrdersSection';
import { DealDetailModal } from '../../components/admin/DealDetailModal';
import {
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
  type OrderSubmission,
  type Product,
} from '../../data/products';
import {
  deriveEscrowOrderState,
  fetchMediatorOrders,
  fetchMediatorProducts,
  fetchMyDirectOrders,
  requestOrderRefund,
} from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { queryKeys } from '../../lib/queryClient';
import {
  formatINR,
  getTenDayProgress,
  resolveOrderDisplayProduct,
} from '../../lib/utils';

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

  if (escrow.code === 'WAIT_10_DAYS') {
    return { label: '10-Day Wait', tone: escrow.tone };
  }
  if (escrow.code === 'PENDING_REVIEW') {
    return { label: 'Pending Review/Rating', tone: escrow.tone };
  }
  if (escrow.code === 'REVIEW_SUBMITTED') {
    return {
      label: 'Review Submitted - Awaiting Admin Approval',
      tone: 'purple',
    };
  }
  if (escrow.code === 'REVIEW_APPROVED') {
    return {
      label: 'Completed / Approved',
      tone: 'success',
    };
  }
  return { label: escrow.label, tone: escrow.tone };
}

export function MyOrdersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user: currentMediator } = useAuth();
  const shouldReduceMotion = useReducedMotion();
  const fadeUpInitial = shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 14 };
  const fadeUpAnimate = shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 };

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

  const MEDIATOR_ORDERS_PAGE_SIZE = 100;

  const {
    data: ordersPages,
    isLoading: ordersLoading,
    isError: ordersError,
    refetch: refetchOrders,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey: [...queryKeys.mediatorOrders, 'infinite'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      fetchMediatorOrders({ take: MEDIATOR_ORDERS_PAGE_SIZE, skip: pageParam }),
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length >= MEDIATOR_ORDERS_PAGE_SIZE
        ? allPages.reduce((sum, page) => sum + page.length, 0)
        : undefined,
  });

  const orders = useMemo(
    () => dedupeById(ordersPages?.pages.flatMap((page) => page) ?? []),
    [ordersPages],
  );

  const { data: products = [], isLoading: productsLoading } = useQuery({
    queryKey: queryKeys.mediatorProducts,
    queryFn: () => fetchMediatorProducts({ take: 100 }),
  });

  const { data: directOrders = [], isLoading: directOrdersLoading } = useQuery({
    queryKey: queryKeys.myDirectOrders,
    queryFn: fetchMyDirectOrders,
  });

  const loading = ordersLoading || productsLoading || directOrdersLoading;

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

  const mediatorSummary = useMemo(() => {
    let earnedCommission = 0;
    let pendingCommission = 0;
    let completedCount = 0;
    let inProgressCount = 0;

    for (const row of visibleOrders) {
      const commission = Number(row.mediatorCommission) || 0;
      const isPaid =
        row.mediatorPayoutStatus === 'PAID' ||
        row.payoutStatus === 'COMMISSION_PAID';
      const isRejected =
        row.adminVerificationStatus === 'REJECTED' ||
        row.refundStatus === 'APPROVED';
      const isCompleted =
        isPaid || row.reviewApprovalStatus === 'APPROVED';

      if (isCompleted) {
        completedCount += 1;
      } else if (!isRejected) {
        inProgressCount += 1;
      }

      if (isPaid) {
        earnedCommission += commission;
      } else if (!isRejected) {
        pendingCommission += commission;
      }
    }

    return {
      earnedCommission,
      pendingCommission,
      completedCount,
      inProgressCount,
    };
  }, [visibleOrders]);

  const handleConfirmRefund = async () => {
    if (!refundTarget) return;
    try {
      const updated = await requestOrderRefund(refundTarget.id);
      queryClient.setQueryData<OrderSubmission[]>(
        queryKeys.mediatorOrders,
        (prev = []) => prev.map((o) => (o.id === updated.id ? updated : o)),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorOrders });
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
        const { productName, productImage } = resolveOrderDisplayProduct(
          row,
          prod,
        );
        return (
          <div className="flex items-center gap-3 min-w-0 max-w-xs">
            <div className="sv-ledger-thumb">
              <img
                src={productImage || DEFAULT_PRODUCT_IMAGE}
                alt={productName}
                loading="lazy"
                decoding="async"
              />
            </div>
            <span
              className="sv-body font-semibold text-ink truncate"
              title={productName}
            >
              {productName}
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
      header: 'Amount & Commission',
      align: 'right',
      render: (row) => {
        const commission = row.mediatorCommission ?? 0;
        const isPaid =
          row.mediatorPayoutStatus === 'PAID' ||
          row.payoutStatus === 'COMMISSION_PAID';
        return (
          <div className="flex flex-col items-end gap-1 whitespace-nowrap">
            <span className="sv-body font-bold text-ink tabular-nums">
              {formatINR(row.orderAmount)}
            </span>
            <div className="inline-flex items-center justify-end gap-1.5">
              <span className="sv-body font-bold text-accent tabular-nums">
                Comm: {formatINR(commission)}
              </span>
              <Chip tone={isPaid ? 'success' : 'warning'}>
                {isPaid ? 'Paid' : 'Pending'}
              </Chip>
            </div>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status & 10-Day Wait',
      align: 'left',
      render: (row) => {
        const chip = getCompactStatusChipLabel(row);
        const progress = getTenDayProgress(row);
        const isHalted =
          row.adminVerificationStatus === 'REJECTED' ||
          row.refundStatus === 'APPROVED';
        return (
          <div className="flex flex-col gap-1.5">
            <Chip tone={chip.tone}>{chip.label}</Chip>
            {!isHalted && (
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
          </div>
        );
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
                {row.reviewApprovalStatus === 'REJECTED'
                  ? 'Resubmit Review/Rating'
                  : 'Submit Review/Rating'}
              </Button>
            )}
            {escrow.code === 'WAIT_10_DAYS' && !row.finalReviewScreenshotUrl && (
              <Button
                variant="secondary"
                size="sm"
                disabled
                title="Review/Rating unlocks after the 10-day wait period"
              >
                Available after 10-day wait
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
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={
                  <AlertTriangle className="w-4 h-4 text-warning" aria-hidden="true" />
                }
                onClick={() => navigate('/mediator/overdue-reviews')}
              >
                Pending Reviews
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

        {/* Top KPI Summary Cards */}
        <section
          aria-label="Mediator orders summary"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
        >
          {[
            {
              label: 'Total Orders',
              value: String(visibleOrders.length),
              sub: scope === 'placed' ? 'Placed by you' : 'Assigned total',
              badgeClass: 'sv-kpi-icon-badge--accent',
              icon: <Layers className="w-4 h-4" aria-hidden="true" />,
              chip: <Chip tone="neutral">All</Chip>,
            },
            {
              label: 'In Progress',
              value: String(mediatorSummary.inProgressCount),
              sub: 'Active escrow deals',
              badgeClass: 'sv-kpi-icon-badge--warning',
              icon: <Clock className="w-4 h-4" aria-hidden="true" />,
              chip: <Chip tone="info">Live</Chip>,
            },
            {
              label: 'Completed',
              value: String(mediatorSummary.completedCount),
              sub: 'Approved or paid',
              badgeClass: 'sv-kpi-icon-badge--success',
              icon: <CheckCircle2 className="w-4 h-4" aria-hidden="true" />,
              chip: <Chip tone="success">Done</Chip>,
            },
            {
              label: 'Total Commission',
              value: formatINR(mediatorSummary.earnedCommission),
              sub: `Pending: ${formatINR(mediatorSummary.pendingCommission)}`,
              badgeClass: 'sv-kpi-icon-badge--success',
              icon: <IndianRupee className="w-4 h-4" aria-hidden="true" />,
              chip: <Chip tone="success">Paid</Chip>,
            },
          ].map((card, idx) => (
            <motion.div
              key={card.label}
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.24, delay: shouldReduceMotion ? 0 : idx * 0.06 }}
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
            aria-label="Loading mediator orders"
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
        ) : ordersError ? (
          <EmptyState
            title="Unable to load orders"
            description="Could not fetch your mediator orders."
            action={{
              label: 'Retry',
              onClick: () => void refetchOrders(),
            }}
          />
        ) : visibleOrders.length === 0 && directOrders.length === 0 ? (
          <EmptyState
            title="No orders yet. Time to grab your first deal!"
            description="Browse active deals with guaranteed mediator commissions to place your first order."
            action={{
              label: 'Browse Deals',
              onClick: () => navigate('/mediator/shop'),
            }}
          />
        ) : (
          <>
            {visibleOrders.length > 0 && (
              <>
            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.24 }}
            >
              <Table
                ariaLabel="Mediator order history and tracking"
                columns={columns}
                rows={visibleOrders}
                keyExtractor={(row) => row.id}
                onRowClick={(row) => setTrackingOrder(row)}
              />
            </motion.div>

            <div className="sv-mobile-cards">
              {visibleOrders.map((row, idx) => {
                const prod = productById[row.productId];
                const escrow = deriveEscrowOrderState(row);
                const progress = getTenDayProgress(row);
                const chip = getCompactStatusChipLabel(row);
                const isPaid =
                  row.mediatorPayoutStatus === 'PAID' ||
                  row.payoutStatus === 'COMMISSION_PAID';
                const isHalted =
                  row.adminVerificationStatus === 'REJECTED' ||
                  row.refundStatus === 'APPROVED';
                const { productName, productImage } =
                  resolveOrderDisplayProduct(row, prod);

                return (
                  <motion.div
                    key={row.id}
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
                            <Chip tone={chip.tone}>{chip.label}</Chip>
                            <Chip tone={isPaid ? 'success' : 'warning'}>
                              {isPaid ? 'Payout Paid' : 'Payout Pending'}
                            </Chip>
                            {(Boolean(row.priceRequestId) ||
                              typeof row.quotedOfferPrice === 'number') && (
                              <Chip tone="info">Private Quote</Chip>
                            )}
                          </div>
                          <h2 className="sv-body font-semibold text-ink m-0">
                            {productName}
                          </h2>
                          <span className="sv-micro text-ink-secondary tabular-nums">
                            #{row.orderId || row.id.slice(-6)} · {row.orderDate}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 p-3 rounded-md bg-canvas border border-line">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <span className="sv-micro text-ink-secondary">
                            Order Amount
                          </span>
                          <span className="sv-h2 font-bold text-ink tabular-nums">
                            {formatINR(row.orderAmount)}
                          </span>
                        </div>
                        <div className="flex flex-col items-end gap-0.5 min-w-0">
                          <span className="sv-micro text-ink-secondary">
                            Commission
                          </span>
                          <span className="sv-h2 font-bold text-accent tabular-nums">
                            {formatINR(row.mediatorCommission ?? 0)}
                          </span>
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

                      <div className="flex flex-col gap-2">
                        {escrow.canSubmitReview && (
                          <Button
                            variant="secondary"
                            size="md"
                            fullWidth
                            onClick={() => setReviewTarget(row)}
                          >
                            {row.reviewApprovalStatus === 'REJECTED'
                              ? 'Resubmit Review/Rating'
                              : 'Submit Review/Rating'}
                          </Button>
                        )}
                        {escrow.code === 'WAIT_10_DAYS' &&
                          !row.finalReviewScreenshotUrl && (
                            <Button
                              variant="secondary"
                              size="md"
                              fullWidth
                              disabled
                              title="Review/Rating unlocks after the 10-day wait period"
                            >
                              Available after 10-day wait
                            </Button>
                          )}
                        <Button
                          variant="primary"
                          size="md"
                          fullWidth
                          leftIcon={<Clock className="w-4 h-4" aria-hidden="true" />}
                          onClick={() => setTrackingOrder(row)}
                        >
                          Track Order
                        </Button>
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
              itemCount={visibleOrders.length}
              variant="list"
            />
              </>
            )}

            <DirectOrdersSection orders={directOrders} />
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
              void queryClient.invalidateQueries({
                queryKey: queryKeys.mediatorOrders,
              });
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
