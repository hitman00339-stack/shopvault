import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import {
  Avatar,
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
} from '../ui';
import { DealDetailModal } from './DealDetailModal';
import type {
  Brand,
  OrderSubmission,
  Product,
  TriplePayoutStatus,
} from '../../data/products';
import {
  approveOrderReview,
  fetchBrandLedger,
  recordBrandReceivedAmount,
  sendBrandLedgerWhatsapp,
  shareBrandLedger,
  updateOrderFinancials,
  updateOrderTriplePayoutStatus,
  type BrandLedgerOrder,
  type BrandLedgerStatusFilter,
} from '../../lib/api';
import { useDebounce } from '../../lib/useDebounce';
import { formatINR } from '../../lib/utils';

export interface BrandDetailModalProps {
  open: boolean;
  brand: Brand | null;
  onClose: () => void;
  onBrandUpdated?: (updated: Brand) => void;
}

const STATUS_PILLS: Array<{ value: BrandLedgerStatusFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'PAID', label: 'Paid' },
  { value: 'UNPAID', label: 'Unpaid' },
];

function statusTone(
  group: BrandLedgerOrder['statusGroup'],
  label?: string,
): ChipTone {
  if (
    group === 'REJECTED' ||
    (label && /rejected|cancelled/i.test(label))
  ) {
    return 'danger';
  }
  if (group === 'COMPLETED') return 'success';
  return 'warning';
}

