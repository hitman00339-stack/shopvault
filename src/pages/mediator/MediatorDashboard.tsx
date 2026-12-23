import { useMemo, useState } from 'react';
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
  PackageCheck,
  Plus,
  Scale,
  Sparkles,
  Tag,
  Target,
  Wallet,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { DealDetailModal } from '../../components/admin/DealDetailModal';
import {
  AnimatedNumber,
  AuroraMeshBackground,
  BentoStagger,
  BentoTile,
  MiniSparkline,
  MorphingCTA,
  SplitTextReveal,
  TiltCard,
} from '../../components/motion';
import { BuyNowSheet } from '../../components/shop/BuyNowSheet';
import { FixedStoreBanner } from '../../components/shop/FixedStoreDiscovery';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Skeleton,
  Toast,
  type ChipTone,
} from '../../components/ui';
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
  fetchMediatorProductsPaginated,
  fetchMyPriceRequests,
} from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { queryKeys } from '../../lib/queryClient';
import { formatINR } from '../../lib/utils';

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
    queryKey: [...queryKeys.mediatorProducts, 'normal'],
    queryFn: () => fetchMediatorProducts({ take: 100, catalogType: 'NORMAL' }),
  });

  const { data: overdueOrders = [] } = useQuery({
    queryKey: queryKeys.mediatorOverdueReviews({}),
    queryFn: () => fetchMediatorOverdueReviews(),
  });

  const { data: fixedCountData } = useQuery({
    queryKey: [...queryKeys.mediatorProducts, 'fixed-count'],
    queryFn: () =>
      fetchMediatorProductsPaginated({ page: 1, limit: 1, catalogType: 'FIXED' }),
  });

  const { data: myPriceRequests = [] } = useQuery({
    queryKey: queryKeys.myPriceRequests,
    queryFn: () => fetchMyPriceRequests({ take: 100 }),
  });

  const fixedCount = fixedCountData?.total ?? 0;
  const quotedRequestsCount = useMemo(
    () => myPriceRequests.filter((r) => r.status === 'QUOTED').length,
    [myPriceRequests],
  );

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

    const chronological = [...assignedOrders].sort(
      (a, b) =>
        new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime(),
    );
    const earnedSeries: number[] = [];
    const pendingSeries: number[] = [];
    const verifiedSeries: number[] = [];
    let runEarned = 0;
    let runPending = 0;
    let runVerified = 0;

    for (const o of chronological) {
      const commission = o.mediatorCommission ?? 0;
      const isPaid =
        o.mediatorPayoutStatus === 'PAID' ||
        o.payoutStatus === 'COMMISSION_PAID';
      if (isPaid) {
        totalEarned += commission;
        runEarned += commission;
      } else if (o.adminVerificationStatus !== 'REJECTED') {
        pendingCommission += commission;
        runPending += commission;
      }
      if (o.mediatorVerification.status === 'verified') {
        ordersVerified += 1;
        runVerified += 1;
      }
      earnedSeries.push(runEarned);
      pendingSeries.push(runPending);
      verifiedSeries.push(runVerified);
    }

    const pendingQueueCount = userQueueOrders.filter(
      (o) => o.mediatorVerification.status === 'pending',
    ).length;

    return {
      totalEarned,
      pendingCommission,
      ordersVerified,
      pendingQueueCount,
      earnedSparkline:
        earnedSeries.length >= 2
          ? earnedSeries.slice(-8)
          : [0, Math.max(totalEarned, 0)],
      pendingSparkline:
        pendingSeries.length >= 2
          ? pendingSeries.slice(-8)
          : [0, Math.max(pendingCommission, 0)],
      verifiedSparkline:
        verifiedSeries.length >= 2
          ? verifiedSeries.slice(-8)
          : [0, Math.max(ordersVerified, 0)],
    };
  }, [assignedOrders, userQueueOrders]);

  const recentOrders = useMemo(
    () => assignedOrders.slice(0, 5),
    [assignedOrders],
  );

  const handlePlaceOrderForUser = () => {
    if (normalDeals.length === 0) {
      navigate('/mediator/shop');
      return;
    }
    setOrderSheetOpen(true);
  };

  const quickActions = [
    {
      key: 'place-order',
      label: 'Place Order for User',
      caption: 'Submit normal deal order',
      toneClass: 'sv-bento-action--accent',
      iconClass: 'sv-task-icon--order',
      icon: <Plus className="w-5 h-5" aria-hidden="true" />,
      badge: normalDeals.length > 0 ? `${normalDeals.length} live` : undefined,
      badgeTone: 'success' as ChipTone,
      onClick: handlePlaceOrderForUser,
    },
    {
      key: 'fixed-store',
      label: 'Fixed Store',
      caption: 'Price on Request catalog',
      toneClass: 'sv-bento-action--accent',
      iconClass: 'sv-task-icon--order',
      icon: <Target className="w-5 h-5" aria-hidden="true" />,
      badge:
        quotedRequestsCount > 0
          ? `${quotedRequestsCount} quoted`
          : fixedCount > 0
            ? `${fixedCount} items`
            : undefined,
      badgeTone: (quotedRequestsCount > 0 ? 'purple' : 'info') as ChipTone,
      onClick: () => navigate('/mediator/fixed-store'),
    },
    {
      key: 'verify-queue',
      label: 'Verify Queue',
      caption: 'Approve user submissions',
      toneClass: 'sv-bento-action--info',
      iconClass: 'sv-task-icon--deals',
      icon: <Scale className="w-5 h-5" aria-hidden="true" />,
      badge:
        stats.pendingQueueCount > 0
          ? `${stats.pendingQueueCount} pending`
          : 'All clear',
      badgeTone: (stats.pendingQueueCount > 0 ? 'warning' : 'success') as ChipTone,
      onClick: () => navigate('/mediator/queue'),
    },
    {
      key: 'pending-reviews',
      label: 'Pending Reviews',
      caption: 'Follow up overdue proofs',
      toneClass: 'sv-bento-action--warning',
      iconClass: 'sv-task-icon--rewards',
      icon: <AlertTriangle className="w-5 h-5" aria-hidden="true" />,
      badge:
        overdueOrders.length > 0 ? `${overdueOrders.length} overdue` : 'Clear',
      badgeTone: (overdueOrders.length > 0 ? 'warning' : 'success') as ChipTone,
      onClick: () => navigate('/mediator/overdue-reviews'),
    },
  ];

  const mediatorDisplayName = currentMediator?.name?.trim() || 'Mediator';

  return (
    <AppShell variant="mediator" title="Mediator Dashboard">
      <AuroraMeshBackground className="relative">
      <div className="flex flex-col gap-5 sv-dashboard-pb">
        {/* Hero Greeting + Quick Chips */}
        <header className="sv-hero-aurora flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <span className="sv-micro text-ink-secondary inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                <span>Mediator Overview</span>
              </span>
              <h1 className="sv-h1 font-bold sv-gradient-title truncate m-0">
                Welcome back, {mediatorDisplayName}
              </h1>
            </div>
            <Chip tone={stats.pendingQueueCount > 0 ? 'warning' : 'success'}>
              {stats.pendingQueueCount > 0
                ? `${stats.pendingQueueCount} waiting verification`
                : 'Queue caught up'}
            </Chip>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <MorphingCTA
              stateKey="mediator-place-order"
              label="+ Place Order for User"
              loadingLabel="Opening..."
              icon={<Plus className="w-4 h-4" aria-hidden="true" />}
              variant="primary"
              size="md"
              fullWidth={false}
              disabled={productsLoading && normalDeals.length === 0}
              onClick={handlePlaceOrderForUser}
              className="rounded-full sv-btn-lift"
            />
            <Button
              type="button"
              variant="secondary"
              size="md"
              leftIcon={<Tag className="w-4 h-4 text-accent" aria-hidden="true" />}
              onClick={() => navigate('/mediator/shop')}
              className="rounded-full"
            >
              Shop Deals{normalDeals.length > 0 ? ` (${normalDeals.length})` : ''}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              leftIcon={<Target className="w-4 h-4 text-accent" aria-hidden="true" />}
              onClick={() => navigate('/mediator/fixed-store')}
              className="rounded-full"
            >
              Fixed Store{fixedCount > 0 ? ` (${fixedCount})` : ''}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              leftIcon={<PackageCheck className="w-4 h-4 text-ink-secondary" aria-hidden="true" />}
              onClick={() => navigate('/mediator/orders')}
              className="rounded-full"
            >
              My Orders
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              leftIcon={<AlertTriangle className="w-4 h-4 text-warning" aria-hidden="true" />}
              onClick={() => navigate('/mediator/overdue-reviews')}
              className="rounded-full"
            >
              Pending Reviews ({overdueOrders.length})
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              leftIcon={<Scale className="w-4 h-4 text-accent" aria-hidden="true" />}
              onClick={() => navigate('/mediator/queue')}
              className="rounded-full"
            >
              Verify Queue ({stats.pendingQueueCount})
            </Button>
          </div>
        </header>

        {/* Prominent Fixed Store Banner */}
        <FixedStoreBanner
          to="/mediator/fixed-store"
          availableCount={fixedCount}
          quotesCount={quotedRequestsCount}
        />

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
              className="flex"
            >
              <TiltCard className="w-full h-full flex">
                <div className="sv-earnings-card w-full">
                  <div className="flex items-center justify-between gap-2">
                    <span className="sv-earnings-icon">
                      <IndianRupee className="w-5 h-5" aria-hidden="true" />
                    </span>
                    <div className="flex items-center gap-2">
                      <MiniSparkline points={stats.earnedSparkline} />
                      <span className="sv-earnings-pill">Paid</span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="sv-micro opacity-85">TOTAL EARNED</span>
                    <span className="sv-h1 font-bold tabular-nums">
                      <AnimatedNumber value={stats.totalEarned} format="inr" />
                    </span>
                  </div>
                </div>
              </TiltCard>
            </motion.div>

            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.28, delay: 0.1 }}
              className="flex"
            >
              <TiltCard className="w-full h-full flex">
                <Card className="w-full sv-kpi-card p-4 flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="sv-kpi-icon-badge sv-kpi-icon-badge--warning">
                      <Wallet className="w-5 h-5" aria-hidden="true" />
                    </span>
                    <div className="flex items-center gap-2 text-warning">
                      <MiniSparkline points={stats.pendingSparkline} />
                      <Chip tone="warning">Pending</Chip>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="sv-micro text-ink-secondary">
                      PENDING COMMISSION
                    </span>
                    <span className="sv-h1 font-bold text-ink tabular-nums">
                      <AnimatedNumber
                        value={stats.pendingCommission}
                        format="inr"
                      />
                    </span>
                  </div>
                </Card>
              </TiltCard>
            </motion.div>

            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.28, delay: 0.16 }}
              className="flex"
            >
              <TiltCard className="w-full h-full flex">
                <Card className="w-full sv-kpi-card p-4 flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="sv-kpi-icon-badge sv-kpi-icon-badge--success">
                      <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                    </span>
                    <div className="flex items-center gap-2 text-success">
                      <MiniSparkline points={stats.verifiedSparkline} />
                      <Chip tone="success">Processed</Chip>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="sv-micro text-ink-secondary">
                      ORDERS VERIFIED
                    </span>
                    <span className="sv-h1 font-bold text-ink tabular-nums">
                      <AnimatedNumber
                        value={stats.ordersVerified}
                        format="integer"
                      />
                    </span>
                  </div>
                </Card>
              </TiltCard>
            </motion.div>
          </section>
        )}

        {/* Quick Actions Bento Grid */}
        <section aria-label="Quick actions" className="flex flex-col gap-3">
          <SplitTextReveal text="Quick Actions" as="h2" className="sv-h2 text-ink m-0" />
          <BentoStagger className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {quickActions.map((action) => (
              <BentoTile key={action.key} className="flex">
                <button
                  type="button"
                  onClick={action.onClick}
                  className={`sv-bento-action ${action.toneClass}`}
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className={`sv-task-icon ${action.iconClass}`}>
                      {action.icon}
                    </span>
                    {action.badge && (
                      <Chip tone={action.badgeTone ?? 'neutral'}>
                        {action.badge}
                      </Chip>
                    )}
                  </div>
                  <div className="flex flex-col gap-0.5 min-w-0 w-full">
                    <span className="sv-body font-semibold text-ink">
                      {action.label}
                    </span>
                    <span className="sv-micro text-ink-secondary truncate">
                      {action.caption}
                    </span>
                  </div>
                </button>
              </BentoTile>
            ))}
          </BentoStagger>
        </section>

        {/* Recent 5 Orders Mini-List */}
        <motion.section
          initial={fadeUpInitial}
          animate={fadeUpAnimate}
          transition={{ duration: 0.28, delay: 0.24 }}
          aria-label="Recent 5 orders"
          className="flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <SplitTextReveal text="Recent Orders" as="h2" className="sv-h2 text-ink m-0" />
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
      </AuroraMeshBackground>

      <BuyNowSheet
        open={orderSheetOpen}
        product={null}
        products={normalDeals}
        onClose={() => setOrderSheetOpen(false)}
        onSubmitted={(created, msg) => {
          queryClient.setQueryData<OrderSubmission[]>(
            queryKeys.mediatorOrders,
            (prev = []) => [created, ...prev.filter((o) => o.id !== created.id)],
          );
          void queryClient.invalidateQueries({
            queryKey: queryKeys.mediatorOrders,
          });
          void queryClient.invalidateQueries({
            queryKey: queryKeys.mediatorProducts,
          });
          setToast(msg);
        }}
      />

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
