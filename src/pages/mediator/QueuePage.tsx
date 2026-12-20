import { lazy, Suspense, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { OrderTrackingSearchBar, OrderTrackingSheet } from '../../components/shop/OrderTrackingSheet';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  ConfirmSheet,
  EmptyState,
  Input,
  Skeleton,
  Toast,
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
  trackOrderById,
  verifyOrder,
  type OrderTrackingResponse,
} from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { queryKeys } from '../../lib/queryClient';
import { formatINR } from '../../lib/utils';

const SubmitReviewSheet = lazy(() =>
  import('../../components/shop/SubmitReviewSheet').then((m) => ({
    default: m.SubmitReviewSheet,
  })),
);

export function QueuePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user: currentMediator } = useAuth();
  const shouldReduceMotion = useReducedMotion();

  const fadeUpInitial = shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 };
  const fadeUpAnimate = shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 };

  const {
    data: orders = [],
    isLoading: ordersLoading,
    isError: ordersError,
    refetch: refetchOrders,
  } = useQuery({
    queryKey: queryKeys.mediatorOrders,
    queryFn: () => fetchMediatorOrders({ take: 100 }),
  });

  const { data: products = [], isLoading: productsLoading } = useQuery({
    queryKey: queryKeys.mediatorProducts,
    queryFn: () => fetchMediatorProducts({ take: 100 }),
  });

  const loading = ordersLoading || productsLoading;

  const [queueFilter, setQueueFilter] = useState<'pending' | 'all'>('pending');
  const [verifyTarget, setVerifyTarget] = useState<OrderSubmission | null>(
    null,
  );
  const [verifyNote, setVerifyNote] = useState('');
  const [verifying, setVerifying] = useState(false);

  const [reviewTarget, setReviewTarget] = useState<OrderSubmission | null>(
    null,
  );
  const [refundTarget, setRefundTarget] = useState<OrderSubmission | null>(
    null,
  );
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingResult, setTrackingResult] =
    useState<OrderTrackingResponse | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const productById = useMemo(
    () =>
      products.reduce<Record<string, Product>>((acc, p) => {
        acc[p.id] = p;
        return acc;
      }, {}),
    [products],
  );

  // Strictly ONLY User-placed orders assigned to this Mediator (never Mediator self-placed orders)
  const verificationQueueOrders = useMemo(() => {
    if (!currentMediator) return [];
    const cleanName = currentMediator.name.trim().toLowerCase();
    return orders.filter(
      (o) =>
        (o.createdByRole ?? 'user').toLowerCase() !== 'mediator' &&
        o.userId !== currentMediator.id &&
        o.mediatorName.trim().toLowerCase() === cleanName,
    );
  }, [orders, currentMediator]);

  const displayedOrders = useMemo(() => {
    if (queueFilter === 'all') return verificationQueueOrders;
    return verificationQueueOrders.filter(
      (o) => o.mediatorVerification.status === 'pending',
    );
  }, [verificationQueueOrders, queueFilter]);

  const pendingCount = useMemo(
    () =>
      verificationQueueOrders.filter(
        (o) => o.mediatorVerification.status === 'pending',
      ).length,
    [verificationQueueOrders],
  );

  const openVerifySheet = (order: OrderSubmission) => {
    setVerifyTarget(order);
    setVerifyNote(order.mediatorVerification.note ?? '');
  };

  const handleVerifyDecision = async (decision: 'verified' | 'rejected') => {
    if (!verifyTarget || verifying) return;
    setVerifying(true);
    try {
      const updated = await verifyOrder(
        verifyTarget.id,
        decision,
        verifyNote.trim() || undefined,
      );
      queryClient.setQueryData<OrderSubmission[]>(
        queryKeys.mediatorOrders,
        (prev = []) => prev.map((o) => (o.id === updated.id ? updated : o)),
      );
      void queryClient.invalidateQueries({
        queryKey: queryKeys.mediatorOrders,
      });
      setToastTone('success');
      setToast(
        decision === 'verified'
          ? `Order #${verifyTarget.orderId || verifyTarget.id.slice(-6)} verified cleanly.`
          : `Order #${verifyTarget.orderId || verifyTarget.id.slice(-6)} marked rejected.`,
      );
      setVerifyTarget(null);
      setVerifyNote('');
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error
          ? err.message
          : 'Failed to update order verification status.',
      );
    } finally {
      setVerifying(false);
    }
  };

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

  return (
    <AppShell variant="mediator" title="Verify Queue">
      <div className="flex flex-col gap-3 pb-20 md:pb-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="sv-h2 text-ink truncate">Verification Queue</h1>
              <Chip tone={pendingCount > 0 ? 'warning' : 'success'}>
                {pendingCount} pending
              </Chip>
            </div>
            <span className="sv-label text-ink-secondary">
              Review user-submitted order screenshots and approve or reject quickly.
            </span>
          </div>

          <div
            role="group"
            aria-label="Queue status filter"
            className="flex items-center gap-1.5"
          >
            <Button
              type="button"
              variant={queueFilter === 'pending' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setQueueFilter('pending')}
            >
              Awaiting Verify ({pendingCount})
            </Button>
            <Button
              type="button"
              variant={queueFilter === 'all' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setQueueFilter('all')}
            >
              All User Orders ({verificationQueueOrders.length})
            </Button>
          </div>
        </header>

        <OrderTrackingSearchBar
          loading={trackingLoading}
          onSearch={handleTrackOrder}
        />

        {loading ? (
          <div
            className="grid grid-cols-1 md:grid-cols-2 gap-3"
            aria-busy="true"
            aria-label="Loading verification queue"
          >
            {[0, 1, 2, 3].map((idx) => (
              <Card key={idx} className="p-4 flex flex-col gap-3">
                <Skeleton variant="heading" />
                <Skeleton variant="text" />
                <Skeleton variant="pill" />
              </Card>
            ))}
          </div>
        ) : ordersError ? (
          <EmptyState
            title="Unable to load verification queue"
            description="Could not load user orders assigned to you."
            action={{
              label: 'Retry',
              onClick: () => void refetchOrders(),
            }}
          />
        ) : displayedOrders.length === 0 ? (
          <EmptyState
            title={
              queueFilter === 'pending'
                ? 'All assigned user orders verified'
                : 'No user orders assigned yet'
            }
            description={
              queueFilter === 'pending'
                ? 'Switch to All User Orders to inspect previously verified items, or place a new order in Shop Deals.'
                : 'When users submit orders referencing your mediator name, they will appear here for verification.'
            }
            action={
              queueFilter === 'pending' && verificationQueueOrders.length > 0
                ? {
                    label: 'View All User Orders',
                    onClick: () => setQueueFilter('all'),
                  }
                : {
                    label: 'Open Shop Deals',
                    onClick: () => navigate('/mediator/shop'),
                  }
            }
          />
        ) : (
          <motion.section
            initial={fadeUpInitial}
            animate={fadeUpAnimate}
            transition={{ duration: 0.25 }}
            aria-label="User orders awaiting verification"
            className="grid grid-cols-1 md:grid-cols-2 gap-3"
          >
            {displayedOrders.map((row) => {
              const prod = productById[row.productId];
              const escrow = deriveEscrowOrderState(row);
              const customerName =
                row.forUserName || row.reviewerProfileName || 'Shopper';
              const isPending = row.mediatorVerification.status === 'pending';

              return (
                <Card
                  key={row.id}
                  className="p-3 sm:p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <a
                        href={row.screenshotUrl || DEFAULT_PRODUCT_IMAGE}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="sv-table-thumb shrink-0"
                        title="Open order screenshot"
                      >
                        <img
                          src={row.screenshotUrl || prod?.imageUrl || DEFAULT_PRODUCT_IMAGE}
                          alt={`Order #${row.orderId || row.id.slice(-6)} screenshot`}
                          loading="lazy"
                          decoding="async"
                        />
                      </a>
                      <div className="flex flex-col gap-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="sv-body font-semibold text-ink truncate">
                            {customerName}
                          </span>
                          <Chip tone="neutral">
                            #{row.orderId || row.id.slice(-6)}
                          </Chip>
                        </div>
                        <span
                          className="sv-label font-medium text-ink truncate"
                          title={prod?.name}
                        >
                          {prod?.name ?? 'Shop Product'}
                        </span>
                        <span className="sv-micro text-ink-secondary tabular-nums">
                          Date: {row.orderDate} · Order: {formatINR(row.orderAmount)}
                        </span>
                      </div>
                    </div>

                    <Chip tone={escrow.tone}>{escrow.label}</Chip>
                  </div>

                  {/* Screenshot Quick Preview Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-sm bg-canvas border border-line">
                    <div className="flex items-center gap-2 min-w-0">
                      <ImageIcon
                        className="w-4 h-4 text-ink-secondary shrink-0"
                        aria-hidden="true"
                      />
                      <span className="sv-label text-ink-secondary truncate">
                        Order proof uploaded
                      </span>
                    </div>
                    {row.screenshotUrl && (
                      <a
                        href={row.screenshotUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 sv-micro font-semibold text-accent no-underline"
                      >
                        <span>View Screenshot</span>
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>

                  {/* Commission & Primary Action */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-line">
                    <span className="sv-label font-bold text-accent tabular-nums">
                      Your Commission: {formatINR(row.mediatorCommission ?? 0)}
                    </span>

                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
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
                        variant={isPending ? 'primary' : 'secondary'}
                        size="sm"
                        leftIcon={
                          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                        }
                        onClick={() => openVerifySheet(row)}
                        className="w-full sm:w-auto"
                      >
                        {isPending ? 'Verify Order' : 'Review Verification'}
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </motion.section>
        )}
      </div>

      {/* Quick Verification BottomSheet */}
      <BottomSheet
        open={Boolean(verifyTarget)}
        onClose={() => {
          if (!verifying) {
            setVerifyTarget(null);
            setVerifyNote('');
          }
        }}
        title={
          verifyTarget
            ? `Verify Order #${verifyTarget.orderId || verifyTarget.id.slice(-6)}`
            : 'Verify Order'
        }
      >
        {verifyTarget && (
          <div className="flex flex-col gap-4">
            <div className="p-3 rounded-md bg-canvas border border-line flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="sv-body font-semibold text-ink">
                  {verifyTarget.forUserName ||
                    verifyTarget.reviewerProfileName ||
                    'Shopper'}
                </span>
                <span className="sv-label font-bold text-accent tabular-nums">
                  Commission: {formatINR(verifyTarget.mediatorCommission ?? 0)}
                </span>
              </div>
              <span className="sv-label text-ink-secondary">
                {productById[verifyTarget.productId]?.name ?? 'Shop Product'}
              </span>
              <span className="sv-micro text-ink-secondary tabular-nums">
                Order Date: {verifyTarget.orderDate} · Amount:{' '}
                {formatINR(verifyTarget.orderAmount)}
              </span>
            </div>

            {verifyTarget.screenshotUrl ? (
              <a
                href={verifyTarget.screenshotUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="sv-proof-frame sv-proof-frame--link"
              >
                <img
                  src={verifyTarget.screenshotUrl}
                  alt={`Order #${verifyTarget.orderId || verifyTarget.id.slice(-6)} proof`}
                  className="sv-proof-img"
                />
                <div className="flex items-center justify-between gap-2 p-2.5 border-t border-line bg-surface">
                  <span className="sv-label font-medium text-ink">
                    User Order Screenshot
                  </span>
                  <span className="inline-flex items-center gap-1 sv-micro text-accent">
                    Open Full Size
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                </div>
              </a>
            ) : (
              <Card className="p-4 text-center">
                <span className="sv-label text-ink-secondary">
                  No order screenshot uploaded.
                </span>
              </Card>
            )}

            <Input
              label="Verification Note (Optional)"
              value={verifyNote}
              onChange={(e) => setVerifyNote(e.target.value)}
              placeholder="e.g. Order ID and amount verified cleanly"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <Button
                type="button"
                variant="primary"
                size="lg"
                fullWidth
                loading={verifying}
                leftIcon={<CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleVerifyDecision('verified')}
              >
                Approve Order
              </Button>
              <Button
                type="button"
                variant="danger"
                size="lg"
                fullWidth
                loading={verifying}
                leftIcon={<XCircle className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleVerifyDecision('rejected')}
              >
                Reject Order
              </Button>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                const targetId = verifyTarget.id;
                setVerifyTarget(null);
                navigate(`/mediator/case/${targetId}`);
              }}
            >
              Open Full Case Timeline →
            </Button>
          </div>
        )}
      </BottomSheet>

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
