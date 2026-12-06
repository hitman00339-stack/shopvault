import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  IndianRupee,
  ShieldAlert,
  Users,
  XCircle,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  Avatar,
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Table,
  Toast,
  type ChipTone,
  type TableColumn,
} from '../../components/ui';
import type { MediatorProfile } from '../../data/mediator';
import type {
  Brand,
  OrderSubmission,
  PayoutStatus,
  Product,
} from '../../data/products';
import {
  approveOrderReview,
  decideOrderRefund,
  deriveEscrowOrderState,
  fetchAllOrders,
  fetchAllUsers,
  fetchBrands,
  fetchMediators,
  fetchProducts,
  updateOrderFinancials,
  type AdminDirectoryUser,
} from '../../lib/api';
import { formatINR } from '../../lib/utils';

const ExportSheet = lazy(() =>
  import('../../components/admin/ExportSheet').then((m) => ({
    default: m.ExportSheet,
  })),
);

type AdminTab =
  | 'Overview'
  | 'Reviews to Approve'
  | 'Refund Requests'
  | 'Financials'
  | 'Brand View'
  | 'Mediator View';

const ADMIN_TABS: AdminTab[] = [
  'Overview',
  'Reviews to Approve',
  'Refund Requests',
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

function payoutTone(status: PayoutStatus | undefined): ChipTone {
  switch (status) {
    case 'PAID_TO_USER':
      return 'success';
    case 'COMMISSION_PAID':
      return 'blue';
    default:
      return 'warning';
  }
}

function buildVolumePath(
  values: number[],
  width: number,
  height: number,
  padY: number,
): string {
  const max = Math.max(...values, 1);
  const stepX = width / Math.max(values.length - 1, 1);
  return values
    .map((v, i) => {
      const x = i * stepX;
      const y = height - padY - (v / max) * (height - padY * 2);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export function DashboardPage() {
  const shouldReduceMotion = useReducedMotion();
  const fadeUpInitial = shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 20 };
  const fadeUpAnimate = shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 };
  const [activeTab, setActiveTab] = useState<AdminTab>('Overview');
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [previewProof, setPreviewProof] = useState<{
    title: string;
    url: string;
    link?: string;
  } | null>(null);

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
          ? `Order #${order.orderId || order.id.slice(-6)} verified (15-day timer started).`
          : `Order #${order.orderId || order.id.slice(-6)} rejected.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to verify order.',
      );
    }
  };

  const handleReviewDecision = async (
    order: OrderSubmission,
    decision: 'APPROVED' | 'REJECTED',
  ) => {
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
        err instanceof Error ? err.message : 'Failed to update review approval.',
      );
    }
  };

  const handleRefundDecision = async (
    order: OrderSubmission,
    decision: 'APPROVED' | 'REJECTED',
  ) => {
    try {
      const updated = await decideOrderRefund(order.id, decision);
      replaceOrderInState(updated);
      setToast(
        decision === 'APPROVED'
          ? `Refund approved for #${order.orderId || order.id.slice(-6)}.`
          : `Refund rejected for #${order.orderId || order.id.slice(-6)}.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update refund status.',
      );
    }
  };

  const handleSaveCommission = async (order: OrderSubmission) => {
    const raw = commissionDrafts[order.id] ?? String(order.mediatorCommission ?? 0);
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

  const handlePayoutChange = async (
    order: OrderSubmission,
    payoutStatus: PayoutStatus,
  ) => {
    try {
      const updated = await updateOrderFinancials(order.id, { payoutStatus });
      replaceOrderInState(updated);
      setToast(
        `Payout marked as ${payoutStatus.replace(/_/g, ' ')} for #${order.orderId || order.id.slice(-6)}.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update payout status.',
      );
    }
  };

  const recentOrders = useMemo(() => orders.slice(0, 12), [orders]);

  const reviewsQueue = useMemo(
    () =>
      orders.filter(
        (o) =>
          Boolean(o.finalReviewScreenshotUrl) ||
          o.reviewApprovalStatus === 'PENDING',
      ),
    [orders],
  );

  const refundQueue = useMemo(
    () => orders.filter((o) => o.refundStatus && o.refundStatus !== 'NONE'),
    [orders],
  );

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
    const openDisputes = orders.filter(
      (o) =>
        o.refundStatus === 'REQUESTED' ||
        o.adminVerificationStatus === 'REJECTED',
    ).length;
    const processedCount = orders.filter(
      (o) => o.mediatorVerification.status !== 'pending',
    ).length;
    const slaPct =
      orders.length === 0
        ? 0
        : Math.round((processedCount / orders.length) * 100);

    return [
      {
        label: 'Active Users',
        value: String(users.length),
        badgeClass: 'sv-kpi-icon-badge--success',
        icon: <Users className="w-4 h-4" aria-hidden="true" />,
      },
      {
        label: 'Total GMV',
        value: formatINR(totalGmv),
        badgeClass: 'sv-kpi-icon-badge--success',
        icon: <IndianRupee className="w-4 h-4" aria-hidden="true" />,
      },
      {
        label: 'Open Disputes',
        value: String(openDisputes),
        badgeClass: 'sv-kpi-icon-badge--danger',
        icon: <ShieldAlert className="w-4 h-4" aria-hidden="true" />,
      },
      {
        label: 'Mediator SLA',
        value: `${slaPct}%`,
        badgeClass: 'sv-kpi-icon-badge--accent',
        icon: <CheckCircle2 className="w-4 h-4" aria-hidden="true" />,
      },
    ];
  }, [users, orders]);

  const volumeSeries = useMemo(() => {
    const today = new Date();
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() - (6 - i));
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-IN', { weekday: 'short' });
      const dayOrders = orders.filter((o) => o.submittedAt.slice(0, 10) === key);
      const gmv = dayOrders.reduce((sum, o) => sum + o.orderAmount, 0);
      const disputes = dayOrders.filter(
        (o) =>
          o.refundStatus === 'REQUESTED' ||
          o.adminVerificationStatus === 'REJECTED',
      ).length;
      return { day: label, gmv, disputes };
    });
    return days;
  }, [orders]);

  const recentSignups = useMemo(() => users.slice(0, 5), [users]);

  const chartW = 640;
  const chartH = 200;
  const padY = 20;

  const gmvValues = volumeSeries.map((p) => p.gmv);
  const disputeValues = volumeSeries.map((p) => p.disputes);
  const gmvLine = buildVolumePath(gmvValues, chartW, chartH, padY);
  const gmvArea = `${gmvLine} L${chartW},${chartH} L0,${chartH} Z`;
  const disputeLine = buildVolumePath(disputeValues, chartW, chartH, padY);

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

  const reviewColumns: TableColumn<OrderSubmission>[] = [
    {
      key: 'order',
      header: 'Order / Shopper',
      align: 'left',
      render: (row) => {
        const prod = productById.get(row.productId);
        return (
          <div className="flex flex-col min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {prod?.name ?? 'Shop Product'}
            </span>
            <span className="sv-micro text-ink-secondary">
              #{row.orderId || row.id.slice(-6)} ·{' '}
              {row.forUserName || row.reviewerProfileName} · Mediator:{' '}
              {row.mediatorName}
            </span>
          </div>
        );
      },
    },
    {
      key: 'proof',
      header: 'Review Proof',
      align: 'left',
      render: (row) => (
        <div className="flex items-center gap-3">
          {row.finalReviewScreenshotUrl && (
            <button
              type="button"
              onClick={() =>
                setPreviewProof({
                  title: `Review Proof #${row.orderId || row.id.slice(-6)}`,
                  url: row.finalReviewScreenshotUrl ?? row.screenshotUrl,
                  link: row.reviewLink,
                })
              }
              className="sv-table-thumb p-0 border-0 cursor-pointer"
              aria-label="Inspect review screenshot"
            >
              <img
                src={row.finalReviewScreenshotUrl}
                alt="Final review screenshot"
              />
            </button>
          )}
          {row.reviewLink ? (
            <a
              href={row.reviewLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 sv-label text-accent no-underline"
            >
              <span>Review Link</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          ) : (
            <span className="sv-micro text-ink-secondary">
              Screenshot proof only
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Approval Status',
      align: 'left',
      render: (row) => {
        const st = row.reviewApprovalStatus ?? 'PENDING';
        return (
          <Chip
            tone={
              st === 'APPROVED'
                ? 'success'
                : st === 'REJECTED'
                  ? 'danger'
                  : 'purple'
            }
          >
            {st}
          </Chip>
        );
      },
    },
    {
      key: 'actions',
      header: 'Decision',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            leftIcon={<CheckCircle2 className="w-4 h-4" />}
            onClick={() => handleReviewDecision(row, 'APPROVED')}
          >
            Approve
          </Button>
          <Button
            variant="danger"
            size="sm"
            leftIcon={<XCircle className="w-4 h-4" />}
            onClick={() => handleReviewDecision(row, 'REJECTED')}
          >
            Reject
          </Button>
        </div>
      ),
    },
  ];

  const refundColumns: TableColumn<OrderSubmission>[] = [
    {
      key: 'order',
      header: 'Order / Shopper',
      align: 'left',
      render: (row) => {
        const prod = productById.get(row.productId);
        return (
          <div className="flex flex-col min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {prod?.name ?? 'Shop Product'}
            </span>
            <span className="sv-micro text-ink-secondary">
              #{row.orderId || row.id.slice(-6)} ·{' '}
              {row.userBank?.name || row.forUserName || row.reviewerProfileName}
            </span>
          </div>
        );
      },
    },
    {
      key: 'bank',
      header: 'Saved Bank Details',
      align: 'left',
      render: (row) =>
        row.userBank?.bankName ? (
          <div className="flex flex-col">
            <span className="sv-label text-ink">
              {row.userBank.bankName} · {row.userBank.ifscCode}
            </span>
            <span className="sv-micro text-ink-secondary tabular-nums">
              Acc: {row.userBank.accountNumber}
            </span>
          </div>
        ) : (
          <span className="sv-micro text-ink-tertiary">
            No bank details saved
          </span>
        ),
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
      key: 'status',
      header: 'Refund Status',
      align: 'left',
      render: (row) => (
        <Chip
          tone={
            row.refundStatus === 'APPROVED'
              ? 'success'
              : row.refundStatus === 'REJECTED'
                ? 'neutral'
                : 'danger'
          }
        >
          {row.refundStatus}
        </Chip>
      ),
    },
    {
      key: 'actions',
      header: 'Decision',
      align: 'right',
      render: (row) =>
        row.refundStatus === 'REQUESTED' ? (
          <div className="inline-flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={() => handleRefundDecision(row, 'APPROVED')}
            >
              Approve
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => handleRefundDecision(row, 'REJECTED')}
            >
              Reject
            </Button>
          </div>
        ) : (
          <span className="sv-micro text-ink-tertiary">Processed</span>
        ),
    },
  ];

  const financialColumns: TableColumn<OrderSubmission>[] = [
    {
      key: 'order',
      header: 'Order / Mediator',
      align: 'left',
      render: (row) => {
        const prod = productById.get(row.productId);
        return (
          <div className="flex flex-col min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              #{row.orderId || row.id.slice(-6)} · {prod?.name ?? 'Shop Product'}
            </span>
            <span className="sv-micro text-ink-secondary">
              Mediator: {row.mediatorName} · Shopper:{' '}
              {row.forUserName || row.reviewerProfileName}
            </span>
          </div>
        );
      },
    },
    {
      key: 'amount',
      header: 'Order Amount',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(row.orderAmount)}
        </span>
      ),
    },
    {
      key: 'commission',
      header: 'Mediator Commission (₹)',
      align: 'left',
      render: (row) => {
        const val =
          commissionDrafts[row.id] ?? String(row.mediatorCommission ?? 0);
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
              aria-label={`Commission for order ${row.orderId || row.id}`}
              className="sv-select w-28"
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
      key: 'profit',
      header: 'Admin Profit (₹)',
      align: 'right',
      render: (row) => {
        const profit = productById.get(row.productId)?.adminProfit ?? 0;
        return (
          <span className="sv-body font-semibold text-success tabular-nums">
            {formatINR(profit)}
          </span>
        );
      },
    },
    {
      key: 'payout',
      header: 'Payout Status',
      align: 'left',
      render: (row) => (
        <div className="inline-flex items-center gap-2">
          <Chip tone={payoutTone(row.payoutStatus)}>
            {(row.payoutStatus ?? 'PENDING').replace(/_/g, ' ')}
          </Chip>
          <select
            aria-label={`Payout status for order ${row.orderId || row.id}`}
            value={row.payoutStatus ?? 'PENDING'}
            onChange={(e) =>
              handlePayoutChange(row, e.target.value as PayoutStatus)
            }
            className="sv-select"
          >
            <option value="PENDING">PENDING</option>
            <option value="PAID_TO_USER">PAID_TO_USER</option>
            <option value="COMMISSION_PAID">COMMISSION_PAID</option>
          </select>
        </div>
      ),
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
              Escrow verifications, review approvals, refund requests, financials, and exports.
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
            {/* KPI Row */}
            <section
              aria-label="Key marketplace metrics"
              className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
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

            {/* Recent Orders with Amount Received & Admin Verify */}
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
                              <span className="sv-label text-ink">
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
                                onClick={() => handleAdminVerify(row, 'VERIFIED')}
                              >
                                Verify
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                fullWidth
                                onClick={() => handleAdminVerify(row, 'REJECTED')}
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

            {/* Single Volume Trend Chart (real 7-day INR volume) */}
            <motion.section
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.4, delay: 0.4 }}
              aria-label="Weekly volume trend"
            >
              <Card className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <h2 className="sv-h2 text-ink">Volume &amp; Dispute Trend</h2>
                    <span className="sv-label text-ink-secondary">
                      7-day gross marketplace value (₹) vs. disputes
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Chip tone="success">GMV (₹)</Chip>
                    <Chip tone="warning">Disputes</Chip>
                  </div>
                </div>

                <div className="w-full overflow-hidden">
                  <svg
                    viewBox={`0 0 ${chartW} ${chartH}`}
                    role="img"
                    aria-label="7-day GMV and dispute trend chart"
                    className="w-full h-auto block"
                  >
                    <line
                      x1="0"
                      y1={padY}
                      x2={chartW}
                      y2={padY}
                      stroke="var(--line)"
                      strokeWidth="1"
                    />
                    <line
                      x1="0"
                      y1={chartH / 2}
                      x2={chartW}
                      y2={chartH / 2}
                      stroke="var(--line)"
                      strokeWidth="1"
                    />
                    <line
                      x1="0"
                      y1={chartH - 1}
                      x2={chartW}
                      y2={chartH - 1}
                      stroke="var(--line)"
                      strokeWidth="1"
                    />
                    <path d={gmvArea} fill="var(--success-tint)" />
                    <path
                      d={gmvLine}
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={disputeLine}
                      fill="none"
                      stroke="var(--warning)"
                      strokeWidth="2"
                      strokeDasharray="4 4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>

                <div className="grid grid-cols-7 gap-2 pt-1">
                  {volumeSeries.map((pt, i) => (
                    <div key={`${pt.day}-${i}`} className="flex flex-col items-start min-w-0">
                      <span className="sv-micro text-ink-tertiary">{pt.day}</span>
                      <span className="sv-label text-ink tabular-nums">
                        {formatINR(pt.gmv)}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            </motion.section>

            {/* Two Lists: Mediator load + Recent signups */}
            <motion.div
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.4, delay: 0.5 }}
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
                          <div className="flex items-center gap-2 shrink-0">
                            <Chip tone="warning">{med.pendingCount} pending</Chip>
                          </div>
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

        {activeTab === 'Reviews to Approve' && (
          <section
            aria-label="Reviews to Approve"
            className="sv-tab-panel flex flex-col gap-4"
          >
            {reviewsQueue.length === 0 ? (
              <EmptyState
                title="No reviews pending approval"
                description="Final review links and screenshots submitted after the 15-day window will appear here."
              />
            ) : (
              <>
                <Table
                  ariaLabel="Submitted review proofs"
                  columns={reviewColumns}
                  rows={reviewsQueue}
                  keyExtractor={(r) => r.id}
                />
                <div className="sv-mobile-cards">
                  {reviewsQueue.map((row) => {
                    const prod = productById.get(row.productId);
                    const st = row.reviewApprovalStatus ?? 'PENDING';
                    return (
                      <Card key={row.id} className="flex flex-col gap-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-col gap-1 min-w-0">
                            <span className="sv-body font-semibold text-ink">
                              {prod?.name ?? 'Shop Product'}
                            </span>
                            <span className="sv-micro text-ink-secondary">
                              #{row.orderId || row.id.slice(-6)} ·{' '}
                              {row.forUserName || row.reviewerProfileName}
                            </span>
                          </div>
                          <Chip
                            tone={
                              st === 'APPROVED'
                                ? 'success'
                                : st === 'REJECTED'
                                  ? 'danger'
                                  : 'purple'
                            }
                          >
                            {st}
                          </Chip>
                        </div>
                        {row.finalReviewScreenshotUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewProof({
                                title: `Review Proof #${row.orderId || row.id.slice(-6)}`,
                                url:
                                  row.finalReviewScreenshotUrl ??
                                  row.screenshotUrl,
                                link: row.reviewLink,
                              })
                            }
                            className="sv-btn sv-btn--secondary sv-btn--sm"
                          >
                            Inspect Review Screenshot
                          </button>
                        )}
                        <div className="flex items-center gap-2 pt-2 border-t border-line">
                          <Button
                            variant="primary"
                            size="sm"
                            fullWidth
                            onClick={() => handleReviewDecision(row, 'APPROVED')}
                          >
                            Approve
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            fullWidth
                            onClick={() => handleReviewDecision(row, 'REJECTED')}
                          >
                            Reject
                          </Button>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        )}

        {activeTab === 'Refund Requests' && (
          <section
            aria-label="Refund Requests"
            className="sv-tab-panel flex flex-col gap-4"
          >
            {refundQueue.length === 0 ? (
              <EmptyState
                title="No refund requests"
                description="Refund requests submitted by shoppers or mediators will appear here with saved bank details."
              />
            ) : (
              <>
                <Table
                  ariaLabel="Refund requests queue"
                  columns={refundColumns}
                  rows={refundQueue}
                  keyExtractor={(r) => r.id}
                />
                <div className="sv-mobile-cards">
                  {refundQueue.map((row) => {
                    const prod = productById.get(row.productId);
                    return (
                      <Card key={row.id} className="flex flex-col gap-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-col gap-1 min-w-0">
                            <span className="sv-body font-semibold text-ink">
                              {prod?.name ?? 'Shop Product'}
                            </span>
                            <span className="sv-micro text-ink-secondary">
                              #{row.orderId || row.id.slice(-6)} ·{' '}
                              {formatINR(row.orderAmount)}
                            </span>
                          </div>
                          <Chip
                            tone={
                              row.refundStatus === 'APPROVED'
                                ? 'success'
                                : row.refundStatus === 'REJECTED'
                                  ? 'neutral'
                                  : 'danger'
                            }
                          >
                            {row.refundStatus}
                          </Chip>
                        </div>
                        {row.userBank?.bankName && (
                          <span className="sv-label text-ink-secondary">
                            {row.userBank.bankName} · {row.userBank.accountNumber}{' '}
                            ({row.userBank.ifscCode})
                          </span>
                        )}
                        {row.refundStatus === 'REQUESTED' && (
                          <div className="flex items-center gap-2 pt-2 border-t border-line">
                            <Button
                              variant="primary"
                              size="sm"
                              fullWidth
                              onClick={() =>
                                handleRefundDecision(row, 'APPROVED')
                              }
                            >
                              Approve
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              fullWidth
                              onClick={() =>
                                handleRefundDecision(row, 'REJECTED')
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
          </section>
        )}

        {activeTab === 'Financials' && (
          <section
            aria-label="Order Financials and Commissions"
            className="sv-tab-panel flex flex-col gap-4"
          >
            {orders.length === 0 ? (
              <EmptyState
                title="No orders for financial tracking"
                description="Set mediator commissions and payout statuses once orders are submitted."
              />
            ) : (
              <>
                <Table
                  ariaLabel="Financial tracking table"
                  columns={financialColumns}
                  rows={orders}
                  keyExtractor={(r) => r.id}
                />
                <div className="sv-mobile-cards">
                  {orders.map((row) => {
                    const val =
                      commissionDrafts[row.id] ??
                      String(row.mediatorCommission ?? 0);
                    const profit = productById.get(row.productId)?.adminProfit ?? 0;
                    return (
                      <Card key={row.id} className="flex flex-col gap-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="sv-label font-semibold text-ink">
                            #{row.orderId || row.id.slice(-6)} ·{' '}
                            {row.mediatorName}
                          </span>
                          <div className="flex flex-col items-end">
                            <span className="sv-body font-semibold text-ink tabular-nums">
                              {formatINR(row.orderAmount)}
                            </span>
                            <span className="sv-micro text-success tabular-nums">
                              Profit: {formatINR(profit)}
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
                            aria-label={`Commission for order ${row.orderId || row.id}`}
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
                        <select
                          aria-label={`Payout status for order ${row.orderId || row.id}`}
                          value={row.payoutStatus ?? 'PENDING'}
                          onChange={(e) =>
                            handlePayoutChange(
                              row,
                              e.target.value as PayoutStatus,
                            )
                          }
                          className="sv-select"
                        >
                          <option value="PENDING">PENDING</option>
                          <option value="PAID_TO_USER">PAID_TO_USER</option>
                          <option value="COMMISSION_PAID">COMMISSION_PAID</option>
                        </select>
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
          </section>
        )}
      </div>

      <BottomSheet
        open={Boolean(previewProof)}
        onClose={() => setPreviewProof(null)}
        title={previewProof?.title ?? 'Proof'}
      >
        {previewProof && (
          <div className="flex flex-col gap-4">
            <img
              src={previewProof.url}
              alt={previewProof.title}
              className="sv-sample-img"
            />
            {previewProof.link && (
              <a
                href={previewProof.link}
                target="_blank"
                rel="noopener noreferrer"
                className="sv-btn sv-btn--secondary"
              >
                Open Review Link
              </a>
            )}
          </div>
        )}
      </BottomSheet>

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
