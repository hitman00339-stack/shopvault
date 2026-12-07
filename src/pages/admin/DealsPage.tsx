import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import {
  ArrowRight,
  Clock,
  Eye,
  IndianRupee,
  Layers,
  Search,
  ShieldAlert,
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
  Toast,
} from '../../components/ui';
import type { DealStatus } from '../../data/deals';
import {
  DEFAULT_PRODUCT_IMAGE,
  type Brand,
  type OrderSubmission,
  type Product,
  type TriplePayoutStatus,
} from '../../data/products';
import {
  approveOrderReview,
  deriveEscrowOrderState,
  fetchAllOrders,
  fetchBrands,
  fetchProducts,
  updateOrderFinancials,
  updateOrderTriplePayoutStatus,
} from '../../lib/api';
import {
  calculateOrderFinances,
  calculateReviewDaysLeft,
  formatINR,
  getReviewCountdownInfo,
} from '../../lib/utils';

type LedgerFilter = 'All' | DealStatus;

const STATUS_TABS: LedgerFilter[] = [
  'All',
  'Active',
  'Pending',
  'Completed',
  'Disputed',
];

function deriveDealStatus(order: OrderSubmission): DealStatus {
  if (
    order.refundStatus === 'REQUESTED' ||
    order.adminVerificationStatus === 'REJECTED'
  ) {
    return 'Disputed';
  }
  if (
    order.reviewApprovalStatus === 'APPROVED' ||
    order.payoutStatus === 'PAID_TO_USER'
  ) {
    return 'Completed';
  }
  if (order.adminVerificationStatus === 'VERIFIED') {
    return 'Active';
  }
  return 'Pending';
}

function getReadableStateLabel(
  code: ReturnType<typeof deriveEscrowOrderState>['code'],
): string {
  switch (code) {
    case 'AWAITING_ADMIN':
      return 'Pending Admin Verification';
    case 'WAIT_10_DAYS':
      return '10-Day Wait';
    case 'PENDING_REVIEW':
      return 'Pending Review';
    case 'REVIEW_SUBMITTED':
      return 'Review Submitted';
    case 'REVIEW_APPROVED':
      return 'Review Approved';
    case 'REVIEW_REJECTED':
      return 'Review Rejected';
    case 'ADMIN_REJECTED':
      return 'Rejected by Admin';
    case 'REFUND_REQUESTED':
      return 'Refund Requested';
    case 'REFUND_APPROVED':
      return 'Refund Approved';
    case 'REFUND_REJECTED':
      return 'Refund Rejected';
  }
}

