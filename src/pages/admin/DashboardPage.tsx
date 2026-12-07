import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import {
  Download,
  IndianRupee,
  TrendingUp,
  Users,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  Avatar,
  Button,
  Card,
  Chip,
  EmptyState,
  Table,
  Toast,
  type TableColumn,
} from '../../components/ui';
import type { MediatorProfile } from '../../data/mediator';
import type {
  Brand,
  OrderSubmission,
  Product,
  TriplePayoutStatus,
} from '../../data/products';
import {
  deriveEscrowOrderState,
  fetchAllOrders,
  fetchAllUsers,
  fetchBrands,
  fetchMediators,
  fetchProducts,
  updateOrderFinancials,
  updateOrderTriplePayoutStatus,
  type AdminDirectoryUser,
} from '../../lib/api';
import { calculateOrderFinances, formatINR } from '../../lib/utils';

const ExportSheet = lazy(() =>
  import('../../components/admin/ExportSheet').then((m) => ({
    default: m.ExportSheet,
  })),
);

type AdminTab = 'Overview' | 'Financials' | 'Brand View' | 'Mediator View';

const ADMIN_TABS: AdminTab[] = [
  'Overview',
  'Financials',
  'Brand View',
  'Mediator View',
];

interface BrandAggregate {
  id: string;
  name: string;
  totalOrders: number;
  totalRevenue: number;
  orderIds: string[];
}

interface MediatorAggregate {
  name: string;
  verifiedCount: number;
  pendingCount: number;
  revenue: number;
}

