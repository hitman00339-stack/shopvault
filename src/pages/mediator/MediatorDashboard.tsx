import { lazy, Suspense, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  IndianRupee,
  Lock,
  Plus,
  Scale,
  Wallet,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { DealDetailModal } from '../../components/admin/DealDetailModal';
import { Button, Card, Chip, EmptyState, Skeleton, Toast } from '../../components/ui';
import {
  DEFAULT_PRODUCT_IMAGE,
  type OrderSubmission,
  type Product,
} from '../../data/products';
import {
  deriveEscrowOrderState,
  fetchMediatorOrders,
  fetchMediatorOverdueReviews,
  fetchMediatorProducts,
} from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { queryKeys } from '../../lib/queryClient';
import { formatINR } from '../../lib/utils';

const BuyNowSheet = lazy(() =>
  import('../../components/shop/BuyNowSheet').then((m) => ({
    default: m.BuyNowSheet,
  })),
);

export function MediatorDashboard() {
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

  const { data: overdueOrders = [] } = useQuery({
    queryKey: queryKeys.mediatorOverdueReviews({}),
    queryFn: () => fetchMediatorOverdueReviews(),
  });

  const loading = ordersLoading || productsLoading;

  const [orderSheetOpen, setOrderSheetOpen] = useState(false);
  const [inspectOrder, setInspectOrder] = useState<OrderSubmission | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const normalDeals = useMemo(
    () =>
      products.filter(
        (p) => p.catalogType !== 'FIXED' && p.pricingMode !== 'REQUEST',
      ),
    [products],
  );

  const productById = useMemo(
    () =>
      products.reduce<Record<string, Product>>((acc, p) => {
        acc[p.id] = p;
        return acc;
      }, {}),
    [products],
  );

  const assignedOrders = useMemo(() => {
    if (!currentMediator) return [];
    const cleanName = currentMediator.name.trim().toLowerCase();
    return orders.filter(
      (o) =>
        o.userId === currentMediator.id ||
        o.mediatorName.trim().toLowerCase() === cleanName,
    );
  }, [orders, currentMediator]);

  const userQueueOrders = useMemo(() => {
    if (!currentMediator) return [];
    return assignedOrders.filter(
      (o) =>
        (o.createdByRole ?? 'user').toLowerCase() !== 'mediator' &&
        o.userId !== currentMediator.id,
    );
  }, [assignedOrders, currentMediator]);

  const stats = useMemo(() => {
    let totalEarned = 0;
    let pendingCommission = 0;
    let ordersVerified = 0;

    for (const o of assignedOrders) {
      const commission = o.mediatorCommission ?? 0;
      const isPaid =
        o.mediatorPayoutStatus === 'PAID' ||
        o.payoutStatus === 'COMMISSION_PAID';
      if (isPaid) {
        totalEarned += commission;
      } else if (o.adminVerificationStatus !== 'REJECTED') {
        pendingCommission += commission;
      }
      if (o.mediatorVerification.status === 'verified') {
        ordersVerified += 1;
      }
    }

    const pendingQueueCount = userQueueOrders.filter(
      (o) => o.mediatorVerification.status === 'pending',
    ).length;

    return {
      totalEarned,
      pendingCommission,
      ordersVerified,
      pendingQueueCount,
    };
  }, [assignedOrders, userQueueOrders]);

  const recentOrders = useMemo(
    () => assignedOrders.slice(0, 5),
    [assignedOrders],
  );

  const mediatorDisplayName = currentMediator?.name?.trim() || 'Mediator';

  return (
    <AppShell variant="mediator" title="Mediator Dashboard">
      <div className="flex flex-col gap-4 pb-20 md:pb-8">
        {/* Top Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="sv-micro text-ink-secondary">Mediator Overview</span>
            <h1 className="sv-h1 font-bold text-ink truncate">
              Welcome back, {mediatorDisplayName}
            </h1>
          </div>
          <Chip tone={stats.pendingQueueCount > 0 ? 'warning' : 'success'}>
            {stats.pendingQueueCount > 0
              ? `${stats.pendingQueueCount} waiting verification`
              : 'Queue caught up'}
          </Chip>
        </header>

        {/* 3 Summary KPI Cards */}
        {loading ? (
          <section
            aria-busy="true"
            aria-label="Loading mediator summary"
            className="grid grid-cols-1 sm:grid-cols-3 gap-3"
          >
            {[0, 1, 2].map((idx) => (
              <Card key={idx} className="p-4 flex flex-col gap-3">
                <Skeleton variant="text" />
                <Skeleton variant="heading" />
              </Card>
            ))}
          </section>
        ) : ordersError ? (
          <EmptyState
            title="Unable to load mediator summary"
            description="We could not reach the server to load your orders."
            action={{
              label: 'Retry',
              onClick: () => void refetchOrders(),
            }}
          />
        ) : (
          <section
            aria-label="Mediator performance metrics"
            className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-stretch"
          >
            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.28, delay: 0.04 }}
              className="sv-earnings-card"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="sv-earnings-icon">
                  <IndianRupee className="w-5 h-5" aria-hidden="true" />
                </span>
                <span className="sv-earnings-pill">Paid</span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="sv-micro opacity-85">TOTAL EARNED</span>
                <span className="sv-h1 font-bold tabular-nums">
                  {formatINR(stats.totalEarned)}
                </span>
              </div>
            </motion.div>

            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.28, delay: 0.1 }}
              className="flex"
            >
              <Card className="w-full sv-kpi-card p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-kpi-icon-badge sv-kpi-icon-badge--warning">
                    <Wallet className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <Chip tone="warning">Pending</Chip>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="sv-micro text-ink-secondary">
                    PENDING COMMISSION
                  </span>
                  <span className="sv-h1 font-bold text-ink tabular-nums">
                    {formatINR(stats.pendingCommission)}
                  </span>
                </div>
              </Card>
            </motion.div>

            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.28, delay: 0.16 }}
              className="flex"
            >
              <Card className="w-full sv-kpi-card p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-kpi-icon-badge sv-kpi-icon-badge--success">
                    <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <Chip tone="success">Processed</Chip>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="sv-micro text-ink-secondary">
                    ORDERS VERIFIED
                  </span>
                  <span className="sv-h1 font-bold text-ink tabular-nums">
                    {stats.ordersVerified}
                  </span>
                </div>
              </Card>
            </motion.div>
          </section>
        )}

        {/* Quick Actions */}
        <motion.section
          initial={fadeUpInitial}
          animate={fadeUpAnimate}
          transition={{ duration: 0.28, delay: 0.22 }}
          aria-label="Quick actions"
          className="flex flex-col gap-2"
        >
          <h2 className="sv-h2 text-ink">Quick Actions</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Button
              type="button"
              variant="primary"
              size="lg"
              fullWidth
              leftIcon={<Plus className="w-5 h-5" aria-hidden="true" />}
              rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
              onClick={() => navigate('/mediator/shop')}
              className="justify-between sv-btn-lift"
            >
              Place New Order
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="lg"
              fullWidth
              leftIcon={<Lock className="w-5 h-5 text-accent" aria-hidden="true" />}
              rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
              onClick={() => navigate('/mediator/fixed-store')}
              className="justify-between sv-btn-lift"
            >
              Fixed Store
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="lg"
              fullWidth
              leftIcon={<Scale className="w-5 h-5 text-accent" aria-hidden="true" />}
              rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
              onClick={() => navigate('/mediator/queue')}
              className="justify-between sv-btn-lift"
            >
              Verify Queue ({stats.pendingQueueCount})
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="lg"
              fullWidth
              leftIcon={<AlertTriangle className="w-5 h-5 text-warning" aria-hidden="true" />}
              rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
              onClick={() => navigate('/mediator/overdue-reviews')}
              className="justify-between sv-btn-lift"
            >
              Pending Reviews ({overdueOrders.length})
            </Button>
          </div>
        </motion.section>

        {/* Recent 5 Orders Mini-List */}
        <motion.section
          initial={fadeUpInitial}
          animate={fadeUpAnimate}
          transition={{ duration: 0.28, delay: 0.28 }}
          aria-label="Recent 5 orders"
          className="flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="sv-h2 text-ink">Recent Orders</h2>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
              onClick={() => navigate('/mediator/orders')}
            >
              View All
            </Button>
          </div>

          {recentOrders.length === 0 ? (
            <EmptyState
              title="No mediator orders yet"
              description="Orders you place or verify will appear here with live commission status."
              action={{
                label: 'Browse Deals',
                onClick: () => navigate('/mediator/shop'),
              }}
            />
          ) : (
            <Card className="p-0 overflow-hidden divide-y divide-line">
              {recentOrders.map((order) => {
                const product = productById[order.productId];
                const escrow = deriveEscrowOrderState(order);
                const isPaid =
                  order.mediatorPayoutStatus === 'PAID' ||
                  order.payoutStatus === 'COMMISSION_PAID';
                return (
                  <div
                    key={order.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setInspectOrder(order)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setInspectOrder(order);
                      }
                    }}
                    className="p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer hover:bg-canvas transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="sv-ledger-thumb shrink-0">
                        <img
                          src={product?.imageUrl ?? DEFAULT_PRODUCT_IMAGE}
                          alt={product?.name ?? 'Product'}
                          loading="lazy"
                          decoding="async"
                        />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="sv-body font-semibold text-ink truncate">
                          {product?.name ?? 'Shop Product'}
                        </span>
                        <span className="sv-micro text-ink-secondary flex items-center gap-1.5 tabular-nums">
                          <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>
                            #{order.orderId || order.id.slice(-6)} · {order.orderDate}
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
                      <span className="sv-label font-bold text-accent tabular-nums">
                        +{formatINR(order.mediatorCommission ?? 0)}
                      </span>
                      <Chip tone={escrow.tone}>{escrow.label}</Chip>
                      <Chip tone={isPaid ? 'success' : 'neutral'}>
                        {isPaid ? 'Paid' : 'Unpaid'}
                      </Chip>
                      <ClipboardCheck
                        className="w-4 h-4 text-ink-tertiary hidden sm:inline"
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                );
              })}
            </Card>
          )}
        </motion.section>
      </div>

      {orderSheetOpen && (
        <Suspense fallback={null}>
          <BuyNowSheet
            open={orderSheetOpen}
            product={null}
            products={normalDeals}
            onClose={() => setOrderSheetOpen(false)}
            onSubmitted={(created, msg) => {
              queryClient.setQueryData<OrderSubmission[]>(
                queryKeys.mediatorOrders,
                (prev = []) => [created, ...prev],
              );
              setToast(msg);
            }}
          />
        </Suspense>
      )}

      <DealDetailModal
        open={Boolean(inspectOrder)}
        onClose={() => setInspectOrder(null)}
        order={inspectOrder}
        product={inspectOrder ? productById[inspectOrder.productId] : undefined}
        viewerRole="mediator"
      />

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
