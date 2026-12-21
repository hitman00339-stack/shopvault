import { lazy, Suspense, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Gift,
  PackageCheck,
  Plus,
  RotateCcw,
  Search,
  ShoppingBag,
  Tag,
  Wallet,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ProductCard } from '../../components/shop/ProductCard';
import {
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
  fetchProducts,
  fetchUserOrders,
  loadSavedProductIds,
  recordRecentProductId,
  toggleSavedProductId,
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
    queryKey: queryKeys.products,
    queryFn: () => fetchProducts({ take: 100 }),
  });

  const { data: orders = [], isLoading: ordersLoading } = useQuery({
    queryKey: queryKeys.userOrders,
    queryFn: () => fetchUserOrders({ take: 100 }),
  });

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
  const [toast, setToast] = useState<string | null>(null);

  const firstName = user?.name?.trim().split(/\s+/)[0] || 'Member';
  const greeting = getTimeGreeting();

  const fadeUpInitial = shouldReduceMotion
    ? { opacity: 0 }
    : { opacity: 0, y: 20 };
  const fadeUpAnimate = shouldReduceMotion
    ? { opacity: 1 }
    : { opacity: 1, y: 0 };
  const cardHover = shouldReduceMotion
    ? undefined
    : { scale: 1.02, y: -2 };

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

  const stats = useMemo(() => {
    let paidEarnings = 0;
    let paidCount = 0;
    let refundForms = 0;
    let refillReq = 0;
    let approved = 0;
    let rejected = 0;

    for (const order of orders) {
      const prod = withQuotedOrderPricing(
        order,
        productById[order.productId] ?? order.product,
      );
      const isPaid =
        order.userPayoutStatus === 'PAID' ||
        order.payoutStatus === 'PAID_TO_USER';
      if (isPaid) {
        paidCount += 1;
        paidEarnings += calculateOrderFinances(
          order,
          prod,
          order.mediatorCommission ?? 0,
        ).userPayout;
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
    }

    const total = orders.length;
    const progressPct = total > 0 ? Math.round((approved / total) * 100) : 0;

    return {
      filled: total,
      paid: paidCount,
      paidEarnings,
      refundForms,
      refillReq,
      approved,
      rejected,
      total,
      progressPct,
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

  const tasksOverview = [
    {
      key: 'order',
      label: 'Order',
      caption: 'Orders & status',
      cardClass: 'sv-task-card--order',
      iconClass: 'sv-task-icon--order',
      icon: <PackageCheck className="w-5 h-5" aria-hidden="true" />,
      to: '/user/orders',
    },
    {
      key: 'refund',
      label: 'Refund',
      caption: 'Appeals & payouts',
      cardClass: 'sv-task-card--refund',
      iconClass: 'sv-task-icon--refund',
      icon: <RotateCcw className="w-5 h-5" aria-hidden="true" />,
      to: '/user/deals',
    },
    {
      key: 'deals',
      label: 'Deals',
      caption: 'Live cashback drops',
      cardClass: 'sv-task-card--deals',
      iconClass: 'sv-task-icon--deals',
      icon: <Tag className="w-5 h-5" aria-hidden="true" />,
      to: '/user/discover',
    },
    {
      key: 'rewards',
      label: 'Rewards',
      caption: 'Bank & wallet',
      cardClass: 'sv-task-card--rewards',
      iconClass: 'sv-task-icon--rewards',
      icon: <Gift className="w-5 h-5" aria-hidden="true" />,
      to: '/user/profile',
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
      <div className="sv-shop-container mx-auto flex flex-col gap-4">
        {/* Top Greeting Header + Action Pills */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h1 className="sv-display font-bold text-ink">
            {greeting}, {firstName}!
          </h1>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="md"
              onClick={handleCreateOrderClick}
              leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              className="sv-btn-dark-pill sv-btn-lift"
            >
              Create Order
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => navigate('/user/discover')}
              className="rounded-full sv-btn-lift"
            >
              View Deals · {activeDeals.length} Active
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => navigate('/user/fixed-store')}
              leftIcon={<Gift className="w-4 h-4 text-accent" aria-hidden="true" />}
              className="rounded-full"
            >
              Fixed Store · Request Price
            </Button>
          </div>
        </header>

        {/* Top Row: 3 Summary Cards */}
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
              whileHover={cardHover}
              transition={{ duration: 0.3, delay: 0.05 }}
              className="lg:col-span-4 sv-earnings-card"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="sv-earnings-icon">
                  <Wallet className="w-6 h-6" aria-hidden="true" />
                </span>
                <span className="sv-earnings-pill">Paid</span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="sv-micro opacity-85">EARNINGS</span>
                <span className="sv-display tabular-nums">
                  {formatINRDecimals(stats.paidEarnings)}
                </span>
              </div>
            </motion.div>

            {/* Card 2: Lifetime Orders Card */}
            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              whileHover={cardHover}
              transition={{ duration: 0.3, delay: 0.12 }}
              className="lg:col-span-3 flex"
            >
              <Card className="w-full sv-dashboard-card flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="sv-task-icon sv-task-icon--order">
                    <ShoppingBag className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <span className="sv-micro text-ink-secondary">LIFETIME</span>
                </div>

                <div className="flex flex-col gap-2">
                  <span className="sv-h1 text-ink tabular-nums">
                    {stats.total}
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
            </motion.div>

            {/* Card 3: Order Statistics (2x3 Grid) */}
            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              whileHover={cardHover}
              transition={{ duration: 0.3, delay: 0.18 }}
              className="lg:col-span-5 flex"
            >
              <Card className="w-full sv-dashboard-card flex flex-col justify-between gap-3">
                <h2 className="sv-h2 text-ink">Order Statistics</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {statItems.map((item) => (
                    <div key={item.label} className="sv-stat-tile">
                      <span className="sv-h2 text-ink tabular-nums">
                        {item.value}
                      </span>
                      <span className="sv-micro text-ink-secondary truncate">
                        {item.label}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            </motion.div>
          </section>
        )}

        {/* Tasks Overview (4 Pastel Cards: Green, Pink, Blue, Yellow) */}
        <section aria-label="Tasks Overview" className="flex flex-col gap-3">
          <h2 className="sv-h2 text-ink">Tasks Overview</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {loading
              ? [0, 1, 2, 3].map((i) => (
                  <Card key={i} className="rounded-2xl p-4 flex flex-col gap-3">
                    <Skeleton variant="circle" />
                    <Skeleton variant="heading" />
                    <Skeleton variant="text" />
                  </Card>
                ))
              : tasksOverview.map((task, idx) => (
                  <motion.div
                    key={task.key}
                    initial={fadeUpInitial}
                    animate={fadeUpAnimate}
                    whileHover={cardHover}
                    transition={{ duration: 0.3, delay: 0.1 + idx * 0.06 }}
                    className="flex"
                  >
                    <button
                      type="button"
                      onClick={() => navigate(task.to)}
                      className={`sv-task-card w-full ${task.cardClass}`}
                    >
                      <span className={`sv-task-icon ${task.iconClass}`}>
                        {task.icon}
                      </span>
                      <div className="flex flex-col gap-0.5 min-w-0 w-full">
                        <span className="sv-h2 text-ink">{task.label}</span>
                        <span className="sv-label text-ink-secondary truncate">
                          {task.caption}
                        </span>
                      </div>
                    </button>
                  </motion.div>
                ))}
          </div>
        </section>

        {/* Deals For You (Horizontal Carousel) */}
        <motion.section
          initial={fadeUpInitial}
          animate={fadeUpAnimate}
          transition={{ duration: 0.3, delay: 0.25 }}
          aria-label="Deals For You"
          className="flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="sv-h2 text-ink">Deals For You</h2>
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
          ) : activeDeals.length === 0 ? (
            <EmptyState
              title="No active deals"
              description="New drops will appear here soon."
              action={{
                label: 'Browse shop',
                onClick: () => navigate('/user/discover'),
              }}
            />
          ) : (
            <div className="sv-snap-wrap">
              <div className="sv-snap-track">
                {activeDeals.map((product) => (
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
            <h2 className="sv-h2 text-ink">Recent History</h2>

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
              setToast(message);
            }}
          />
        </Suspense>
      )}

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