function isSafeHttpUrl(raw?: string | null): raw is string {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!/^https?:\/\/.+/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function buildWhatsappHref(phoneRaw: string | undefined, text: string): string {
  const digits = (phoneRaw ?? '').replace(/\D/g, '');
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  const encoded = encodeURIComponent(text);
  return normalized ? `https://wa.me/${normalized}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

function toOrderSubmission(
  item: BrandLedgerOrder,
  brand: Brand,
): OrderSubmission {
  return {
    id: item.id,
    orderId: item.orderId,
    productId: item.productId,
    product: {
      id: item.productId,
      name: item.productName,
      imageUrl: item.productImageUrl,
      brandId: brand.id,
      brand: { id: brand.id, name: brand.name },
    },
    userId: '',
    userEmail: item.userEmail ?? '',
    reviewerProfileName: item.reviewerName,
    whatsappNumber: item.whatsappNumber,
    forUserName: item.forUserName ?? undefined,
    forUserPhone: item.forUserPhone ?? undefined,
    createdByRole: item.createdByRole === 'mediator' ? 'mediator' : 'user',
    orderDate: item.orderDate,
    orderAmount: item.orderAmount ?? item.amount,
    dealType: item.dealType === 'rating' ? 'rating' : 'review',
    userReviewText: '',
    mediatorName: item.mediatorName,
    mediatorCommission: item.mediatorCommission,
    dealFee: item.dealFee,
    screenshotUrl: item.orderScreenshotUrl ?? '',
    submittedAt: item.submittedAt,
    deadline: item.deadline ?? item.createdAt,
    status:
      item.statusGroup === 'COMPLETED'
        ? 'approved'
        : item.statusGroup === 'REJECTED'
          ? 'rejected'
          : 'pending',
    adminVerificationStatus:
      item.adminVerificationStatus === 'VERIFIED' ||
      item.adminVerificationStatus === 'REJECTED'
        ? item.adminVerificationStatus
        : 'PENDING',
    reviewApprovalStatus:
      item.reviewApprovalStatus === 'APPROVED' ||
      item.reviewApprovalStatus === 'REJECTED' ||
      item.reviewApprovalStatus === 'PENDING'
        ? item.reviewApprovalStatus
        : 'NONE',
    payoutStatus:
      item.payoutStatus === 'PAID_TO_USER' ||
      item.payoutStatus === 'COMMISSION_PAID'
        ? item.payoutStatus
        : 'PENDING',
    userPayoutStatus:
      item.userPayoutStatus === 'PAID' ? 'PAID' : 'UNPAID',
    mediatorPayoutStatus:
      item.mediatorPayoutStatus === 'PAID' ? 'PAID' : 'UNPAID',
    sellerPaymentStatus:
      item.sellerPaymentStatus === 'PAID' ? 'PAID' : 'UNPAID',
    refundStatus:
      item.refundStatus === 'REQUESTED' ||
      item.refundStatus === 'APPROVED' ||
      item.refundStatus === 'REJECTED'
        ? item.refundStatus
        : 'NONE',
    amountReceived: item.amountReceived,
    submittedDealType:
      item.submittedDealType === 'REVIEW' || item.submittedDealType === 'RATING'
        ? item.submittedDealType
        : undefined,
    reviewLink: item.reviewLink ?? undefined,
    finalReviewScreenshotUrl: item.reviewScreenshotUrl ?? undefined,
    reviewSubmittedAt: item.reviewSubmittedAt ?? undefined,
    mediatorVerification: {
      status:
        item.verificationStatus === 'verified' ||
        item.verificationStatus === 'rejected'
          ? item.verificationStatus
          : 'pending',
    },
  };
}

export function BrandDetailModal({
  open,
  brand,
  onClose,
  onBrandUpdated,
}: BrandDetailModalProps) {
  const queryClient = useQueryClient();
  const shouldReduceMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);

  const [statusFilter, setStatusFilter] = useState<BrandLedgerStatusFilter>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 250);
  const [page, setPage] = useState(1);

  const [fundsOpen, setFundsOpen] = useState(false);
  const [fundsMode, setFundsMode] = useState<'ADD' | 'SET'>('ADD');
  const [fundsAmount, setFundsAmount] = useState('');
  const [fundsNote, setFundsNote] = useState('');
  const [fundsSaving, setFundsSaving] = useState(false);

  const [sendingLedger, setSendingLedger] = useState(false);
  const [sharingLedger, setSharingLedger] = useState(false);
  const [sharedLink, setSharedLink] = useState<{
    url: string;
    fullUrl: string;
    createdAt: string;
  } | null>(null);
  const [copiedSharedLink, setCopiedSharedLink] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<BrandLedgerOrder | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  useEffect(() => {
    if (!open) return;
    setStatusFilter('ALL');
    setFromDate('');
    setToDate('');
    setSearch('');
    setPage(1);
    setSelectedOrder(null);
    setFundsOpen(false);
    setSharedLink(null);
    setCopiedSharedLink(false);
  }, [open, brand?.id]);

  useEffect(() => {
    setSharedLink(null);
    setCopiedSharedLink(false);
  }, [statusFilter, fromDate, toDate, debouncedSearch]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !fundsOpen && !selectedOrder) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, fundsOpen, selectedOrder, onClose]);

  const ledgerQuery = useQuery({
    queryKey: [
      'brand-ledger',
      brand?.id ?? '',
      statusFilter,
      fromDate,
      toDate,
      debouncedSearch,
      page,
    ],
    queryFn: () =>
      fetchBrandLedger(brand!.id, {
        status: statusFilter,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        q: debouncedSearch || undefined,
        page,
        limit: 20,
      }),
    enabled: open && Boolean(brand?.id),
    staleTime: 15_000,
  });

  const activeBrand = ledgerQuery.data?.brand ?? brand;
  const summary = ledgerQuery.data?.summary;
  const products = Array.isArray(ledgerQuery.data?.products)
    ? ledgerQuery.data.products
    : [];
  const orders = Array.isArray(ledgerQuery.data?.orders)
    ? ledgerQuery.data.orders
    : [];
  const pagination = ledgerQuery.data?.pagination ?? {
    page: 1,
    limit: 20,
    total: orders.length,
    totalPages: 1,
  };
  const totalsByMonth = Array.isArray(ledgerQuery.data?.totalsByMonth)
    ? ledgerQuery.data.totalsByMonth
    : [];
  const hasSellerWhatsapp = Boolean(activeBrand?.sellerWhatsappNumber?.trim());
  const totalOrderAmount = summary?.totalOrderAmount ?? summary?.totalOrderVolume ?? 0;
  const pendingToBePaidToUs = summary?.pendingToBePaidToUs ?? summary?.pendingAmount ?? 0;

  const maxMonthVolume = useMemo(
    () => Math.max(1, ...totalsByMonth.map((m) => m.volume)),
    [totalsByMonth],
  );

  const selectedNormalSubmission = useMemo(() => {
    if (!selectedOrder || selectedOrder.type !== 'NORMAL' || !activeBrand) {
      return null;
    }
    return toOrderSubmission(selectedOrder, activeBrand);
  }, [selectedOrder, activeBrand]);

  const selectedProductMatch: Product | undefined = useMemo(() => {
    if (!selectedOrder) return undefined;
    const p = products.find((item) => item.id === selectedOrder.productId);
    if (!p) return undefined;
    return {
      id: p.id,
      name: p.name,
      imageUrl: p.imageUrl,
      sourcePlatform: '',
      sourceUrl: '',
      available: 0,
      actualPrice: p.actualPrice,
      offerPrice: p.offerPrice,
      status: 'active',
      dealType:
        p.dealType === 'rating' || p.dealType === 'both' ? p.dealType : 'review',
      category: p.category,
      reviewInstructions: '',
      brandId: activeBrand?.id ?? null,
      createdAt: selectedOrder.createdAt,
      updatedAt: selectedOrder.createdAt,
    };
  }, [selectedOrder, products, activeBrand?.id]);

  const refreshLedger = () => {
    void queryClient.invalidateQueries({
      queryKey: ['brand-ledger', brand?.id ?? ''],
    });
  };

  const handleSaveReceivedAmount = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeBrand) return;
    const num = Number(fundsAmount);
    if (!Number.isFinite(num) || num <= 0) {
      setToastTone('danger');
      setToast('Enter a valid amount greater than ₹0.');
      return;
    }
    setFundsSaving(true);
    try {
      const updated = await recordBrandReceivedAmount(activeBrand.id, {
        amount: num,
        mode: fundsMode,
        note: fundsNote.trim() || undefined,
      });
      setToastTone('success');
      setToast(
        fundsMode === 'SET'
          ? `Received amount set to ${formatINR(updated.amountReceivedFromSeller ?? num)}.`
          : `Added ${formatINR(num)} received for ${activeBrand.name}.`,
      );
      setFundsOpen(false);
      setFundsAmount('');
      setFundsNote('');
      onBrandUpdated?.(updated.brand ?? updated);
      refreshLedger();
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to record received amount.',
      );
    } finally {
      setFundsSaving(false);
    }
  };

  const handleSendLedger = async () => {
    if (!activeBrand || !hasSellerWhatsapp) return;
    setSendingLedger(true);
    try {
      const res = await sendBrandLedgerWhatsapp(activeBrand.id, {
        status: 'COMPLETED',
      });
      if (res.shareUrl || res.url) {
        setSharedLink({
          url: res.url || `/shared/brand-ledger/${res.shareId}`,
          fullUrl: res.shareUrl || `${window.location.origin}${res.url}`,
          createdAt: new Date().toISOString(),
        });
      }
      setToastTone('success');
      setToast('Completed ledger sent to seller on WhatsApp ✅');
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error
          ? err.message
          : 'Failed to send completed ledger on WhatsApp.',
      );
    } finally {
      setSendingLedger(false);
    }
  };

  const copyShareUrl = async (targetUrl: string) => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopiedSharedLink(true);
      setToastTone('success');
      setToast('Immutable ledger link copied ✅');
      window.setTimeout(() => setCopiedSharedLink(false), 2500);
    } catch {
      setToastTone('success');
      setToast(`Snapshot link ready: ${targetUrl}`);
    }
  };

  const handleShareLedger = async () => {
    if (!activeBrand) return;
    setSharingLedger(true);
    try {
      const res = await shareBrandLedger(activeBrand.id, {
        status: statusFilter,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        q: debouncedSearch || undefined,
      });
      const origin =
        typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : '';
      const shareUrl = origin ? `${origin}${res.url}` : res.fullUrl;
      setSharedLink({
        url: res.url,
        fullUrl: shareUrl,
        createdAt: res.createdAt,
      });
      await copyShareUrl(shareUrl);
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error
          ? err.message
          : 'Failed to create immutable ledger link.',
      );
    } finally {
      setSharingLedger(false);
    }
  };

  const whatsappShareUrl = useMemo(() => {
    if (!sharedLink || !activeBrand || !summary) return '';
    const msg = [
      `*${activeBrand.name} — Brand Ledger Snapshot*`,
      `• Total Orders: ${summary.totalOrders}`,
      `• Total Order Amount: ${formatINR(totalOrderAmount)}`,
      `• Received: ${formatINR(summary.amountReceivedFromSeller)}`,
      `• Pending: ${formatINR(pendingToBePaidToUs)}`,
      '',
      'Read-only snapshot:',
      sharedLink.fullUrl,
    ].join('\n');
    return buildWhatsappHref(activeBrand.sellerWhatsappNumber, msg);
  }, [sharedLink, activeBrand, summary, totalOrderAmount, pendingToBePaidToUs]);

  const columns: TableColumn<BrandLedgerOrder>[] = [
    {
      key: 'orderNo',
      header: 'Order No / Date',
      align: 'left',
      render: (o) => (
        <div className="flex flex-col">
          <span className="sv-label text-ink font-medium tabular-nums">
            #{o.orderNumber}
          </span>
          <span className="sv-micro text-ink-tertiary tabular-nums">
            {o.orderDate}
          </span>
        </div>
      ),
    },
    {
      key: 'product',
      header: 'Product',
      align: 'left',
      render: (o) => (
        <div className="flex items-center gap-3 min-w-0 max-w-xs">
          {o.productImageUrl ? (
            <img
              src={o.productImageUrl}
              alt={o.productName}
              loading="lazy"
              className="w-10 h-10 rounded-sm object-cover border border-line shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-sm bg-canvas border border-line flex items-center justify-center shrink-0">
              <ImageIcon className="w-4 h-4 text-ink-tertiary" aria-hidden="true" />
            </div>
          )}
          <div className="flex flex-col min-w-0">
            <span className="sv-body text-ink font-medium truncate">
              {o.productName}
            </span>
            <span className="sv-micro text-ink-tertiary">
              {o.type === 'DIRECT' ? 'Direct Order' : o.productCode || 'Normal Deal'}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status & Proofs',
      align: 'left',
      render: (o) => (
        <div className="flex flex-col gap-1 items-start">
          <Chip tone={statusTone(o.statusGroup, o.statusLabel)}>{o.statusLabel}</Chip>
          {(isSafeHttpUrl(o.reviewLink) ||
            isSafeHttpUrl(o.reviewScreenshotUrl) ||
            isSafeHttpUrl(o.orderScreenshotUrl)) && (
            <div className="flex flex-wrap gap-2">
              {isSafeHttpUrl(o.reviewLink) && (
                <a
                  href={o.reviewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="sv-micro text-accent inline-flex items-center gap-1 no-underline"
                >
                  <span>Review</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
              {isSafeHttpUrl(o.reviewScreenshotUrl) && (
                <a
                  href={o.reviewScreenshotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="sv-micro text-ink-secondary inline-flex items-center gap-1 no-underline"
                >
                  <span>Proof</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
              {isSafeHttpUrl(o.orderScreenshotUrl) && (
                <a
                  href={o.orderScreenshotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="sv-micro text-ink-secondary inline-flex items-center gap-1 no-underline"
                >
                  <span>Order Shot</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'people',
      header: 'Reviewer / Mediator',
      align: 'left',
      render: (o) => (
        <div className="flex flex-col">
          <span className="sv-label text-ink">{o.reviewerName}</span>
          <span className="sv-micro text-ink-tertiary">{o.mediatorName}</span>
        </div>
      ),
    },
    {
      key: 'seller',
      header: 'Payment',
      align: 'left',
      render: (o) => (
        <Chip
          tone={
            o.amountReceived || o.sellerPaymentStatus.toUpperCase() === 'PAID'
              ? 'success'
              : 'neutral'
          }
        >
          {o.amountReceived || o.sellerPaymentStatus.toUpperCase() === 'PAID'
            ? 'Paid'
            : 'Unpaid'}
        </Chip>
      ),
    },
    {
      key: 'amount',
      header: 'Order Amount',
      align: 'right',
      render: (o) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(o.orderAmount ?? o.amount)}
        </span>
      ),
    },
  ];

  return (
    <>
      <AnimatePresence>
        {open && activeBrand && (
          <motion.div
            key="brand-detail-backdrop"
            className="sv-med-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0.14 : 0.22 }}
            onClick={(e) => {
              if (e.target === e.currentTarget && !fundsOpen && !selectedOrder) {
                onClose();
              }
            }}
          >
            <motion.div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-label={`${activeBrand.name} ledger and deals`}
              className="sv-med-modal-panel min-w-0"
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
              <div className="sv-sheet-handle md:hidden" aria-hidden="true" />
              <div className="flex flex-col gap-5 shrink-0 min-w-0">

              {/* Header */}
              <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-line">
                <div className="flex items-start gap-3 min-w-0">
                  <Avatar name={activeBrand.name} size="lg" />
                  <div className="flex flex-col gap-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="sv-h2 text-ink truncate m-0">
                        {activeBrand.name}
                      </h2>
                      <Chip tone={hasSellerWhatsapp ? 'success' : 'warning'}>
                        <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {hasSellerWhatsapp
                            ? activeBrand.sellerWhatsappNumber
                            : 'No WhatsApp set'}
                        </span>
                      </Chip>
                    </div>
                    <span className="sv-label text-ink-secondary">
                      Brand Ledger, Completed Deals &amp; Seller Settlement
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-start">
                  <button
                    type="button"
                    className="sv-icon-btn"
                    onClick={refreshLedger}
                    aria-label="Refresh brand ledger"
                  >
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="sv-icon-btn"
                    onClick={onClose}
                    aria-label="Close brand details"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>
              </header>

              {/* Actions Bar */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    className="min-h-11"
                    leftIcon={<Wallet className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => {
                      setFundsMode('ADD');
                      setFundsAmount('');
                      setFundsNote('');
                      setFundsOpen(true);
                    }}
                  >
                    Add Received Amount
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11"
                    disabled={sharingLedger || ledgerQuery.isLoading || ledgerQuery.isError}
                    loading={sharingLedger}
                    leftIcon={<Link2 className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleShareLedger()}
                  >
                    Share Ledger Link
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11"
                    disabled={!hasSellerWhatsapp || sendingLedger}
                    loading={sendingLedger}
                    title={
                      hasSellerWhatsapp
                        ? 'Send COMPLETED-only ledger and immutable snapshot link to seller on WhatsApp'
                        : 'Add a Seller WhatsApp number in Edit Brand first'
                    }
                    leftIcon={<MessageSquare className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleSendLedger()}
                  >
                    Send Ledger on WhatsApp
                  </Button>
                </div>
                {sharedLink && (
                  <div className="p-3 rounded-md border border-line bg-canvas flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-col min-w-0 gap-1">
                      <span className="sv-micro text-accent">
                        Immutable Snapshot Ready (never updates with future orders)
                      </span>
                      <a
                        href={sharedLink.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="sv-label text-ink truncate no-underline"
                      >
                        {sharedLink.fullUrl}
                      </a>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="min-h-11"
                        leftIcon={
                          copiedSharedLink ? (
                            <Check className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Copy className="w-4 h-4" aria-hidden="true" />
                          )
                        }
                        onClick={() => void copyShareUrl(sharedLink.fullUrl)}
                      >
                        {copiedSharedLink ? 'Copied' : 'Copy Link'}
                      </Button>
                      <a
                        href={whatsappShareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="sv-btn sv-btn--primary sv-btn--sm min-h-11 inline-flex items-center gap-2 no-underline"
                      >
                        <MessageSquare className="w-4 h-4" aria-hidden="true" />
                        <span>Share on WhatsApp</span>
                      </a>
                    </div>
                  </div>
                )}
                <span className="sv-micro text-ink-tertiary">
                  Order details are sent to seller automatically after Admin verification.
                </span>
              </div>

              {/* KPI Row */}
              {ledgerQuery.isLoading ? (
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <Card key={i} className="p-4">
                      <Skeleton variant="text" />
                      <Skeleton variant="heading" />
                    </Card>
                  ))}
                </div>
              ) : ledgerQuery.isError ? (
                <EmptyState
                  title="Unable to load brand ledger"
                  description="Check connection and try again."
                  action={{ label: 'Retry', onClick: refreshLedger }}
                />
              ) : summary ? (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                    <Card className="p-4 flex flex-col gap-1">
                      <span className="sv-micro text-ink-tertiary">Completed Orders</span>
                      <span className="sv-h1 text-ink tabular-nums">
                        {summary.completedOrders}
                      </span>
                      <span className="sv-micro text-ink-secondary tabular-nums">
                        Approved + review proof · {summary.totalProducts} products
                      </span>
                    </Card>
                    <Card className="p-4 flex flex-col gap-1">
                      <span className="sv-micro text-ink-tertiary">
                        Completed Order Amount
                      </span>
                      <span className="sv-h1 text-ink tabular-nums">
                        {formatINR(summary.completedOrderAmount ?? 0)}
                      </span>
                      <span className="sv-micro text-ink-secondary tabular-nums">
                        Completed orders only
                      </span>
                    </Card>
                    <Card className="p-4 flex flex-col gap-1">
                      <span className="sv-micro text-ink-tertiary">Amount Received</span>
                      <span className="sv-h1 text-accent tabular-nums">
                        {formatINR(summary.amountReceivedFromSeller)}
                      </span>
                    </Card>
                    <Card className="p-4 flex flex-col gap-1">
                      <span className="sv-micro text-ink-tertiary">
                        Completed Pending Balance
                      </span>
                      <span className="sv-h1 text-warning tabular-nums">
                        {formatINR(
                          Math.max(
                            0,
                            (summary.completedOrderAmount ?? 0) -
                              summary.amountReceivedFromSeller,
                          ),
                        )}
                      </span>
                    </Card>
                    <Card className="p-4 flex flex-col gap-1 col-span-2 lg:col-span-1">
                      <span className="sv-micro text-ink-tertiary">
                        Pending / In-Progress
                      </span>
                      <span className="sv-h1 text-ink-secondary tabular-nums">
                        {summary.pendingOrders}
                      </span>
                      <span className="sv-micro text-ink-tertiary tabular-nums">
                        {formatINR(summary.pendingOrderAmount ?? 0)} (excluded from completed)
                      </span>
                    </Card>
                  </div>

                  {/* Compact Monthly Trend */}
                  {totalsByMonth.length > 0 && (
                    <Card className="p-4 flex flex-col gap-3">
                      <span className="sv-micro text-ink-tertiary">
                        Monthly Volume (Recent)
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                        {totalsByMonth.map((m) => (
                          <div
                            key={m.month}
                            className="flex flex-col gap-1 p-2 rounded-sm border border-line bg-canvas"
                          >
                            <span className="sv-micro text-ink-tertiary">
                              {m.label}
                            </span>
                            <span className="sv-label text-ink font-semibold tabular-nums">
                              {formatINR(m.volume)}
                            </span>
                            <div className="sv-progress-track">
                              <div
                                className="sv-progress-fill"
                                style={{
                                  width: `${Math.max(
                                    6,
                                    Math.round((m.volume / maxMonthVolume) * 100),
                                  )}%`,
                                }}
                              />
                            </div>
                            <span className="sv-micro text-ink-secondary tabular-nums">
                              {m.completedCount}/{m.totalCount} done
                            </span>
                          </div>
                        ))}
                      </div>
                    </Card>
                  )}

                  {/* Products Strip */}
                  {products.length > 0 && (
                    <section className="flex flex-col gap-2" aria-label="Brand products">
                      <h3 className="sv-label text-ink m-0">
                        Brand Products ({products.length})
                      </h3>
                      <div className="flex gap-3 overflow-x-auto pb-2">
                        {products.map((p) => (
                          <div
                            key={p.id}
                            className="shrink-0 w-44 rounded-md border border-line bg-canvas p-2 flex flex-col gap-2"
                          >
                            {p.imageUrl ? (
                              <img
                                src={p.imageUrl}
                                alt={p.name}
                                loading="lazy"
                                className="w-full h-24 rounded-sm object-cover border border-line"
                              />
                            ) : (
                              <div className="w-full h-24 rounded-sm bg-surface border border-line flex items-center justify-center">
                                <ImageIcon
                                  className="w-5 h-5 text-ink-tertiary"
                                  aria-hidden="true"
                                />
                              </div>
                            )}
                            <span className="sv-label text-ink font-medium truncate">
                              {p.name}
                            </span>
                            <div className="flex items-center justify-between gap-1 sv-micro tabular-nums">
                              <span className="text-accent font-semibold">
                                {formatINR(p.offerPrice)}
                              </span>
                              <span className="text-ink-tertiary">
                                {p.completedOrders}/{p.totalOrders}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Filters Bar */}
                  <section
                    className="flex flex-col gap-3 p-3 rounded-md border border-line bg-canvas"
                    aria-label="Ledger filters"
                  >
                    <div className="flex flex-wrap gap-2">
                      {STATUS_PILLS.map((pill) => (
                        <Button
                          key={pill.value}
                          type="button"
                          size="sm"
                          className="min-h-11"
                          variant={statusFilter === pill.value ? 'primary' : 'secondary'}
                          onClick={() => {
                            setStatusFilter(pill.value);
                            setPage(1);
                          }}
                        >
                          {pill.label}
                        </Button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <Input
                        placeholder="Search order, product, reviewer…"
                        value={search}
                        onChange={(e) => {
                          setSearch(e.target.value);
                          setPage(1);
                        }}
                        aria-label="Search brand orders"
                        leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
                      />
                      <Input
                        type="date"
                        aria-label="From date"
                        value={fromDate}
                        onChange={(e) => {
                          setFromDate(e.target.value);
                          setPage(1);
                        }}
                      />
                      <Input
                        type="date"
                        aria-label="To date"
                        value={toDate}
                        onChange={(e) => {
                          setToDate(e.target.value);
                          setPage(1);
                        }}
                      />
                    </div>
                  </section>

                  {/* Orders Table (desktop) & Stacked Cards (mobile) */}
                  <section
                    className="flex flex-col gap-3 shrink-0 min-w-0"
                    aria-label="Brand orders ledger"
                  >
                    <h3 className="sv-h2 text-ink m-0">
                      Orders ({pagination.total})
                    </h3>
                    {orders.length === 0 ? (
                      <EmptyState
                        title="No orders found for this brand/filter"
                        description="Try switching status filter or clearing the date range."
                      />
                    ) : (
                      <>
                        <Table
                          ariaLabel="Brand orders ledger"
                          columns={columns}
                          rows={orders}
                          keyExtractor={(o) => `${o.type}-${o.id}`}
                          onRowClick={(o) => setSelectedOrder(o)}
                        />

                        <div className="sv-mobile-cards">
                          {orders.map((o) => {
                            const isPaid =
                              o.amountReceived ||
                              o.sellerPaymentStatus.toUpperCase() === 'PAID';
                            return (
                              <Card
                                key={`${o.type}-${o.id}`}
                                className="p-4 flex flex-col gap-2 sv-card-clickable"
                                onClick={() => setSelectedOrder(o)}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setSelectedOrder(o);
                                  }
                                }}
                              >
                                <div className="flex items-start gap-3">
                                  {o.productImageUrl ? (
                                    <img
                                      src={o.productImageUrl}
                                      alt={o.productName}
                                      loading="lazy"
                                      className="w-12 h-12 rounded-sm object-cover border border-line shrink-0"
                                    />
                                  ) : (
                                    <div className="w-12 h-12 rounded-sm bg-canvas border border-line flex items-center justify-center shrink-0">
                                      <ImageIcon
                                        className="w-4 h-4 text-ink-tertiary"
                                        aria-hidden="true"
                                      />
                                    </div>
                                  )}
                                  <div className="flex flex-col flex-1 min-w-0 gap-1">
                                    <span className="sv-body text-ink font-medium truncate">
                                      {o.productName}
                                    </span>
                                    <span className="sv-micro text-ink-tertiary tabular-nums">
                                      #{o.orderNumber} · {o.orderDate}
                                    </span>
                                  </div>
                                  <span className="sv-body font-semibold text-ink tabular-nums shrink-0">
                                    {formatINR(o.orderAmount ?? o.amount)}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Chip tone={statusTone(o.statusGroup, o.statusLabel)}>
                                      {o.statusLabel}
                                    </Chip>
                                    <Chip tone={isPaid ? 'success' : 'neutral'}>
                                      {isPaid ? 'Paid' : 'Unpaid'}
                                    </Chip>
                                  </div>
                                  <span className="sv-micro text-ink-secondary">
                                    {o.reviewerName} · {o.mediatorName}
                                  </span>
                                </div>
                                {(isSafeHttpUrl(o.reviewLink) ||
                                  isSafeHttpUrl(o.reviewScreenshotUrl) ||
                                  isSafeHttpUrl(o.orderScreenshotUrl)) && (
                                  <div className="flex flex-wrap gap-3 pt-1">
                                    {isSafeHttpUrl(o.reviewLink) && (
                                      <a
                                        href={o.reviewLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        className="sv-micro text-accent inline-flex items-center gap-1 no-underline"
                                      >
                                        <span>Review</span>
                                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                      </a>
                                    )}
                                    {isSafeHttpUrl(o.reviewScreenshotUrl) && (
                                      <a
                                        href={o.reviewScreenshotUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        className="sv-micro text-ink-secondary inline-flex items-center gap-1 no-underline"
                                      >
                                        <span>Proof</span>
                                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                      </a>
                                    )}
                                    {isSafeHttpUrl(o.orderScreenshotUrl) && (
                                      <a
                                        href={o.orderScreenshotUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        className="sv-micro text-ink-secondary inline-flex items-center gap-1 no-underline"
                                      >
                                        <span>Order Shot</span>
                                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                      </a>
                                    )}
                                  </div>
                                )}
                              </Card>
                            );
                          })}
                        </div>

                        {pagination.totalPages > 1 && (
                          <div className="flex items-center justify-between gap-2 pt-2">
                            <span className="sv-label text-ink-secondary tabular-nums">
                              Page {pagination.page} of {pagination.totalPages} ({pagination.total} orders)
                            </span>
                            <div className="flex gap-2">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="min-h-11"
                                disabled={page <= 1}
                                leftIcon={<ChevronLeft className="w-4 h-4" aria-hidden="true" />}
                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                              >
                                Prev
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="min-h-11"
                                disabled={page >= pagination.totalPages}
                                onClick={() => setPage((p) => p + 1)}
                              >
                                Next
                                <ChevronRight className="w-4 h-4" aria-hidden="true" />
                              </Button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </section>
                </>
              ) : null}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Add / Set Received Amount Sheet */}
      <BottomSheet
        open={fundsOpen}
        onClose={() => setFundsOpen(false)}
        title={`Record Received Amount — ${activeBrand?.name ?? ''}`}
      >
        <form onSubmit={handleSaveReceivedAmount} className="flex flex-col gap-4">
          <div className="flex gap-2" role="radiogroup" aria-label="Update mode">
            <Button
              type="button"
              role="radio"
              aria-checked={fundsMode === 'ADD'}
              variant={fundsMode === 'ADD' ? 'primary' : 'secondary'}
              className="min-h-11 flex-1"
              leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              onClick={() => setFundsMode('ADD')}
            >
              Add Amount
            </Button>
            <Button
              type="button"
              role="radio"
              aria-checked={fundsMode === 'SET'}
              variant={fundsMode === 'SET' ? 'primary' : 'secondary'}
              className="min-h-11 flex-1"
              onClick={() => setFundsMode('SET')}
            >
              Set Total
            </Button>
          </div>
          <Input
            type="number"
            min="1"
            step="any"
            label={fundsMode === 'ADD' ? 'Amount Received (₹)' : 'New Total Received (₹)'}
            value={fundsAmount}
            onChange={(e) => setFundsAmount(e.target.value)}
            placeholder="e.g. 5000"
            required
          />
          <Input
            label="Note (optional)"
            value={fundsNote}
            onChange={(e) => setFundsNote(e.target.value)}
            placeholder="e.g. UPI Ref #123456"
          />
          <div className="flex gap-2 pt-2">
            <Button
              type="submit"
              variant="primary"
              fullWidth
              loading={fundsSaving}
              disabled={fundsSaving}
            >
              {fundsSaving ? 'Saving...' : 'Save Amount'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setFundsOpen(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      </BottomSheet>

      {/* Normal Order DealDetailModal */}
      {selectedNormalSubmission && (
        <DealDetailModal
          open={Boolean(selectedNormalSubmission)}
          onClose={() => setSelectedOrder(null)}
          order={selectedNormalSubmission}
          product={selectedProductMatch}
          brand={activeBrand ?? undefined}
          viewerRole="admin"
          busyAction={busyAction}
          onApproveReview={async (ord, decision) => {
            setBusyAction(`review-${ord.id}`);
            try {
              await approveOrderReview(ord.id, decision);
              setToastTone('success');
              setToast(`Review ${decision.toLowerCase()}.`);
              refreshLedger();
              setSelectedOrder(null);
            } catch (err) {
              setToastTone('danger');
              setToast(err instanceof Error ? err.message : 'Action failed.');
            } finally {
              setBusyAction(null);
            }
          }}
          onUpdatePayoutStatus={async (ord, payload: {
            sellerPaymentStatus?: TriplePayoutStatus;
            userPayoutStatus?: TriplePayoutStatus;
            mediatorPayoutStatus?: TriplePayoutStatus;
          }) => {
            setBusyAction(`payout-${ord.id}`);
            try {
              await updateOrderTriplePayoutStatus(ord.id, payload);
              setToastTone('success');
              setToast('Payout status updated.');
              refreshLedger();
            } catch (err) {
              setToastTone('danger');
              setToast(err instanceof Error ? err.message : 'Update failed.');
            } finally {
              setBusyAction(null);
            }
          }}
          onToggleAmountReceived={async (ord, nextValue) => {
            setBusyAction(`recv-${ord.id}`);
            try {
              await updateOrderFinancials(ord.id, { amountReceived: nextValue });
              setToastTone('success');
              setToast(nextValue ? 'Marked as received.' : 'Marked as pending.');
              refreshLedger();
            } catch (err) {
              setToastTone('danger');
              setToast(err instanceof Error ? err.message : 'Update failed.');
            } finally {
              setBusyAction(null);
            }
          }}
        />
      )}

      {/* Direct Order Quick Detail Sheet */}
      <BottomSheet
        open={Boolean(selectedOrder && selectedOrder.type === 'DIRECT')}
        onClose={() => setSelectedOrder(null)}
        title={selectedOrder ? `Direct Order #${selectedOrder.orderNumber}` : 'Order'}
      >
        {selectedOrder && selectedOrder.type === 'DIRECT' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="sv-body font-semibold text-ink">
                {selectedOrder.productName}
              </span>
              <Chip tone={statusTone(selectedOrder.statusGroup, selectedOrder.statusLabel)}>
                {selectedOrder.statusLabel}
              </Chip>
            </div>
            <div className="grid grid-cols-2 gap-2 sv-label">
              <span className="text-ink-secondary">Quantity</span>
              <span className="text-ink text-right tabular-nums">
                {selectedOrder.quantity}
              </span>
              <span className="text-ink-secondary">Total Amount</span>
              <span className="text-ink font-semibold text-right tabular-nums">
                {formatINR(selectedOrder.orderAmount ?? selectedOrder.amount)}
              </span>
              <span className="text-ink-secondary">Customer</span>
              <span className="text-ink text-right">{selectedOrder.reviewerName}</span>
              <span className="text-ink-secondary">Date</span>
              <span className="text-ink text-right tabular-nums">
                {selectedOrder.orderDate}
              </span>
            </div>
            {selectedOrder.deliveryAddress && (
              <div className="p-3 rounded-sm border border-line bg-canvas flex flex-col gap-1">
                <span className="sv-micro text-ink-tertiary">Delivery Address</span>
                <span className="sv-label text-ink-secondary">
                  {selectedOrder.deliveryAddress}
                </span>
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </>
  );
}
