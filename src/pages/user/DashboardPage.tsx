import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Clock,
  Headphones,
  PackageCheck,
  Plus,
  Search,
  Share2,
  ShoppingBag,
  Sparkles,
  Target,
  Wallet,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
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
import { FixedStoreBanner } from '../../components/shop/FixedStoreDiscovery';
import {
  OrderTrackingSearchBar,
  OrderTrackingSheet,
} from '../../components/shop/OrderTrackingSheet';
import { ProductCard } from '../../components/shop/ProductCard';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
  Skeleton,
  Table,
  Toast,
  type ChipTone,
  type TableColumn,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import {
  DEFAULT_PRODUCT_IMAGE,
  withQuotedOrderPricing,
  type OrderStatus,
  type OrderSubmission,
  type Product,
} from '../../data/products';
import {
  deriveEscrowOrderState,
  fetchMyPriceRequests,
  fetchProducts,
  fetchProductsPaginated,
  fetchUserOrders,
  loadSavedProductIds,
  recordRecentProductId,
  toggleSavedProductId,
  trackOrderById,
  type OrderTrackingResponse,
} from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useDebounce } from '../../lib/useDebounce';
import {
  calculateOrderFinances,
  resolveOrderDisplayProduct,
} from '../../lib/utils';

const BuyNowSheet = lazy(() =>
  import('../../components/shop/BuyNowSheet').then((m) => ({
    default: m.BuyNowSheet,
  })),
);

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatINRDecimals(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

function orderStatusTone(status: OrderStatus): ChipTone {
  switch (status) {
    case 'pending':
      return 'warning';
    case 'approved':
      return 'success';
    case 'rejected':
      return 'danger';
  }
}

function orderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'pending':
      return 'Pending';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
  }
}

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
  });
}

