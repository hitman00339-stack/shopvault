import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  Clock,
  MoreVertical,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ProductCard } from '../../components/shop/ProductCard';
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
  fetchMediatorOrders,
  fetchProducts,
  formatINR,
  loadSession,
  requestOrderRefund,
  trackOrderById,
  type OrderTrackingResponse,
} from '../../lib/api';
import {
  OrderTrackingSearchBar,
  OrderTrackingSheet,
} from '../../components/shop/OrderTrackingSheet';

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
  const shouldReduceMotion = useReducedMotion();
  const fadeUpInitial = shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 20 };
  const fadeUpAnimate = shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 };
  const currentMediator = loadSession();
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<OrderSubmission | null>(
    null,
  );
  const [orderSheetOpen, setOrderSheetOpen] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<OrderSubmission | null>(null);
  const [refundTarget, setRefundTarget] = useState<OrderSubmission | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<
    'ALL' | 'STANDARD' | 'EXCHANGE' | 'EMPTY_BOX'
  >('ALL');
  const [buyProduct, setBuyProduct] = useState<Product | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingResult, setTrackingResult] =
    useState<OrderTrackingResponse | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchMediatorOrders().catch(() => []),
      fetchProducts().catch(() => []),
    ]).then(([ords, prods]) => {
      if (!active) return;
      setOrders(ords);
      setProducts(prods);
      setLoading(false);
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

  const discoverableProducts = useMemo(() => {
    return products.filter((p) => {
      if (p.status === 'paused') return false;
      if (
        selectedCategory !== 'ALL' &&
        (p.dealCategory ?? 'STANDARD') !== selectedCategory
      ) {
        return false;
      }
      return true;
    });
  }, [products, selectedCategory]);

  const assignedOrders = useMemo(() => {
    if (!currentMediator) return [];
    return orders.filter(
      (o) =>
        o.userId === currentMediator.id ||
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

  const handleConfirmRefund = async () => {
    if (!refundTarget) return;
    try {
      const updated = await requestOrderRefund(refundTarget.id);
      setOrders((prev) =>
        prev.map((o) => (o.id === updated.id ? updated : o)),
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
      key: 'order',
      header: 'Order / Product',
      align: 'left',
      render: (row) => {
        const prod = productById[row.productId];
        const customerLabel =
          row.forUserName || row.reviewerProfileName || 'Shopper';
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
                #{row.orderId || row.id.slice(-6)} · {customerLabel}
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
      header: 'Escrow State',
      align: 'left',
      render: (row) => {
        const escrow = deriveEscrowOrderState(row);
        return <Chip tone={escrow.tone}>{escrow.label}</Chip>;
      },
    },
    {
      key: 'amount',
      header: 'Commission & Amount',
      align: 'right',
      render: (row) => {
        const commission = row.mediatorCommission ?? 0;
        const isPaid =
          row.mediatorPayoutStatus === 'PAID' ||
          row.payoutStatus === 'COMMISSION_PAID';
        return (
          <div className="flex flex-col items-end gap-1">
            <span className="sv-body font-semibold text-ink tabular-nums">
              Your Commission: {formatINR(commission)}
            </span>
            <span className="sv-micro text-ink-secondary tabular-nums">
              Order: {formatINR(row.orderAmount)}
            </span>
            <Chip tone={isPaid ? 'success' : 'warning'}>
              {isPaid ? 'Commission Paid' : 'Commission Pending'}
            </Chip>
          </div>
        );
      },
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
      render: (row) => {
        const escrow = deriveEscrowOrderState(row);
        return (
          <div
            className="inline-flex items-center justify-end gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            {escrow.canSubmitReview && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setReviewTarget(row)}
              >
                Submit Review
              </Button>
            )}
            {escrow.canRequestRefund && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRefundTarget(row)}
              >
                Request Refund
              </Button>
            )}
            <Button
              variant={
                row.mediatorVerification.status === 'pending'
                  ? 'primary'
                  : 'ghost'
              }
              size="sm"
              onClick={() => navigate(`/mediator/case/${row.id}`)}
            >
              {row.mediatorVerification.status === 'pending'
                ? 'Verify Order'
                : 'Inspect'}
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <AppShell variant="mediator" title="Verification Queue">
      <div className="flex flex-col gap-6 pb-24 md:pb-16">
        <OrderTrackingSearchBar
          loading={trackingLoading}
          onSearch={handleTrackOrder}
        />

        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h1 className="sv-h1 text-ink">Verification Queue</h1>
            <p className="sv-body text-ink-secondary m-0">
              Active user orders assigned to{' '}
              <strong className="font-semibold text-ink">
                {currentMediator?.name ?? 'Mediator'}
              </strong>
              . Place orders for users, track 15-day review timers, and verify proofs.
            </p>
          </div>

          <Button
            variant="primary"
            className="hidden md:inline-flex sv-btn-lift shrink-0"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => setOrderSheetOpen(true)}
          >
            Place Order for User
          </Button>
        </header>

        {/* Three Semantic Metric Cards */}
        <section
          aria-label="Queue metrics"
          className="grid grid-cols-1 sm:grid-cols-3 gap-4"
        >
          {metrics.map((metric, idx) => (
            <motion.div
              key={metric.label}
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.4, delay: 0.1 + idx * 0.08 }}
              className="flex"
            >
              <Card className="w-full flex flex-col gap-3">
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
            </motion.div>
          ))}
        </section>

        {/* Assigned Orders Desktop Table & Mobile Stacked Cards */}
        <motion.section
          initial={fadeUpInitial}
          animate={fadeUpAnimate}
          transition={{ duration: 0.4, delay: 0.35 }}
          aria-label="Assigned verification queue"
        >
          {loading ? (
            <div
              className="grid grid-cols-1 md:grid-cols-2 gap-4"
              aria-busy="true"
              aria-label="Loading verification queue"
            >
              {[0, 1, 2, 3].map((idx) => (
                <Card key={idx} className="flex flex-col gap-3">
                  <Skeleton variant="heading" />
                  <Skeleton variant="text" />
                  <Skeleton variant="pill" />
                </Card>
              ))}
            </div>
          ) : assignedOrders.length === 0 ? (
            <EmptyState
              title="No active orders assigned"
              description={`Orders placed for users or assigned to ${currentMediator?.name ?? 'your account'} will appear here.`}
              action={{
                label: 'Place Order for User',
                onClick: () => setOrderSheetOpen(true),
              }}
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
                  const escrow = deriveEscrowOrderState(row);
                  const customerLabel =
                    row.forUserName || row.reviewerProfileName || 'Shopper';
                  return (
                    <Card key={row.id} className="flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="sv-table-thumb">
                            <img
                              src={row.finalReviewScreenshotUrl || row.screenshotUrl}
                              alt={`Order ${row.orderId || row.id} screenshot`}
                            />
                          </div>
                          <div className="flex flex-col gap-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="sv-micro text-ink-secondary">
                                #{row.orderId || row.id.slice(-6)}
                              </span>
                              <Chip tone={escrow.tone}>{escrow.label}</Chip>
                            </div>
                            <h2 className="sv-h2 text-ink">
                              {prod?.name ?? 'Shop Product'}
                            </h2>
                          </div>
                        </div>

                        <button
                          type="button"
                          className="sv-icon-btn shrink-0"
                          aria-label={`Actions for order ${row.orderId || row.id}`}
                          onClick={() => setSelectedOrder(row)}
                        >
                          <MoreVertical className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-ink-secondary sv-label">
                        <span className="truncate">
                          {customerLabel} · {row.orderDate}
                        </span>
                        <span className="font-semibold text-ink shrink-0 tabular-nums">
                          {formatINR(row.orderAmount)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                        <span className="sv-label font-semibold text-ink tabular-nums">
                          Your Commission: {formatINR(row.mediatorCommission ?? 0)}
                        </span>
                        <Chip
                          tone={
                            row.mediatorPayoutStatus === 'PAID' ||
                            row.payoutStatus === 'COMMISSION_PAID'
                              ? 'success'
                              : 'warning'
                          }
                        >
                          {row.mediatorPayoutStatus === 'PAID' ||
                          row.payoutStatus === 'COMMISSION_PAID'
                            ? 'Commission Paid'
                            : 'Commission Pending'}
                        </Chip>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {escrow.canSubmitReview && (
                          <Button
                            variant="primary"
                            fullWidth
                            onClick={() => setReviewTarget(row)}
                          >
                            Submit Review
                          </Button>
                        )}
                        {escrow.canRequestRefund && (
                          <Button
                            variant="ghost"
                            fullWidth
                            onClick={() => setRefundTarget(row)}
                          >
                            Request Refund
                          </Button>
                        )}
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
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </motion.section>

        {/* Mediator Drop Discovery Grid */}
        <section aria-label="Unlock exclusive drops" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="sv-h2 text-ink">Unlock exclusive drops</h2>
              <p className="sv-label text-ink-secondary m-0">
                Browse active Standard, Exchange, and Empty Box deals to place orders cleanly.
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Filter deals by category"
            className="sv-category-strip"
          >
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'STANDARD', label: 'Standard' },
                { id: 'EXCHANGE', label: 'Exchange Deals' },
                { id: 'EMPTY_BOX', label: 'Empty Boxes' },
              ] as const
            ).map((pill) => {
              const active = selectedCategory === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setSelectedCategory(pill.id)}
                  aria-pressed={active}
                  className={`sv-category-pill ${
                    active ? 'sv-category-pill--active' : ''
                  }`.trim()}
                >
                  <span>{pill.label}</span>
                </button>
              );
            })}
          </div>

          {discoverableProducts.length === 0 ? (
            <EmptyState
              title={
                selectedCategory === 'EXCHANGE'
                  ? 'No exchange deals'
                  : selectedCategory === 'EMPTY_BOX'
                    ? 'No empty box deals'
                    : selectedCategory === 'STANDARD'
                      ? 'No standard deals'
                      : 'No matching drops'
              }
              description={
                selectedCategory === 'EXCHANGE'
                  ? 'No exchange deals available right now. Check back later.'
                  : selectedCategory === 'EMPTY_BOX'
                    ? 'No empty box deals available right now. Check back later.'
                    : selectedCategory === 'STANDARD'
                      ? 'No standard deals available right now. Check back later.'
                      : 'No active deals match this category right now.'
              }
              action={{
                label: 'Show All Drops',
                onClick: () => setSelectedCategory('ALL'),
              }}
            />
          ) : (
            <motion.div
              layout={!shouldReduceMotion}
              className="sv-product-grid"
            >
              <AnimatePresence mode="popLayout">
                {discoverableProducts.map((product) => (
                  <motion.div
                    key={product.id}
                    layout={!shouldReduceMotion}
                    initial={
                      shouldReduceMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: 12, scale: 0.98 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={
                      shouldReduceMotion
                        ? { opacity: 0 }
                        : { opacity: 0, scale: 0.96 }
                    }
                    transition={{
                      duration: 0.24,
                      ease: [0.2, 0.8, 0.2, 1],
                    }}
                    className="flex"
                  >
                    <ProductCard
                      product={product}
                      onBuyNow={(selected) => {
                        setBuyProduct(selected);
                        setOrderSheetOpen(true);
                      }}
                      className="w-full"
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>
          )}
        </section>
      </div>

      {/* Floating Place Order for User CTA (Mobile + Desktop) */}
      <Button
        variant="primary"
        className="sv-fab-mobile rounded-full sv-btn-lift"
        leftIcon={<Plus className="w-4 h-4" />}
        onClick={() => setOrderSheetOpen(true)}
      >
        Place Order for User
      </Button>

      <BottomSheet
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={
          selectedOrder
            ? `Order #${selectedOrder.orderId || selectedOrder.id.slice(-6)}`
            : 'Order actions'
        }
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
            {deriveEscrowOrderState(selectedOrder).canSubmitReview && (
              <Button
                variant="secondary"
                fullWidth
                onClick={() => {
                  const target = selectedOrder;
                  setSelectedOrder(null);
                  setReviewTarget(target);
                }}
              >
                Submit Review
              </Button>
            )}
            {deriveEscrowOrderState(selectedOrder).canRequestRefund && (
              <Button
                variant="ghost"
                fullWidth
                onClick={() => {
                  const target = selectedOrder;
                  setSelectedOrder(null);
                  setRefundTarget(target);
                }}
              >
                Request Refund
              </Button>
            )}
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

      {orderSheetOpen && (
        <Suspense fallback={null}>
          <BuyNowSheet
            open={orderSheetOpen}
            product={buyProduct}
            products={products}
            onClose={() => {
              setOrderSheetOpen(false);
              setBuyProduct(null);
            }}
            onSubmitted={(created, msg) => {
              setOrders((prev) => [created, ...prev]);
              setBuyProduct(null);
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
              setOrders((prev) =>
                prev.map((o) => (o.id === updated.id ? updated : o)),
              );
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
