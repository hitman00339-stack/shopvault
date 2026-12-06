import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Gift,
  PackageCheck,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ProductCard } from '../../components/shop/ProductCard';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Table,
  Toast,
  type ChipTone,
  type TableColumn,
} from '../../components/ui';
import {
  DEFAULT_PRODUCT_IMAGE,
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

const BuyNowSheet = lazy(() =>
  import('../../components/shop/BuyNowSheet').then((m) => ({
    default: m.BuyNowSheet,
  })),
);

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

export function DashboardPage() {
  const navigate = useNavigate();
  const shouldReduceMotion = useReducedMotion();
  const fadeUpInitial = shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 20 };
  const fadeUpAnimate = shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 };
  const [bannerVisible, setBannerVisible] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>(() =>
    loadSavedProductIds(),
  );
  const [buyProduct, setBuyProduct] = useState<Product | null>(null);
  const [hasOpenedBuy, setHasOpenedBuy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchProducts().catch(() => []),
      fetchUserOrders().catch(() => []),
    ]).then(([prods, ords]) => {
      if (!active) return;
      setProducts(prods);
      setOrders(ords);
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

  const activeDeals = useMemo(
    () => products.filter((p) => p.status === 'active' && p.available > 0),
    [products],
  );

  const stats = useMemo(() => {
    const filled = orders.filter((o) => o.status === 'pending').length;
    const approved = orders.filter((o) => o.status === 'approved').length;
    const rejected = orders.filter((o) => o.status === 'rejected').length;
    const total = orders.length;
    const progressPct = total > 0 ? Math.round((approved / total) * 100) : 0;

    return {
      filled,
      paid: 0,
      refundForms: 0,
      approved,
      rejected,
      total,
      progressPct,
    };
  }, [orders]);

  const recentOrders = useMemo(() => orders.slice(0, 5), [orders]);

  const historyColumns: TableColumn<OrderSubmission>[] = [
    {
      key: 'order',
      header: 'ORDER',
      align: 'left',
      render: (row) => {
        const prod = productById[row.productId];
        return (
          <div className="flex items-center gap-3 min-w-0">
            <div className="sv-table-thumb">
              <img
                src={prod?.imageUrl ?? DEFAULT_PRODUCT_IMAGE}
                alt={prod?.name ?? 'Order item'}
              />
            </div>
            <span className="sv-label font-medium text-ink truncate">
              #{row.orderId}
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
        return (
          <div className="flex flex-col min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {prod?.name ?? 'Shop Order'}
            </span>
            <span className="sv-micro text-ink-secondary">
              {prod?.sourcePlatform === 'flipkart' ? 'Flipkart' : 'Amazon'}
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
          <span className="sv-label text-ink">
            {formatShortDate(row.submittedAt)}
          </span>
          <span className="sv-micro text-ink-secondary">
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
      render: () => <span className="sv-label text-ink">₹0.00</span>,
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
      caption: 'Track & submit forms',
      cardClass: 'sv-task-card--order',
      iconClass: 'sv-task-icon--order',
      icon: <PackageCheck className="w-5 h-5" aria-hidden="true" />,
      to: '/user/orders',
    },
    {
      key: 'refund',
      label: 'Refund',
      caption: 'Manage appeals',
      cardClass: 'sv-task-card--refund',
      iconClass: 'sv-task-icon--refund',
      icon: <RotateCcw className="w-5 h-5" aria-hidden="true" />,
      to: '/user/deals',
    },
    {
      key: 'deals',
      label: 'Deals',
      caption: 'Explore live drops',
      cardClass: 'sv-task-card--deals',
      iconClass: 'sv-task-icon--deals',
      icon: <Tag className="w-5 h-5" aria-hidden="true" />,
      to: '/user/discover',
    },
    {
      key: 'rewards',
      label: 'Rewards',
      caption: 'Wallet & benefits',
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
    { label: 'Approved', value: stats.approved },
    { label: 'Rejected', value: stats.rejected },
    { label: 'Total Submitted', value: stats.total },
  ];

  return (
    <AppShell variant="user" title="Dashboard">
      <div className="sv-shop-container mx-auto flex flex-col gap-8">
        {/* Top Dismissible Glass Banner */}
        {bannerVisible && (
          <div
            role="status"
            className="sv-promo-banner sv-glass"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Sparkles
                className="w-4 h-4 text-accent shrink-0"
                aria-hidden="true"
              />
              <span className="sv-label text-ink font-medium truncate">
                Thanks for shopping with us!!!
              </span>
            </div>
            <button
              type="button"
              onClick={() => setBannerVisible(false)}
              className="sv-icon-btn sv-promo-dismiss shrink-0"
              aria-label="Dismiss welcome banner"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <header className="flex flex-col gap-1">
          <h1 className="sv-h1 text-ink">Dashboard</h1>
          <p className="sv-body text-ink-secondary m-0">
            Your earnings, deal tasks, and recent order activity at a glance.
          </p>
        </header>

        {/* Top Row (3 Columns on Desktop) */}
        <section
          aria-label="Account summary metrics"
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
        >
          {/* Card 1: Earnings Card */}
          <motion.div
            initial={fadeUpInitial}
            animate={fadeUpAnimate}
            transition={{ duration: 0.4, delay: 0.1 }}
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
              <span className="sv-display">₹0.00</span>
            </div>
          </motion.div>

          {/* Card 2: Total Orders Card */}
          <motion.div
            initial={fadeUpInitial}
            animate={fadeUpAnimate}
            transition={{ duration: 0.4, delay: 0.2 }}
            className="lg:col-span-3 flex"
          >
            <Card className="w-full sv-dashboard-card flex flex-col justify-between gap-6">
              <div className="flex items-center justify-between gap-3">
                <span className="sv-task-icon sv-task-icon--order">
                  <ShoppingBag className="w-5 h-5" aria-hidden="true" />
                </span>
                <span className="sv-micro text-ink-secondary">LIFETIME</span>
              </div>

              <div className="flex flex-col gap-3">
                <span className="sv-h1 text-ink">{stats.total}</span>
                <div className="flex flex-col gap-2">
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
                  <span className="sv-micro text-ink-secondary">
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
            transition={{ duration: 0.4, delay: 0.3 }}
            className="lg:col-span-5 flex"
          >
            <Card className="w-full sv-dashboard-card flex flex-col justify-between gap-4">
              <h2 className="sv-h2 text-ink">Order Statistics</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {statItems.map((item) => (
                  <div key={item.label} className="sv-stat-tile">
                    <span className="sv-h2 text-ink">{item.value}</span>
                    <span className="sv-micro text-ink-secondary">
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </motion.div>
        </section>

        {/* Tasks Overview (4-column Pastel Cards) */}
        <section aria-label="Tasks Overview" className="flex flex-col gap-4">
          <h2 className="sv-h2 text-ink">Tasks Overview</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {tasksOverview.map((task, idx) => (
              <motion.div
                key={task.key}
                initial={fadeUpInitial}
                animate={fadeUpAnimate}
                transition={{ duration: 0.4, delay: 0.2 + idx * 0.08 }}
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
                  <div className="flex flex-col gap-1 min-w-0 w-full">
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

        {/* Deals For You (Horizontal Snap-Scroll) */}
        <motion.section
          initial={fadeUpInitial}
          animate={fadeUpAnimate}
          transition={{ duration: 0.4, delay: 0.5 }}
          aria-label="Deals For You"
          className="flex flex-col gap-4"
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

          {activeDeals.length === 0 ? (
            <EmptyState
              title="No active deals right now"
              description="Check back soon for new curated Amazon and Flipkart drops."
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
                      onToggleSave={(id) => setSavedIds(toggleSavedProductId(id))}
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

        {/* Recent History Table (Desktop) & Stacked Cards (Mobile) */}
        <section aria-label="Recent History" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="sv-h2 text-ink">Recent History</h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/user/orders')}
            >
              View orders
            </Button>
          </div>

          {recentOrders.length === 0 ? (
            <EmptyState
              title="No order history yet"
              description="Orders submitted via Buy Now will appear here with verification status."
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
                  const prod = productById[row.productId];
                  return (
                    <Card key={row.id} className="flex flex-col gap-3">
                      <div className="flex items-start gap-3">
                        <div className="sv-table-thumb">
                          <img
                            src={prod?.imageUrl ?? DEFAULT_PRODUCT_IMAGE}
                            alt={prod?.name ?? 'Ordered product'}
                          />
                        </div>
                        <div className="flex-1 min-w-0 flex flex-col gap-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="sv-micro text-ink-secondary">
                              #{row.orderId}
                            </span>
                            <Chip tone={orderStatusTone(row.status)}>
                              {orderStatusLabel(row.status)}
                            </Chip>
                          </div>
                          <span className="sv-label font-semibold text-ink truncate">
                            {prod?.name ?? 'Shop Order'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-line">
                        <span className="sv-micro text-ink-secondary">
                          {formatShortDate(row.submittedAt)} · Payout ₹0.00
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
            onClose={() => setBuyProduct(null)}
            onSubmitted={(order, message) => {
              setOrders((prev) => [order, ...prev]);
              fetchUserOrders()
                .then(setOrders)
                .catch(() => {});
              setToast(message);
            }}
          />
        </Suspense>
      )}

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
