import { useMemo, useState, type CSSProperties } from 'react';
import { getLiveSiteOrigin } from '../../lib/constants';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  IndianRupee,
  Layers,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { DealDetailModal } from '../../components/admin/DealDetailModal';
import {
  BottomSheet,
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
  withQuotedOrderPricing,
  type Brand,
  type OrderSubmission,
  type Product,
  type TriplePayoutStatus,
} from '../../data/products';
import {
  approveOrderReview,
  createSharedLedgerLink,
  deriveEscrowOrderState,
  fetchAllOrders,
  fetchBrands,
  fetchProducts,
  fetchUserMediators,
  updateOrderFinancials,
  updateOrderTriplePayoutStatus,
} from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useDebounce } from '../../lib/useDebounce';
import {
  calculateOrderFinances,
  calculateReviewDaysLeft,
  formatINR,
  formatSubmittedAt,
  getReviewCountdownInfo,
  getTenDayProgress,
  resolveOrderDisplayProduct,
  sortMediatorsKaleenFirst,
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
      return 'Pending Review/Rating';
    case 'REVIEW_SUBMITTED':
      return 'Review Submitted - Awaiting Admin Approval';
    case 'REVIEW_APPROVED':
      return 'Completed / Approved';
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

interface EnrichedLedgerEntry {
  order: OrderSubmission;
  product: Product | undefined;
  productName: string;
  productImage: string;
  brand: Brand | undefined;
  brandName: string;
  reference: string;
  customerName: string;
  roleLabel: 'Mediator' | 'User';
  dealStatus: DealStatus;
  escrow: ReturnType<typeof deriveEscrowOrderState>;
  stateLabel: string;
  reviewCountdown: ReturnType<typeof getReviewCountdownInfo>;
  daysLeft: number;
  finances: ReturnType<typeof calculateOrderFinances>;
}

function toSubmittedBoundaryIso(
  dateStr: string,
  edge: 'start' | 'end',
): string | undefined {
  const trimmed = dateStr.trim();
  if (!trimmed) return undefined;
  const suffix = edge === 'start' ? 'T00:00:00.000' : 'T23:59:59.999';
  const parsed = new Date(`${trimmed}${suffix}`);
  return Number.isNaN(parsed.getTime()) ? trimmed : parsed.toISOString();
}

function toLocalYmd(isoOrDate?: string): string {
  if (!isoOrDate) return '';
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate.slice(0, 10);
  return parsed.toLocaleDateString('en-CA');
}

export function AdminDealsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<LedgerFilter>('All');
  const [selectedBrandId, setSelectedBrandId] = useState('');
  const [selectedMediatorId, setSelectedMediatorId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [submittedStartDate, setSubmittedStartDate] = useState('');
  const [submittedEndDate, setSubmittedEndDate] = useState('');
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query, 250);

  const submittedStartIso = useMemo(
    () => toSubmittedBoundaryIso(submittedStartDate, 'start'),
    [submittedStartDate],
  );
  const submittedEndIso = useMemo(
    () => toSubmittedBoundaryIso(submittedEndDate, 'end'),
    [submittedEndDate],
  );

  const ordersQueryKey = queryKeys.adminOrdersFiltered(
    submittedStartDate,
    submittedEndDate,
  );

  const { data: orders = [], isLoading: ordersLoading } = useQuery({
    queryKey: ordersQueryKey,
    queryFn: () =>
      fetchAllOrders({
        submittedStartDate: submittedStartIso,
        submittedEndDate: submittedEndIso,
        take: 100,
      }),
    placeholderData: (prev) => prev,
  });

  const { data: products = [], isLoading: productsLoading } = useQuery({
    queryKey: queryKeys.products,
    queryFn: () => fetchProducts({ take: 100 }),
  });

  const { data: brands = [], isLoading: brandsLoading } = useQuery({
    queryKey: queryKeys.brands,
    queryFn: fetchBrands,
  });

  const { data: rawMediators = [], isLoading: mediatorsLoading } = useQuery({
    queryKey: ['users', 'mediators'] as const,
    queryFn: fetchUserMediators,
  });

  const mediators = useMemo(
    () =>
      sortMediatorsKaleenFirst(
        rawMediators.filter((m) => m.status.toLowerCase() === 'approved'),
      ),
    [rawMediators],
  );

  const loading =
    ordersLoading || productsLoading || brandsLoading || mediatorsLoading;

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [lightboxOrder, setLightboxOrder] = useState<OrderSubmission | null>(
    null,
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [busyRowKey, setBusyRowKey] = useState<string | null>(null);
  const [includeDirectOrders, setIncludeDirectOrders] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const brandById = useMemo(
    () => new Map(brands.map((b) => [b.id, b])),
    [brands],
  );

  const selectedMediator = useMemo(
    () => mediators.find((m) => m.id === selectedMediatorId) ?? null,
    [mediators, selectedMediatorId],
  );

  const replaceOrderInCache = (updated: OrderSubmission) => {
    const updater = (prev: OrderSubmission[] = []) =>
      prev.map((item) =>
        item.id === updated.id
          ? {
              ...item,
              ...updated,
              userBank: updated.userBank ?? item.userBank,
              product: updated.product ?? item.product,
            }
          : item,
      );
    queryClient.setQueryData<OrderSubmission[]>(ordersQueryKey, updater);
    queryClient.setQueryData<OrderSubmission[]>(queryKeys.adminOrders, updater);
  };

  const patchOrderInCache = (
    orderId: string,
    patch: Partial<OrderSubmission>,
  ) => {
    const updater = (prev: OrderSubmission[] = []) =>
      prev.map((item) => (item.id === orderId ? { ...item, ...patch } : item));
    queryClient.setQueryData<OrderSubmission[]>(ordersQueryKey, updater);
    queryClient.setQueryData<OrderSubmission[]>(queryKeys.adminOrders, updater);
  };

  const enrichedOrders = useMemo<EnrichedLedgerEntry[]>(() => {
    return orders.map((order) => {
      const catalogProduct = productById.get(order.productId);
      const embeddedProduct = order.product as Partial<Product> | undefined;
      const product: Product | undefined =
        catalogProduct ??
        (embeddedProduct?.id ? (embeddedProduct as Product) : undefined);
      const brandId = product?.brandId || order.product?.brand?.id;
      const brand =
        (brandId ? brandById.get(brandId) : undefined) ??
        (order.product?.brand?.name
          ? ({
              id: order.product.brand.id || brandId || '',
              name: order.product.brand.name,
            } as Brand)
          : undefined);
      const { productName, productImage, brandName } =
        resolveOrderDisplayProduct(order, product, brand);
      const dealStatus = deriveDealStatus(order);
      const escrow = deriveEscrowOrderState(order);
      const stateLabel = getReadableStateLabel(escrow.code);
      const reviewCountdown = getReviewCountdownInfo(order);
      const daysLeft = calculateReviewDaysLeft(order);
      const finances = calculateOrderFinances(
        order,
        withQuotedOrderPricing(order, product),
        order.mediatorCommission ?? 0,
      );
      const customerName =
        order.forUserName ||
        order.reviewerProfileName ||
        order.userEmail ||
        'Member';
      const roleLabel: 'Mediator' | 'User' =
        order.createdByRole === 'mediator' ? 'Mediator' : 'User';
      const reference = order.orderId || `#${order.id.slice(-6)}`;

      return {
        order,
        product,
        productName,
        productImage,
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

  const selectedEntry = useMemo(
    () =>
      selectedOrderId
        ? (enrichedOrders.find((e) => e.order.id === selectedOrderId) ?? null)
        : null,
    [enrichedOrders, selectedOrderId],
  );
  const selectedOrder = selectedEntry?.order ?? null;

  const filteredRows = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const targetMedName = selectedMediator?.name.trim().toLowerCase() ?? '';

    return enrichedOrders.filter((entry) => {
      if (statusFilter !== 'All' && entry.dealStatus !== statusFilter) {
        return false;
      }
      if (
        selectedBrandId &&
        (entry.product?.brandId || entry.brand?.id) !== selectedBrandId
      ) {
        return false;
      }
      if (selectedMediatorId) {
        const orderMedName = (entry.order.mediatorName || '')
          .trim()
          .toLowerCase();
        const matchesMediatorId = entry.order.userId === selectedMediatorId;
        const matchesMediatorName =
          Boolean(targetMedName) && orderMedName === targetMedName;
        if (!matchesMediatorId && !matchesMediatorName) {
          return false;
        }
      }

      const rawDate = (
        entry.order.orderDate || entry.order.submittedAt.slice(0, 10)
      ).slice(0, 10);
      if (startDate && rawDate < startDate) {
        return false;
      }
      if (endDate && rawDate > endDate) {
        return false;
      }

      if (submittedStartDate || submittedEndDate) {
        const subYmd = toLocalYmd(
          entry.order.createdAt || entry.order.submittedAt,
        );
        if (submittedStartDate && (!subYmd || subYmd < submittedStartDate)) {
          return false;
        }
        if (submittedEndDate && (!subYmd || subYmd > submittedEndDate)) {
          return false;
        }
      }

      if (!q) return true;
      return (
        entry.productName.toLowerCase().includes(q) ||
        entry.brandName.toLowerCase().includes(q) ||
        entry.reference.toLowerCase().includes(q) ||
        entry.customerName.toLowerCase().includes(q) ||
        (entry.order.mediatorName || '').toLowerCase().includes(q)
      );
    });
  }, [
    enrichedOrders,
    statusFilter,
    selectedBrandId,
    selectedMediatorId,
    selectedMediator,
    startDate,
    endDate,
    submittedStartDate,
    submittedEndDate,
    debouncedQuery,
  ]);

  const hasAnyActiveFilter = Boolean(
    statusFilter !== 'All' ||
      selectedBrandId ||
      selectedMediatorId ||
      startDate ||
      endDate ||
      submittedStartDate ||
      submittedEndDate ||
      query.trim(),
  );

  const resetAllFilters = () => {
    setStatusFilter('All');
    setSelectedBrandId('');
    setSelectedMediatorId('');
    setStartDate('');
    setEndDate('');
    setSubmittedStartDate('');
    setSubmittedEndDate('');
    setQuery('');
  };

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

  const verifyMutation = useMutation({
    mutationFn: ({
      order,
      decision,
    }: {
      order: OrderSubmission;
      decision: 'VERIFIED' | 'REJECTED';
    }) =>
      updateOrderFinancials(order.id, {
        adminVerificationStatus: decision,
      }),
    onMutate: async ({ order, decision }) => {
      setBusyAction(decision === 'VERIFIED' ? 'verify' : 'reject-order');
      setBusyRowKey(
        `${order.id}:${decision === 'VERIFIED' ? 'verify' : 'reject-order'}`,
      );
      await queryClient.cancelQueries({ queryKey: queryKeys.adminOrders });
      const previousOrders = queryClient.getQueryData<OrderSubmission[]>(
        ordersQueryKey,
      );
      patchOrderInCache(order.id, {
        adminVerificationStatus: decision,
        status: decision === 'VERIFIED' ? 'approved' : 'rejected',
        mediatorVerification: {
          ...order.mediatorVerification,
          status: decision === 'VERIFIED' ? 'verified' : 'rejected',
        },
      });
      return { previousOrders };
    },
    onSuccess: (updated, { order, decision }) => {
      replaceOrderInCache(updated);
      setToastTone('success');
      setToast(
        decision === 'VERIFIED'
          ? `Order #${order.orderId || order.id.slice(-6)} verified.`
          : `Order #${order.orderId || order.id.slice(-6)} rejected.`,
      );
    },
    onError: (err, _vars, context) => {
      if (context?.previousOrders) {
        queryClient.setQueryData(ordersQueryKey, context.previousOrders);
      }
      setToastTone('danger');
      setToast(err instanceof Error ? err.message : 'Failed to verify order.');
    },
    onSettled: () => {
      setBusyAction(null);
      setBusyRowKey(null);
    },
  });

  const approveReviewMutation = useMutation({
    mutationFn: ({
      order,
      decision,
    }: {
      order: OrderSubmission;
      decision: 'APPROVED' | 'REJECTED';
    }) => approveOrderReview(order.id, decision),
    onMutate: async ({ order, decision }) => {
      setBusyAction(decision === 'APPROVED' ? 'approve-review' : 'reject-review');
      setBusyRowKey(
        `${order.id}:${decision === 'APPROVED' ? 'approve-review' : 'reject-review'}`,
      );
      await queryClient.cancelQueries({ queryKey: queryKeys.adminOrders });
      const previousOrders = queryClient.getQueryData<OrderSubmission[]>(
        ordersQueryKey,
      );
      patchOrderInCache(order.id, {
        reviewApprovalStatus: decision,
        status: decision === 'APPROVED' ? 'approved' : 'rejected',
      });
      return { previousOrders };
    },
    onSuccess: (updated, { order, decision }) => {
      replaceOrderInCache(updated);
      setToastTone('success');
      setToast(
        decision === 'APPROVED'
          ? `Review approved for #${order.orderId || order.id.slice(-6)}.`
          : `Review rejected for #${order.orderId || order.id.slice(-6)}.`,
      );
    },
    onError: (err, _vars, context) => {
      if (context?.previousOrders) {
        queryClient.setQueryData(ordersQueryKey, context.previousOrders);
      }
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to update review status.',
      );
    },
    onSettled: () => {
      setBusyAction(null);
      setBusyRowKey(null);
    },
  });

  const payoutMutation = useMutation({
    mutationFn: ({
      order,
      payload,
    }: {
      order: OrderSubmission;
      payload: {
        sellerPaymentStatus?: TriplePayoutStatus;
        userPayoutStatus?: TriplePayoutStatus;
        mediatorPayoutStatus?: TriplePayoutStatus;
      };
    }) => updateOrderTriplePayoutStatus(order.id, payload),
    onMutate: async ({ order, payload }) => {
      const keys = Object.keys(payload);
      setBusyAction(keys.length > 1 ? 'mark-all-paid' : keys[0] ?? 'payout');
      await queryClient.cancelQueries({ queryKey: queryKeys.adminOrders });
      const previousOrders = queryClient.getQueryData<OrderSubmission[]>(
        ordersQueryKey,
      );
      patchOrderInCache(order.id, {
        ...payload,
        ...(payload.sellerPaymentStatus
          ? { amountReceived: payload.sellerPaymentStatus === 'PAID' }
          : {}),
        ...(payload.userPayoutStatus === 'PAID'
          ? { payoutStatus: 'PAID_TO_USER' }
          : payload.mediatorPayoutStatus === 'PAID'
            ? { payoutStatus: 'COMMISSION_PAID' }
            : {}),
      });
      return { previousOrders };
    },
    onSuccess: (updated, { order, payload }) => {
      replaceOrderInCache(updated);
      const keys = Object.keys(payload);
      setToastTone('success');
      setToast(
        keys.length > 1
          ? `All payouts marked paid for #${order.orderId || order.id.slice(-6)}.`
          : `Payout status updated for #${order.orderId || order.id.slice(-6)}.`,
      );
    },
    onError: (err, _vars, context) => {
      if (context?.previousOrders) {
        queryClient.setQueryData(ordersQueryKey, context.previousOrders);
      }
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to update payout status.',
      );
    },
    onSettled: () => {
      setBusyAction(null);
    },
  });

  const handleVerifyOrder = (
    order: OrderSubmission,
    decision: 'VERIFIED' | 'REJECTED',
  ) => {
    verifyMutation.mutate({ order, decision });
  };

  const handleApproveReview = (
    order: OrderSubmission,
    decision: 'APPROVED' | 'REJECTED',
  ) => {
    approveReviewMutation.mutate({ order, decision });
  };

  const handleUpdatePayoutStatus = (
    order: OrderSubmission,
    payload: {
      sellerPaymentStatus?: TriplePayoutStatus;
      userPayoutStatus?: TriplePayoutStatus;
      mediatorPayoutStatus?: TriplePayoutStatus;
    },
  ) => {
    payoutMutation.mutate({ order, payload });
  };

  const handleShareView = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const created = await createSharedLedgerLink({
        brandId: selectedBrandId,
        mediatorId: selectedMediatorId,
        mediatorName: selectedMediator?.name ?? '',
        startDate,
        endDate,
        submittedStartDate: submittedStartIso,
        submittedEndDate: submittedEndIso,
        statusFilter,
        includeDirectOrders,
        query: query.trim(),
      });

      const origin = getLiveSiteOrigin();
      const shareUrl = `${origin}/shared/ledger/${created.id}`;

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setToastTone('success');
        setToast('Shareable read-only ledger link copied to clipboard.');
      } else {
        setToastTone('success');
        setToast(`Share link ready: ${shareUrl}`);
      }
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error
          ? err.message
          : 'Failed to generate shareable ledger link.',
      );
    } finally {
      setSharing(false);
    }
  };

  return (
    <AppShell variant="admin" title="Deals Ledger">
      <div className="sv-ledger-page flex flex-col gap-3">
        {/* Top Command Header */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="sv-h2 text-ink truncate">Deals Ledger</h1>
            <Chip tone="neutral">{summary.totalDeals} deals</Chip>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <button
              type="button"
              role="switch"
              aria-checked={includeDirectOrders}
              onClick={() => setIncludeDirectOrders((v) => !v)}
              className="sv-ios-switch-btn"
            >
              <span
                className={`sv-ios-switch-track ${
                  includeDirectOrders ? 'sv-ios-switch-track--on' : ''
                }`.trim()}
                aria-hidden="true"
              >
                <span className="sv-ios-switch-thumb" />
              </span>
              <span className="sv-label text-ink-secondary whitespace-nowrap">
                Include Direct Orders
              </span>
            </button>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              {hasAnyActiveFilter && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  leftIcon={<RotateCcw className="w-4 h-4" />}
                  onClick={resetAllFilters}
                  className="flex-1 sm:flex-none"
                >
                  Reset
                </Button>
              )}
              <Button
                type="button"
                variant="primary"
                size="md"
                loading={sharing}
                leftIcon={<Share2 className="w-4 h-4" />}
                onClick={() => void handleShareView()}
                className="sv-btn-lift flex-1 sm:flex-none"
              >
                Share View
              </Button>
            </div>
          </div>
        </header>

        {/* Blinkit/FamPay Summary Cards */}
        <section
          aria-label="Deals command summary"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        >
          <Card className="sv-kpi-card p-3 sm:p-4 flex items-center justify-between gap-2">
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

          <Card className="sv-kpi-card p-3 sm:p-4 flex items-center justify-between gap-2">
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

          <Card className="sv-kpi-card p-3 sm:p-4 flex items-center justify-between gap-2">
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

          <Card className="sv-kpi-card p-3 sm:p-4 flex items-center justify-between gap-2">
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

        {/* Multi-Filter Bar: Brand + Mediator + Order Date + Submitted Date + Search + Status Tabs */}
        <section
          aria-label="Ledger filters"
          className="sv-ledger-filterbar flex flex-col gap-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="ledger-brand-filter"
                className="sv-micro text-ink-secondary"
              >
                Brand
              </label>
              <select
                id="ledger-brand-filter"
                value={selectedBrandId}
                onChange={(e) => setSelectedBrandId(e.target.value)}
                className="sv-select w-full"
              >
                <option value="">All Brands</option>
                {brands.map((brand) => (
                  <option key={brand.id} value={brand.id}>
                    {brand.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="ledger-mediator-filter"
                className="sv-micro text-ink-secondary"
              >
                Mediator
              </label>
              <select
                id="ledger-mediator-filter"
                value={selectedMediatorId}
                onChange={(e) => setSelectedMediatorId(e.target.value)}
                className="sv-select w-full"
              >
                <option value="">All Mediators</option>
                {mediators.map((med) => (
                  <option key={med.id} value={med.id}>
                    {med.name}
                  </option>
                ))}
              </select>
            </div>

            <Input
              type="date"
              label="Order Start Date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-label="Filter order start date"
            />

            <Input
              type="date"
              label="Order End Date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="Filter order end date"
            />

            <Input
              type="date"
              label="Submitted From"
              value={submittedStartDate}
              onChange={(e) => setSubmittedStartDate(e.target.value)}
              aria-label="Filter submitted start date"
            />

            <Input
              type="date"
              label="Submitted To"
              value={submittedEndDate}
              onChange={(e) => setSubmittedEndDate(e.target.value)}
              aria-label="Filter submitted end date"
            />

            <div className="sm:col-span-2 lg:col-span-2">
              <Input
                type="search"
                label="Search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onClear={() => setQuery('')}
                placeholder="Order, product, party..."
                aria-label="Search ledger entries"
                leftIcon={<Search className="w-4 h-4" />}
              />
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Ledger status filter"
            className="sv-tablist"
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
        </section>

        {/* High-Density Separate-Column Ledger (Desktop Table + Mobile Cards) */}
        <section
          aria-label="Deals command center list"
          className="sv-ledger-shell"
        >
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
          ) : orders.length === 0 ? (
            <div className="sv-ledger-list items-center justify-center p-6">
              <EmptyState
                title="No orders yet. Time to grab your first deal!"
                description="Orders submitted by users and mediators will appear here in the deals ledger."
                action={{
                  label: 'Browse Deals',
                  onClick: () => navigate('/admin/products'),
                }}
              />
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="sv-ledger-list items-center justify-center p-6">
              <EmptyState
                title="No matching deals"
                description="No orders match the selected Brand, Mediator, Date Range, and Status filters."
                action={{
                  label: 'Reset filters',
                  onClick: resetAllFilters,
                }}
              />
            </div>
          ) : (
            <div className="sv-sheet-scroll sv-ledger-spreadsheet-scroll w-full overflow-x-auto">
              <table
                className="sv-spreadsheet-table sv-spreadsheet-table--xl w-full text-left border-collapse"
                aria-label="Admin Deals Ledger Spreadsheet"
              >
                <thead>
                  <tr>
                    <th
                      scope="col"
                      className="text-left whitespace-nowrap sv-sticky-col-head"
                    >
                      Product
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Order No.
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Order Date
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Submitted At
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Reviewer Name
                    </th>
                    <th scope="col" className="text-right whitespace-nowrap">
                      Amount
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Parties
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Status
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Order Proof
                    </th>
                    <th scope="col" className="text-right whitespace-nowrap">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((item) => {
                    const {
                      order,
                      productName,
                      productImage,
                      brandName,
                      reference,
                      customerName,
                      roleLabel,
                      escrow,
                      stateLabel,
                      reviewCountdown,
                    } = item;

                    const reviewerName =
                      order.reviewerProfileName ||
                      order.forUserName ||
                      customerName;
                    const mediatorCommission = Number(order.mediatorCommission) || 0;
                    const isCommissionPaid =
                      order.mediatorPayoutStatus === 'PAID' ||
                      order.payoutStatus === 'COMMISSION_PAID';
                    const waitProgress = getTenDayProgress(order);
                    const adminStatus = order.adminVerificationStatus ?? 'PENDING';
                    const reviewApproval = order.reviewApprovalStatus ?? 'NONE';
                    const showWaitProgress =
                      !order.finalReviewScreenshotUrl &&
                      adminStatus !== 'REJECTED' &&
                      order.refundStatus !== 'APPROVED';
                    const rowBusy = busyRowKey?.startsWith(`${order.id}:`);

                    return (
                      <tr
                        key={order.id}
                        onClick={() => setSelectedOrderId(order.id)}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedOrderId(order.id);
                          }
                        }}
                        className="sv-table-row--clickable transition-colors"
                      >
                        <td className="text-left whitespace-nowrap text-xs sm:text-sm sv-sticky-col-cell">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="sv-ledger-thumb shrink-0">
                              <img
                                src={productImage || DEFAULT_PRODUCT_IMAGE}
                                alt={productName}
                                loading="lazy"
                                decoding="async"
                              />
                            </div>
                            <div className="flex flex-col min-w-0 max-w-52">
                              <span
                                className="font-semibold text-ink truncate"
                                title={productName}
                              >
                                {productName}
                              </span>
                              <span className="sv-micro text-ink-secondary truncate">
                                {brandName}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td className="text-left whitespace-nowrap tabular-nums font-semibold text-ink text-xs sm:text-sm">
                          <div className="inline-flex items-center gap-2 whitespace-nowrap">
                            <span>#{reference}</span>
                            {order.screenshotUrl && (
                              <button
                                type="button"
                                className="sv-order-proof-mini"
                                aria-label={`Preview screenshot for order #${reference}`}
                                title="Preview order screenshot"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLightboxOrder(order);
                                }}
                              >
                                <img
                                  src={order.screenshotUrl}
                                  alt={`#${reference} preview`}
                                  loading="lazy"
                                  decoding="async"
                                />
                              </button>
                            )}
                          </div>
                        </td>

                        <td className="text-left whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                          {order.orderDate || order.submittedAt.slice(0, 10)}
                        </td>

                        <td className="text-left whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                          {formatSubmittedAt(order.createdAt || order.submittedAt)}
                        </td>

                        <td className="text-left whitespace-nowrap text-xs sm:text-sm text-ink">
                          <span
                            className="font-medium whitespace-nowrap"
                            title={reviewerName}
                          >
                            {reviewerName}
                          </span>
                        </td>

                        <td className="text-right whitespace-nowrap tabular-nums text-xs sm:text-sm">
                          <div className="flex flex-col items-end gap-0.5 whitespace-nowrap">
                            <span className="font-semibold text-ink whitespace-nowrap">
                              {formatINR(order.orderAmount)}
                            </span>
                            <span
                              className={`sv-micro font-medium whitespace-nowrap ${
                                isCommissionPaid
                                  ? 'text-success'
                                  : 'text-ink-secondary'
                              }`}
                            >
                              Comm {formatINR(mediatorCommission)} ·{' '}
                              {isCommissionPaid ? 'Paid' : 'Pending'}
                            </span>
                          </div>
                        </td>

                        <td className="text-left text-xs sm:text-sm whitespace-nowrap">
                          <div className="flex items-center gap-1.5 whitespace-nowrap">
                            <span className="font-medium text-ink whitespace-nowrap">
                              {customerName}
                            </span>
                            <Chip tone="neutral">{roleLabel}</Chip>
                            <ArrowRight
                              className="w-3.5 h-3.5 text-ink-tertiary shrink-0"
                              aria-hidden="true"
                            />
                            <span className="text-ink-secondary whitespace-nowrap">
                              {order.mediatorName || 'Direct'}
                            </span>
                          </div>
                        </td>

                        <td className="text-left whitespace-nowrap">
                          <div className="flex flex-col gap-1.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5 flex-nowrap whitespace-nowrap">
                              <Chip tone={escrow.tone}>{stateLabel}</Chip>
                              {showWaitProgress && (
                                <Chip tone={reviewCountdown.tone}>
                                  Day {waitProgress.elapsedDays} of{' '}
                                  {waitProgress.totalDays}
                                </Chip>
                              )}
                            </div>
                            {showWaitProgress && (
                              <div className="sv-wait-progress-wrap">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="sv-micro text-ink-secondary whitespace-nowrap">
                                    {reviewCountdown.label}
                                  </span>
                                  <span className="sv-micro text-ink-tertiary tabular-nums whitespace-nowrap">
                                    {waitProgress.percent}%
                                  </span>
                                </div>
                                <div className="sv-wait-progress-track" aria-hidden="true">
                                  <div
                                    className={`sv-wait-progress-fill ${
                                      waitProgress.isComplete
                                        ? 'sv-wait-progress-fill--done'
                                        : ''
                                    }`.trim()}
                                    style={
                                      {
                                        '--sv-progress': `${waitProgress.percent}%`,
                                      } as CSSProperties
                                    }
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="text-left whitespace-nowrap">
                          {order.screenshotUrl ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxOrder(order);
                              }}
                              className="sv-proof-thumb-link whitespace-nowrap bg-transparent border-0 p-0 cursor-pointer"
                              aria-label={`Open screenshot preview for #${reference}`}
                            >
                              <img
                                src={order.screenshotUrl}
                                alt={`Order #${reference} proof`}
                                loading="lazy"
                                decoding="async"
                              />
                              <span>Preview</span>
                              <ExternalLink
                                className="w-3.5 h-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            </button>
                          ) : (
                            <Chip tone="neutral">No proof</Chip>
                          )}
                        </td>

                        <td
                          className="text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="sv-quick-action-group">
                            <button
                              type="button"
                              className="sv-quick-action-btn"
                              aria-label={`View details for #${reference}`}
                              title="View Details"
                              onClick={() => setSelectedOrderId(order.id)}
                            >
                              <Eye className="w-4 h-4" aria-hidden="true" />
                            </button>

                            {adminStatus === 'PENDING' && (
                              <>
                                <button
                                  type="button"
                                  disabled={Boolean(rowBusy)}
                                  className="sv-quick-action-btn sv-quick-action-btn--success"
                                  aria-label={`Verify order #${reference}`}
                                  title="Verify Order"
                                  onClick={() =>
                                    handleVerifyOrder(order, 'VERIFIED')
                                  }
                                >
                                  <ShieldCheck
                                    className="w-4 h-4"
                                    aria-hidden="true"
                                  />
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(rowBusy)}
                                  className="sv-quick-action-btn sv-quick-action-btn--danger"
                                  aria-label={`Reject order #${reference}`}
                                  title="Reject Order"
                                  onClick={() =>
                                    handleVerifyOrder(order, 'REJECTED')
                                  }
                                >
                                  <XCircle
                                    className="w-4 h-4"
                                    aria-hidden="true"
                                  />
                                </button>
                              </>
                            )}

                            {order.finalReviewScreenshotUrl &&
                              reviewApproval !== 'APPROVED' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={Boolean(rowBusy)}
                                    className="sv-quick-action-btn sv-quick-action-btn--success"
                                    aria-label={`Approve review for #${reference}`}
                                    title="Approve Review"
                                    onClick={() =>
                                      handleApproveReview(order, 'APPROVED')
                                    }
                                  >
                                    <CheckCircle2
                                      className="w-4 h-4"
                                      aria-hidden="true"
                                    />
                                  </button>
                                  {reviewApproval !== 'REJECTED' && (
                                    <button
                                      type="button"
                                      disabled={Boolean(rowBusy)}
                                      className="sv-quick-action-btn sv-quick-action-btn--danger"
                                      aria-label={`Reject review for #${reference}`}
                                      title="Reject Review"
                                      onClick={() =>
                                        handleApproveReview(order, 'REJECTED')
                                      }
                                    >
                                      <XCircle
                                        className="w-4 h-4"
                                        aria-hidden="true"
                                      />
                                    </button>
                                  )}
                                </>
                              )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Anchored Footer */}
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
        product={selectedEntry?.product}
        brand={selectedEntry?.brand}
        busyAction={busyAction}
        onVerifyOrder={handleVerifyOrder}
        onApproveReview={handleApproveReview}
        onUpdatePayoutStatus={handleUpdatePayoutStatus}
      />

      {/* Order Screenshot Preview Lightbox */}
      <BottomSheet
        open={Boolean(lightboxOrder)}
        onClose={() => setLightboxOrder(null)}
        title={
          lightboxOrder
            ? `Order #${lightboxOrder.orderId || lightboxOrder.id.slice(-6)} Proof`
            : 'Screenshot Preview'
        }
        variant="modal"
      >
        {lightboxOrder && (
          <div className="flex flex-col gap-4">
            <img
              src={lightboxOrder.screenshotUrl}
              alt={`Order #${lightboxOrder.orderId || lightboxOrder.id.slice(-6)} screenshot`}
              className="sv-lightbox-img"
            />
            {lightboxOrder.finalReviewScreenshotUrl && (
              <div className="flex flex-col gap-2">
                <span className="sv-micro text-ink-secondary">
                  FINAL REVIEW SCREENSHOT
                </span>
                <img
                  src={lightboxOrder.finalReviewScreenshotUrl}
                  alt="Final review proof"
                  className="sv-lightbox-img"
                />
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-line">
              <div className="flex flex-col gap-0.5">
                <span className="sv-label font-semibold text-ink">
                  {lightboxOrder.reviewerProfileName ||
                    lightboxOrder.forUserName ||
                    'Customer'}{' '}
                  · {formatINR(lightboxOrder.orderAmount)}
                </span>
                <span className="sv-micro text-ink-secondary">
                  Mediator: {lightboxOrder.mediatorName || 'Direct'} ·{' '}
                  {lightboxOrder.orderDate}
                </span>
              </div>
              <a
                href={lightboxOrder.screenshotUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="sv-btn sv-btn--secondary sv-btn--sm no-underline"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open Original</span>
              </a>
            </div>
          </div>
        )}
      </BottomSheet>

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AppShell>
  );
}
