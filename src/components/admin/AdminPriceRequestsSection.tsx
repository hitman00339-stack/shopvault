import { useMemo, useState } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import {
  CheckCircle2,
  Copy,
  IndianRupee,
  Lock,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  InfiniteScrollSentinel,
  Input,
  Skeleton,
  type ChipTone,
} from '../ui';
import { dedupeById } from '../../hooks/useInfiniteScroll';
import {
  DEFAULT_PRODUCT_IMAGE,
  type PriceRequest,
  type PriceRequestStatus,
} from '../../data/products';
import {
  createSharedSpecialCatalog,
  fetchAdminPriceRequests,
  quotePriceRequest,
  rejectPriceRequest,
} from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { formatINR } from '../../lib/utils';

type RequestStatusFilter = 'ALL' | PriceRequestStatus;

const REQUEST_STATUS_OPTIONS: Array<{
  value: RequestStatusFilter;
  label: string;
}> = [
  { value: 'ALL', label: 'All' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'QUOTED', label: 'Quoted' },
  { value: 'ACCEPTED', label: 'Accepted' },
  { value: 'REJECTED', label: 'Rejected' },
];

const OFFER_VALIDITY_OPTIONS = [
  { value: '', label: 'No expiry note' },
  { value: '24h', label: '24 hours' },
  { value: '48h', label: '48 hours' },
  { value: '7d', label: '7 days' },
];

function formatRelativeAgo(iso?: string | null): string {
  if (!iso) return '—';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '—';
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return 'Just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export interface AdminPriceRequestsSectionProps {
  onNotify: (message: string, tone?: 'success' | 'danger') => void;
}

function statusChipConfig(status: PriceRequestStatus): {
  label: string;
  tone: ChipTone;
} {
  switch (status) {
    case 'PENDING':
      return { label: 'Pending Quote', tone: 'warning' };
    case 'QUOTED':
      return { label: 'Quoted', tone: 'info' };
    case 'ACCEPTED':
      return { label: 'Accepted', tone: 'success' };
    case 'REJECTED':
      return { label: 'Rejected', tone: 'danger' };
    default:
      return { label: status, tone: 'neutral' };
  }
}

