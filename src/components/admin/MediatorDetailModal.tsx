import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Check,
  Clock,
  Copy,
  Layers,
  Mail,
  Phone,
  RotateCcw,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Wallet,
  X,
} from 'lucide-react';
import {
  Avatar,
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
  MediatorOrdersSpreadsheet,
  Skeleton,
  Toast,
  type ChipTone,
  type MediatorSpreadsheetRow,
} from '../ui';
import { DealDetailModal } from './DealDetailModal';
import { MediatorCatalogTab } from './MediatorCatalogTab';
import type {
  Brand,
  OrderSubmission,
  Product,
  TriplePayoutStatus,
} from '../../data/products';
import {
  approveOrderReview,
  createSharedMediatorLink,
  deriveEscrowOrderState,
  fetchAdminMediatorDetails,
  fetchBrands,
  updateOrderFinancials,
  updateOrderTriplePayoutStatus,
  type AdminMediatorDetailsOrder,
  type AdminMediatorDetailsResponse,
} from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { formatINR, getFinalScreenshotLabel } from '../../lib/utils';

export interface MediatorDetailModalProps {
  open: boolean;
  mediatorId: string | null;
  initialSummary?: {
    id: string;
    name: string;
    email?: string;
    phone?: string;
    statusLabel?: string;
  } | null;
  onClose: () => void;
}

type OrderStatusFilter =
  | 'ALL'
  | 'PENDING_VERIFICATION'
  | 'WAIT_10_DAYS'
  | 'PENDING_REVIEW'
  | 'REVIEW_SUBMITTED'
  | 'COMPLETED'
  | 'REJECTED';

const STATUS_FILTER_OPTIONS: Array<{ value: OrderStatusFilter; label: string }> = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'PENDING_VERIFICATION', label: 'Pending Admin Verification' },
  { value: 'WAIT_10_DAYS', label: '10-Day Wait' },
  { value: 'PENDING_REVIEW', label: 'Pending Review' },
  { value: 'REVIEW_SUBMITTED', label: 'Review Submitted' },
  { value: 'COMPLETED', label: 'Approved / Completed' },
  { value: 'REJECTED', label: 'Rejected / Disputed' },
];

function mediatorStatusChip(status: string): {
  label: string;
  tone: ChipTone;
} {
  switch (status.toLowerCase()) {
    case 'approved':
    case 'active':
      return { label: 'Approved', tone: 'success' };
    case 'pending':
      return { label: 'Pending Review', tone: 'warning' };
    case 'rejected':
    case 'suspended':
      return { label: 'Rejected', tone: 'danger' };
    default:
      return { label: status, tone: 'neutral' };
  }
}

function matchesOrderStatusFilter(
  order: OrderSubmission,
  filter: OrderStatusFilter,
): boolean {
  if (filter === 'ALL') return true;
  const code = deriveEscrowOrderState(order).code;
  switch (filter) {
    case 'PENDING_VERIFICATION':
      return code === 'AWAITING_ADMIN';
    case 'WAIT_10_DAYS':
      return code === 'WAIT_10_DAYS';
    case 'PENDING_REVIEW':
      return code === 'PENDING_REVIEW';
    case 'REVIEW_SUBMITTED':
      return code === 'REVIEW_SUBMITTED';
    case 'COMPLETED':
      return code === 'REVIEW_APPROVED';
    case 'REJECTED':
      return (
        code === 'ADMIN_REJECTED' ||
        code === 'REVIEW_REJECTED' ||
        code === 'REFUND_REQUESTED' ||
        code === 'REFUND_APPROVED' ||
        code === 'REFUND_REJECTED'
      );
  }
}

