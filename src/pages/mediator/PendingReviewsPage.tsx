import { lazy, Suspense, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Bell,
  IndianRupee,
  PhoneCall,
  Search,
  Send,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { DealDetailModal } from '../../components/admin/DealDetailModal';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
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
  fetchMediatorOverdueReviews,
  fetchMediatorProducts,
  sendOverdueReviewReminder,
} from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useDebounce } from '../../lib/useDebounce';
import { queryKeys } from '../../lib/queryClient';
import { formatINR, resolveOrderDisplayProduct } from '../../lib/utils';

const SubmitReviewSheet = lazy(() =>
  import('../../components/shop/SubmitReviewSheet').then((m) => ({
    default: m.SubmitReviewSheet,
  })),
);

export function PendingReviewsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user: currentMediator } = useAuth();
  const shouldReduceMotion = useReducedMotion();
  const fadeUpInitial = shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 14 };
  const fadeUpAnimate = shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 };

  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 250);
  const [includeVoiceCall, setIncludeVoiceCall] = useState(false);
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [reviewTarget, setReviewTarget] = useState<OrderSubmission | null>(
    null,
  );
  const [trackingOrder, setTrackingOrder] = useState<OrderSubmission | null>(
    null,
  );
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const searchFilters = useMemo(
    () => ({ search: debouncedSearch.trim() || undefined }),
    [debouncedSearch],
  );

  const {
    data: orders = [],
    isLoading: ordersLoading,
    isError: ordersError,
    error: ordersErrorObj,
    refetch,
  } = useQuery({
    queryKey: queryKeys.mediatorOverdueReviews(searchFilters),
    queryFn: () => fetchMediatorOverdueReviews(searchFilters),
    placeholderData: (prev) => prev,
  });

  const { data: products = [] } = useQuery({
    queryKey: queryKeys.mediatorProducts,
    queryFn: () => fetchMediatorProducts({ take: 100 }),
  });

  const productById = useMemo(
    () => new Map<string, Product>(products.map((p) => [p.id, p])),
    [products],
  );

  const totalCommissionAtRisk = useMemo(
    () =>
      orders.reduce(
        (sum, order) => sum + Math.max(0, order.mediatorCommission ?? 0),
        0,
      ),
    [orders],
  );

  const canSubmitForOrder = (order: OrderSubmission): boolean => {
    if (!currentMediator) return false;
    const isCreator = order.userId === currentMediator.id;
    const isAssignedMediator =
      order.mediatorName.trim().toLowerCase() ===
      currentMediator.name.trim().toLowerCase();
    return isCreator || isAssignedMediator;
  };

  const handleSendReminder = async (order: OrderSubmission) => {
    if (remindingId) return;
    setRemindingId(order.id);
    try {
      const res = await sendOverdueReviewReminder(order.id, {
        includeVoiceCall,
      });
      setToastTone('success');
      setToast(`${res.message} (#${order.orderId || order.id.slice(-6)})`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      void queryClient.invalidateQueries({
        queryKey: ['orders', 'mediator', 'overdue-reviews'],
      });
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to send reminder.',
      );
    } finally {
      setRemindingId(null);
    }
  };

  const desktopColumns: TableColumn<OrderSubmission>[] = [
    {
      key: 'product',
      header: 'Product',
      render: (row) => {
        const prod = productById.get(row.productId);
        const { productName, productImage, brandName } =
          resolveOrderDisplayProduct(row, prod);
        return (
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={productImage || DEFAULT_PRODUCT_IMAGE}
              alt={productName}
              loading="lazy"
              decoding="async"
              className="sv-deal-thumb"
            />
            <div className="flex flex-col min-w-0">
              <span className="sv-body font-semibold text-ink truncate">
                {productName}
              </span>
              <span className="sv-label text-ink-secondary truncate">
                {brandName} · #{row.orderId || row.id.slice(-6)}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: 'reviewer',
      header: 'Reviewer',
      render: (row) => (
        <div className="flex flex-col min-w-0">
          <span className="sv-body font-medium text-ink truncate">
            {row.reviewerProfileName || row.forUserName || 'Member'}
          </span>
          <span className="sv-micro text-ink-secondary tabular-nums">
            Order: {row.orderDate || row.submittedAt.slice(0, 10)}
          </span>
        </div>
      ),
    },
    {
      key: 'overdue',
      header: 'Days Overdue',
      render: (row) => {
        const days = row.daysOverdue ?? 1;
        return (
          <Chip tone={days >= 3 ? 'danger' : 'orange'}>
            {days} {days === 1 ? 'Day' : 'Days'} Overdue
          </Chip>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div className="flex flex-col gap-1 items-start">
          <Chip tone="warning">Review/Rating Not Submitted</Chip>
          {row.mediatorReminderSentAt && (
            <span className="sv-micro text-ink-tertiary tabular-nums">
              Reminded {row.mediatorReminderSentAt.slice(0, 10)}
              {row.mediatorReminderChannel ? ` · ${row.mediatorReminderChannel}` : ''}
              {row.mediatorReminderCount && row.mediatorReminderCount > 1
                ? ` (${row.mediatorReminderCount}x)`
                : ''}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'commission',
      header: 'Commission',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-bold text-accent tabular-nums">
          {formatINR(row.mediatorCommission ?? 0)}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (row) => (
        <div className="inline-flex items-center gap-2">
          {canSubmitForOrder(row) && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Send className="w-3.5 h-3.5" aria-hidden="true" />}
              onClick={() => setReviewTarget(row)}
            >
              Submit Review/Rating
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={remindingId === row.id}
            leftIcon={<Bell className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={() => void handleSendReminder(row)}
          >
            Send Reminder
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setTrackingOrder(row)}
          >
            Track
          </Button>
        </div>
      ),
    },
  ];

  return (
    <AppShell variant="mediator" title="Pending Reviews">
      <div className="flex flex-col gap-5">
        <header className="sv-page-header">
          <div className="flex flex-col gap-1">
            <span className="sv-micro text-ink-secondary">
              MEDIATOR ACTION QUEUE
            </span>
            <h1 className="sv-h1 text-ink">Pending Reviews</h1>
            <p className="sv-body text-ink-secondary m-0">
              Verified orders past the 10-day escrow wait whose final review or rating proof is still missing.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() => navigate('/mediator/orders')}
          >
            All My Orders
          </Button>
        </header>

        {/* Top Summary KPI Card */}
        <motion.section
          initial={fadeUpInitial}
          animate={fadeUpAnimate}
          transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
          aria-label="Overdue reviews summary"
          className="grid grid-cols-1 sm:grid-cols-2 gap-3"
        >
          <Card className="p-4 flex items-center justify-between gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <span className="sv-micro text-ink-secondary">
                OVERDUE REVIEWS
              </span>
              <div className="flex items-center gap-2">
                <span className="sv-h2 text-ink tabular-nums">
                  Overdue Reviews: {orders.length}{' '}
                  {orders.length === 1 ? 'order' : 'orders'}
                </span>
                {orders.length > 0 && (
                  <Chip tone="danger">Action needed</Chip>
                )}
              </div>
              <span className="sv-label text-ink-secondary">
                10-day window elapsed · upload proof or nudge the reviewer
              </span>
            </div>
            <div className="sv-kpi-icon sv-kpi-icon--warning shrink-0">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
          </Card>

          <Card className="p-4 flex items-center justify-between gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <span className="sv-micro text-ink-secondary">
                PENDING COMMISSION VALUE
              </span>
              <span className="sv-h2 text-accent tabular-nums">
                {formatINR(totalCommissionAtRisk)}
              </span>
              <span className="sv-label text-ink-secondary">
                Unlocks after review/rating proof is approved
              </span>
            </div>
            <div className="sv-kpi-icon sv-kpi-icon--accent shrink-0">
              <IndianRupee className="w-5 h-5" aria-hidden="true" />
            </div>
          </Card>
        </motion.section>

        {/* Search & Call Option Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex-1 min-w-0">
            <Input
              aria-label="Search overdue reviews"
              size="lg"
              type="search"
              leftIcon={
                <Search className="w-4 h-4 text-ink-tertiary" aria-hidden="true" />
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by Order #, reviewer, or product..."
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={includeVoiceCall}
              onClick={() => setIncludeVoiceCall((prev) => !prev)}
              className={`sv-payout-toggle ${includeVoiceCall ? 'sv-payout-toggle--paid' : ''}`.trim()}
            >
              <PhoneCall className="w-4 h-4 text-accent" aria-hidden="true" />
              <span className="sv-label font-medium text-ink">
                AI Call: {includeVoiceCall ? 'ON' : 'OFF'}
              </span>
            </button>

            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => void refetch()}
            >
              Refresh
            </Button>
          </div>
        </div>

        {/* List Content */}
        {ordersLoading ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            <Skeleton variant="card" />
            <Skeleton variant="card" />
            <Skeleton variant="card" />
          </div>
        ) : ordersError ? (
          <EmptyState
            title="Unable to load pending reviews"
            description={
              ordersErrorObj instanceof Error
                ? ordersErrorObj.message
                : 'Please retry loading overdue review submissions.'
            }
            action={{ label: 'Retry', onClick: () => void refetch() }}
          />
        ) : orders.length === 0 ? (
          <EmptyState
            title={
              debouncedSearch.trim()
                ? 'No overdue orders match this search'
                : 'All 10-day reviews are caught up'
            }
            description={
              debouncedSearch.trim()
                ? 'Clear your search query to view all pending reviews.'
                : 'Any verified order past 10 days without a submitted review or rating will appear here automatically.'
            }
            action={
              debouncedSearch.trim()
                ? { label: 'Clear Search', onClick: () => setSearchQuery('') }
                : {
                    label: 'Browse Shop Deals',
                    onClick: () => navigate('/mediator/shop'),
                  }
            }
          />
        ) : (
          <>
            <Table
              ariaLabel="Mediator overdue review submissions"
              columns={desktopColumns}
              rows={orders}
              keyExtractor={(r) => r.id}
            />

            {/* Mobile Stacked Cards */}
            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
              className="sv-mobile-cards"
            >
              {orders.map((row) => {
                const prod = productById.get(row.productId);
                const { productName, productImage, brandName } =
                  resolveOrderDisplayProduct(row, prod);
                const daysOver = row.daysOverdue ?? 1;
                const deadlineDate = row.tenDayDeadlineAt
                  ? row.tenDayDeadlineAt.slice(0, 10)
                  : row.orderDate;

                return (
                  <Card
                    key={row.id}
                    className="p-4 flex flex-col gap-3 overflow-hidden"
                  >
                    <div className="flex items-start gap-3">
                      <img
                        src={productImage || DEFAULT_PRODUCT_IMAGE}
                        alt={productName}
                        loading="lazy"
                        decoding="async"
                        className="sv-deal-thumb"
                      />
                      <div className="flex flex-col flex-1 min-w-0 gap-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="sv-body font-semibold text-ink line-clamp-2">
                            {productName}
                          </span>
                          <Chip tone={daysOver >= 3 ? 'danger' : 'orange'}>
                            {daysOver}d Overdue
                          </Chip>
                        </div>
                        <span className="sv-micro text-ink-secondary">
                          {brandName} · #{row.orderId || row.id.slice(-6)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 py-2 border-t border-b border-line">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="sv-micro text-ink-secondary">
                          REVIEWER
                        </span>
                        <span className="sv-body font-medium text-ink truncate">
                          {row.reviewerProfileName || row.forUserName || 'Member'}
                        </span>
                        <span className="sv-micro text-ink-tertiary tabular-nums">
                          Due: {deadlineDate}
                        </span>
                      </div>
                      <div className="flex flex-col items-end gap-0.5">
                        <span className="sv-micro text-ink-secondary">
                          COMMISSION
                        </span>
                        <span className="sv-body font-bold text-accent tabular-nums">
                          {formatINR(row.mediatorCommission ?? 0)}
                        </span>
                        <span className="sv-micro text-ink-secondary tabular-nums">
                          Order {formatINR(row.orderAmount)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-col gap-1 items-start">
                        <Chip tone="warning">Review/Rating Not Submitted</Chip>
                        {row.mediatorReminderSentAt && (
                          <span className="sv-micro text-ink-tertiary tabular-nums">
                            Reminded {row.mediatorReminderSentAt.slice(0, 10)}
                            {row.mediatorReminderChannel
                              ? ` · ${row.mediatorReminderChannel}`
                              : ''}
                            {row.mediatorReminderCount && row.mediatorReminderCount > 1
                              ? ` (${row.mediatorReminderCount}x)`
                              : ''}
                          </span>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setTrackingOrder(row)}
                      >
                        Track
                      </Button>
                    </div>

                    <div className="flex flex-col gap-2">
                      {canSubmitForOrder(row) && (
                        <Button
                          type="button"
                          variant="primary"
                          size="md"
                          fullWidth
                          leftIcon={
                            <Send className="w-4 h-4" aria-hidden="true" />
                          }
                          onClick={() => setReviewTarget(row)}
                        >
                          Submit Review/Rating
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        fullWidth
                        loading={remindingId === row.id}
                        leftIcon={
                          <Bell className="w-4 h-4" aria-hidden="true" />
                        }
                        onClick={() => void handleSendReminder(row)}
                      >
                        Send Reminder
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </motion.div>
          </>
        )}
      </div>

      <DealDetailModal
        open={Boolean(trackingOrder)}
        onClose={() => setTrackingOrder(null)}
        order={trackingOrder}
        product={
          trackingOrder ? productById.get(trackingOrder.productId) : undefined
        }
        viewerRole="mediator"
      />

      {reviewTarget && (
        <Suspense fallback={null}>
          <SubmitReviewSheet
            order={reviewTarget}
            product={productById.get(reviewTarget.productId)}
            onClose={() => setReviewTarget(null)}
            onSubmitted={(_updated, msg) => {
              setToastTone('success');
              setToast(msg);
              setReviewTarget(null);
              void queryClient.invalidateQueries({
                queryKey: ['orders', 'mediator', 'overdue-reviews'],
              });
              void queryClient.invalidateQueries({
                queryKey: queryKeys.mediatorOrders,
              });
            }}
          />
        </Suspense>
      )}

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AppShell>
  );
}