function formatDateTimeShort(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export function AdminPriceRequestsSection({
  onNotify,
}: AdminPriceRequestsSectionProps) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<RequestStatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sharingCatalog, setSharingCatalog] = useState(false);
  const [lastShareUrl, setLastShareUrl] = useState<string | null>(null);

  const [quoteTarget, setQuoteTarget] = useState<PriceRequest | null>(null);
  const [quotedMrp, setQuotedMrp] = useState('');
  const [quotedOfferPrice, setQuotedOfferPrice] = useState('');
  const [quotedDealFee, setQuotedDealFee] = useState('');
  const [quotedSellerCommission, setQuotedSellerCommission] = useState('');
  const [quotedMediatorCommission, setQuotedMediatorCommission] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [offerValidity, setOfferValidity] = useState('');
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const queryStatusParam = statusFilter === 'ALL' ? undefined : statusFilter;

  const REQUESTS_PAGE_SIZE = 24;

  const {
    data: requestsPages,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey: [...queryKeys.adminPriceRequests(statusFilter), 'infinite'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      fetchAdminPriceRequests({
        status: queryStatusParam,
        take: REQUESTS_PAGE_SIZE,
        skip: pageParam,
      }),
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length >= REQUESTS_PAGE_SIZE
        ? allPages.reduce((sum, page) => sum + page.length, 0)
        : undefined,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  const requests = useMemo(
    () => dedupeById(requestsPages?.pages.flatMap((page) => page) ?? []),
    [requestsPages],
  );

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return requests;
    return requests.filter((req) => {
      const hay = [
        req.product?.name ?? '',
        req.product?.brandName ?? '',
        req.requester?.name ?? '',
        req.requester?.email ?? '',
        req.requester?.phone ?? '',
        req.requesterRole ?? '',
        req.status ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [requests, searchQuery]);

  const quoteMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      body: Parameters<typeof quotePriceRequest>[1];
    }) => quotePriceRequest(payload.id, payload.body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'requests'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.products });
      void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
      setQuoteTarget(null);
      setQuoteError(null);
      onNotify('Private price quote sent to requester.', 'success');
    },
    onError: (err) => {
      const msg =
        err instanceof Error ? err.message : 'Failed to send price quote.';
      setQuoteError(msg);
      onNotify(msg, 'danger');
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (id: string) => rejectPriceRequest(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'requests'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.products });
      onNotify('Price request declined.', 'success');
    },
    onError: (err) => {
      onNotify(
        err instanceof Error ? err.message : 'Failed to decline request.',
        'danger',
      );
    },
  });

  const openQuoteModal = (req: PriceRequest) => {
    setQuoteTarget(req);
    setQuoteError(null);
    setQuotedMrp(
      typeof req.quotedMrp === 'number' ? String(req.quotedMrp) : '',
    );
    setQuotedOfferPrice(
      typeof req.quotedOfferPrice === 'number'
        ? String(req.quotedOfferPrice)
        : '',
    );
    setQuotedDealFee(
      typeof req.quotedDealFee === 'number' ? String(req.quotedDealFee) : '0',
    );
    setQuotedSellerCommission(
      typeof req.quotedSellerCommission === 'number'
        ? String(req.quotedSellerCommission)
        : '',
    );
    setQuotedMediatorCommission(
      typeof req.quotedMediatorCommission === 'number'
        ? String(req.quotedMediatorCommission)
        : '',
    );
    setAdminNote(req.adminNote ?? '');
    setOfferValidity('');
  };

  const handleSaveQuote = () => {
    if (!quoteTarget || quoteMutation.isPending) return;
    const offerNum = parseOptionalNumber(quotedOfferPrice);
    if (offerNum === null) {
      setQuoteError('Offer Price is required (enter 0 or greater).');
      return;
    }
    const checkOptional = (raw: string, label: string): number | null | 'INVALID' => {
      if (!raw.trim()) return null;
      const parsed = parseOptionalNumber(raw);
      if (parsed === null) {
        setQuoteError(`${label} must be a non-negative number.`);
        return 'INVALID';
      }
      return parsed;
    };
    const mrpNum = checkOptional(quotedMrp, 'MRP');
    if (mrpNum === 'INVALID') return;
    const dealFeeNum = checkOptional(quotedDealFee, 'Deal Fee');
    if (dealFeeNum === 'INVALID') return;
    const sellerCommNum = checkOptional(quotedSellerCommission, 'Seller Commission');
    if (sellerCommNum === 'INVALID') return;
    const targetRole = (
      quoteTarget.requester?.role ||
      quoteTarget.requesterRole ||
      'USER'
    ).toUpperCase();
    const medCommNum =
      targetRole === 'MEDIATOR'
        ? checkOptional(quotedMediatorCommission, 'Mediator Commission')
        : null;
    if (medCommNum === 'INVALID') return;

    const validitySuffix =
      offerValidity === '24h'
        ? 'Offer valid for 24 hours.'
        : offerValidity === '48h'
          ? 'Offer valid for 48 hours.'
          : offerValidity === '7d'
            ? 'Offer valid for 7 days.'
            : '';
    const mergedNote = [adminNote.trim(), validitySuffix]
      .filter(Boolean)
      .join(' · ');

    quoteMutation.mutate({
      id: quoteTarget.id,
      body: {
        quotedMrp: mrpNum,
        quotedOfferPrice: offerNum,
        quotedDealFee: dealFeeNum,
        quotedSellerCommission: sellerCommNum,
        quotedMediatorCommission: medCommNum,
        adminNote: mergedNote || null,
        status: 'QUOTED',
      },
    });
  };

  const handleShareSpecialCatalog = async () => {
    if (sharingCatalog) return;
    setSharingCatalog(true);
    try {
      const res = await createSharedSpecialCatalog({
        title: 'Special Price-on-Request Catalog',
      });
      const url = `${window.location.origin}/shared/special/${res.shareId}`;
      setLastShareUrl(url);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        onNotify(
          `Special Catalog link copied (${res.count} items).`,
          'success',
        );
      } else {
        onNotify(`Special Catalog created: ${url}`, 'success');
      }
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'No active Price-on-Request products to share yet.',
        'danger',
      );
    } finally {
      setSharingCatalog(false);
    }
  };

  const copyShareUrl = async () => {
    if (!lastShareUrl) return;
    try {
      await navigator.clipboard.writeText(lastShareUrl);
      onNotify('Special Catalog link copied to clipboard.', 'success');
    } catch {
      onNotify('Copy failed — select link manually.', 'danger');
    }
  };

  const pendingCount = requests.filter((r) => r.status === 'PENDING').length;

  return (
    <section
      aria-label="Private price requests"
      className="sv-tab-panel flex flex-col gap-4"
    >
      {/* Top Toolbar */}
      <Card className="p-4 flex flex-col gap-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="sv-h2 text-ink">Price Requests</span>
              {pendingCount > 0 && (
                <Chip tone="danger">{pendingCount} Pending</Chip>
              )}
            </div>
            <p className="sv-body text-ink-secondary m-0">
              Quote private offers per requester. Auto-refreshes every 30s.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={isFetching && !isLoading}
              leftIcon={<RefreshCw className="w-4 h-4" />}
              onClick={() => void refetch()}
            >
              Refresh
            </Button>
            {lastShareUrl && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Copy className="w-4 h-4" />}
                onClick={() => void copyShareUrl()}
              >
                Copy Special Link
              </Button>
            )}
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={sharingCatalog}
              leftIcon={<Share2 className="w-4 h-4" />}
              onClick={() => void handleShareSpecialCatalog()}
              className="flex-1 sm:flex-none"
            >
              Share Special Catalog
            </Button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-line">
          <div
            className="sv-filter-strip"
            role="group"
            aria-label="Filter requests by status"
          >
            {REQUEST_STATUS_OPTIONS.map((opt) => (
              <Chip
                key={opt.value}
                interactive
                active={statusFilter === opt.value}
                onClick={() => setStatusFilter(opt.value)}
              >
                {opt.label}
              </Chip>
            ))}
          </div>

          <div className="w-full lg:w-72">
            <Input
              type="search"
              size="md"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onClear={() => setSearchQuery('')}
              placeholder="Search product, requester, brand..."
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Search price requests"
            />
          </div>
        </div>
      </Card>

      {/* Content */}
      {isLoading ? (
        <Card className="p-4 flex flex-col gap-3" aria-busy="true">
          {[0, 1, 2, 3].map((idx) => (
            <Skeleton key={idx} variant="text" className="w-full" />
          ))}
        </Card>
      ) : isError ? (
        <Card role="alert" className="p-4 flex items-center justify-between gap-3">
          <span className="sv-body text-danger">
            {error instanceof Error
              ? error.message
              : 'Unable to load price requests.'}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              void queryClient.invalidateQueries({
                queryKey: ['admin', 'requests'],
              })
            }
          >
            Retry
          </Button>
        </Card>
      ) : filteredRequests.length === 0 ? (
        <EmptyState
          title="No price requests found"
          description="When users or mediators click Request This on a Price-on-Request product, their private quote request appears here."
        />
      ) : (
        <>
        <Card className="p-0 overflow-hidden hidden md:block">
          <div className="sv-sheet-scroll sv-ledger-spreadsheet-scroll w-full overflow-x-auto">
            <table
              className="sv-spreadsheet-table sv-spreadsheet-table--xl w-full text-left border-collapse"
              aria-label="Admin Price Requests Spreadsheet"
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
                    Requester
                  </th>
                  <th scope="col" className="text-left whitespace-nowrap">
                    Role
                  </th>
                  <th scope="col" className="text-left whitespace-nowrap">
                    Status
                  </th>
                  <th scope="col" className="text-right whitespace-nowrap">
                    Offer Price
                  </th>
                  <th scope="col" className="text-right whitespace-nowrap">
                    MRP
                  </th>
                  <th scope="col" className="text-right whitespace-nowrap">
                    Deal Fee
                  </th>
                  <th scope="col" className="text-right whitespace-nowrap">
                    Seller Comm
                  </th>
                  <th scope="col" className="text-right whitespace-nowrap">
                    Med Comm
                  </th>
                  <th scope="col" className="text-left whitespace-nowrap">
                    Requested At
                  </th>
                  <th scope="col" className="text-left whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRequests.map((req) => {
                  const chip = statusChipConfig(req.status);
                  const productTitle = req.product?.name ?? 'Catalog Item';
                  const brandLabel = req.product?.brandName?.trim() || '—';
                  const roleUpper = (req.requester?.role || req.requesterRole || 'USER').toUpperCase();
                  const isRejecting =
                    rejectMutation.isPending && rejectMutation.variables === req.id;

                  return (
                    <tr key={req.id} className="transition-colors">
                      <td className="text-left whitespace-nowrap text-xs sm:text-sm sv-sticky-col-cell">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="sv-ledger-thumb shrink-0">
                            <img
                              src={req.product?.imageUrl || DEFAULT_PRODUCT_IMAGE}
                              alt={productTitle}
                              loading="lazy"
                              decoding="async"
                            />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span
                              className="font-semibold text-ink truncate max-w-52"
                              title={productTitle}
                            >
                              {productTitle}
                            </span>
                            <span className="sv-micro text-ink-secondary truncate max-w-52">
                              {brandLabel}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="text-left whitespace-nowrap text-xs sm:text-sm">
                        <div className="flex flex-col min-w-0">
                          <span className="font-semibold text-ink">
                            {req.requester?.name || 'Requester'}
                          </span>
                          <span className="sv-micro text-ink-secondary">
                            {req.requester?.phone || req.requester?.email || '—'}
                          </span>
                        </div>
                      </td>

                      <td className="text-left whitespace-nowrap text-xs sm:text-sm">
                        <Chip
                          tone={roleUpper === 'MEDIATOR' ? 'purple' : 'neutral'}
                        >
                          {roleUpper === 'MEDIATOR' ? 'Mediator' : 'User'}
                        </Chip>
                      </td>

                      <td className="text-left whitespace-nowrap text-xs sm:text-sm">
                        <Chip tone={chip.tone}>{chip.label}</Chip>
                      </td>

                      <td className="text-right whitespace-nowrap tabular-nums font-semibold text-ink text-xs sm:text-sm">
                        {typeof req.quotedOfferPrice === 'number'
                          ? formatINR(req.quotedOfferPrice)
                          : '—'}
                      </td>

                      <td className="text-right whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                        {typeof req.quotedMrp === 'number'
                          ? formatINR(req.quotedMrp)
                          : '—'}
                      </td>

                      <td className="text-right whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                        {typeof req.quotedDealFee === 'number'
                          ? formatINR(req.quotedDealFee)
                          : '—'}
                      </td>

                      <td className="text-right whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                        {typeof req.quotedSellerCommission === 'number'
                          ? formatINR(req.quotedSellerCommission)
                          : '—'}
                      </td>

                      <td className="text-right whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                        {typeof req.quotedMediatorCommission === 'number'
                          ? formatINR(req.quotedMediatorCommission)
                          : '—'}
                      </td>

                      <td className="text-left whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                        <div className="flex flex-col">
                          <span className="text-ink font-medium">
                            {formatRelativeAgo(req.createdAt)}
                          </span>
                          <span className="sv-micro text-ink-tertiary">
                            {formatDateTimeShort(req.createdAt)}
                          </span>
                        </div>
                      </td>

                      <td className="text-left whitespace-nowrap text-xs sm:text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant={req.status === 'PENDING' ? 'primary' : 'secondary'}
                            size="sm"
                            leftIcon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                            onClick={() => openQuoteModal(req)}
                            disabled={req.status === 'ACCEPTED'}
                          >
                            {req.status === 'QUOTED'
                              ? 'Update Price'
                              : req.status === 'ACCEPTED'
                                ? 'Accepted'
                                : 'Set Price'}
                          </Button>
                          {req.status !== 'ACCEPTED' &&
                            req.status !== 'REJECTED' && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                loading={isRejecting}
                                leftIcon={<XCircle className="w-3.5 h-3.5" />}
                                onClick={() => rejectMutation.mutate(req.id)}
                                aria-label={`Decline request from ${req.requester?.name ?? 'requester'}`}
                              >
                                Decline
                              </Button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Mobile Stacked Cards (< md) */}
        <div className="flex flex-col gap-3 md:hidden">
          {filteredRequests.map((req) => {
            const chip = statusChipConfig(req.status);
            const productTitle = req.product?.name ?? 'Catalog Item';
            const roleUpper = (
              req.requester?.role ||
              req.requesterRole ||
              'USER'
            ).toUpperCase();
            const isRejecting =
              rejectMutation.isPending && rejectMutation.variables === req.id;

            return (
              <Card key={req.id} className="p-4 flex flex-col gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="sv-admin-thumb shrink-0">
                    <img
                      src={req.product?.imageUrl || DEFAULT_PRODUCT_IMAGE}
                      alt={productTitle}
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <Chip tone={chip.tone}>{chip.label}</Chip>
                      <Chip tone={roleUpper === 'MEDIATOR' ? 'purple' : 'neutral'}>
                        {roleUpper === 'MEDIATOR' ? 'Mediator' : 'User'}
                      </Chip>
                    </div>
                    <h3 className="sv-body font-semibold text-ink m-0 truncate">
                      {productTitle}
                    </h3>
                    <span className="sv-label text-ink-secondary truncate">
                      {req.requester?.name || 'Requester'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-line">
                  <div className="flex flex-col gap-0.5">
                    <span className="sv-micro text-ink-secondary">
                      Offer Price
                    </span>
                    <span className="sv-body font-semibold text-accent tabular-nums">
                      {typeof req.quotedOfferPrice === 'number'
                        ? formatINR(req.quotedOfferPrice)
                        : 'Pending'}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5 text-right">
                    <span className="sv-micro text-ink-secondary">
                      Requested
                    </span>
                    <span className="sv-label text-ink tabular-nums">
                      {formatRelativeAgo(req.createdAt)}
                    </span>
                    <span className="sv-micro text-ink-tertiary tabular-nums">
                      {formatDateTimeShort(req.createdAt)}
                    </span>
                  </div>
                  {(typeof req.quotedDealFee === 'number' &&
                    req.quotedDealFee > 0) && (
                    <div className="flex flex-col gap-0.5">
                      <span className="sv-micro text-ink-secondary">
                        Deal Fee
                      </span>
                      <span className="sv-label text-ink tabular-nums">
                        {formatINR(req.quotedDealFee)}
                      </span>
                    </div>
                  )}
                  {roleUpper === 'MEDIATOR' &&
                    typeof req.quotedMediatorCommission === 'number' && (
                      <div className="flex flex-col gap-0.5 text-right">
                        <span className="sv-micro text-ink-secondary">
                          Med Comm
                        </span>
                        <span className="sv-label text-ink tabular-nums">
                          {formatINR(req.quotedMediatorCommission)}
                        </span>
                      </div>
                    )}
                </div>

                <div className="sv-mobile-action-row pt-2 border-t border-line">
                  <Button
                    type="button"
                    variant={req.status === 'PENDING' ? 'primary' : 'secondary'}
                    leftIcon={<SlidersHorizontal className="w-4 h-4" />}
                    onClick={() => openQuoteModal(req)}
                    disabled={req.status === 'ACCEPTED'}
                  >
                    {req.status === 'QUOTED'
                      ? 'Update Price'
                      : req.status === 'ACCEPTED'
                        ? 'Accepted'
                        : 'Set Price'}
                  </Button>
                  {req.status !== 'ACCEPTED' && req.status !== 'REJECTED' && (
                    <Button
                      type="button"
                      variant="ghost"
                      loading={isRejecting}
                      leftIcon={<XCircle className="w-4 h-4" />}
                      onClick={() => rejectMutation.mutate(req.id)}
                      aria-label={`Decline request from ${req.requester?.name ?? 'requester'}`}
                    >
                      Reject
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>

        <InfiniteScrollSentinel
          hasMore={Boolean(hasNextPage)}
          isFetchingNextPage={isFetchingNextPage}
          onLoadMore={() => void fetchNextPage()}
          itemCount={filteredRequests.length}
          variant="list"
        />
        </>
      )}

      {/* Set Private Price Quote Sheet */}
      <BottomSheet
        open={Boolean(quoteTarget)}
        onClose={() => setQuoteTarget(null)}
        title="Set Private Price Quote"
        variant="modal"
      >
        {quoteTarget && (
          <div className="flex flex-col gap-4">
            <div className="p-3 rounded-[var(--r-md)] bg-canvas border border-line flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="sv-ledger-thumb shrink-0">
                  <img
                    src={quoteTarget.product?.imageUrl || DEFAULT_PRODUCT_IMAGE}
                    alt={quoteTarget.product?.name ?? 'Product'}
                  />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="sv-body font-semibold text-ink truncate">
                    {quoteTarget.product?.name ?? 'Catalog Item'}
                  </span>
                  <span className="sv-micro text-ink-secondary">
                    Requester: {quoteTarget.requester?.name ?? 'User'} (
                    {(
                      quoteTarget.requester?.role ||
                      quoteTarget.requesterRole ||
                      'USER'
                    ).toUpperCase()}
                    )
                  </span>
                </div>
              </div>
              <Chip tone="neutral" className="shrink-0">
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>Private Quote</span>
              </Chip>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                type="number"
                min={0}
                label="Offer Price (₹) *"
                value={quotedOfferPrice}
                onChange={(e) => setQuotedOfferPrice(e.target.value)}
                placeholder="e.g. 499"
                leftIcon={<IndianRupee className="w-4 h-4" />}
              />
              <Input
                type="number"
                min={0}
                label="Deal Fee (₹)"
                value={quotedDealFee}
                onChange={(e) => setQuotedDealFee(e.target.value)}
                placeholder="e.g. 0 or 49"
                leftIcon={<IndianRupee className="w-4 h-4" />}
              />
              <Input
                type="number"
                min={0}
                label="MRP (₹, Optional)"
                value={quotedMrp}
                onChange={(e) => setQuotedMrp(e.target.value)}
                placeholder="e.g. 999"
                leftIcon={<IndianRupee className="w-4 h-4" />}
              />
              <Input
                type="number"
                min={0}
                label="Seller Commission (₹, Admin Only)"
                value={quotedSellerCommission}
                onChange={(e) => setQuotedSellerCommission(e.target.value)}
                placeholder="Never exposed to users/mediators"
                leftIcon={<IndianRupee className="w-4 h-4" />}
              />
            </div>

            {(
              quoteTarget.requester?.role ||
              quoteTarget.requesterRole ||
              'USER'
            ).toUpperCase() === 'MEDIATOR' && (
              <Input
                type="number"
                min={0}
                label="Mediator Commission (₹, Mediator Only)"
                value={quotedMediatorCommission}
                onChange={(e) => setQuotedMediatorCommission(e.target.value)}
                placeholder="Visible only to this mediator"
                leftIcon={<IndianRupee className="w-4 h-4" />}
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                type="text"
                label="Admin Note (Shown to requester)"
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="Special instructions or terms"
              />
              <div className="sv-input-wrap">
                <label htmlFor="sv-quote-validity" className="sv-label text-ink">
                  Offer Validity (Optional)
                </label>
                <select
                  id="sv-quote-validity"
                  value={offerValidity}
                  onChange={(e) => setOfferValidity(e.target.value)}
                  className="sv-select"
                >
                  {OFFER_VALIDITY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {quoteError && (
              <p role="alert" className="sv-label text-danger m-0">
                {quoteError}
              </p>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setQuoteTarget(null)}
                disabled={quoteMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                loading={quoteMutation.isPending}
                disabled={quoteMutation.isPending}
                leftIcon={<CheckCircle2 className="w-4 h-4" />}
                onClick={handleSaveQuote}
              >
                {quoteMutation.isPending ? 'Sending...' : 'Send Quote'}
              </Button>
            </div>
          </div>
        )}
      </BottomSheet>
    </section>
  );
}