function recalculateStats(orders: AdminMediatorDetailsOrder[]) {
  let totalPaidCommission = 0;
  let pendingCommission = 0;

  for (const o of orders) {
    const commission = Number(o.mediatorCommission) || 0;
    const isPaid =
      o.mediatorPayoutStatus === 'PAID' || o.payoutStatus === 'COMMISSION_PAID';
    if (isPaid) {
      totalPaidCommission += commission;
    } else if (o.adminVerificationStatus !== 'REJECTED') {
      pendingCommission += commission;
    }
  }

  return {
    totalPaidCommission,
    pendingCommission,
    totalOrders: orders.length,
  };
}

export function MediatorDetailModal({
  open,
  mediatorId,
  initialSummary,
  onClose,
}: MediatorDetailModalProps) {
  const queryClient = useQueryClient();
  const shouldReduceMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('ALL');
  const [brandFilter, setBrandFilter] = useState('');
  const [activeTab, setActiveTab] = useState<'orders' | 'catalog'>('orders');

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  useEffect(() => {
    setStartDate('');
    setEndDate('');
    setStatusFilter('ALL');
    setBrandFilter('');
    setActiveTab('orders');
    setSelectedOrderId(null);
    setShareUrl(null);
    setCopiedUrl(false);
  }, [mediatorId, open]);

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      const timer = window.setTimeout(() => {
        const focusables = panelRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        focusables?.[0]?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
    if (!open && previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    if (!open || selectedOrderId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, selectedOrderId, onClose]);

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.mediatorDetails(mediatorId ?? ''),
    queryFn: () => fetchAdminMediatorDetails(mediatorId!),
    enabled: open && Boolean(mediatorId),
  });

  const { data: brands = [] } = useQuery({
    queryKey: queryKeys.brands,
    queryFn: fetchBrands,
    enabled: open,
  });

  const brandOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of brands) {
      map.set(b.id, b.name);
    }
    for (const o of data?.orders ?? []) {
      if (o.brandId && o.brandName) {
        map.set(o.brandId, o.brandName);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [brands, data?.orders]);

  const brandById = useMemo(
    () => new Map<string, Brand>(brands.map((b) => [b.id, b])),
    [brands],
  );

  const orders = data?.orders ?? [];

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      const rawDate = (
        order.orderDate || order.submittedAt.slice(0, 10)
      ).slice(0, 10);
      if (startDate && rawDate < startDate) return false;
      if (endDate && rawDate > endDate) return false;
      if (!matchesOrderStatusFilter(order, statusFilter)) return false;
      if (brandFilter && order.brandId !== brandFilter) return false;
      return true;
    });
  }, [orders, startDate, endDate, statusFilter, brandFilter]);

  const hasActiveFilters = Boolean(
    startDate || endDate || statusFilter !== 'ALL' || brandFilter,
  );

  const resetFilters = () => {
    setStartDate('');
    setEndDate('');
    setStatusFilter('ALL');
    setBrandFilter('');
  };

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId],
  );

  const replaceOrderInDetailsCache = (updated: OrderSubmission) => {
    if (!mediatorId) return;
    queryClient.setQueryData<AdminMediatorDetailsResponse>(
      queryKeys.mediatorDetails(mediatorId),
      (prev) => {
        if (!prev) return prev;
        const nextOrders = prev.orders.map((item) =>
          item.id === updated.id
            ? {
                ...item,
                ...updated,
                userBank: updated.userBank ?? item.userBank,
                product: updated.product ?? item.product,
                brandId: item.brandId,
                brandName: item.brandName,
              }
            : item,
        );
        return {
          ...prev,
          stats: recalculateStats(nextOrders),
          orders: nextOrders,
        };
      },
    );
    void queryClient.invalidateQueries({ queryKey: queryKeys.adminOrders });
    void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorOrders });
  };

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
    onMutate: ({ decision }) => {
      setBusyAction(decision === 'VERIFIED' ? 'verify' : 'reject-order');
    },
    onSuccess: (updated, { order, decision }) => {
      replaceOrderInDetailsCache(updated);
      setToastTone('success');
      setToast(
        decision === 'VERIFIED'
          ? `Order #${order.orderId || order.id.slice(-6)} verified.`
          : `Order #${order.orderId || order.id.slice(-6)} rejected.`,
      );
    },
    onError: (err) => {
      setToastTone('danger');
      setToast(err instanceof Error ? err.message : 'Failed to verify order.');
    },
    onSettled: () => setBusyAction(null),
  });

  const approveReviewMutation = useMutation({
    mutationFn: ({
      order,
      decision,
    }: {
      order: OrderSubmission;
      decision: 'APPROVED' | 'REJECTED';
    }) => approveOrderReview(order.id, decision),
    onMutate: ({ decision }) => {
      setBusyAction(decision === 'APPROVED' ? 'approve-review' : 'reject-review');
    },
    onSuccess: (updated, { order, decision }) => {
      replaceOrderInDetailsCache(updated);
      setToastTone('success');
      setToast(
        decision === 'APPROVED'
          ? `Review approved for #${order.orderId || order.id.slice(-6)}.`
          : `Review rejected for #${order.orderId || order.id.slice(-6)}.`,
      );
    },
    onError: (err) => {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to update review status.',
      );
    },
    onSettled: () => setBusyAction(null),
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
    onMutate: ({ payload }) => {
      const keys = Object.keys(payload);
      setBusyAction(keys.length > 1 ? 'mark-all-paid' : keys[0] ?? 'payout');
    },
    onSuccess: (updated, { order, payload }) => {
      replaceOrderInDetailsCache(updated);
      const keys = Object.keys(payload);
      setToastTone('success');
      setToast(
        keys.length > 1
          ? `All payouts marked paid for #${order.orderId || order.id.slice(-6)}.`
          : `Payout status updated for #${order.orderId || order.id.slice(-6)}.`,
      );
    },
    onError: (err) => {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to update payout status.',
      );
    },
    onSettled: () => setBusyAction(null),
  });

  const handleShareProfile = async () => {
    if (!mediatorId || sharing) return;
    setSharing(true);
    try {
      const created = await createSharedMediatorLink(mediatorId);
      const isLocalHost =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' ||
          window.location.hostname === '127.0.0.1');
      const origin = isLocalHost
        ? window.location.origin
        : 'https://shopvault-two.vercel.app';
      const generatedUrl = `${origin}/shared/mediator/${created.shareId}`;
      setShareUrl(generatedUrl);

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(generatedUrl);
        setCopiedUrl(true);
        setToastTone('success');
        setToast('Shareable mediator report link copied to clipboard.');
        window.setTimeout(() => setCopiedUrl(false), 2500);
      } else {
        setToastTone('success');
        setToast('Shareable mediator report link is ready.');
      }
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error
          ? err.message
          : 'Failed to generate shareable mediator link.',
      );
    } finally {
      setSharing(false);
    }
  };

  const handleCopyShareUrl = async () => {
    if (!shareUrl || !navigator.clipboard?.writeText) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopiedUrl(true);
    setToastTone('success');
    setToast('Report link copied to clipboard.');
    window.setTimeout(() => setCopiedUrl(false), 2000);
  };

  const spreadsheetRows: MediatorSpreadsheetRow[] = useMemo(
    () =>
      filteredOrders.map((row) => {
        const escrow = deriveEscrowOrderState(row);
        const isPaid =
          row.mediatorPayoutStatus === 'PAID' ||
          row.payoutStatus === 'COMMISSION_PAID';
        return {
          id: row.id,
          orderDate: row.orderDate || row.submittedAt.slice(0, 10),
          orderRef: row.orderId || row.id.slice(-6),
          reviewerName:
            row.forUserName ||
            row.reviewerProfileName ||
            row.userEmail ||
            'Member',
          productName:
            row.product?.name?.trim() ||
            row.productName?.trim() ||
            (row.productId
              ? `Product Unavailable (#${row.productId})`
              : 'Product Unavailable'),
          brandName: row.brandName,
          orderAmount: row.orderAmount,
          commission: row.mediatorCommission ?? 0,
          commissionPaid: isPaid,
          statusLabel: escrow.label,
          statusTone: escrow.tone,
          screenshotUrl: row.screenshotUrl,
          finalReviewScreenshotUrl: row.finalReviewScreenshotUrl,
          finalScreenshotLabel: getFinalScreenshotLabel(row),
        };
      }),
    [filteredOrders],
  );

  const mediator = data?.mediator;
  const stats = data?.stats ?? {
    totalPaidCommission: 0,
    pendingCommission: 0,
    totalOrders: 0,
  };
  const filteredCommissionTotal = useMemo(
    () =>
      filteredOrders.reduce(
        (sum, o) => sum + (Number(o.mediatorCommission) || 0),
        0,
      ),
    [filteredOrders],
  );

  const displayName = mediator?.name || initialSummary?.name || 'Mediator Profile';
  const displayEmail = mediator?.email || initialSummary?.email || '—';
  const displayPhone = mediator?.phone || initialSummary?.phone || 'Phone not set';
  const badge = mediatorStatusChip(
    mediator?.status || initialSummary?.statusLabel || 'approved',
  );

  const handlePanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (selectedOrderId || e.key !== 'Tab' || !panelRef.current) return;
    const focusables = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            key="mediator-detail-backdrop"
            className="sv-med-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0.14 : 0.22 }}
            onClick={(e) => {
              if (e.target === e.currentTarget && !selectedOrderId) {
                onClose();
              }
            }}
          >
            <motion.div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-label={`${displayName} profile and orders`}
              onKeyDown={handlePanelKeyDown}
              className="sv-med-modal-panel min-w-0 flex flex-col gap-5"
              initial={
                shouldReduceMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: 24, scale: 0.985 }
              }
              animate={
                shouldReduceMotion
                  ? { opacity: 1 }
                  : { opacity: 1, y: 0, scale: 1 }
              }
              exit={
                shouldReduceMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: 16, scale: 0.99 }
              }
              transition={{
                duration: shouldReduceMotion ? 0.14 : 0.28,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              {/* Drag Handle on Mobile */}
              <div className="sv-sheet-handle md:hidden" aria-hidden="true" />

              {/* Top Mediator Profile Header */}
              <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-line">
                <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                  <Avatar name={displayName} size="lg" />
                  <div className="flex flex-col gap-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="sv-h2 text-ink truncate">{displayName}</h2>
                      <Chip tone={badge.tone}>{badge.label}</Chip>
                      {mediator && (
                        <Chip tone="neutral">
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Trust {mediator.trustScore}</span>
                        </Chip>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-secondary">
                      <span className="inline-flex items-center gap-1.5 sv-label truncate max-w-full">
                        <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{displayEmail}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 sv-label tabular-nums">
                        <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{displayPhone}</span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    loading={sharing}
                    leftIcon={
                      copiedUrl ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Share2 className="w-4 h-4" />
                      )
                    }
                    onClick={() => void handleShareProfile()}
                    className="flex-1 sm:flex-initial sv-btn-lift"
                  >
                    {copiedUrl ? 'Link Copied' : 'Share Profile'}
                  </Button>
                  <button
                    type="button"
                    className="sv-icon-btn shrink-0"
                    onClick={onClose}
                    aria-label="Close mediator profile"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>
              </header>

              {/* Modal Navigation Tabs */}
              <div
                className="sv-tablist"
                role="tablist"
                aria-label="Mediator detail sections"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'orders'}
                  onClick={() => setActiveTab('orders')}
                  className={`sv-tab-btn ${
                    activeTab === 'orders' ? 'sv-tab-btn--active' : ''
                  }`}
                >
                  <Layers className="w-4 h-4" aria-hidden="true" />
                  <span>Orders</span>
                  {!isLoading && (
                    <Chip tone={activeTab === 'orders' ? 'success' : 'neutral'}>
                      {stats.totalOrders}
                    </Chip>
                  )}
                  {activeTab === 'orders' && (
                    <span className="sv-tab-indicator" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'catalog'}
                  onClick={() => setActiveTab('catalog')}
                  className={`sv-tab-btn ${
                    activeTab === 'catalog' ? 'sv-tab-btn--active' : ''
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                  <span>Catalog &amp; Commissions</span>
                  {activeTab === 'catalog' && (
                    <span className="sv-tab-indicator" aria-hidden="true" />
                  )}
                </button>
              </div>

              {activeTab === 'catalog' ? (
                mediatorId ? (
                  <MediatorCatalogTab
                    mediatorId={mediatorId}
                    mediatorName={displayName}
                    onToast={(msg, tone) => {
                      setToastTone(tone);
                      setToast(msg);
                    }}
                  />
                ) : null
              ) : (
                <>
                  {/* Inline Copied Share Banner */}
                  {shareUrl && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5 rounded-md border border-line bg-canvas">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="sv-micro text-ink-secondary">
                          Public Read-Only Report Link
                        </span>
                        <span className="sv-label text-ink truncate">{shareUrl}</span>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        leftIcon={<Copy className="w-3.5 h-3.5" />}
                        onClick={() => void handleCopyShareUrl()}
                      >
                        Copy Link
                      </Button>
                    </div>
                  )}

                  {isLoading ? (
                <div className="flex flex-col gap-4" aria-busy="true">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[0, 1, 2].map((i) => (
                      <Card key={i} className="p-4 flex flex-col gap-2">
                        <Skeleton variant="text" />
                        <Skeleton variant="heading" />
                      </Card>
                    ))}
                  </div>
                  <Card className="p-4 flex flex-col gap-3">
                    <Skeleton variant="heading" />
                    <Skeleton variant="text" />
                    <Skeleton variant="text" />
                  </Card>
                </div>
              ) : isError || !data ? (
                <EmptyState
                  title="Unable to load mediator profile"
                  description={
                    error instanceof Error
                      ? error.message
                      : 'Could not retrieve this mediator profile and order history.'
                  }
                  action={{ label: 'Try again', onClick: () => void refetch() }}
                />
              ) : (
                <>
                  {/* 3 KPI Summary Cards */}
                  <section
                    aria-label="Mediator commission metrics"
                    className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                  >
                    <Card className="sv-kpi-card p-4 flex items-center justify-between gap-3">
                      <div className="flex flex-col gap-1 min-w-0">
                        <span className="sv-micro text-ink-secondary truncate">
                          Total Commission Paid
                        </span>
                        <span className="sv-h2 font-bold text-success tabular-nums">
                          {formatINR(stats.totalPaidCommission)}
                        </span>
                      </div>
                      <span className="sv-kpi-icon-badge sv-kpi-icon-badge--success">
                        <Wallet className="w-4 h-4" aria-hidden="true" />
                      </span>
                    </Card>

                    <Card className="sv-kpi-card p-4 flex items-center justify-between gap-3">
                      <div className="flex flex-col gap-1 min-w-0">
                        <span className="sv-micro text-ink-secondary truncate">
                          Pending Commission
                        </span>
                        <span className="sv-h2 font-bold text-warning tabular-nums">
                          {formatINR(stats.pendingCommission)}
                        </span>
                      </div>
                      <span className="sv-kpi-icon-badge sv-kpi-icon-badge--warning">
                        <Clock className="w-4 h-4" aria-hidden="true" />
                      </span>
                    </Card>

                    <Card className="sv-kpi-card p-4 flex items-center justify-between gap-3">
                      <div className="flex flex-col gap-1 min-w-0">
                        <span className="sv-micro text-ink-secondary truncate">
                          Total Orders
                        </span>
                        <span className="sv-h2 font-bold text-ink tabular-nums">
                          {stats.totalOrders}
                        </span>
                      </div>
                      <span className="sv-kpi-icon-badge sv-kpi-icon-badge--accent">
                        <Layers className="w-4 h-4" aria-hidden="true" />
                      </span>
                    </Card>
                  </section>

                  {/* Filter Bar: Date Range, Order Status, Product Brand */}
                  <section
                    aria-label="Mediator order filters"
                    className="sv-ledger-filterbar flex flex-col gap-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                      <Input
                        type="date"
                        label="From Date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        aria-label="Filter from date"
                      />

                      <Input
                        type="date"
                        label="To Date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        aria-label="Filter to date"
                      />

                      <div className="flex flex-col gap-1 min-w-0">
                        <label
                          htmlFor="med-modal-status-filter"
                          className="sv-micro text-ink-secondary"
                        >
                          Order Status
                        </label>
                        <select
                          id="med-modal-status-filter"
                          value={statusFilter}
                          onChange={(e) =>
                            setStatusFilter(e.target.value as OrderStatusFilter)
                          }
                          className="sv-select w-full"
                        >
                          {STATUS_FILTER_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-col gap-1 min-w-0">
                        <label
                          htmlFor="med-modal-brand-filter"
                          className="sv-micro text-ink-secondary"
                        >
                          Product Brand
                        </label>
                        <select
                          id="med-modal-brand-filter"
                          value={brandFilter}
                          onChange={(e) => setBrandFilter(e.target.value)}
                          className="sv-select w-full"
                        >
                          <option value="">All Brands</option>
                          {brandOptions.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="sv-label text-ink-secondary tabular-nums">
                        Showing <strong className="text-ink">{filteredOrders.length}</strong>{' '}
                        of <strong className="text-ink">{orders.length}</strong> orders ·{' '}
                        Commission:{' '}
                        <strong className="text-ink">
                          {formatINR(filteredCommissionTotal)}
                        </strong>
                      </span>

                      {hasActiveFilters && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                          onClick={resetFilters}
                        >
                          Reset Filters
                        </Button>
                      )}
                    </div>
                  </section>

                  {/* Orders Table (Desktop Sticky + Elevated Hover) & Mobile Stacked Cards */}
                  {filteredOrders.length === 0 ? (
                    <EmptyState
                      title={
                        hasActiveFilters
                          ? 'No orders match these filters'
                          : 'No mediator orders yet'
                      }
                      description={
                        hasActiveFilters
                          ? 'Adjust the date range, order status, or product brand filters to see matching orders.'
                          : 'Orders submitted or verified under this mediator will appear here automatically.'
                      }
                      action={
                        hasActiveFilters
                          ? { label: 'Reset filters', onClick: resetFilters }
                          : undefined
                      }
                    />
                  ) : (
                    <section
                      aria-label="Mediator orders spreadsheet"
                      className="sv-med-table-shell"
                    >
                      <MediatorOrdersSpreadsheet
                        ariaLabel={`${displayName} orders`}
                        rows={spreadsheetRows}
                        modalScroll
                        onRowClick={(row) => setSelectedOrderId(row.id)}
                      />
                    </section>
                  )}
                </>
              )}
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Stacked Deal Detail Modal (z-index 65 via .sv-sheet-topmost) */}
      <div className="sv-sheet-topmost">
        <DealDetailModal
          open={Boolean(selectedOrder)}
          onClose={() => setSelectedOrderId(null)}
          order={selectedOrder}
          product={selectedOrder?.product as Product | undefined}
          brand={
            selectedOrder?.brandId
              ? brandById.get(selectedOrder.brandId) ?? {
                  id: selectedOrder.brandId,
                  name: selectedOrder.brandName,
                }
              : undefined
          }
          busyAction={busyAction}
          onVerifyOrder={(order, decision) =>
            verifyMutation.mutate({ order, decision })
          }
          onApproveReview={(order, decision) =>
            approveReviewMutation.mutate({ order, decision })
          }
          onUpdatePayoutStatus={(order, payload) =>
            payoutMutation.mutate({ order, payload })
          }
        />
      </div>

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </>
  );
}