export function AdminDealsPage() {
  const [statusFilter, setStatusFilter] = useState<LedgerFilter>('All');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      fetchAllOrders().catch(() => []),
      fetchProducts().catch(() => []),
      fetchBrands().catch(() => []),
    ])
      .then(([orderList, productList, brandList]) => {
        if (!active) return;
        setOrders(orderList);
        setProducts(productList);
        setBrands(brandList);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const brandById = useMemo(
    () => new Map(brands.map((b) => [b.id, b])),
    [brands],
  );

  const replaceOrderInState = (updated: OrderSubmission) => {
    setOrders((prev) =>
      prev.map((item) =>
        item.id === updated.id
          ? {
              ...item,
              ...updated,
              userBank: updated.userBank ?? item.userBank,
              product: updated.product ?? item.product,
            }
          : item,
      ),
    );
  };

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId],
  );

  const enrichedOrders = useMemo(() => {
    return orders.map((order) => {
      const product = productById.get(order.productId);
      const brand = product ? brandById.get(product.brandId) : undefined;
      const dealStatus = deriveDealStatus(order);
      const escrow = deriveEscrowOrderState(order);
      const stateLabel = getReadableStateLabel(escrow.code);
      const reviewCountdown = getReviewCountdownInfo(order);
      const daysLeft = calculateReviewDaysLeft(order);
      const finances = calculateOrderFinances(
        order,
        product,
        order.mediatorCommission ?? 0,
      );
      const customerName =
        order.forUserName ||
        order.reviewerProfileName ||
        order.userEmail ||
        'Member';
      const roleLabel =
        order.createdByRole === 'mediator' ? 'Mediator' : 'User';
      const brandName =
        brand?.name ??
        (product?.sourcePlatform === 'flipkart' ? 'Flipkart' : 'Amazon');
      const reference = order.orderId || `#${order.id.slice(-6)}`;

      return {
        order,
        product,
        brand,
        brandName,
        reference,
        customerName,
        roleLabel,
        dealStatus,
        escrow,
        stateLabel,
        reviewCountdown,
        daysLeft,
        finances,
      };
    });
  }, [orders, productById, brandById]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedOrders.filter((entry) => {
      if (statusFilter !== 'All' && entry.dealStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const prodName = entry.product?.name ?? '';
      return (
        prodName.toLowerCase().includes(q) ||
        entry.brandName.toLowerCase().includes(q) ||
        entry.reference.toLowerCase().includes(q) ||
        entry.customerName.toLowerCase().includes(q) ||
        (entry.order.mediatorName || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedOrders, statusFilter, query]);

  const summary = useMemo(() => {
    let pendingVerify = 0;
    let dueOrOverdue = 0;
    let totalGmv = 0;
    let netProfit = 0;

    for (const entry of enrichedOrders) {
      totalGmv += entry.order.orderAmount;
      netProfit += entry.finances.adminProfit;
      if ((entry.order.adminVerificationStatus ?? 'PENDING') === 'PENDING') {
        pendingVerify += 1;
      }
      if (
        !entry.order.finalReviewScreenshotUrl &&
        entry.order.adminVerificationStatus !== 'REJECTED' &&
        entry.order.refundStatus !== 'APPROVED'
      ) {
        dueOrOverdue += 1;
      }
    }

    return {
      totalDeals: enrichedOrders.length,
      pendingVerify,
      dueOrOverdue,
      totalGmv,
      netProfit,
    };
  }, [enrichedOrders]);

  const filteredNetProfit = useMemo(
    () =>
      filteredRows.reduce(
        (acc, entry) => acc + entry.finances.adminProfit,
        0,
      ),
    [filteredRows],
  );

  const filteredGmv = useMemo(
    () => filteredRows.reduce((acc, entry) => acc + entry.order.orderAmount, 0),
    [filteredRows],
  );

  const handleVerifyOrder = async (
    order: OrderSubmission,
    decision: 'VERIFIED' | 'REJECTED',
  ) => {
    setBusyAction(decision === 'VERIFIED' ? 'verify' : 'reject-order');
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
      setToast(err instanceof Error ? err.message : 'Failed to verify order.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApproveReview = async (
    order: OrderSubmission,
    decision: 'APPROVED' | 'REJECTED',
  ) => {
    setBusyAction(decision === 'APPROVED' ? 'approve-review' : 'reject-review');
    try {
      const updated = await approveOrderReview(order.id, decision);
      replaceOrderInState(updated);
      setToast(
        decision === 'APPROVED'
          ? `Review approved for #${order.orderId || order.id.slice(-6)}.`
          : `Review rejected for #${order.orderId || order.id.slice(-6)}.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update review status.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdatePayoutStatus = async (
    order: OrderSubmission,
    payload: {
      sellerPaymentStatus?: TriplePayoutStatus;
      userPayoutStatus?: TriplePayoutStatus;
      mediatorPayoutStatus?: TriplePayoutStatus;
    },
  ) => {
    const keys = Object.keys(payload);
    setBusyAction(keys.length > 1 ? 'mark-all-paid' : keys[0] ?? 'payout');
    try {
      const updated = await updateOrderTriplePayoutStatus(order.id, payload);
      replaceOrderInState(updated);
      setToast(
        keys.length > 1
          ? `All payouts marked paid for #${order.orderId || order.id.slice(-6)}.`
          : `Payout status updated for #${order.orderId || order.id.slice(-6)}.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update payout status.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRowKeyDown = (
    e: KeyboardEvent<HTMLDivElement>,
    orderId: string,
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelectedOrderId(orderId);
    }
  };

  return (
    <AppShell variant="admin" title="Deals Ledger">
      <div className="sv-ledger-page flex flex-col gap-3">
        {/* Compact Command Center Header + Right-Aligned Filter & Search Toolbar */}
        <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="sv-h2 text-ink truncate">Deals Ledger</h1>
            <Chip tone="neutral">{summary.totalDeals} deals</Chip>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-2 w-full lg:w-auto">
            <div className="w-full sm:w-60">
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search order, product, party"
                aria-label="Filter deals ledger"
                leftIcon={<Search className="w-4 h-4" />}
              />
            </div>

            <div
              role="tablist"
              aria-label="Ledger status filter"
              className="sv-tablist sm:justify-end"
            >
              {STATUS_TABS.map((tab) => {
                const active = tab === statusFilter;
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatusFilter(tab)}
                    className={`sv-tab-btn ${
                      active ? 'sv-tab-btn--active' : ''
                    }`.trim()}
                  >
                    <span>{tab}</span>
                    {active && (
                      <span className="sv-tab-indicator" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </header>

        {/* Compact 4-Metric Command Center Strip */}
        <section
          aria-label="Deals command summary"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        >
          <Card className="sv-kpi-card p-3 flex items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="sv-micro text-ink-secondary truncate">
                Total Deals
              </span>
              <span className="sv-h2 font-bold text-ink tabular-nums">
                {summary.totalDeals}
              </span>
            </div>
            <span className="sv-kpi-icon-badge sv-kpi-icon-badge--accent">
              <Layers className="w-4 h-4" aria-hidden="true" />
            </span>
          </Card>

          <Card className="sv-kpi-card p-3 flex items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="sv-micro text-ink-secondary truncate">
                Pending Verify
              </span>
              <span className="sv-h2 font-bold text-ink tabular-nums">
                {summary.pendingVerify}
              </span>
            </div>
            <span className="sv-kpi-icon-badge sv-kpi-icon-badge--warning">
              <ShieldAlert className="w-4 h-4" aria-hidden="true" />
            </span>
          </Card>

          <Card className="sv-kpi-card p-3 flex items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="sv-micro text-ink-secondary truncate">
                Awaiting Review
              </span>
              <span className="sv-h2 font-bold text-ink tabular-nums">
                {summary.dueOrOverdue}
              </span>
            </div>
            <span className="sv-kpi-icon-badge sv-kpi-icon-badge--warning">
              <Clock className="w-4 h-4" aria-hidden="true" />
            </span>
          </Card>

          <Card className="sv-kpi-card p-3 flex items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="sv-micro text-ink-secondary truncate">
                Net Profit
              </span>
              <span
                className={`sv-h2 font-bold tabular-nums ${
                  summary.netProfit < 0 ? 'text-danger' : 'text-success'
                }`}
              >
                {summary.netProfit >= 0
                  ? `+ ${formatINR(summary.netProfit)}`
                  : formatINR(summary.netProfit)}
              </span>
            </div>
            <span className="sv-kpi-icon-badge sv-kpi-icon-badge--success">
              <IndianRupee className="w-4 h-4" aria-hidden="true" />
            </span>
          </Card>
        </section>

        {/* Custom Flex/Grid High-Density Ledger */}
        <section
          aria-label="Deals command center list"
          className="sv-ledger-shell"
        >
          <div className="sv-ledger-head" aria-hidden="true">
            <span className="sv-micro text-ink-secondary">Product</span>
            <span className="sv-micro text-ink-secondary">Parties</span>
            <span className="sv-micro text-ink-secondary text-right">
              Amount &amp; Profit
            </span>
            <span className="sv-micro text-ink-secondary">
              Timeline &amp; State
            </span>
            <span className="sv-micro text-ink-secondary text-right">
              Action
            </span>
          </div>

          {loading ? (
            <div className="sv-ledger-list p-4 gap-3" aria-busy="true">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-4 p-3 rounded-lg border border-line"
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <Skeleton variant="circle" />
                    <div className="flex flex-col gap-1.5 flex-1">
                      <Skeleton variant="heading" />
                      <Skeleton variant="text" />
                    </div>
                  </div>
                  <Skeleton variant="pill" />
                </div>
              ))}
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="sv-ledger-list items-center justify-center p-6">
              <EmptyState
                title="No matching deals"
                description="No orders match the current status filter and search query."
                action={{
                  label: 'Reset filters',
                  onClick: () => {
                    setStatusFilter('All');
                    setQuery('');
                  },
                }}
              />
            </div>
          ) : (
            <div className="sv-ledger-list" role="list">
              {filteredRows.map((item) => {
                const {
                  order,
                  product,
                  brandName,
                  reference,
                  customerName,
                  roleLabel,
                  escrow,
                  stateLabel,
                  reviewCountdown,
                  finances,
                } = item;

                const profitPositive = finances.adminProfit >= 0;
                const formattedProfit = profitPositive
                  ? `+ ${formatINR(finances.adminProfit)}`
                  : formatINR(finances.adminProfit);

                return (
                  <div
                    key={order.id}
                    role="listitem"
                    tabIndex={0}
                    onClick={() => setSelectedOrderId(order.id)}
                    onKeyDown={(e) => handleRowKeyDown(e, order.id)}
                    aria-label={`Inspect order ${reference} for ${product?.name ?? 'Shop Product'}`}
                    className="sv-ledger-row"
                  >
                    {/* 1. Product: 40x40 rounded thumbnail, bold product name, brand name */}
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="sv-ledger-thumb">
                        <img
                          src={product?.imageUrl ?? DEFAULT_PRODUCT_IMAGE}
                          alt={product?.name ?? 'Product'}
                        />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="sv-body font-semibold text-ink truncate">
                          {product?.name ?? 'Shop Product'}
                        </span>
                        <span className="sv-micro text-ink-secondary truncate">
                          {brandName} · #{reference} · {order.orderDate}
                        </span>
                      </div>
                    </div>

                    {/* 2. Parties: User Name (with role chip) -> Mediator Name */}
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="sv-label font-medium text-ink truncate">
                        {customerName}
                      </span>
                      <Chip tone="neutral">{roleLabel}</Chip>
                      <ArrowRight
                        className="w-3.5 h-3.5 text-ink-tertiary shrink-0"
                        aria-hidden="true"
                      />
                      <span className="sv-label text-ink-secondary truncate">
                        {order.mediatorName || 'Direct'}
                      </span>
                    </div>

                    {/* 3. Amount: Total Order Amount + Net Profit in green */}
                    <div className="flex flex-row lg:flex-col items-baseline lg:items-end justify-between gap-2 lg:gap-0.5">
                      <span className="sv-body font-semibold text-ink tabular-nums">
                        {formatINR(order.orderAmount)}
                      </span>
                      <span
                        className={`sv-label font-semibold tabular-nums ${
                          profitPositive ? 'text-success' : 'text-danger'
                        }`}
                      >
                        {formattedProfit}
                      </span>
                    </div>

                    {/* 4. Timeline / State + X Days Left / Review Overdue */}
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <Chip tone={escrow.tone}>{stateLabel}</Chip>
                      {!order.finalReviewScreenshotUrl &&
                        order.adminVerificationStatus !== 'REJECTED' &&
                        order.refundStatus !== 'APPROVED' && (
                          <Chip tone={reviewCountdown.tone}>
                            {reviewCountdown.label}
                          </Chip>
                        )}
                    </div>

                    {/* 5. Actions: Quick View button */}
                    <div
                      className="flex items-center justify-end"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        leftIcon={<Eye className="w-3.5 h-3.5" />}
                        onClick={() => setSelectedOrderId(order.id)}
                      >
                        View
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Anchored Footer Eliminating Blank White Space */}
          <footer className="sv-ledger-footer">
            <span className="sv-label text-ink-secondary">
              Showing <strong className="text-ink">{filteredRows.length}</strong>{' '}
              of <strong className="text-ink">{summary.totalDeals}</strong> deals
            </span>
            <div className="flex flex-wrap items-center gap-4">
              <span className="sv-label text-ink-secondary tabular-nums">
                Filtered Volume:{' '}
                <strong className="text-ink">{formatINR(filteredGmv)}</strong>
              </span>
              <span className="sv-label text-ink-secondary tabular-nums">
                Filtered Net Profit:{' '}
                <strong
                  className={
                    filteredNetProfit < 0 ? 'text-danger' : 'text-success'
                  }
                >
                  {filteredNetProfit >= 0
                    ? `+ ${formatINR(filteredNetProfit)}`
                    : formatINR(filteredNetProfit)}
                </strong>
              </span>
            </div>
          </footer>
        </section>
      </div>

      {/* Command Center Detail Modal (Desktop) / BottomSheet (Mobile) */}
      <DealDetailModal
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrderId(null)}
        order={selectedOrder}
        product={
          selectedOrder ? productById.get(selectedOrder.productId) : undefined
        }
        brand={(() => {
          if (!selectedOrder) return undefined;
          const p = productById.get(selectedOrder.productId);
          return p ? brandById.get(p.brandId) : undefined;
        })()}
        busyAction={busyAction}
        onVerifyOrder={handleVerifyOrder}
        onApproveReview={handleApproveReview}
        onUpdatePayoutStatus={handleUpdatePayoutStatus}
      />

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