type HistoryStatusFilter = 'all' | OrderStatus;

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const shouldReduceMotion = useReducedMotion();

  const { data: products = [], isLoading: productsLoading } = useQuery({
    queryKey: [...queryKeys.products, 'normal'],
    queryFn: () => fetchProducts({ take: 100, catalogType: 'NORMAL' }),
  });

  const { data: orders = [], isLoading: ordersLoading } = useQuery({
    queryKey: queryKeys.userOrders,
    queryFn: () => fetchUserOrders({ take: 100 }),
  });

  const { data: fixedCountData } = useQuery({
    queryKey: [...queryKeys.products, 'fixed-count'],
    queryFn: () => fetchProductsPaginated({ page: 1, limit: 1, catalogType: 'FIXED' }),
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

  const loading = productsLoading || ordersLoading;

  const [savedIds, setSavedIds] = useState<string[]>(() =>
    loadSavedProductIds(),
  );
  const [historyQuery, setHistoryQuery] = useState('');
  const debouncedHistoryQuery = useDebounce(historyQuery, 300);
  const [historyStatus, setHistoryStatus] =
    useState<HistoryStatusFilter>('all');
  const [buyProduct, setBuyProduct] = useState<Product | null>(null);
  const [hasOpenedBuy, setHasOpenedBuy] = useState(false);
  const [trackSheetOpen, setTrackSheetOpen] = useState(false);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingResult, setTrackingResult] =
    useState<OrderTrackingResponse | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');
  const [carouselPaused, setCarouselPaused] = useState(false);
  const carouselRef = useRef<HTMLDivElement>(null);

  const firstName = user?.name?.trim().split(/\s+/)[0] || 'Member';
  const greeting = getTimeGreeting();

  const fadeUpInitial = shouldReduceMotion
    ? { opacity: 0 }
    : { opacity: 0, y: 16 };
  const fadeUpAnimate = shouldReduceMotion
    ? { opacity: 1 }
    : { opacity: 1, y: 0 };

  const productById = useMemo(() => {
    return products.reduce<Record<string, Product>>((acc, p) => {
      acc[p.id] = p;
      return acc;
    }, {});
  }, [products]);

  const activeDeals = useMemo(
    () =>
      products.filter(
        (p) =>
          p.status === 'active' &&
          p.available > 0 &&
          p.catalogType !== 'FIXED' &&
          p.pricingMode !== 'REQUEST',
      ),
    [products],
  );

  const featuredDeals = useMemo(() => activeDeals.slice(0, 6), [activeDeals]);

  useEffect(() => {
    if (shouldReduceMotion || carouselPaused || featuredDeals.length <= 1) {
      return;
    }
    const timer = window.setInterval(() => {
      const track = carouselRef.current;
      if (!track || track.scrollWidth <= track.clientWidth + 8) return;
      const firstItem = track.firstElementChild as HTMLElement | null;
      const step = firstItem ? firstItem.getBoundingClientRect().width + 16 : 280;
      const maxScroll = track.scrollWidth - track.clientWidth;
      if (track.scrollLeft >= maxScroll - 12) {
        track.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        track.scrollBy({ left: step, behavior: 'smooth' });
      }
    }, 4200);
    return () => window.clearInterval(timer);
  }, [shouldReduceMotion, carouselPaused, featuredDeals.length]);

  const stats = useMemo(() => {
    let paidEarnings = 0;
    let pendingPayoutAmount = 0;
    let pendingReviews = 0;
    let paidCount = 0;
    let refundForms = 0;
    let refillReq = 0;
    let approved = 0;
    let rejected = 0;

    const chronological = [...orders].sort(
      (a, b) =>
        new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime(),
    );
    const earningsSeries: number[] = [];
    const ordersSeries: number[] = [];
    let runningPaid = 0;

    for (const order of chronological) {
      const prod = withQuotedOrderPricing(
        order,
        productById[order.productId] ?? order.product,
      );
      const userPayout = calculateOrderFinances(
        order,
        prod,
        order.mediatorCommission ?? 0,
      ).userPayout;
      const isPaid =
        order.userPayoutStatus === 'PAID' ||
        order.payoutStatus === 'PAID_TO_USER';
      const isRejected =
        order.adminVerificationStatus === 'REJECTED' ||
        order.status === 'rejected' ||
        order.refundStatus === 'APPROVED';

      if (isPaid) {
        paidCount += 1;
        paidEarnings += userPayout;
        runningPaid += userPayout;
      } else if (!isRejected) {
        pendingPayoutAmount += userPayout;
      }

      if (deriveEscrowOrderState(order).canSubmitReview) {
        pendingReviews += 1;
      }

      if (order.refundStatus && order.refundStatus !== 'NONE') {
        refundForms += 1;
      }
      if (
        order.reviewApprovalStatus === 'REJECTED' ||
        order.mediatorVerification?.status === 'rejected'
      ) {
        refillReq += 1;
      }
      if (order.reviewApprovalStatus === 'APPROVED' || order.status === 'approved') {
        approved += 1;
      }
      if (
        order.adminVerificationStatus === 'REJECTED' ||
        order.status === 'rejected'
      ) {
        rejected += 1;
      }

      earningsSeries.push(runningPaid);
      ordersSeries.push(ordersSeries.length + 1);
    }

    const total = orders.length;
    const progressPct = total > 0 ? Math.round((approved / total) * 100) : 0;

    return {
      filled: total,
      paid: paidCount,
      paidEarnings,
      pendingPayoutAmount,
      pendingReviews,
      refundForms,
      refillReq,
      approved,
      rejected,
      total,
      progressPct,
      earningsSparkline:
        earningsSeries.length >= 2
          ? earningsSeries.slice(-8)
          : [0, Math.max(paidEarnings, 0)],
      ordersSparkline:
        ordersSeries.length >= 2
          ? ordersSeries.slice(-8)
          : [0, Math.max(total, 0)],
    };
  }, [orders, productById]);

  const recentOrders = useMemo(() => {
    const q = debouncedHistoryQuery.trim().toLowerCase();
    return orders
      .filter((order) => {
        if (historyStatus !== 'all' && order.status !== historyStatus) {
          return false;
        }
        if (!q) return true;
        const prod = productById[order.productId];
        return (
          (order.orderId || order.id).toLowerCase().includes(q) ||
          (prod?.name ?? '').toLowerCase().includes(q) ||
          (prod?.sourcePlatform ?? '').toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [orders, debouncedHistoryQuery, historyStatus, productById]);

  const handleCreateOrderClick = () => {
    if (activeDeals.length === 0) {
      navigate('/user/discover');
      return;
    }
    setHasOpenedBuy(true);
    setBuyProduct(activeDeals[0]);
  };

  const handleTrackOrder = async (orderIdQuery: string) => {
    setTrackingLoading(true);
    try {
      const result = await trackOrderById(orderIdQuery);
      setTrackSheetOpen(false);
      setTrackingResult(result);
    } catch {
      setToastTone('danger');
      setToast('Order not found. Please check the Order ID.');
    } finally {
      setTrackingLoading(false);
    }
  };

  const handleInviteFriend = async () => {
    const inviteUrl = `${window.location.origin}/signup`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
        setToastTone('success');
        setToast('Invite link copied! Share it with friends.');
        return;
      }
    } catch {
      // Fallback toast below.
    }
    setToastTone('success');
    setToast(`Share link: ${inviteUrl}`);
  };

  const historyColumns: TableColumn<OrderSubmission>[] = [
    {
      key: 'order',
      header: 'ORDER',
      align: 'left',
      render: (row) => {
        const prod = productById[row.productId];
        const { productImage, productName } = resolveOrderDisplayProduct(
          row,
          prod,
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
            <span className="sv-label font-semibold text-ink truncate tabular-nums">
              #{row.orderId || row.id.slice(-6)}
            </span>
          </div>
        );
      },
    },
    {
      key: 'details',
      header: 'DETAILS',
      align: 'left',
      render: (row) => {
        const prod = productById[row.productId];
        const { productName } = resolveOrderDisplayProduct(row, prod);
        return (
          <div className="flex flex-col min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {productName}
            </span>
            <span className="sv-micro text-ink-secondary">
              {(prod?.sourcePlatform ?? row.sourcePlatform ?? row.product?.sourcePlatform) === 'flipkart'
                ? 'Flipkart'
                : 'Amazon'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'dates',
      header: 'DATES',
      align: 'left',
      render: (row) => (
        <div className="flex flex-col">
          <span className="sv-label text-ink tabular-nums">
            {formatShortDate(row.submittedAt)}
          </span>
          <span className="sv-micro text-ink-secondary tabular-nums">
            Due {formatShortDate(row.deadline)}
          </span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'STATUS',
      align: 'left',
      render: (row) => (
        <Chip tone={orderStatusTone(row.status)}>
          {orderStatusLabel(row.status)}
        </Chip>
      ),
    },
    {
      key: 'payout',
      header: 'PAYOUT',
      align: 'right',
      render: (row) => {
        const prod = withQuotedOrderPricing(
          row,
          productById[row.productId] ?? row.product,
        );
        const payout = calculateOrderFinances(
          row,
          prod,
          row.mediatorCommission ?? 0,
        ).userPayout;
        return (
          <span className="sv-label font-semibold text-ink tabular-nums">
            {formatINRDecimals(payout)}
          </span>
        );
      },
    },
    {
      key: 'action',
      header: 'ACTION',
      align: 'right',
      render: () => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/user/orders')}
        >
          View
        </Button>
      ),
    },
  ];

  const quickActions = [
    {
      key: 'place-order',
      label: 'Place Order',
      caption: 'Start a live cashback deal',
      toneClass: 'sv-bento-action--accent',
      iconClass: 'sv-task-icon--order',
      icon: <Plus className="w-5 h-5" aria-hidden="true" />,
      badge: activeDeals.length > 0 ? `${activeDeals.length} live` : undefined,
      badgeTone: 'success' as ChipTone,
      onClick: handleCreateOrderClick,
    },
    {
      key: 'track-order',
      label: 'Track Order',
      caption: 'Instant lookup by Order ID',
      toneClass: 'sv-bento-action--info',
      iconClass: 'sv-task-icon--deals',
      icon: <Search className="w-5 h-5" aria-hidden="true" />,
      onClick: () => setTrackSheetOpen(true),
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
      onClick: () => navigate('/user/fixed-store'),
    },
    {
      key: 'pending-reviews',
      label: 'Pending Reviews',
      caption: 'Submit 10-day review proofs',
      toneClass: 'sv-bento-action--warning',
      iconClass: 'sv-task-icon--rewards',
      icon: <Clock className="w-5 h-5" aria-hidden="true" />,
      badge:
        stats.pendingReviews > 0 ? `${stats.pendingReviews} due` : 'All clear',
      badgeTone: (stats.pendingReviews > 0 ? 'warning' : 'success') as ChipTone,
      onClick: () => navigate('/user/orders'),
    },
    {
      key: 'invite-friend',
      label: 'Invite Friend',
      caption: 'Share ShopVault signup link',
      toneClass: 'sv-bento-action--info',
      iconClass: 'sv-task-icon--deals',
      icon: <Share2 className="w-5 h-5" aria-hidden="true" />,
      onClick: () => void handleInviteFriend(),
    },
    {
      key: 'support',
      label: 'Support',
      caption: 'Help with orders & payouts',
      toneClass: 'sv-bento-action--danger',
      iconClass: 'sv-task-icon--refund',
      icon: <Headphones className="w-5 h-5" aria-hidden="true" />,
      onClick: () => navigate('/user/support'),
    },
  ];

  const statItems = [
    { label: 'Order Form Filled', value: stats.filled },
    { label: 'Paid', value: stats.paid },
    { label: 'Refund Forms', value: stats.refundForms },
    { label: 'Refill Req', value: stats.refillReq },
    { label: 'Approved', value: stats.approved },
    { label: 'Rejected', value: stats.rejected },
  ];

  return (
    <AppShell variant="user" title="Dashboard">
      <AuroraMeshBackground className="relative">
      <div className="sv-shop-container mx-auto flex flex-col gap-5 sv-dashboard-pb">
        {/* Hero Greeting + Quick Chips */}
        <header className="sv-hero-aurora flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <span className="sv-micro text-ink-secondary inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                <span>Member Overview</span>
              </span>
              <h1 className="sv-display font-bold sv-gradient-title m-0">
                {greeting}, {firstName}!
              </h1>
            </div>
            <Chip tone={stats.pendingReviews > 0 ? 'warning' : 'success'}>
              {stats.pendingReviews > 0
                ? `${stats.pendingReviews} review${stats.pendingReviews === 1 ? '' : 's'} ready`
                : 'Account up to date'}
            </Chip>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <MorphingCTA
              stateKey="user-explore-deals"
              label={`Browse Deals · ${activeDeals.length}`}
              icon={<Sparkles className="w-4 h-4" aria-hidden="true" />}
              variant="primary"
              size="md"
              fullWidth={false}
              onClick={() => navigate('/user/discover')}
              className="rounded-full sv-btn-lift"
            />
            <Button
              variant="secondary"
              size="md"
              onClick={handleCreateOrderClick}
              leftIcon={<Plus className="w-4 h-4 text-accent" aria-hidden="true" />}
              className="rounded-full sv-btn-lift"
            >
              Place Order
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => navigate('/user/fixed-store')}
              leftIcon={<Target className="w-4 h-4 text-accent" aria-hidden="true" />}
              className="rounded-full sv-btn-lift"
            >
              Fixed Store{fixedCount > 0 ? ` (${fixedCount})` : ''}
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => navigate('/user/orders')}
              leftIcon={<PackageCheck className="w-4 h-4 text-ink-secondary" aria-hidden="true" />}
              className="rounded-full"
            >
              My Orders
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => setTrackSheetOpen(true)}
              leftIcon={<Search className="w-4 h-4 text-ink-secondary" aria-hidden="true" />}
              className="rounded-full"
            >
              Track Order
            </Button>
          </div>
        </header>

        {/* Status / Alert Pill Strip */}
        <section aria-label="Status alerts" className="sv-alert-strip">
          <button
            type="button"
            onClick={() => navigate('/user/orders')}
            className="sv-alert-pill sv-alert-pill--warning"
          >
            <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Pending review submissions: {stats.pendingReviews}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/user/orders')}
            className="sv-alert-pill sv-alert-pill--info"
          >
            <Wallet className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Payout pending: {formatINRDecimals(stats.pendingPayoutAmount)}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/user/discover')}
            className="sv-alert-pill sv-alert-pill--success"
          >
            <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>New deals: {activeDeals.length}</span>
          </button>
        </section>

        {/* Prominent Fixed Store Banner */}
        <FixedStoreBanner
          to="/user/fixed-store"
          availableCount={fixedCount}
          quotesCount={quotedRequestsCount}
        />

        {/* Top Row: 3 Summary KPI Cards */}
        {loading ? (
          <section
            aria-busy="true"
            aria-label="Loading dashboard metrics"
            className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
          >
            <Card className="lg:col-span-4 rounded-2xl p-5 flex flex-col justify-between gap-4">
              <Skeleton variant="pill" />
              <Skeleton variant="heading" />
            </Card>
            <Card className="lg:col-span-3 rounded-2xl p-5 flex flex-col justify-between gap-4">
              <Skeleton variant="pill" />
              <Skeleton variant="heading" />
              <Skeleton variant="text" />
            </Card>
            <Card className="lg:col-span-5 rounded-2xl p-5 flex flex-col gap-3">
              <Skeleton variant="heading" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <Skeleton key={i} variant="text" />
                ))}
              </div>
            </Card>
          </section>
        ) : (
          <section
            aria-label="Account summary metrics"
            className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
          >
            {/* Card 1: Dark Gradient Earnings Card */}
            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.28, delay: 0.04 }}
              className="lg:col-span-4 flex"
            >
              <TiltCard className="w-full h-full flex">
                <div className="sv-earnings-card w-full">
                  <div className="flex items-center justify-between gap-3">
                    <span className="sv-earnings-icon">
                      <Wallet className="w-6 h-6" aria-hidden="true" />
                    </span>
                    <div className="flex items-center gap-2">
                      <MiniSparkline points={stats.earningsSparkline} />
                      <span className="sv-earnings-pill">Paid</span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="sv-micro opacity-85">EARNINGS</span>
                    <span className="sv-display tabular-nums">
                      <AnimatedNumber
                        value={stats.paidEarnings}
                        format="inr-decimals"
                      />
                    </span>
                  </div>
                </div>
              </TiltCard>
            </motion.div>

            {/* Card 2: Lifetime Orders Card */}
            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.28, delay: 0.1 }}
              className="lg:col-span-3 flex"
            >
              <TiltCard className="w-full h-full flex">
                <Card className="w-full sv-dashboard-card flex flex-col justify-between gap-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="sv-task-icon sv-task-icon--order">
                      <ShoppingBag className="w-5 h-5" aria-hidden="true" />
                    </span>
                    <span className="text-accent">
                      <MiniSparkline points={stats.ordersSparkline} />
                    </span>
                  </div>

                  <div className="flex flex-col gap-2">
                    <span className="sv-micro text-ink-secondary">
                      LIFETIME ORDERS
                    </span>
                    <span className="sv-h1 text-ink tabular-nums">
                      <AnimatedNumber value={stats.total} format="integer" />
                    </span>
                    <div className="flex flex-col gap-1.5">
                      <div
                        className="sv-progress-track"
                        role="progressbar"
                        aria-valuenow={stats.progressPct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label="Approved order ratio"
                      >
                        <div
                          className="sv-progress-fill"
                          style={{ width: `${stats.progressPct}%` }}
                        />
                      </div>
                      <span className="sv-micro text-ink-secondary tabular-nums">
                        {stats.approved} of {stats.total} approved
                      </span>
                    </div>
                  </div>
                </Card>
              </TiltCard>
            </motion.div>

            {/* Card 3: Order Statistics (2x3 Grid) */}
            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.28, delay: 0.16 }}
              className="lg:col-span-5 flex"
            >
              <TiltCard className="w-full h-full flex">
                <Card className="w-full sv-dashboard-card flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="sv-h2 text-ink m-0">Order Statistics</h2>
                    <Chip tone="neutral">{stats.progressPct}% approved</Chip>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {statItems.map((item) => (
                      <div key={item.label} className="sv-stat-tile">
                        <span className="sv-h2 text-ink tabular-nums">
                          <AnimatedNumber value={item.value} format="integer" />
                        </span>
                        <span className="sv-micro text-ink-secondary truncate">
                          {item.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </Card>
              </TiltCard>
            </motion.div>
          </section>
        )}

        {/* Quick Actions Bento Grid (6 Tiles) */}
        <section aria-label="Quick Actions" className="flex flex-col gap-3">
          <SplitTextReveal text="Quick Actions" as="h2" className="sv-h2 text-ink m-0" />
          {loading ? (
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Card key={i} className="rounded-2xl p-4 flex flex-col gap-3">
                  <Skeleton variant="circle" />
                  <Skeleton variant="heading" />
                  <Skeleton variant="text" />
                </Card>
              ))}
            </div>
          ) : (
            <BentoStagger className="grid grid-cols-2 lg:grid-cols-3 gap-3">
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
          )}
        </section>

        {/* Deals For You (Horizontal Auto-Scrolling Carousel, 4–6 Curated Deals) */}
        <motion.section
          initial={fadeUpInitial}
          animate={fadeUpAnimate}
          transition={{ duration: 0.28, delay: 0.22 }}
          aria-label="Deals For You"
          className="flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-3">
            <SplitTextReveal text="Deals For You" as="h2" className="sv-h2 text-ink m-0" />
            <Button
              variant="ghost"
              size="sm"
              rightIcon={<ArrowRight className="w-4 h-4" />}
              onClick={() => navigate('/user/discover')}
            >
              View All
            </Button>
          </div>

          {loading ? (
            <div className="sv-snap-wrap" aria-busy="true">
              <div className="sv-snap-track">
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx} className="sv-product-snap-item">
                    <Card className="rounded-2xl p-4 flex flex-col gap-3">
                      <Skeleton variant="card" />
                      <Skeleton variant="heading" />
                      <Skeleton variant="pill" />
                    </Card>
                  </div>
                ))}
              </div>
            </div>
          ) : featuredDeals.length === 0 ? (
            <EmptyState
              title="No active deals"
              description="New drops will appear here soon."
              action={{
                label: 'Browse shop',
                onClick: () => navigate('/user/discover'),
              }}
            />
          ) : (
            <div
              className="sv-snap-wrap"
              onMouseEnter={() => setCarouselPaused(true)}
              onMouseLeave={() => setCarouselPaused(false)}
              onTouchStart={() => setCarouselPaused(true)}
              onTouchEnd={() => setCarouselPaused(false)}
              onFocusCapture={() => setCarouselPaused(true)}
              onBlurCapture={() => setCarouselPaused(false)}
            >
              <div ref={carouselRef} className="sv-snap-track">
                {featuredDeals.map((product) => (
                  <div key={product.id} className="sv-product-snap-item">
                    <ProductCard
                      product={product}
                      saved={savedIds.includes(product.id)}
                      onToggleSave={(id) =>
                        setSavedIds(toggleSavedProductId(id))
                      }
                      onBuyNow={(p) => {
                        recordRecentProductId(p.id);
                        setHasOpenedBuy(true);
                        setBuyProduct(p);
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </motion.section>

        {/* Recent History Table (with Search & Status Filter on Right) */}
        <section aria-label="Recent History" className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <SplitTextReveal text="Recent History" as="h2" className="sv-h2 text-ink m-0" />

            <div className="flex flex-wrap items-center justify-end gap-2">
              <div className="w-48 sm:w-56">
                <Input
                  type="search"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  onClear={() => setHistoryQuery('')}
                  placeholder="Search order..."
                  aria-label="Search recent order history"
                  leftIcon={<Search className="w-4 h-4" />}
                />
              </div>

              <select
                value={historyStatus}
                onChange={(e) =>
                  setHistoryStatus(e.target.value as HistoryStatusFilter)
                }
                aria-label="Filter recent history status"
                className="sv-select w-36"
              >
                <option value="all">All Status</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>

          {recentOrders.length === 0 ? (
            <EmptyState
              title="No orders yet"
              description="Submitted orders appear here with live verification and payout status."
              action={{
                label: 'Explore deals',
                onClick: () => navigate('/user/discover'),
              }}
            />
          ) : (
            <>
              <Table
                ariaLabel="Recent order history"
                columns={historyColumns}
                rows={recentOrders}
                keyExtractor={(row) => row.id}
              />

              <div className="sv-mobile-cards">
                {recentOrders.map((row) => {
                  const prod = withQuotedOrderPricing(
                    row,
                    productById[row.productId] ?? row.product,
                  );
                  const payout = calculateOrderFinances(
                    row,
                    prod,
                    row.mediatorCommission ?? 0,
                  ).userPayout;
                  const { productName, productImage } =
                    resolveOrderDisplayProduct(row, prod);
                  return (
                    <Card key={row.id} className="flex flex-col gap-3">
                      <div className="flex items-start gap-3">
                        <div className="sv-table-thumb">
                          <img
                            src={productImage || DEFAULT_PRODUCT_IMAGE}
                            alt={productName}
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <div className="flex-1 min-w-0 flex flex-col gap-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="sv-micro text-ink-secondary tabular-nums">
                              #{row.orderId || row.id.slice(-6)}
                            </span>
                            <Chip tone={orderStatusTone(row.status)}>
                              {orderStatusLabel(row.status)}
                            </Chip>
                          </div>
                          <span className="sv-label font-semibold text-ink truncate">
                            {productName}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-line">
                        <span className="sv-micro text-ink-secondary tabular-nums">
                          {formatShortDate(row.submittedAt)} · Payout{' '}
                          {formatINRDecimals(payout)}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => navigate('/user/orders')}
                        >
                          View
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </section>
      </div>
      </AuroraMeshBackground>

      {hasOpenedBuy && (
        <Suspense fallback={null}>
          <BuyNowSheet
            product={buyProduct}
            products={activeDeals}
            onClose={() => setBuyProduct(null)}
            onSubmitted={(order, message) => {
              queryClient.setQueryData<OrderSubmission[]>(
                queryKeys.userOrders,
                (prev = []) => [
                  order,
                  ...prev.filter((o) => o.id !== order.id),
                ],
              );
              void queryClient.invalidateQueries({
                queryKey: queryKeys.userOrders,
              });
              setToastTone('success');
              setToast(message);
            }}
          />
        </Suspense>
      )}

      <BottomSheet
        open={trackSheetOpen}
        onClose={() => setTrackSheetOpen(false)}
        title="Track Order"
      >
        <div className="flex flex-col gap-3">
          <p className="sv-label text-ink-secondary m-0">
            Enter your platform Order ID (Amazon or Flipkart) to view live escrow
            and payout progress.
          </p>
          <OrderTrackingSearchBar
            loading={trackingLoading}
            onSearch={handleTrackOrder}
          />
        </div>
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