export function DashboardPage() {
  const shouldReduceMotion = useReducedMotion();
  const fadeUpInitial = shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 20 };
  const fadeUpAnimate = shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 };

  const [activeTab, setActiveTab] = useState<AdminTab>('Overview');
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [brands, setBrands] = useState<Brand[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [mediators, setMediators] = useState<MediatorProfile[]>([]);
  const [users, setUsers] = useState<AdminDirectoryUser[]>([]);
  const [commissionDrafts, setCommissionDrafts] = useState<Record<string, string>>(
    {},
  );

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchBrands().catch(() => []),
      fetchProducts().catch(() => []),
      fetchAllOrders().catch(() => []),
      fetchMediators().catch(() => []),
      fetchAllUsers().catch(() => []),
    ]).then(([b, p, o, m, u]) => {
      if (!active) return;
      setBrands(b);
      setProducts(p);
      setOrders(o);
      setMediators(m);
      setUsers(u);
    });
    return () => {
      active = false;
    };
  }, [activeTab]);

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const replaceOrderInState = (updated: OrderSubmission) => {
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
  };

  const handleToggleAmountReceived = async (order: OrderSubmission) => {
    const nextValue = !order.amountReceived;
    try {
      const updated = await updateOrderFinancials(order.id, {
        amountReceived: nextValue,
      });
      replaceOrderInState(updated);
      setToast(
        nextValue
          ? `Marked payment received from seller for #${order.orderId || order.id.slice(-6)}.`
          : `Unmarked payment received for #${order.orderId || order.id.slice(-6)}.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update amount received.',
      );
    }
  };

  const handleAdminVerify = async (
    order: OrderSubmission,
    decision: 'VERIFIED' | 'REJECTED',
  ) => {
    try {
      const updated = await updateOrderFinancials(order.id, {
        adminVerificationStatus: decision,
      });
      replaceOrderInState(updated);
      setToast(
        decision === 'VERIFIED'
          ? `Order #${order.orderId || order.id.slice(-6)} verified.`
          : `Order #${order.orderId || order.id.slice(-6)} rejected.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to verify order.',
      );
    }
  };

  const handleSaveCommission = async (order: OrderSubmission) => {
    const raw =
      commissionDrafts[order.id] ?? String(order.mediatorCommission ?? 0);
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) {
      setToast('Enter a valid commission amount (>= 0).');
      return;
    }
    try {
      const updated = await updateOrderFinancials(order.id, {
        mediatorCommission: num,
      });
      replaceOrderInState(updated);
      setToast(
        `Commission updated to ${formatINR(num)} for #${order.orderId || order.id.slice(-6)}.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update commission.',
      );
    }
  };

  const handleToggleTripleStatus = async (
    order: OrderSubmission,
    field: 'sellerPaymentStatus' | 'userPayoutStatus' | 'mediatorPayoutStatus',
    current: TriplePayoutStatus,
  ) => {
    const next: TriplePayoutStatus = current === 'PAID' ? 'UNPAID' : 'PAID';
    try {
      const updated = await updateOrderTriplePayoutStatus(order.id, {
        [field]: next,
      });
      replaceOrderInState(updated);
      const label =
        field === 'sellerPaymentStatus'
          ? 'Seller Payment'
          : field === 'userPayoutStatus'
            ? 'User Payout'
            : 'Mediator Payout';
      setToast(
        `${label} marked ${next} for #${order.orderId || order.id.slice(-6)}.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update payout status.',
      );
    }
  };

  const recentOrders = useMemo(() => orders.slice(0, 12), [orders]);

  const brandRows: BrandAggregate[] = useMemo(() => {
    return brands.map((brand) => {
      const matching = orders.filter(
        (o) => productById.get(o.productId)?.brandId === brand.id,
      );
      return {
        id: brand.id,
        name: brand.name,
        totalOrders: matching.length,
        totalRevenue: matching.reduce((sum, o) => sum + o.orderAmount, 0),
        orderIds: matching.map((o) => o.orderId || o.id.slice(-6)),
      };
    });
  }, [brands, productById, orders]);

  const mediatorRows: MediatorAggregate[] = useMemo(() => {
    const names = Array.from(
      new Set([
        ...mediators.map((m) => m.name),
        ...orders.map((o) => o.mediatorName).filter(Boolean),
      ]),
    );
    return names.map((name) => {
      const matching = orders.filter(
        (o) => o.mediatorName.trim().toLowerCase() === name.trim().toLowerCase(),
      );
      const verifiedCount = matching.filter(
        (o) => o.mediatorVerification.status === 'verified',
      ).length;
      const pendingCount = matching.filter(
        (o) => o.mediatorVerification.status === 'pending',
      ).length;
      const revenue = matching.reduce((sum, o) => sum + o.orderAmount, 0);
      return {
        name,
        verifiedCount,
        pendingCount,
        revenue,
      };
    });
  }, [mediators, orders]);

  const kpiCards = useMemo(() => {
    const totalGmv = orders.reduce((sum, o) => sum + o.orderAmount, 0);
    const totalAdminProfit = orders.reduce((sum, o) => {
      const prod = productById.get(o.productId);
      const medComm = o.mediatorCommission ?? 0;
      return sum + calculateOrderFinances(o, prod, medComm).adminProfit;
    }, 0);

    return [
      {
        label: 'Active Users',
        value: String(users.length),
        badgeClass: 'sv-kpi-icon-badge--accent',
        icon: <Users className="w-4 h-4" aria-hidden="true" />,
      },
      {
        label: 'Total GMV (₹)',
        value: formatINR(totalGmv),
        badgeClass: 'sv-kpi-icon-badge--success',
        icon: <IndianRupee className="w-4 h-4" aria-hidden="true" />,
      },
      {
        label: 'Total Admin Profit (₹)',
        value: formatINR(totalAdminProfit),
        badgeClass: 'sv-kpi-icon-badge--success',
        icon: <TrendingUp className="w-4 h-4" aria-hidden="true" />,
      },
    ];
  }, [users, orders, productById]);

  const recentSignups = useMemo(() => users.slice(0, 5), [users]);

  const recentOrderColumns: TableColumn<OrderSubmission>[] = [
    {
      key: 'order',
      header: 'Order / Product',
      align: 'left',
      render: (row) => {
        const prod = productById.get(row.productId);
        return (
          <div className="flex flex-col min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {prod?.name ?? 'Shop Order'}
            </span>
            <span className="sv-micro text-ink-secondary">
              #{row.orderId || row.id.slice(-6)} ·{' '}
              {row.forUserName || row.reviewerProfileName} · {row.orderDate}
            </span>
          </div>
        );
      },
    },
    {
      key: 'escrow',
      header: 'Escrow State',
      align: 'left',
      render: (row) => {
        const escrow = deriveEscrowOrderState(row);
        return <Chip tone={escrow.tone}>{escrow.label}</Chip>;
      },
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(row.orderAmount)}
        </span>
      ),
    },
    {
      key: 'received',
      header: 'Amount Received',
      align: 'left',
      render: (row) => (
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(row.amountReceived)}
            onChange={() => handleToggleAmountReceived(row)}
            className="sv-checkbox-input"
            aria-label={`Amount received for order ${row.orderId || row.id}`}
          />
          <span className="sv-label text-ink-secondary">
            {row.amountReceived ? 'Received' : 'Pending'}
          </span>
        </label>
      ),
    },
    {
      key: 'actions',
      header: 'Verify',
      align: 'right',
      render: (row) =>
        (row.adminVerificationStatus ?? 'PENDING') === 'PENDING' ? (
          <div className="inline-flex items-center gap-1">
            <Button
              variant="primary"
              size="sm"
              onClick={() => handleAdminVerify(row, 'VERIFIED')}
            >
              Verify
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-danger"
              onClick={() => handleAdminVerify(row, 'REJECTED')}
            >
              Reject
            </Button>
          </div>
        ) : (
          <Chip
            tone={
              row.adminVerificationStatus === 'VERIFIED' ? 'success' : 'danger'
            }
          >
            {row.adminVerificationStatus}
          </Chip>
        ),
    },
  ];

  const financialColumns: TableColumn<OrderSubmission>[] = [
    {
      key: 'orderIdDate',
      header: 'Order ID & Date',
      align: 'left',
      render: (row) => (
        <div className="flex flex-col min-w-0">
          <span className="sv-body font-semibold text-ink tabular-nums">
            #{row.orderId || row.id.slice(-6)}
          </span>
          <span className="sv-micro text-ink-secondary tabular-nums">
            {row.orderDate} ·{' '}
            {new Date(row.submittedAt).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </div>
      ),
    },
    {
      key: 'productName',
      header: 'Product Name',
      align: 'left',
      render: (row) => {
        const prod = productById.get(row.productId);
        return (
          <div className="flex flex-col min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {prod?.name ?? 'Shop Product'}
            </span>
            <span className="sv-micro text-ink-secondary">
              {row.forUserName || row.reviewerProfileName} ·{' '}
              {row.mediatorName || 'Direct'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'orderAmount',
      header: 'Order Amount',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(row.orderAmount)}
        </span>
      ),
    },
    {
      key: 'sellerPaysAdmin',
      header: 'Seller Pays Admin',
      align: 'right',
      render: (row) => {
        const prod = productById.get(row.productId);
        const { sellerPaysAdmin, dealFee } = calculateOrderFinances(
          row,
          prod,
          row.mediatorCommission ?? 0,
        );
        return (
          <div className="flex flex-col items-end">
            <span className="sv-body font-medium text-ink tabular-nums">
              {formatINR(sellerPaysAdmin)}
            </span>
            {dealFee > 0 && (
              <span className="sv-micro text-success tabular-nums">
                + {formatINR(dealFee)} Deal Fee
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'userPayout',
      header: 'User Payout',
      align: 'right',
      render: (row) => {
        const prod = productById.get(row.productId);
        const { userPayout } = calculateOrderFinances(
          row,
          prod,
          row.mediatorCommission ?? 0,
        );
        return (
          <span className="sv-body font-medium text-ink tabular-nums">
            {formatINR(userPayout)}
          </span>
        );
      },
    },
    {
      key: 'mediatorPayout',
      header: 'Mediator Payout',
      align: 'left',
      render: (row) => {
        const medComm = row.mediatorCommission ?? 0;
        const val = commissionDrafts[row.id] ?? String(medComm);
        return (
          <div className="inline-flex items-center gap-2">
            <input
              type="number"
              min={0}
              value={val}
              onChange={(e) =>
                setCommissionDrafts((prev) => ({
                  ...prev,
                  [row.id]: e.target.value,
                }))
              }
              aria-label={`Mediator payout for order ${row.orderId || row.id}`}
              className="sv-select w-24"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleSaveCommission(row)}
            >
              Save
            </Button>
          </div>
        );
      },
    },
    {
      key: 'adminProfit',
      header: 'Admin Net Profit',
      align: 'right',
      render: (row) => {
        const prod = productById.get(row.productId);
        const medComm = row.mediatorCommission ?? 0;
        const { adminProfit } = calculateOrderFinances(row, prod, medComm);
        return (
          <span
            className={`sv-body font-semibold tabular-nums ${
              adminProfit < 0 ? 'text-danger' : 'text-success'
            }`}
          >
            {formatINR(adminProfit)}
          </span>
        );
      },
    },
    {
      key: 'payoutStatuses',
      header: 'Payout Statuses',
      align: 'left',
      render: (row) => {
        const sellerSt: TriplePayoutStatus =
          row.sellerPaymentStatus === 'PAID' || row.amountReceived
            ? 'PAID'
            : 'UNPAID';
        const userSt: TriplePayoutStatus =
          row.userPayoutStatus === 'PAID' || row.payoutStatus === 'PAID_TO_USER'
            ? 'PAID'
            : 'UNPAID';
        const medSt: TriplePayoutStatus =
          row.mediatorPayoutStatus === 'PAID' ||
          row.payoutStatus === 'COMMISSION_PAID'
            ? 'PAID'
            : 'UNPAID';

        return (
          <div className="flex flex-col gap-1">
            <button
              type="button"
              role="switch"
              aria-checked={sellerSt === 'PAID'}
              onClick={() =>
                handleToggleTripleStatus(row, 'sellerPaymentStatus', sellerSt)
              }
              className={`sv-payout-toggle ${
                sellerSt === 'PAID'
                  ? 'sv-payout-toggle--paid'
                  : 'sv-payout-toggle--unpaid'
              }`}
            >
              <span>Seller Paid</span>
              <span>{sellerSt}</span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={userSt === 'PAID'}
              onClick={() =>
                handleToggleTripleStatus(row, 'userPayoutStatus', userSt)
              }
              className={`sv-payout-toggle ${
                userSt === 'PAID'
                  ? 'sv-payout-toggle--paid'
                  : 'sv-payout-toggle--unpaid'
              }`}
            >
              <span>User Paid</span>
              <span>{userSt}</span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={medSt === 'PAID'}
              onClick={() =>
                handleToggleTripleStatus(row, 'mediatorPayoutStatus', medSt)
              }
              className={`sv-payout-toggle ${
                medSt === 'PAID'
                  ? 'sv-payout-toggle--paid'
                  : 'sv-payout-toggle--unpaid'
              }`}
            >
              <span>Mediator Paid</span>
              <span>{medSt}</span>
            </button>
          </div>
        );
      },
    },
  ];

  const brandColumns: TableColumn<BrandAggregate>[] = [
    {
      key: 'brand',
      header: 'Brand',
      align: 'left',
      render: (row) => (
        <span className="sv-body font-semibold text-ink">{row.name}</span>
      ),
    },
    {
      key: 'orders',
      header: 'Total Orders',
      align: 'right',
      render: (row) => (
        <span className="sv-body text-ink tabular-nums">{row.totalOrders}</span>
      ),
    },
    {
      key: 'revenue',
      header: 'Total Revenue',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(row.totalRevenue)}
        </span>
      ),
    },
    {
      key: 'ids',
      header: 'Order IDs',
      align: 'left',
      render: (row) =>
        row.orderIds.length === 0 ? (
          <span className="sv-micro text-ink-tertiary">No orders yet</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {row.orderIds.map((oid) => (
              <Chip key={oid} tone="neutral">
                #{oid}
              </Chip>
            ))}
          </div>
        ),
    },
  ];

  const mediatorColumns: TableColumn<MediatorAggregate>[] = [
    {
      key: 'mediator',
      header: 'Mediator',
      align: 'left',
      render: (row) => (
        <div className="flex items-center gap-3 min-w-0">
          <Avatar name={row.name} size="sm" />
          <span className="sv-body font-medium text-ink truncate">
            {row.name}
          </span>
        </div>
      ),
    },
    {
      key: 'verified',
      header: 'Orders Verified',
      align: 'right',
      render: (row) => (
        <span className="sv-body text-success font-semibold tabular-nums">
          {row.verifiedCount}
        </span>
      ),
    },
    {
      key: 'pending',
      header: 'Pending Verifications',
      align: 'right',
      render: (row) => (
        <span className="sv-body text-warning font-semibold tabular-nums">
          {row.pendingCount}
        </span>
      ),
    },
    {
      key: 'revenue',
      header: 'Revenue Generated',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(row.revenue)}
        </span>
      ),
    },
  ];

  return (
    <AppShell variant="admin" title="Dashboard">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h1 className="sv-h1 text-ink">Admin Dashboard</h1>
            <p className="sv-body text-ink-secondary m-0">
              Marketplace GMV, order verifications, mediator payouts, and Admin earnings.
            </p>
          </div>
          <Button
            variant="primary"
            leftIcon={<Download className="w-4 h-4" />}
            onClick={() => setExportOpen(true)}
          >
            Export
          </Button>
        </header>

        {/* Dashboard View Tabs */}
        <LayoutGroup>
          <div
            role="tablist"
            aria-label="Admin dashboard data views"
            className="sv-tablist"
          >
            {ADMIN_TABS.map((tab) => {
              const selected = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab)}
                  className={`sv-tab-btn ${selected ? 'sv-tab-btn--active' : ''}`.trim()}
                >
                  <span>{tab}</span>
                  {selected && (
                    <motion.span
                      layoutId="admin-tab-indicator"
                      transition={{ duration: 0.2 }}
                      className="sv-tab-indicator"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </LayoutGroup>

        {activeTab === 'Overview' && (
          <div className="sv-tab-panel flex flex-col gap-6">
            {/* 3 KPI Cards */}
            <section
              aria-label="Key marketplace metrics"
              className="grid grid-cols-1 sm:grid-cols-3 gap-4"
            >
              {kpiCards.map((kpi, idx) => (
                <motion.div
                  key={kpi.label}
                  initial={fadeUpInitial}
                  animate={fadeUpAnimate}
                  transition={{ duration: 0.4, delay: 0.1 + idx * 0.08 }}
                  className="flex"
                >
                  <Card className="w-full sv-kpi-card flex flex-col justify-between gap-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="sv-label text-ink-secondary">{kpi.label}</span>
                      <span className={`sv-kpi-icon-badge ${kpi.badgeClass}`}>
                        {kpi.icon}
                      </span>
                    </div>
                    <span className="sv-h1 font-bold text-ink tabular-nums">
                      {kpi.value}
                    </span>
                  </Card>
                </motion.div>
              ))}
            </section>

            {/* Recent Orders */}
            <motion.section
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.4, delay: 0.3 }}
              aria-label="Recent Orders"
              className="flex flex-col gap-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="sv-h2 text-ink">Recent Orders</h2>
                <Chip tone="neutral">{recentOrders.length} orders</Chip>
              </div>

              {recentOrders.length === 0 ? (
                <EmptyState
                  title="No orders yet"
                  description="Submitted user and mediator orders will appear here for seller payment tracking and admin verification."
                />
              ) : (
                <>
                  <Table
                    ariaLabel="Recent orders with amount received"
                    columns={recentOrderColumns}
                    rows={recentOrders}
                    keyExtractor={(r) => r.id}
                  />
                  <div className="sv-mobile-cards">
                    {recentOrders.map((row) => {
                      const prod = productById.get(row.productId);
                      const escrow = deriveEscrowOrderState(row);
                      return (
                        <Card key={row.id} className="flex flex-col gap-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-col gap-1 min-w-0">
                              <span className="sv-body font-semibold text-ink truncate">
                                {prod?.name ?? 'Shop Order'}
                              </span>
                              <span className="sv-micro text-ink-secondary">
                                #{row.orderId || row.id.slice(-6)} ·{' '}
                                {row.forUserName || row.reviewerProfileName}
                              </span>
                            </div>
                            <span className="sv-body font-semibold text-ink tabular-nums">
                              {formatINR(row.orderAmount)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <Chip tone={escrow.tone}>{escrow.label}</Chip>
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(row.amountReceived)}
                                onChange={() => handleToggleAmountReceived(row)}
                                className="sv-checkbox-input"
                              />
                              <span className="sv-label text-ink-secondary">
                                Amount Received
                              </span>
                            </label>
                          </div>
                          {(row.adminVerificationStatus ?? 'PENDING') ===
                            'PENDING' && (
                            <div className="flex items-center gap-2 pt-2 border-t border-line">
                              <Button
                                variant="primary"
                                size="sm"
                                fullWidth
                                onClick={() =>
                                  handleAdminVerify(row, 'VERIFIED')
                                }
                              >
                                Verify
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                fullWidth
                                onClick={() =>
                                  handleAdminVerify(row, 'REJECTED')
                                }
                              >
                                Reject
                              </Button>
                            </div>
                          )}
                        </Card>
                      );
                    })}
                  </div>
                </>
              )}
            </motion.section>

            {/* Two Lists: Mediator load + Recent signups */}
            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.4, delay: 0.4 }}
              className="grid grid-cols-1 lg:grid-cols-2 gap-6"
            >
              <section aria-label="Mediator load">
                <Card className="flex flex-col gap-4 h-full">
                  <h2 className="sv-h2 text-ink">Mediator load</h2>
                  {mediatorRows.length === 0 ? (
                    <EmptyState
                      title="No active mediators yet"
                      description="Approved mediators and their active verification queues will appear here."
                    />
                  ) : (
                    <div className="flex flex-col divide-y divide-line">
                      {mediatorRows.map((med) => (
                        <div
                          key={med.name}
                          className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar name={med.name} size="sm" />
                            <div className="flex flex-col min-w-0">
                              <span className="sv-body font-medium text-ink truncate">
                                {med.name}
                              </span>
                              <span className="sv-label text-ink-secondary">
                                {med.verifiedCount} verified · {formatINR(med.revenue)}
                              </span>
                            </div>
                          </div>
                          <Chip tone="warning">{med.pendingCount} pending</Chip>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </section>

              <section aria-label="Recent signups">
                <Card className="flex flex-col gap-4 h-full">
                  <h2 className="sv-h2 text-ink">Recent signups</h2>
                  {recentSignups.length === 0 ? (
                    <EmptyState
                      title="No recent signups"
                      description="Newly registered Members and Mediators will appear here automatically."
                    />
                  ) : (
                    <div className="flex flex-col divide-y divide-line">
                      {recentSignups.map((u) => {
                        const medPending =
                          (u.mediatorStatus ?? '').toUpperCase() === 'PENDING';
                        return (
                          <div
                            key={u.id}
                            className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <Avatar name={u.name} size="sm" />
                              <div className="flex flex-col min-w-0">
                                <span className="sv-body font-medium text-ink truncate">
                                  {u.name}
                                </span>
                                <span className="sv-label text-ink-secondary">
                                  {u.role.toUpperCase()} ·{' '}
                                  {new Date(u.joinedAt).toLocaleDateString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                  })}
                                </span>
                              </div>
                            </div>
                            <Chip tone={medPending ? 'warning' : 'success'}>
                              {medPending ? 'Pending' : 'Active'}
                            </Chip>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              </section>
            </motion.div>
          </div>
        )}

        {activeTab === 'Financials' && (
          <section
            aria-label="Order Financials and Payouts"
            className="sv-tab-panel flex flex-col gap-4"
          >
            {orders.length === 0 ? (
              <EmptyState
                title="No orders for financial tracking"
                description="Mediator commissions, Admin profit, and payout statuses will appear once orders are placed."
              />
            ) : (
              <>
                <Table
                  ariaLabel="Financial tracking and payouts table"
                  columns={financialColumns}
                  rows={orders}
                  keyExtractor={(r) => r.id}
                />
                <div className="sv-mobile-cards">
                  {orders.map((row) => {
                    const prod = productById.get(row.productId);
                    const medComm = row.mediatorCommission ?? 0;
                    const val = commissionDrafts[row.id] ?? String(medComm);
                    const {
                      sellerPaysAdmin,
                      dealFee,
                      userPayout,
                      mediatorPayout,
                      adminProfit,
                    } = calculateOrderFinances(row, prod, medComm);
                    const sellerSt: TriplePayoutStatus =
                      row.sellerPaymentStatus === 'PAID' || row.amountReceived
                        ? 'PAID'
                        : 'UNPAID';
                    const userSt: TriplePayoutStatus =
                      row.userPayoutStatus === 'PAID' ||
                      row.payoutStatus === 'PAID_TO_USER'
                        ? 'PAID'
                        : 'UNPAID';
                    const medSt: TriplePayoutStatus =
                      row.mediatorPayoutStatus === 'PAID' ||
                      row.payoutStatus === 'COMMISSION_PAID'
                        ? 'PAID'
                        : 'UNPAID';

                    return (
                      <Card key={row.id} className="flex flex-col gap-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-col min-w-0">
                            <span className="sv-body font-semibold text-ink truncate">
                              {prod?.name ?? 'Shop Product'}
                            </span>
                            <span className="sv-micro text-ink-secondary tabular-nums">
                              #{row.orderId || row.id.slice(-6)} · {row.orderDate}
                            </span>
                          </div>
                          <span className="sv-body font-semibold text-ink tabular-nums">
                            {formatINR(row.orderAmount)}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-line">
                          <div className="flex flex-col">
                            <span className="sv-micro text-ink-secondary">
                              Seller Pays Admin
                            </span>
                            <span className="sv-label font-semibold text-ink tabular-nums">
                              {formatINR(sellerPaysAdmin)}
                            </span>
                            {dealFee > 0 && (
                              <span className="sv-micro text-success tabular-nums">
                                + {formatINR(dealFee)} Deal Fee
                              </span>
                            )}
                          </div>
                          <div className="flex flex-col items-end">
                            <span className="sv-micro text-ink-secondary">
                              User Payout
                            </span>
                            <span className="sv-label font-semibold text-ink tabular-nums">
                              {formatINR(userPayout)}
                            </span>
                          </div>
                          <div className="flex flex-col">
                            <span className="sv-micro text-ink-secondary">
                              Mediator Payout
                            </span>
                            <span className="sv-label font-semibold text-ink tabular-nums">
                              {formatINR(mediatorPayout)}
                            </span>
                          </div>
                          <div className="flex flex-col items-end">
                            <span className="sv-micro text-ink-secondary">
                              Admin Net Profit
                            </span>
                            <span
                              className={`sv-label font-semibold tabular-nums ${
                                adminProfit < 0 ? 'text-danger' : 'text-success'
                              }`}
                            >
                              {formatINR(adminProfit)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            value={val}
                            onChange={(e) =>
                              setCommissionDrafts((prev) => ({
                                ...prev,
                                [row.id]: e.target.value,
                              }))
                            }
                            aria-label={`Mediator payout for order ${row.orderId || row.id}`}
                            className="sv-select flex-1"
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleSaveCommission(row)}
                          >
                            Save Commission
                          </Button>
                        </div>

                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-line">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={sellerSt === 'PAID'}
                            onClick={() =>
                              handleToggleTripleStatus(
                                row,
                                'sellerPaymentStatus',
                                sellerSt,
                              )
                            }
                            className={`sv-payout-toggle ${
                              sellerSt === 'PAID'
                                ? 'sv-payout-toggle--paid'
                                : 'sv-payout-toggle--unpaid'
                            }`}
                          >
                            <span>Seller Paid</span>
                            <span>{sellerSt}</span>
                          </button>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={userSt === 'PAID'}
                            onClick={() =>
                              handleToggleTripleStatus(
                                row,
                                'userPayoutStatus',
                                userSt,
                              )
                            }
                            className={`sv-payout-toggle ${
                              userSt === 'PAID'
                                ? 'sv-payout-toggle--paid'
                                : 'sv-payout-toggle--unpaid'
                            }`}
                          >
                            <span>User Paid</span>
                            <span>{userSt}</span>
                          </button>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={medSt === 'PAID'}
                            onClick={() =>
                              handleToggleTripleStatus(
                                row,
                                'mediatorPayoutStatus',
                                medSt,
                              )
                            }
                            className={`sv-payout-toggle ${
                              medSt === 'PAID'
                                ? 'sv-payout-toggle--paid'
                                : 'sv-payout-toggle--unpaid'
                            }`}
                          >
                            <span>Mediator Paid</span>
                            <span>{medSt}</span>
                          </button>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        )}

        {activeTab === 'Brand View' && (
          <section aria-label="Brand analytics" className="sv-tab-panel flex flex-col gap-4">
            {brandRows.length === 0 ? (
              <EmptyState
                title="No brand metrics"
                description="Add brands and assign products to see brand order breakdown here."
              />
            ) : (
              <>
                <Table
                  ariaLabel="Orders grouped by brand"
                  columns={brandColumns}
                  rows={brandRows}
                  keyExtractor={(r) => r.id}
                />
                <div className="sv-mobile-cards">
                  {brandRows.map((row) => (
                    <Card key={row.id} className="flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="sv-h2 text-ink">{row.name}</span>
                        <span className="sv-h2 font-semibold text-ink tabular-nums">
                          {formatINR(row.totalRevenue)}
                        </span>
                      </div>
                      <span className="sv-label text-ink-secondary">
                        Total Orders: {row.totalOrders}
                      </span>
                      {row.orderIds.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-2 border-t border-line">
                          {row.orderIds.map((oid) => (
                            <Chip key={oid} tone="neutral">
                              #{oid}
                            </Chip>
                          ))}
                        </div>
                      )}
                    </Card>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {activeTab === 'Mediator View' && (
          <section
            aria-label="Mediator analytics"
            className="sv-tab-panel flex flex-col gap-4"
          >
            {mediatorRows.length === 0 ? (
              <EmptyState
                title="No mediator activity yet"
                description="Once mediators verify or submit orders, their breakdown will appear here."
              />
            ) : (
              <>
                <Table
                  ariaLabel="Orders grouped by mediator"
                  columns={mediatorColumns}
                  rows={mediatorRows}
                  keyExtractor={(r) => r.name}
                />
                <div className="sv-mobile-cards">
                  {mediatorRows.map((row) => (
                    <Card key={row.name} className="flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar name={row.name} size="sm" />
                          <span className="sv-h2 text-ink truncate">{row.name}</span>
                        </div>
                        <span className="sv-h2 font-semibold text-ink tabular-nums">
                          {formatINR(row.revenue)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line">
                        <Chip tone="success">{row.verifiedCount} verified</Chip>
                        <Chip tone="warning">{row.pendingCount} pending</Chip>
                      </div>
                    </Card>
                  ))}
                </div>
              </>
            )}
          </section>
        )}
      </div>

      {exportOpen && (
        <Suspense fallback={null}>
          <ExportSheet
            open={exportOpen}
            onClose={() => setExportOpen(false)}
            onExported={(msg) => setToast(msg)}
          />
        </Suspense>
      )}

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
