import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { getLiveSiteOrigin } from '../../lib/constants';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  IndianRupee,
  MessageCircle,
  PhoneCall,
  Plus,
  RotateCcw,
  Search,
  Share2,
  TrendingUp,
  Truck,
  Users,
  XCircle,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { fetchVineAdminList } from '../../lib/vineHubApi';
import { DealDetailModal } from '../../components/admin/DealDetailModal';
import {
  Avatar,
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  InfiniteScrollSentinel,
  Input,
  Skeleton,
  Table,
  Toast,
  type TableColumn,
} from '../../components/ui';
import { dedupeById } from '../../hooks/useInfiniteScroll';
import {
  DEFAULT_PRODUCT_IMAGE,
  type Brand,
  type DealCategory,
  type OrderSubmission,
  type TriplePayoutStatus,
} from '../../data/products';
import {
  addBrandFunds,
  approveOrderReview,
  createSharedLedgerLink,
  deriveEscrowOrderState,
  fetchAbandonedCarts,
  fetchAdminDirectOrders,
  fetchAdminOverdueReviews,
  fetchAdminPriceRequests,
  fetchAllOrders,
  fetchAllUsers,
  fetchBrands,
  fetchCompletedAdminOrders,
  fetchMediators,
  fetchProducts,
  markOrderSentToSeller,
  sendOverdueReviewReminder,
  triggerTestAbandonedCall,
  updateOrderFinancials,
  updateOrderTriplePayoutStatus,
  type AbandonedCartRecord,
} from '../../lib/api';
import { AdminDirectOrdersSection } from '../../components/admin/AdminDirectOrdersSection';
import { AdminPriceRequestsSection } from '../../components/admin/AdminPriceRequestsSection';
import { useDebounce } from '../../lib/useDebounce';
import {
  calculateOrderFinances,
  formatINR,
  formatSubmittedAt,
  getFinalScreenshotLabel,
  getFinalSubmissionType,
  getFinalSubmissionTypeLabel,
  resolveOrderDisplayProduct,
  sortMediatorNamesKaleenFirst,
  sortMediatorsKaleenFirst,
} from '../../lib/utils';
import { queryKeys } from '../../lib/queryClient';
import { resolveAssetUrl } from '../../lib/apiClient';

const ExportSheet = lazy(() =>
  import('../../components/admin/ExportSheet').then((m) => ({
    default: m.ExportSheet,
  })),
);

type AdminTab =
  | 'Overview'
  | 'Direct Orders'
  | 'Price Requests'
  | 'Reviews to Approve'
  | 'Overdue Reviews'
  | 'All Done'
  | 'Financials'
  | 'Abandoned Carts'
  | 'Seller Ledger'
  | 'Brand View'
  | 'Mediator View';

const ADMIN_TABS: AdminTab[] = [
  'Overview',
  'Direct Orders',
  'Price Requests',
  'Reviews to Approve',
  'Overdue Reviews',
  'All Done',
  'Financials',
  'Abandoned Carts',
  'Seller Ledger',
  'Brand View',
  'Mediator View',
];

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

function getSubmittedDealTypeLabel(order: OrderSubmission): 'Rating' | 'Review' | '—' {
  return getFinalSubmissionTypeLabel(order);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

function resolveTabFromQueryParam(rawParam: string | null): AdminTab | null {
  const norm = (rawParam ?? '').trim().toLowerCase();
  if (norm === 'direct' || norm === 'direct-orders') return 'Direct Orders';
  if (norm === 'requests' || norm === 'price-requests') return 'Price Requests';
  if (norm === 'reviews') return 'Reviews to Approve';
  if (norm === 'overdue' || norm === 'overdue-reviews') return 'Overdue Reviews';
  if (norm === 'all-done' || norm === 'alldone') return 'All Done';
  if (norm === 'overview') return 'Overview';
  if (norm === 'financials') return 'Financials';
  return null;
}

type OrderCategoryFilter = 'ALL' | DealCategory;

const ORDER_CATEGORY_TABS: Array<{ id: OrderCategoryFilter; label: string }> = [
  { id: 'ALL', label: 'All Orders' },
  { id: 'STANDARD', label: 'Standard Orders' },
  { id: 'EXCHANGE', label: 'Exchange Orders' },
  { id: 'EMPTY_BOX', label: 'Empty Box Orders' },
];

interface BrandAggregate {
  id: string;
  name: string;
  sellerWhatsappNumber?: string;
  totalOrders: number;
  totalRevenue: number;
  totalEarned: number;
  amountReceived: number;
  pendingAmount: number;
  orderIds: string[];
}

interface MediatorAggregate {
  name: string;
  verifiedCount: number;
  pendingCount: number;
  revenue: number;
}

function formatRelativeTimeAgo(iso: string): string {
  const timestamp = new Date(iso).getTime();
  if (!Number.isFinite(timestamp)) return 'Just now';
  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSeconds < 60) return 'Just now';
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

export function DashboardPage() {
  const shouldReduceMotion = useReducedMotion();
  const fadeUpInitial = shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 20 };
  const fadeUpAnimate = shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 };

  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const vineSummaryQuery = useQuery({
    queryKey: ['vine', 'admin', 'summary-badge'],
    queryFn: () => fetchVineAdminList({ mode: 'jwt' }, { limit: 1, skip: 0 }),
    staleTime: 60_000,
    retry: 0,
  });
  const [activeTab, setActiveTab] = useState<AdminTab>(
    () => resolveTabFromQueryParam(searchParams.get('tab')) ?? 'Overview',
  );
  const [orderCategoryTab, setOrderCategoryTab] =
    useState<OrderCategoryFilter>('ALL');
  const [pendingOnlyOrders, setPendingOnlyOrders] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const [allDoneBrandId, setAllDoneBrandId] = useState('');
  const [allDoneProductId, setAllDoneProductId] = useState('');
  const [allDoneStartDate, setAllDoneStartDate] = useState('');
  const [allDoneEndDate, setAllDoneEndDate] = useState('');
  const [allDoneQuery, setAllDoneQuery] = useState('');
  const [allDoneTypeFilter, setAllDoneTypeFilter] = useState<
    'ALL' | 'REVIEW' | 'RATING'
  >('ALL');
  const debouncedAllDoneQuery = useDebounce(allDoneQuery, 250);
  const [allDoneSharing, setAllDoneSharing] = useState(false);

  const [overdueBrandId, setOverdueBrandId] = useState('');
  const [overdueMediatorId, setOverdueMediatorId] = useState('');
  const [overdueStartDate, setOverdueStartDate] = useState('');
  const [overdueEndDate, setOverdueEndDate] = useState('');
  const [overdueQuery, setOverdueQuery] = useState('');
  const debouncedOverdueQuery = useDebounce(overdueQuery, 250);
  const [overdueIncludeVoiceCall, setOverdueIncludeVoiceCall] = useState(false);
  const [remindingOverdueId, setRemindingOverdueId] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] =
    useState<OrderSubmission | null>(null);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailBusyAction, setDetailBusyAction] = useState<string | null>(null);

  const openOrderDetail = (order: OrderSubmission) => {
    setSelectedOrder(order);
    setDetailModalOpen(true);
  };

  const closeOrderDetail = () => {
    setDetailModalOpen(false);
    setSelectedOrder(null);
  };

  const [reviewLightboxOrder, setReviewLightboxOrder] =
    useState<OrderSubmission | null>(null);
  const [rejectReviewTarget, setRejectReviewTarget] =
    useState<OrderSubmission | null>(null);
  const [rejectReviewNote, setRejectReviewNote] = useState('');
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);

  useEffect(() => {
    const requested = resolveTabFromQueryParam(searchParams.get('tab'));
    if (requested) {
      setActiveTab(requested);
    }
  }, [searchParams]);

  const {
    data: brands = [],
    isLoading: brandsLoading,
    isError: brandsError,
    error: brandsErrorObj,
  } = useQuery({
    queryKey: queryKeys.brands,
    queryFn: fetchBrands,
  });

  const {
    data: products = [],
    isLoading: productsLoading,
    isError: productsError,
    error: productsErrorObj,
  } = useQuery({
    queryKey: queryKeys.products,
    queryFn: () => fetchProducts({ take: 100 }),
  });

  const { data: pendingPriceRequests = [] } = useQuery({
    queryKey: queryKeys.adminPriceRequests('PENDING'),
    queryFn: () => fetchAdminPriceRequests({ status: 'PENDING', take: 100 }),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  const {
    data: orders = [],
    isLoading: ordersLoading,
    isError: ordersError,
    error: ordersErrorObj,
  } = useQuery({
    queryKey: queryKeys.adminOrders,
    queryFn: () => fetchAllOrders({ take: 100 }),
  });

  const {
    data: rawMediators = [],
    isLoading: mediatorsLoading,
    isError: mediatorsError,
    error: mediatorsErrorObj,
  } = useQuery({
    queryKey: queryKeys.mediators,
    queryFn: fetchMediators,
  });

  const mediators = useMemo(
    () =>
      sortMediatorsKaleenFirst(
        rawMediators.filter((m) => m.status.toLowerCase() === 'approved'),
      ),
    [rawMediators],
  );

  const {
    data: users = [],
    isLoading: usersLoading,
    isError: usersError,
    error: usersErrorObj,
  } = useQuery({
    queryKey: queryKeys.adminUsers,
    queryFn: fetchAllUsers,
  });

  const {
    data: abandonedCarts = [],
    isLoading: abandonedLoading,
    isError: abandonedError,
    error: abandonedErrorObj,
    refetch: refetchAbandoned,
  } = useQuery({
    queryKey: queryKeys.abandonedCarts,
    queryFn: fetchAbandonedCarts,
  });

  const allDoneQueryFilters = useMemo(
    () => ({
      brandId: allDoneBrandId || undefined,
      productId: allDoneProductId || undefined,
      startDate: allDoneStartDate || undefined,
      endDate: allDoneEndDate || undefined,
      search: debouncedAllDoneQuery.trim() || undefined,
    }),
    [
      allDoneBrandId,
      allDoneProductId,
      allDoneStartDate,
      allDoneEndDate,
      debouncedAllDoneQuery,
    ],
  );

  const ALL_DONE_PAGE_SIZE = 50;

  const {
    data: allDonePages,
    isLoading: allDoneLoading,
    hasNextPage: allDoneHasNextPage,
    isFetchingNextPage: allDoneFetchingNextPage,
    fetchNextPage: fetchNextAllDonePage,
  } = useInfiniteQuery({
    queryKey: [...queryKeys.adminCompletedOrders(allDoneQueryFilters), 'infinite'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      fetchCompletedAdminOrders({
        ...allDoneQueryFilters,
        take: ALL_DONE_PAGE_SIZE,
        skip: pageParam,
      }),
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length >= ALL_DONE_PAGE_SIZE
        ? allPages.reduce((sum, page) => sum + page.length, 0)
        : undefined,
    placeholderData: (prev) => prev,
  });

  const allDoneOrders = useMemo(
    () => dedupeById(allDonePages?.pages.flatMap((page) => page) ?? []),
    [allDonePages],
  );

  const overdueQueryFilters = useMemo(
    () => ({
      brandId: overdueBrandId || undefined,
      mediatorId: overdueMediatorId || undefined,
      startDate: overdueStartDate || undefined,
      endDate: overdueEndDate || undefined,
      search: debouncedOverdueQuery.trim() || undefined,
    }),
    [
      overdueBrandId,
      overdueMediatorId,
      overdueStartDate,
      overdueEndDate,
      debouncedOverdueQuery,
    ],
  );

  const { data: allOverdueOrders = [] } = useQuery({
    queryKey: queryKeys.adminOverdueReviews({}),
    queryFn: () => fetchAdminOverdueReviews(),
  });

  const { data: placedDirectOrders = [] } = useQuery({
    queryKey: queryKeys.adminDirectOrders('PLACED', 200),
    queryFn: () => fetchAdminDirectOrders({ status: 'PLACED', take: 200 }),
  });

  const {
    data: overdueOrders = [],
    isLoading: overdueLoading,
    refetch: refetchOverdueOrders,
  } = useQuery({
    queryKey: queryKeys.adminOverdueReviews(overdueQueryFilters),
    queryFn: () => fetchAdminOverdueReviews(overdueQueryFilters),
    placeholderData: (prev) => prev,
  });

  const loading =
    brandsLoading ||
    productsLoading ||
    ordersLoading ||
    mediatorsLoading ||
    usersLoading;

  const hasLoadError =
    brandsError ||
    productsError ||
    ordersError ||
    mediatorsError ||
    usersError;

  const firstLoadErrorMessage =
    [
      brandsErrorObj,
      productsErrorObj,
      ordersErrorObj,
      mediatorsErrorObj,
      usersErrorObj,
    ]
      .find((err): err is Error => err instanceof Error && Boolean(err.message))
      ?.message ?? 'Unable to load dashboard data. Please try again.';

  const [commissionDrafts, setCommissionDrafts] = useState<Record<string, string>>(
    {},
  );
  const [fundsBrand, setFundsBrand] = useState<BrandAggregate | null>(null);
  const [fundsAmount, setFundsAmount] = useState('');
  const [fundsSaving, setFundsSaving] = useState(false);

  const [whatsappOrder, setWhatsappOrder] = useState<OrderSubmission | null>(null);
  const [whatsappMessage, setWhatsappMessage] = useState('');
  const [whatsappPhoneOverride, setWhatsappPhoneOverride] = useState('');
  const [whatsappSending, setWhatsappSending] = useState(false);
  const [testingAiCall, setTestingAiCall] = useState(false);
  const [callingCartId, setCallingCartId] = useState<string | null>(null);

  const handleTestAiCall = async () => {
    if (testingAiCall) return;
    setTestingAiCall(true);
    try {
      await triggerTestAbandonedCall();
      setToastTone('success');
      setToast('Test AI call triggered! Check your phone.');
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to trigger Test AI Call.',
      );
    } finally {
      setTestingAiCall(false);
    }
  };

  const handleCallSpecificCart = async (row: AbandonedCartRecord) => {
    if (callingCartId) return;
    setCallingCartId(row.id);
    try {
      const res = await triggerTestAbandonedCall(row.id);
      queryClient.setQueryData<AbandonedCartRecord[]>(
        queryKeys.abandonedCarts,
        (prev = []) =>
          prev.map((c) => (c.id === row.id ? { ...c, isCalled: true } : c)),
      );
      setToastTone('success');
      setToast(`AI Call triggered for ${res.userName} (${res.phone}).`);
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to place AI call.',
      );
    } finally {
      setCallingCartId(null);
    }
  };

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const replaceOrderInState = (updated: OrderSubmission) => {
    queryClient.setQueryData<OrderSubmission[]>(
      queryKeys.adminOrders,
      (prev = []) => prev.map((o) => (o.id === updated.id ? updated : o)),
    );
    setSelectedOrder((prev) =>
      prev && prev.id === updated.id ? updated : prev,
    );
  };

  const patchOrderOptimistically = (
    orderId: string,
    patch: Partial<OrderSubmission>,
  ) => {
    queryClient.setQueryData<OrderSubmission[]>(
      queryKeys.adminOrders,
      (prev = []) => prev.map((o) => (o.id === orderId ? { ...o, ...patch } : o)),
    );
  };

  const amountReceivedMutation = useMutation({
    mutationFn: ({ order, nextValue }: { order: OrderSubmission; nextValue: boolean }) =>
      updateOrderFinancials(order.id, { amountReceived: nextValue }),
    onMutate: async ({ order, nextValue }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.adminOrders });
      const previousOrders = queryClient.getQueryData<OrderSubmission[]>(
        queryKeys.adminOrders,
      );
      patchOrderOptimistically(order.id, {
        amountReceived: nextValue,
        sellerPaymentStatus: nextValue ? 'PAID' : 'UNPAID',
      });
      return { previousOrders };
    },
    onSuccess: (updated, { order, nextValue }) => {
      replaceOrderInState(updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminOrders });
      setToastTone('success');
      setToast(
        nextValue
          ? `Marked payment received from seller for #${order.orderId || order.id.slice(-6)}.`
          : `Unmarked payment received for #${order.orderId || order.id.slice(-6)}.`,
      );
    },
    onError: (err, _vars, context) => {
      if (context?.previousOrders) {
        queryClient.setQueryData(queryKeys.adminOrders, context.previousOrders);
      }
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to update amount received.',
      );
    },
  });

  const adminVerifyMutation = useMutation({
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
      await queryClient.cancelQueries({ queryKey: queryKeys.adminOrders });
      const previousOrders = queryClient.getQueryData<OrderSubmission[]>(
        queryKeys.adminOrders,
      );
      patchOrderOptimistically(order.id, {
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
      replaceOrderInState(updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminOrders });
      void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorOrders });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      setToastTone('success');
      setToast(
        decision === 'VERIFIED'
          ? `Order #${order.orderId || order.id.slice(-6)} verified.`
          : `Order #${order.orderId || order.id.slice(-6)} rejected.`,
      );
    },
    onError: (err, _vars, context) => {
      if (context?.previousOrders) {
        queryClient.setQueryData(queryKeys.adminOrders, context.previousOrders);
      }
      setToastTone('danger');
      setToast(err instanceof Error ? err.message : 'Failed to verify order.');
    },
  });

  const commissionMutation = useMutation({
    mutationFn: ({ order, amount }: { order: OrderSubmission; amount: number }) =>
      updateOrderFinancials(order.id, { mediatorCommission: amount }),
    onMutate: async ({ order, amount }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.adminOrders });
      const previousOrders = queryClient.getQueryData<OrderSubmission[]>(
        queryKeys.adminOrders,
      );
      patchOrderOptimistically(order.id, { mediatorCommission: amount });
      return { previousOrders };
    },
    onSuccess: (updated, { order, amount }) => {
      replaceOrderInState(updated);
      setToastTone('success');
      setToast(
        `Commission updated to ${formatINR(amount)} for #${order.orderId || order.id.slice(-6)}.`,
      );
    },
    onError: (err, _vars, context) => {
      if (context?.previousOrders) {
        queryClient.setQueryData(queryKeys.adminOrders, context.previousOrders);
      }
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to update commission.',
      );
    },
  });

  const tripleStatusMutation = useMutation({
    mutationFn: ({
      order,
      field,
      next,
    }: {
      order: OrderSubmission;
      field: 'sellerPaymentStatus' | 'userPayoutStatus' | 'mediatorPayoutStatus';
      next: TriplePayoutStatus;
    }) =>
      updateOrderTriplePayoutStatus(order.id, {
        [field]: next,
      }),
    onMutate: async ({ order, field, next }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.adminOrders });
      const previousOrders = queryClient.getQueryData<OrderSubmission[]>(
        queryKeys.adminOrders,
      );
      patchOrderOptimistically(order.id, {
        [field]: next,
        ...(field === 'sellerPaymentStatus'
          ? { amountReceived: next === 'PAID' }
          : {}),
        ...(field === 'userPayoutStatus' && next === 'PAID'
          ? { payoutStatus: 'PAID_TO_USER' }
          : field === 'mediatorPayoutStatus' && next === 'PAID'
            ? { payoutStatus: 'COMMISSION_PAID' }
            : {}),
      });
      return { previousOrders };
    },
    onSuccess: (updated, { order, field, next }) => {
      replaceOrderInState(updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminOrders });
      void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorOrders });
      const label =
        field === 'sellerPaymentStatus'
          ? 'Seller Payment'
          : field === 'userPayoutStatus'
            ? 'User Payout'
            : 'Mediator Payout';
      setToastTone('success');
      setToast(
        `${label} marked ${next} for #${order.orderId || order.id.slice(-6)}.`,
      );
    },
    onError: (err, _vars, context) => {
      if (context?.previousOrders) {
        queryClient.setQueryData(queryKeys.adminOrders, context.previousOrders);
      }
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to update payout status.',
      );
    },
  });

  const handleToggleAmountReceived = (order: OrderSubmission) => {
    amountReceivedMutation.mutate({ order, nextValue: !order.amountReceived });
  };

  const handleAdminVerify = (
    order: OrderSubmission,
    decision: 'VERIFIED' | 'REJECTED',
  ) => {
    adminVerifyMutation.mutate({ order, decision });
  };

  const handleSaveCommission = (order: OrderSubmission) => {
    const raw =
      commissionDrafts[order.id] ?? String(order.mediatorCommission ?? 0);
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) {
      setToastTone('danger');
      setToast('Enter a valid commission amount (>= 0).');
      return;
    }
    commissionMutation.mutate({ order, amount: num });
  };

  const handleToggleTripleStatus = (
    order: OrderSubmission,
    field: 'sellerPaymentStatus' | 'userPayoutStatus' | 'mediatorPayoutStatus',
    current: TriplePayoutStatus,
  ) => {
    const next: TriplePayoutStatus = current === 'PAID' ? 'UNPAID' : 'PAID';
    tripleStatusMutation.mutate({ order, field, next });
  };

  const brandById = useMemo(
    () => new Map(brands.map((b) => [b.id, b])),
    [brands],
  );

  const pendingVerificationCount = useMemo(
    () =>
      orders.filter((o) => (o.adminVerificationStatus ?? 'PENDING') === 'PENDING')
        .length,
    [orders],
  );

  const pendingReviews = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.reviewApprovalStatus === 'PENDING' &&
          Boolean(o.finalReviewScreenshotUrl),
      ),
    [orders],
  );

  const completedCountBadge = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.adminVerificationStatus === 'VERIFIED' &&
          o.reviewApprovalStatus === 'APPROVED',
      ).length,
    [orders],
  );

  const allDoneProductOptions = useMemo(() => {
    if (!allDoneBrandId) return products;
    return products.filter((p) => p.brandId === allDoneBrandId);
  }, [products, allDoneBrandId]);

  const hasAllDoneFilters = Boolean(
    allDoneBrandId ||
      allDoneProductId ||
      allDoneStartDate ||
      allDoneEndDate ||
      allDoneTypeFilter !== 'ALL' ||
      allDoneQuery.trim(),
  );

  const visibleAllDoneOrders = useMemo(() => {
    if (allDoneTypeFilter === 'ALL') return allDoneOrders;
    return allDoneOrders.filter(
      (order) => getFinalSubmissionType(order) === allDoneTypeFilter,
    );
  }, [allDoneOrders, allDoneTypeFilter]);

  const resetAllDoneFilters = () => {
    setAllDoneBrandId('');
    setAllDoneProductId('');
    setAllDoneStartDate('');
    setAllDoneEndDate('');
    setAllDoneTypeFilter('ALL');
    setAllDoneQuery('');
  };

  const hasOverdueFilters = Boolean(
    overdueBrandId ||
      overdueMediatorId ||
      overdueStartDate ||
      overdueEndDate ||
      overdueQuery.trim(),
  );

  const resetOverdueFilters = () => {
    setOverdueBrandId('');
    setOverdueMediatorId('');
    setOverdueStartDate('');
    setOverdueEndDate('');
    setOverdueQuery('');
  };

  const handleSendOverdueReminder = async (order: OrderSubmission) => {
    if (remindingOverdueId) return;
    setRemindingOverdueId(order.id);
    try {
      const res = await sendOverdueReviewReminder(order.id, {
        includeVoiceCall: overdueIncludeVoiceCall,
      });
      setToastTone('success');
      setToast(
        `${res.message} (#${order.orderId || order.id.slice(-6)})`,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      void queryClient.invalidateQueries({
        queryKey: ['orders', 'admin', 'overdue-reviews'],
      });
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error ? err.message : 'Failed to send overdue reminder.',
      );
    } finally {
      setRemindingOverdueId(null);
    }
  };

  const reviewApprovalMutation = useMutation({
    mutationFn: ({
      order,
      decision,
      note,
    }: {
      order: OrderSubmission;
      decision: 'APPROVED' | 'REJECTED';
      note?: string;
    }) => approveOrderReview(order.id, decision, note),
    onMutate: async ({ order, decision }) => {
      setReviewBusyId(order.id);
      await queryClient.cancelQueries({ queryKey: queryKeys.adminOrders });
      const previousOrders = queryClient.getQueryData<OrderSubmission[]>(
        queryKeys.adminOrders,
      );
      patchOrderOptimistically(order.id, {
        reviewApprovalStatus: decision,
        status: decision === 'APPROVED' ? 'approved' : 'rejected',
      });
      return { previousOrders };
    },
    onSuccess: (updated, { order, decision }) => {
      replaceOrderInState(updated);
      void queryClient.invalidateQueries({
        queryKey: ['orders', 'admin', 'completed'],
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      const typeLabel = getSubmittedDealTypeLabel(order);
      setToastTone('success');
      setToast(
        decision === 'APPROVED'
          ? `${typeLabel} approved for #${order.orderId || order.id.slice(-6)}.`
          : `${typeLabel} rejected for #${order.orderId || order.id.slice(-6)}.`,
      );
      setRejectReviewTarget(null);
      setRejectReviewNote('');
    },
    onError: (err, _vars, context) => {
      if (context?.previousOrders) {
        queryClient.setQueryData(queryKeys.adminOrders, context.previousOrders);
      }
      setToastTone('danger');
      setToast(
        err instanceof Error
          ? err.message
          : 'Failed to update review/rating approval.',
      );
    },
    onSettled: () => {
      setReviewBusyId(null);
    },
  });

  const toAbsoluteExportUrl = (raw?: string | null): string => {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) return '';
    const resolved = resolveAssetUrl(trimmed);
    if (/^https?:\/\//i.test(resolved)) return resolved;
    if (resolved.startsWith('/') && typeof window !== 'undefined') {
      return `${window.location.origin}${resolved}`;
    }
    return resolved;
  };

  const handleExportAllDoneCsv = () => {
    if (visibleAllDoneOrders.length === 0) {
      setToastTone('danger');
      setToast('No All Done orders to export for the current filters.');
      return;
    }
    const headers = [
      'Order Date',
      'Submitted At',
      'Order Number',
      'Product Name',
      'Brand',
      'Reviewer Name',
      'Submitted Type',
      'Review Link',
      'Final Review/Rating Screenshot URL',
      'Order Proof Screenshot URL',
      'Order Amount',
      'Mediator',
      'Status',
    ];
    const lines = visibleAllDoneOrders.map((order) => {
      const prod = productById.get(order.productId);
      const bId = prod?.brandId || order.product?.brand?.id;
      const brandObj = bId ? brandById.get(bId) : undefined;
      const { productName, brandName } = resolveOrderDisplayProduct(
        order,
        prod,
        brandObj,
      );
      const submittedType = getFinalSubmissionType(order) ?? '';
      const reviewLink =
        submittedType === 'REVIEW' && isSafeHttpUrl(order.reviewLink)
          ? order.reviewLink.trim()
          : '';
      const finalScreenshotUrl = toAbsoluteExportUrl(
        order.finalReviewScreenshotUrl,
      );
      const orderScreenshotUrl = toAbsoluteExportUrl(order.screenshotUrl);
      return [
        escapeCsvCell(order.orderDate || '—'),
        escapeCsvCell(formatSubmittedAt(order.createdAt || order.submittedAt)),
        escapeCsvCell(order.orderId || order.id.slice(-6)),
        escapeCsvCell(productName),
        escapeCsvCell(brandName),
        escapeCsvCell(
          order.reviewerProfileName || order.forUserName || 'Member',
        ),
        escapeCsvCell(submittedType),
        escapeCsvCell(reviewLink),
        escapeCsvCell(finalScreenshotUrl),
        escapeCsvCell(orderScreenshotUrl),
        escapeCsvCell(order.orderAmount),
        escapeCsvCell(order.mediatorName || 'Direct'),
        escapeCsvCell('All Done'),
      ].join(',');
    });
    const csv = [headers.map(escapeCsvCell).join(','), ...lines].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `shapvault-all-done-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setToastTone('success');
    setToast(`Exported ${visibleAllDoneOrders.length} All Done order(s) to CSV.`);
  };

  const handleShareAllDoneView = async () => {
    if (allDoneSharing) return;
    setAllDoneSharing(true);
    try {
      const created = await createSharedLedgerLink({
        brandId: allDoneBrandId,
        productId: allDoneProductId,
        startDate: allDoneStartDate,
        endDate: allDoneEndDate,
        completedOnly: true,
        statusFilter: 'All Done',
        query: allDoneQuery.trim(),
      });
      const origin = getLiveSiteOrigin();
      const shareUrl = `${origin}/shared/ledger/${created.id}`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setToastTone('success');
        setToast('Shareable All Done ledger link copied to clipboard.');
      } else {
        setToastTone('success');
        setToast(`Share link ready: ${shareUrl}`);
      }
    } catch (err) {
      setToastTone('danger');
      setToast(
        err instanceof Error
          ? err.message
          : 'Failed to generate shareable All Done link.',
      );
    } finally {
      setAllDoneSharing(false);
    }
  };

  const recentOrders = useMemo(() => {
    return orders
      .filter((o) => {
        if (
          pendingOnlyOrders &&
          (o.adminVerificationStatus ?? 'PENDING') !== 'PENDING'
        ) {
          return false;
        }
        if (orderCategoryTab === 'ALL') return true;
        const prod = productById.get(o.productId);
        return (prod?.dealCategory ?? 'STANDARD') === orderCategoryTab;
      })
      .slice(0, 20);
  }, [orders, productById, orderCategoryTab, pendingOnlyOrders]);

  const openWhatsappModal = (order: OrderSubmission) => {
    const prod = productById.get(order.productId);
    const brandId = prod?.brandId || order.product?.brand?.id;
    const brand = brandId ? brandById.get(brandId) : undefined;
    const { productName } = resolveOrderDisplayProduct(order, prod, brand);
    const catLabel =
      prod?.dealCategory === 'EMPTY_BOX'
        ? 'Empty Box'
        : prod?.dealCategory === 'EXCHANGE'
          ? 'Exchange'
          : 'Standard';
    const orderRef = order.orderId || order.id.slice(-6);
    setWhatsappOrder(order);
    setWhatsappPhoneOverride(brand?.sellerWhatsappNumber ?? '');
    setWhatsappMessage(
      `Hello${brand?.name ? ` ${brand.name}` : ''},\nNew ${catLabel} Order Details:\nOrder ID: #${orderRef}\nProduct: ${productName}\nOrder Amount: ₹${order.orderAmount}\nReviewer: ${order.reviewerProfileName}\nOrder Date: ${order.orderDate}`,
    );
  };

  const handleSendWhatsapp = async () => {
    if (!whatsappOrder) return;
    const rawDigits = whatsappPhoneOverride.replace(/\D/g, '');
    if (rawDigits.length < 10) {
      setToast('Enter a valid 10+ digit Seller WhatsApp number.');
      return;
    }
    const targetNumber =
      rawDigits.length === 10 ? `91${rawDigits}` : rawDigits;
    const url = `https://wa.me/${targetNumber}?text=${encodeURIComponent(whatsappMessage)}`;
    window.open(url, '_blank', 'noopener,noreferrer');

    setWhatsappSending(true);
    try {
      const updated = await markOrderSentToSeller(whatsappOrder.id, true);
      replaceOrderInState(updated);
      setToast(
        `Dispatched #${whatsappOrder.orderId || whatsappOrder.id.slice(-6)} via WhatsApp.`,
      );
      setWhatsappOrder(null);
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update dispatch state.',
      );
    } finally {
      setWhatsappSending(false);
    }
  };

  const handleToggleSellerNotified = async (order: OrderSubmission) => {
    if (!order.sentToSeller) {
      openWhatsappModal(order);
      return;
    }
    try {
      const updated = await markOrderSentToSeller(order.id, false);
      replaceOrderInState(updated);
      setToast(
        `Seller Notified turned OFF for #${order.orderId || order.id.slice(-6)}. Hourly reminders resumed.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update Seller Notified state.',
      );
    }
  };

  const handleAddBrandFunds = async () => {
    if (!fundsBrand) return;
    const num = Number(fundsAmount);
    if (!Number.isFinite(num) || num <= 0) {
      setToast('Enter a valid amount greater than ₹0.');
      return;
    }
    setFundsSaving(true);
    try {
      const updated = await addBrandFunds(fundsBrand.id, num);
      queryClient.setQueryData<Brand[]>(queryKeys.brands, (prev = []) =>
        prev.map((b) => (b.id === updated.id ? updated : b)),
      );
      setToastTone('success');
      setToast(
        `Added ${formatINR(num)} received for ${fundsBrand.name}.`,
      );
      setFundsBrand(null);
      setFundsAmount('');
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to record funds.',
      );
    } finally {
      setFundsSaving(false);
    }
  };

  const brandRows: BrandAggregate[] = useMemo(() => {
    return brands.map((brand) => {
      const matching = orders.filter(
        (o) => productById.get(o.productId)?.brandId === brand.id,
      );
      const totalEarned = matching.reduce((sum, o) => {
        const prod = productById.get(o.productId);
        return (
          sum +
          calculateOrderFinances(o, prod, o.mediatorCommission ?? 0)
            .sellerPaysAdmin
        );
      }, 0);
      const amountReceived =
        brand.amountReceivedFromSeller ?? brand.amountReceived ?? 0;
      const pendingAmount = Math.max(0, totalEarned - amountReceived);
      return {
        id: brand.id,
        name: brand.name,
        sellerWhatsappNumber: brand.sellerWhatsappNumber,
        totalOrders: matching.length,
        totalRevenue: matching.reduce((sum, o) => sum + o.orderAmount, 0),
        totalEarned,
        amountReceived,
        pendingAmount,
        orderIds: matching.map((o) => o.orderId || o.id.slice(-6)),
      };
    });
  }, [brands, productById, orders]);

  const mediatorRows: MediatorAggregate[] = useMemo(() => {
    const names = sortMediatorNamesKaleenFirst(
      Array.from(
        new Set([
          ...mediators.map((m) => m.name),
          ...orders.map((o) => o.mediatorName).filter(Boolean),
        ]),
      ),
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
        const { productName } = resolveOrderDisplayProduct(row, prod);
        return (
          <div className="flex flex-col min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {productName}
            </span>
            <span className="sv-micro text-ink-secondary">
              #{row.orderId || row.id.slice(-6)} ·{' '}
              {row.forUserName || row.reviewerProfileName} · Subm:{' '}
              {formatSubmittedAt(row.createdAt || row.submittedAt)}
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
        <label
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="inline-flex items-center gap-2 cursor-pointer"
        >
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
      key: 'sellerDispatch',
      header: 'Seller Notified',
      align: 'left',
      render: (row) => {
        const prod = productById.get(row.productId);
        const cat = prod?.dealCategory ?? 'STANDARD';
        if (cat !== 'EXCHANGE' && cat !== 'EMPTY_BOX') {
          return <span className="sv-micro text-ink-tertiary">Standard</span>;
        }
        const notified = Boolean(row.sentToSeller);
        return (
          <div
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            className="sv-ios-switch-wrap flex-nowrap whitespace-nowrap"
          >
            <button
              type="button"
              role="switch"
              aria-checked={notified}
              aria-label={`Seller Notified for order ${row.orderId || row.id.slice(-6)}`}
              onClick={() => handleToggleSellerNotified(row)}
              className="sv-ios-switch-btn whitespace-nowrap"
            >
              <span
                className={`sv-ios-switch-track ${
                  notified ? 'sv-ios-switch-track--on' : ''
                }`.trim()}
                aria-hidden="true"
              >
                <span className="sv-ios-switch-thumb" />
              </span>
              <span
                className={`sv-label font-medium ${
                  notified ? 'text-success' : 'text-ink-secondary'
                }`}
              >
                Seller Notified
              </span>
            </button>
            {!notified && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="shrink-0 whitespace-nowrap"
                onClick={() => openWhatsappModal(row)}
              >
                Send Details
              </Button>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="inline-flex items-center justify-end gap-1.5 flex-nowrap whitespace-nowrap"
        >
          {(row.adminVerificationStatus ?? 'PENDING') === 'PENDING' ? (
            <>
              <Button
                variant="primary"
                size="sm"
                className="shrink-0"
                onClick={() => handleAdminVerify(row, 'VERIFIED')}
              >
                Verify
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-danger shrink-0"
                onClick={() => handleAdminVerify(row, 'REJECTED')}
              >
                Reject
              </Button>
            </>
          ) : (
            <Chip
              tone={
                row.adminVerificationStatus === 'VERIFIED' ? 'success' : 'danger'
              }
            >
              {row.adminVerificationStatus}
            </Chip>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<Eye className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={() => openOrderDetail(row)}
            className="shrink-0"
          >
            View
          </Button>
        </div>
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
        const { productName } = resolveOrderDisplayProduct(row, prod);
        return (
          <div className="flex flex-col min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {productName}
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
            {(
              [
                {
                  key: 'sellerPaymentStatus' as const,
                  label: 'Seller Paid',
                  status: sellerSt,
                },
                {
                  key: 'userPayoutStatus' as const,
                  label: 'User Paid',
                  status: userSt,
                },
                {
                  key: 'mediatorPayoutStatus' as const,
                  label: 'Mediator Paid',
                  status: medSt,
                },
              ] as const
            ).map((item) => {
              const isPaid = item.status === 'PAID';
              return (
                <button
                  key={item.key}
                  type="button"
                  role="switch"
                  aria-checked={isPaid}
                  onClick={() =>
                    handleToggleTripleStatus(row, item.key, item.status)
                  }
                  className={`sv-payout-toggle w-full ${
                    isPaid ? 'sv-payout-toggle--paid' : 'sv-payout-toggle--unpaid'
                  }`}
                >
                  <span>{item.label}</span>
                  <span className="inline-flex items-center gap-2">
                    <span>{item.status}</span>
                    <span
                      className={`sv-ios-switch-track ${
                        isPaid ? 'sv-ios-switch-track--on' : ''
                      }`.trim()}
                      aria-hidden="true"
                    >
                      <span className="sv-ios-switch-thumb" />
                    </span>
                  </span>
                </button>
              );
            })}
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

  const sellerLedgerColumns: TableColumn<BrandAggregate>[] = [
    {
      key: 'brand',
      header: 'Brand Name',
      align: 'left',
      render: (row) => (
        <div className="flex flex-col">
          <span className="sv-body font-semibold text-ink">{row.name}</span>
          <span className="sv-micro text-ink-secondary tabular-nums">
            {row.sellerWhatsappNumber || 'No WhatsApp set'}
          </span>
        </div>
      ),
    },
    {
      key: 'earned',
      header: 'Total Earned',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-medium text-ink tabular-nums">
          {formatINR(row.totalEarned)}
        </span>
      ),
    },
    {
      key: 'received',
      header: 'Amount Received',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-medium text-success tabular-nums">
          {formatINR(row.amountReceived)}
        </span>
      ),
    },
    {
      key: 'pending',
      header: 'Pending Amount',
      align: 'right',
      render: (row) => (
        <span
          className={`sv-body font-semibold tabular-nums ${
            row.pendingAmount > 0 ? 'text-warning' : 'text-success'
          }`}
        >
          {formatINR(row.pendingAmount)}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (row) => (
        <Button
          variant="primary"
          size="sm"
          leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
          onClick={() => {
            setFundsBrand(row);
            setFundsAmount('');
          }}
        >
          Add Funds
        </Button>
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

  const reviewApprovalColumns: TableColumn<OrderSubmission>[] = [
    {
      key: 'product',
      header: 'Product & Brand',
      align: 'left',
      render: (row) => {
        const prod = productById.get(row.productId);
        const bId = prod?.brandId || row.product?.brand?.id;
        const brandObj = bId ? brandById.get(bId) : undefined;
        const { productName, productImage, brandName } =
          resolveOrderDisplayProduct(row, prod, brandObj);
        return (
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
                className="sv-body font-medium text-ink truncate"
                title={productName}
              >
                {productName}
              </span>
              <span className="sv-micro text-ink-secondary truncate">
                {brandName}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: 'party',
      header: 'Order / User & Mediator',
      align: 'left',
      render: (row) => (
        <div className="flex flex-col min-w-0">
          <span className="sv-body font-semibold text-ink tabular-nums">
            #{row.orderId || row.id.slice(-6)}
          </span>
          <span className="sv-micro text-ink-secondary truncate">
            {row.forUserName || row.reviewerProfileName} (
            {row.createdByRole === 'mediator' ? 'Mediator' : 'User'}) ·{' '}
            {row.mediatorName || 'Direct'}
          </span>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      align: 'left',
      render: (row) => {
        const typeLabel = getSubmittedDealTypeLabel(row);
        return (
          <Chip tone={typeLabel === 'Rating' ? 'blue' : 'purple'}>
            {typeLabel}
          </Chip>
        );
      },
    },
    {
      key: 'reviewLink',
      header: 'Review Link',
      align: 'left',
      render: (row) =>
        isSafeHttpUrl(row.reviewLink) ? (
          <a
            href={row.reviewLink}
            target="_blank"
            rel="noopener noreferrer"
            className="sv-label font-medium text-accent inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span>Open Link</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </a>
        ) : (
          <span className="sv-micro text-ink-tertiary">—</span>
        ),
    },
    {
      key: 'screenshot',
      header: 'Screenshot',
      align: 'left',
      render: (row) => {
        const src = row.finalReviewScreenshotUrl || row.screenshotUrl;
        if (!src) return <span className="sv-micro text-ink-tertiary">—</span>;
        return (
          <button
            type="button"
            className="sv-proof-thumb-link"
            onClick={() => setReviewLightboxOrder(row)}
            aria-label={`View screenshot for #${row.orderId || row.id.slice(-6)}`}
          >
            <img src={src} alt="Review proof thumbnail" loading="lazy" decoding="async" />
            <span>View</span>
          </button>
        );
      },
    },
    {
      key: 'actions',
      header: 'Approval',
      align: 'right',
      render: (row) => {
        const busy = reviewBusyId === row.id;
        return (
          <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={busy}
              leftIcon={<Check className="w-3.5 h-3.5" aria-hidden="true" />}
              onClick={() =>
                reviewApprovalMutation.mutate({
                  order: row,
                  decision: 'APPROVED',
                })
              }
            >
              Approve
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              className="text-danger"
              leftIcon={<XCircle className="w-3.5 h-3.5" aria-hidden="true" />}
              onClick={() => {
                setRejectReviewTarget(row);
                setRejectReviewNote('');
              }}
            >
              Reject
            </Button>
          </div>
        );
      },
    },
  ];

  const abandonedColumns: TableColumn<AbandonedCartRecord>[] = [
    {
      key: 'user',
      header: 'User',
      align: 'left',
      render: (row) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar name={row.userName} size="sm" />
          <div className="flex flex-col min-w-0">
            <span className="sv-body font-medium text-ink truncate">
              {row.userName}
            </span>
            <span className="sv-micro text-ink-secondary tabular-nums">
              {row.userPhone}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'productName',
      header: 'Product',
      align: 'left',
      render: (row) => (
        <span
          className="sv-body text-ink truncate block max-w-xs"
          title={row.productName}
        >
          {row.productName.length > 42
            ? `${row.productName.slice(0, 42).trimEnd()}...`
            : row.productName}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Time Viewed',
      align: 'left',
      render: (row) => (
        <span
          className="sv-label text-ink-secondary tabular-nums whitespace-nowrap"
          title={new Date(row.createdAt).toLocaleString('en-IN')}
        >
          {formatRelativeTimeAgo(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'isCalled',
      header: 'Call Status',
      align: 'left',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone={row.isCalled ? 'success' : 'warning'}>
            {row.isCalled ? 'Called' : 'Pending'}
          </Chip>
          {row.isConverted && <Chip tone="success">Converted</Chip>}
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (row) => (
        <div className="inline-flex justify-end">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={callingCartId === row.id}
            leftIcon={<PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={() => void handleCallSpecificCart(row)}
          >
            Call Now
          </Button>
        </div>
      ),
    },
  ];

  return (
    <AppShell variant="admin" title="Dashboard">
      <div className="flex flex-col gap-3">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="sv-h2 text-ink truncate">Admin Dashboard</h1>
            <Chip tone="neutral" className="hidden sm:inline-flex">
              Live Escrow
            </Chip>
          </div>
          <Button
            variant="primary"
            size="sm"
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
              const tabBadgeCount =
                tab === 'Direct Orders'
                  ? placedDirectOrders.length
                  : tab === 'Price Requests'
                    ? pendingPriceRequests.length
                    : tab === 'Reviews to Approve'
                      ? pendingReviews.length
                      : tab === 'Overdue Reviews'
                        ? allOverdueOrders.length
                        : tab === 'All Done'
                          ? completedCountBadge
                          : 0;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setActiveTab(tab);
                    if (searchParams.has('tab')) {
                      setSearchParams({}, { replace: true });
                    }
                  }}
                  className={`sv-tab-btn ${selected ? 'sv-tab-btn--active' : ''}`.trim()}
                >
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span>{tab}</span>
                    {tabBadgeCount > 0 && (
                      <Chip
                        tone={
                          tab === 'Overdue Reviews' || tab === 'Price Requests'
                            ? 'danger'
                            : tab === 'Reviews to Approve' ||
                                tab === 'Direct Orders'
                              ? 'warning'
                              : 'success'
                        }
                      >
                        {tabBadgeCount}
                      </Chip>
                    )}
                  </span>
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

        {loading && (
          <div
            className="grid grid-cols-1 sm:grid-cols-3 gap-4"
            aria-busy="true"
            aria-label="Loading dashboard metrics"
          >
            {[0, 1, 2].map((idx) => (
              <Card key={idx} className="flex flex-col gap-3">
                <Skeleton variant="text" />
                <Skeleton variant="heading" />
              </Card>
            ))}
          </div>
        )}

        {!loading && hasLoadError && (
          <Card
            role="alert"
            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex flex-col gap-1">
              <span className="sv-micro text-ink-secondary">Sync warning</span>
              <p className="sv-body text-ink">{firstLoadErrorMessage}</p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void queryClient.refetchQueries()}
            >
              Retry
            </Button>
          </Card>
        )}

        {!loading && activeTab === 'Overview' && (
          <div className="sv-tab-panel flex flex-col gap-3">
            {/* 3 KPI Cards */}
            <section
              aria-label="Key marketplace metrics"
              className="grid grid-cols-1 sm:grid-cols-3 gap-3"
            >
              {kpiCards.map((kpi, idx) => (
                <motion.div
                  key={kpi.label}
                  initial={fadeUpInitial}
                  animate={fadeUpAnimate}
                  transition={{ duration: 0.3, delay: 0.05 + idx * 0.05 }}
                  className="flex"
                >
                  <Card className="w-full sv-kpi-card p-3 sm:p-4 flex flex-col justify-between gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="sv-label text-ink-secondary">{kpi.label}</span>
                      <span className={`sv-kpi-icon-badge ${kpi.badgeClass}`}>
                        {kpi.icon}
                      </span>
                    </div>
                    <span className="sv-h2 font-bold text-ink tabular-nums">
                      {kpi.value}
                    </span>
                  </Card>
                </motion.div>
              ))}
            </section>

            {/* Compact Vine Hub Summary Strip */}
            <Card className="p-3 sm:p-4 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Truck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  <span className="sv-label font-semibold text-ink">Vine Hub</span>
                  <span className="sv-micro text-ink-secondary">
                    Parcel tracking &amp; handover
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate('/admin/vine')}
                >
                  Open Vine Hub →
                </Button>
              </div>
              {vineSummaryQuery.isLoading ? (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[0, 1, 2, 3, 4].map((idx) => (
                    <Skeleton key={idx} variant="pill" />
                  ))}
                </div>
              ) : vineSummaryQuery.isError ? (
                <span className="sv-micro text-ink-secondary">
                  Vine Hub counters unavailable right now. Open Vine Hub to retry.
                </span>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[
                    {
                      label: 'Pending',
                      value: vineSummaryQuery.data?.counters.inDelivery ?? 0,
                      tab: 'EXPECTED',
                      tone: 'info' as const,
                    },
                    {
                      label: 'Received at Hub',
                      value: vineSummaryQuery.data?.counters.receivedAtHub ?? 0,
                      tab: 'RECEIVED',
                      tone: 'success' as const,
                    },
                    {
                      label: 'Sent (Pending)',
                      value:
                        vineSummaryQuery.data?.counters.sentPendingApproval ?? 0,
                      tab: 'SENT',
                      tone: 'warning' as const,
                    },
                    {
                      label: 'Completed',
                      value: vineSummaryQuery.data?.counters.completed ?? 0,
                      tab: 'COMPLETED',
                      tone: 'neutral' as const,
                    },
                    {
                      label: 'Unknown',
                      value: vineSummaryQuery.data?.counters.unknown ?? 0,
                      tab: 'UNKNOWN',
                      tone: 'danger' as const,
                    },
                  ].map((stat) => (
                    <button
                      key={stat.tab}
                      type="button"
                      onClick={() => navigate(`/admin/vine?tab=${stat.tab}`)}
                      className="p-2.5 rounded-[var(--r-sm)] border border-line bg-canvas flex items-center justify-between gap-2 text-left cursor-pointer min-h-11"
                    >
                      <span className="sv-micro text-ink-secondary truncate">
                        {stat.label}
                      </span>
                      <Chip tone={stat.tone}>{stat.value}</Chip>
                    </button>
                  ))}
                </div>
              )}
            </Card>

            {/* Recent Orders */}
            <motion.section
              initial={fadeUpInitial}
              animate={fadeUpAnimate}
              transition={{ duration: 0.3, delay: 0.18 }}
              aria-label="Recent Orders"
              className="flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="sv-h2 text-ink">Recent Orders</h2>
                  <Chip tone="neutral">{recentOrders.length} orders</Chip>
                  <Chip
                    interactive
                    active={pendingOnlyOrders}
                    tone={pendingVerificationCount > 0 ? 'warning' : 'neutral'}
                    onClick={() => setPendingOnlyOrders((v) => !v)}
                  >
                    Pending Orders ({pendingVerificationCount})
                  </Chip>
                </div>
                <div
                  role="group"
                  aria-label="Filter orders by deal category"
                  className="sv-filter-strip"
                >
                  {ORDER_CATEGORY_TABS.map((cat) => {
                    const selected = orderCategoryTab === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setOrderCategoryTab(cat.id)}
                        aria-pressed={selected}
                        className={`sv-category-pill ${
                          selected ? 'sv-category-pill--active' : ''
                        }`.trim()}
                      >
                        <span>{cat.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {recentOrders.length === 0 ? (
                <EmptyState
                  title={`No ${ORDER_CATEGORY_TABS.find((t) => t.id === orderCategoryTab)?.label.toLowerCase() ?? 'orders'} yet`}
                  description="Submitted user and mediator orders in this category will appear here."
                />
              ) : (
                <>
                  <Table
                    ariaLabel="Recent orders with amount received"
                    columns={recentOrderColumns}
                    rows={recentOrders}
                    keyExtractor={(r) => r.id}
                    onRowClick={(row) => openOrderDetail(row)}
                  />
                  <div className="sv-mobile-cards">
                    {recentOrders.map((row) => {
                      const prod = productById.get(row.productId);
                      const { productName } = resolveOrderDisplayProduct(row, prod);
                      const escrow = deriveEscrowOrderState(row);
                      return (
                        <Card
                          key={row.id}
                          onClick={() => openOrderDetail(row)}
                          className="sv-card-clickable flex flex-col gap-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-col gap-1 min-w-0">
                              <span className="sv-body font-semibold text-ink truncate">
                                {productName}
                              </span>
                              <span className="sv-micro text-ink-secondary">
                                #{row.orderId || row.id.slice(-6)} ·{' '}
                                {row.forUserName || row.reviewerProfileName} ·
                                {' Subm: '}
                                {formatSubmittedAt(
                                  row.createdAt || row.submittedAt,
                                )}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="sv-body font-semibold text-ink tabular-nums">
                                {formatINR(row.orderAmount)}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                leftIcon={<Eye className="w-3.5 h-3.5" aria-hidden="true" />}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openOrderDetail(row);
                                }}
                              >
                                View
                              </Button>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <Chip tone={escrow.tone}>{escrow.label}</Chip>
                            <label
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-2 cursor-pointer min-h-11"
                            >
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
                          {(prod?.dealCategory === 'EXCHANGE' ||
                            prod?.dealCategory === 'EMPTY_BOX') && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line"
                            >
                              <button
                                type="button"
                                role="switch"
                                aria-checked={Boolean(row.sentToSeller)}
                                aria-label={`Seller Notified for order ${row.orderId || row.id.slice(-6)}`}
                                onClick={() => handleToggleSellerNotified(row)}
                                className="sv-ios-switch-btn"
                              >
                                <span
                                  className={`sv-ios-switch-track ${
                                    row.sentToSeller
                                      ? 'sv-ios-switch-track--on'
                                      : ''
                                  }`.trim()}
                                  aria-hidden="true"
                                >
                                  <span className="sv-ios-switch-thumb" />
                                </span>
                                <span
                                  className={`sv-label font-medium ${
                                    row.sentToSeller
                                      ? 'text-success'
                                      : 'text-ink-secondary'
                                  }`}
                                >
                                  Seller Notified
                                </span>
                              </button>
                              {!row.sentToSeller && (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => openWhatsappModal(row)}
                                >
                                  Send Details
                                </Button>
                              )}
                            </div>
                          )}
                          {(row.adminVerificationStatus ?? 'PENDING') ===
                            'PENDING' && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="sv-mobile-action-row pt-2 border-t border-line"
                            >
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
                              {resolveOrderDisplayProduct(row, prod).productName}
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

                        <div className="flex flex-col gap-2 pt-2 border-t border-line">
                          {(
                            [
                              {
                                key: 'sellerPaymentStatus' as const,
                                label: 'Seller Paid',
                                status: sellerSt,
                              },
                              {
                                key: 'userPayoutStatus' as const,
                                label: 'User Paid',
                                status: userSt,
                              },
                              {
                                key: 'mediatorPayoutStatus' as const,
                                label: 'Mediator Paid',
                                status: medSt,
                              },
                            ] as const
                          ).map((item) => {
                            const isPaid = item.status === 'PAID';
                            return (
                              <button
                                key={item.key}
                                type="button"
                                role="switch"
                                aria-checked={isPaid}
                                onClick={() =>
                                  handleToggleTripleStatus(
                                    row,
                                    item.key,
                                    item.status,
                                  )
                                }
                                className={`sv-payout-toggle w-full ${
                                  isPaid
                                    ? 'sv-payout-toggle--paid'
                                    : 'sv-payout-toggle--unpaid'
                                }`}
                              >
                                <span>{item.label}</span>
                                <span className="inline-flex items-center gap-2">
                                  <span>{item.status}</span>
                                  <span
                                    className={`sv-ios-switch-track ${
                                      isPaid ? 'sv-ios-switch-track--on' : ''
                                    }`.trim()}
                                    aria-hidden="true"
                                  >
                                    <span className="sv-ios-switch-thumb" />
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        )}

        {activeTab === 'Seller Ledger' && (
          <section
            aria-label="Seller financial ledger"
            className="sv-tab-panel flex flex-col gap-4"
          >
            {brandRows.length === 0 ? (
              <EmptyState
                title="No sellers configured"
                description="Create Brands in the Admin sidebar to track seller settlements and received funds."
              />
            ) : (
              <>
                <Table
                  ariaLabel="Seller ledger table"
                  columns={sellerLedgerColumns}
                  rows={brandRows}
                  keyExtractor={(r) => r.id}
                />
                <div className="sv-mobile-cards">
                  {brandRows.map((row) => (
                    <Card key={row.id} className="flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-col min-w-0">
                          <span className="sv-h2 text-ink truncate">
                            {row.name}
                          </span>
                          <span className="sv-micro text-ink-secondary tabular-nums">
                            {row.sellerWhatsappNumber || 'No WhatsApp set'}
                          </span>
                        </div>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            setFundsBrand(row);
                            setFundsAmount('');
                          }}
                        >
                          Add Funds
                        </Button>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-line">
                        <div className="flex flex-col">
                          <span className="sv-micro text-ink-secondary">
                            Earned
                          </span>
                          <span className="sv-label font-semibold text-ink tabular-nums">
                            {formatINR(row.totalEarned)}
                          </span>
                        </div>
                        <div className="flex flex-col">
                          <span className="sv-micro text-ink-secondary">
                            Received
                          </span>
                          <span className="sv-label font-semibold text-success tabular-nums">
                            {formatINR(row.amountReceived)}
                          </span>
                        </div>
                        <div className="flex flex-col items-end">
                          <span className="sv-micro text-ink-secondary">
                            Pending
                          </span>
                          <span className="sv-label font-semibold text-warning tabular-nums">
                            {formatINR(row.pendingAmount)}
                          </span>
                        </div>
                      </div>
                    </Card>
                  ))}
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

        {!loading && activeTab === 'Reviews to Approve' && (
          <section
            aria-label="Reviews and ratings awaiting admin approval"
            className="sv-tab-panel flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-0.5 min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="sv-h2 text-ink truncate">Reviews to Approve</h2>
                  <Chip tone={pendingReviews.length > 0 ? 'warning' : 'success'}>
                    {pendingReviews.length} pending
                  </Chip>
                </div>
                <span className="sv-label text-ink-secondary">
                  Inspect uploaded 10-day Review/Rating screenshots and review links before releasing payouts.
                </span>
              </div>
            </div>

            {pendingReviews.length === 0 ? (
              <EmptyState
                title="No reviews awaiting approval"
                description="When Users or Mediators submit post-10-day Review or Rating proof, they will appear here for approval."
              />
            ) : (
              <>
                <Table
                  ariaLabel="Pending reviews to approve"
                  columns={reviewApprovalColumns}
                  rows={pendingReviews}
                  keyExtractor={(r) => r.id}
                />
                <div className="sv-mobile-cards">
                  {pendingReviews.map((row) => {
                    const prod = productById.get(row.productId);
                    const bId = prod?.brandId || row.product?.brand?.id;
                    const brandObj = bId ? brandById.get(bId) : undefined;
                    const { productName, productImage, brandName } =
                      resolveOrderDisplayProduct(row, prod, brandObj);
                    const typeLabel = getSubmittedDealTypeLabel(row);
                    const proofSrc =
                      row.finalReviewScreenshotUrl || row.screenshotUrl;
                    const busy = reviewBusyId === row.id;

                    return (
                      <Card key={row.id} className="flex flex-col gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="sv-ledger-thumb shrink-0">
                            <img
                              src={productImage || DEFAULT_PRODUCT_IMAGE}
                              alt={productName}
                              loading="lazy"
                              decoding="async"
                            />
                          </div>
                          <div className="flex flex-col gap-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Chip tone={typeLabel === 'Rating' ? 'blue' : 'purple'}>
                                {typeLabel}
                              </Chip>
                              <Chip tone="neutral">
                                #{row.orderId || row.id.slice(-6)}
                              </Chip>
                            </div>
                            <span className="sv-body font-semibold text-ink truncate">
                              {productName}
                            </span>
                            <span className="sv-micro text-ink-secondary truncate">
                              {brandName} ·{' '}
                              {row.forUserName || row.reviewerProfileName} (
                              {row.createdByRole === 'mediator'
                                ? 'Mediator'
                                : 'User'}
                              ) · Mediator: {row.mediatorName || 'Direct'}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                          {isSafeHttpUrl(row.reviewLink) ? (
                            <a
                              href={row.reviewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="sv-label font-medium text-accent inline-flex items-center gap-1"
                            >
                              <span>Open Review Link</span>
                              <ExternalLink
                                className="w-3.5 h-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            </a>
                          ) : (
                            <span className="sv-micro text-ink-tertiary">
                              No review link (Rating proof)
                            </span>
                          )}

                          {proofSrc && (
                            <button
                              type="button"
                              className="sv-proof-thumb-link"
                              onClick={() => setReviewLightboxOrder(row)}
                            >
                              <img
                                src={proofSrc}
                                alt="Review screenshot"
                                loading="lazy"
                                decoding="async"
                              />
                              <span>View Proof</span>
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2 pt-2 border-t border-line">
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            fullWidth
                            loading={busy}
                            leftIcon={
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            }
                            onClick={() =>
                              reviewApprovalMutation.mutate({
                                order: row,
                                decision: 'APPROVED',
                              })
                            }
                          >
                            Approve
                          </Button>
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            fullWidth
                            disabled={busy}
                            onClick={() => {
                              setRejectReviewTarget(row);
                              setRejectReviewNote('');
                            }}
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

        {!loading && activeTab === 'Overdue Reviews' && (
          <section
            aria-label="Overdue 10-day review submissions"
            className="sv-tab-panel flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="sv-h2 text-ink truncate">Overdue Reviews</h2>
                  <Chip tone={overdueOrders.length > 0 ? 'danger' : 'neutral'}>
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{overdueOrders.length} overdue</span>
                  </Chip>
                </div>
                <span className="sv-label text-ink-secondary">
                  Admin-verified orders past 10 days with missing Review or Rating submission.
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={overdueIncludeVoiceCall}
                  onClick={() => setOverdueIncludeVoiceCall((prev) => !prev)}
                  className={`sv-payout-toggle ${overdueIncludeVoiceCall ? 'sv-payout-toggle--paid' : ''}`.trim()}
                >
                  <PhoneCall className="w-4 h-4 text-accent" aria-hidden="true" />
                  <span className="sv-label font-medium text-ink">
                    Include AI Call: {overdueIncludeVoiceCall ? 'ON' : 'OFF'}
                  </span>
                </button>
                {hasOverdueFilters && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    leftIcon={<RotateCcw className="w-4 h-4" aria-hidden="true" />}
                    onClick={resetOverdueFilters}
                  >
                    Reset
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void refetchOverdueOrders()}
                >
                  Refresh
                </Button>
              </div>
            </div>

            <section
              aria-label="Overdue Reviews filters"
              className="sv-ledger-shell flex flex-col gap-3"
            >
              <div className="sv-filter-bar sv-filter-bar--wide">
                <div className="sv-filter-field">
                  <label
                    htmlFor="overdue-brand-filter"
                    className="sv-micro text-ink-secondary"
                  >
                    Brand
                  </label>
                  <select
                    id="overdue-brand-filter"
                    value={overdueBrandId}
                    onChange={(e) => setOverdueBrandId(e.target.value)}
                    className="sv-select sv-filter-control"
                  >
                    <option value="">All Brands</option>
                    {brands.map((brand) => (
                      <option key={brand.id} value={brand.id}>
                        {brand.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sv-filter-field">
                  <label
                    htmlFor="overdue-mediator-filter"
                    className="sv-micro text-ink-secondary"
                  >
                    Mediator
                  </label>
                  <select
                    id="overdue-mediator-filter"
                    value={overdueMediatorId}
                    onChange={(e) => setOverdueMediatorId(e.target.value)}
                    className="sv-select sv-filter-control"
                  >
                    <option value="">All Mediators</option>
                    {mediators.map((med) => (
                      <option key={med.id} value={med.id}>
                        {med.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sv-filter-field">
                  <label
                    htmlFor="overdue-start-date"
                    className="sv-micro text-ink-secondary"
                  >
                    From Date
                  </label>
                  <input
                    id="overdue-start-date"
                    type="date"
                    value={overdueStartDate}
                    onChange={(e) => setOverdueStartDate(e.target.value)}
                    className="sv-select sv-filter-control"
                  />
                </div>

                <div className="sv-filter-field">
                  <label
                    htmlFor="overdue-end-date"
                    className="sv-micro text-ink-secondary"
                  >
                    To Date
                  </label>
                  <input
                    id="overdue-end-date"
                    type="date"
                    value={overdueEndDate}
                    onChange={(e) => setOverdueEndDate(e.target.value)}
                    className="sv-select sv-filter-control"
                  />
                </div>

                <div className="sv-filter-search">
                  <label
                    htmlFor="overdue-search"
                    className="sv-micro text-ink-secondary"
                  >
                    Search
                  </label>
                  <Input
                    id="overdue-search"
                    size="lg"
                    type="search"
                    leftIcon={
                      <Search
                        className="w-4 h-4 text-ink-tertiary"
                        aria-hidden="true"
                      />
                    }
                    value={overdueQuery}
                    onChange={(e) => setOverdueQuery(e.target.value)}
                    placeholder="Order #, reviewer, mediator, product..."
                  />
                </div>
              </div>

              {overdueLoading ? (
                <div className="p-4 flex flex-col gap-3" aria-busy="true">
                  <Skeleton variant="text" />
                  <Skeleton variant="text" />
                  <Skeleton variant="text" />
                </div>
              ) : overdueOrders.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No overdue review submissions"
                    description="Every verified order past its 10-day window has already submitted proof or matches no active filter."
                    action={
                      hasOverdueFilters
                        ? {
                            label: 'Reset filters',
                            onClick: resetOverdueFilters,
                          }
                        : undefined
                    }
                  />
                </div>
              ) : (
                <div className="sv-sheet-scroll sv-ledger-spreadsheet-scroll w-full overflow-x-auto">
                  <table
                    className="sv-spreadsheet-table sv-spreadsheet-table--xl w-full text-left border-collapse"
                    aria-label="Admin Overdue Reviews Spreadsheet"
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
                          Brand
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
                          10-Day Deadline / Overdue
                        </th>
                        <th scope="col" className="text-left whitespace-nowrap">
                          Reviewer Name
                        </th>
                        <th scope="col" className="text-left whitespace-nowrap">
                          Parties
                        </th>
                        <th scope="col" className="text-right whitespace-nowrap">
                          Amount
                        </th>
                        <th scope="col" className="text-left whitespace-nowrap">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {overdueOrders.map((row) => {
                        const prod = productById.get(row.productId);
                        const bId = prod?.brandId || row.product?.brand?.id;
                        const brandObj = bId ? brandById.get(bId) : undefined;
                        const { productName, productImage, brandName } =
                          resolveOrderDisplayProduct(row, prod, brandObj);
                        const daysOver = row.daysOverdue ?? 1;
                        const deadlineDate = row.tenDayDeadlineAt
                          ? row.tenDayDeadlineAt.slice(0, 10)
                          : '10d elapsed';
                        const buyerName =
                          row.forUserName || row.user?.name || row.reviewerProfileName;
                        const mediatorLabel =
                          row.mediator?.name || row.mediatorName || 'Direct';
                        const reminding = remindingOverdueId === row.id;

                        return (
                          <tr key={row.id} className="transition-colors">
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
                                <span
                                  className="font-semibold text-ink truncate max-w-52"
                                  title={productName}
                                >
                                  {productName}
                                </span>
                              </div>
                            </td>

                            <td className="text-left whitespace-nowrap text-xs sm:text-sm text-ink">
                              {brandName}
                            </td>

                            <td className="text-left whitespace-nowrap tabular-nums font-semibold text-ink text-xs sm:text-sm">
                              #{row.orderId || row.id.slice(-6)}
                            </td>

                            <td className="text-left whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                              {row.orderDate || row.submittedAt.slice(0, 10)}
                            </td>

                            <td className="text-left whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                              {formatSubmittedAt(row.createdAt || row.submittedAt)}
                            </td>

                            <td className="text-left whitespace-nowrap text-xs sm:text-sm">
                              <div className="flex items-center gap-2">
                                <span className="tabular-nums text-ink-secondary">
                                  {deadlineDate}
                                </span>
                                <Chip tone={daysOver >= 3 ? 'danger' : 'orange'}>
                                  {daysOver} {daysOver === 1 ? 'Day' : 'Days'} Overdue
                                </Chip>
                              </div>
                            </td>

                            <td className="text-left whitespace-nowrap text-ink text-xs sm:text-sm font-medium">
                              {row.reviewerProfileName ||
                                row.forUserName ||
                                row.user?.name ||
                                'Member'}
                            </td>

                            <td className="text-left whitespace-nowrap text-ink-secondary text-xs sm:text-sm">
                              {buyerName} → {mediatorLabel}
                            </td>

                            <td className="text-right whitespace-nowrap tabular-nums font-semibold text-ink text-xs sm:text-sm">
                              {formatINR(row.orderAmount)}
                            </td>

                            <td className="text-left whitespace-nowrap text-xs sm:text-sm">
                              <div className="inline-flex items-center gap-2">
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  leftIcon={<Eye className="w-3.5 h-3.5" aria-hidden="true" />}
                                  onClick={() => openOrderDetail(row)}
                                >
                                  View Details
                                </Button>
                                <Button
                                  type="button"
                                  variant="primary"
                                  size="sm"
                                  loading={reminding}
                                  leftIcon={<Bell className="w-3.5 h-3.5" aria-hidden="true" />}
                                  onClick={() => void handleSendOverdueReminder(row)}
                                >
                                  Send Reminder
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </section>
        )}

        {!loading && activeTab === 'All Done' && (
          <section
            aria-label="All Done verified and approved deals ledger"
            className="sv-tab-panel flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="sv-h2 text-ink truncate">All Done Ledger</h2>
                  <Chip tone="success">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{visibleAllDoneOrders.length} completed</span>
                  </Chip>
                </div>
                <span className="sv-label text-ink-secondary">
                  Orders verified initially and approved after final 10-day Review/Rating verification.
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {hasAllDoneFilters && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    leftIcon={<RotateCcw className="w-4 h-4" aria-hidden="true" />}
                    onClick={resetAllDoneFilters}
                  >
                    Reset
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
                  onClick={handleExportAllDoneCsv}
                >
                  Export CSV
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  loading={allDoneSharing}
                  leftIcon={<Share2 className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => void handleShareAllDoneView()}
                >
                  Share View
                </Button>
              </div>
            </div>

            <section
              aria-label="All Done filters"
              className="sv-ledger-shell flex flex-col gap-3"
            >
              <div
                role="group"
                aria-label="Filter All Done by submission type"
                className="sv-filter-strip"
              >
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'REVIEW', label: 'Review' },
                    { id: 'RATING', label: 'Rating' },
                  ] as const
                ).map((pill) => (
                  <Chip
                    key={pill.id}
                    interactive
                    active={allDoneTypeFilter === pill.id}
                    onClick={() => setAllDoneTypeFilter(pill.id)}
                  >
                    {pill.label}
                  </Chip>
                ))}
              </div>
              <div className="sv-filter-bar sv-filter-bar--wide">
                <div className="sv-filter-field">
                  <label
                    htmlFor="all-done-brand-filter"
                    className="sv-micro text-ink-secondary"
                  >
                    Brand
                  </label>
                  <select
                    id="all-done-brand-filter"
                    value={allDoneBrandId}
                    onChange={(e) => {
                      const nextBrand = e.target.value;
                      setAllDoneBrandId(nextBrand);
                      if (allDoneProductId && nextBrand) {
                        const prod = productById.get(allDoneProductId);
                        if (prod && prod.brandId !== nextBrand) {
                          setAllDoneProductId('');
                        }
                      }
                    }}
                    className="sv-select sv-filter-control"
                  >
                    <option value="">All Brands</option>
                    {brands.map((brand) => (
                      <option key={brand.id} value={brand.id}>
                        {brand.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sv-filter-field">
                  <label
                    htmlFor="all-done-product-filter"
                    className="sv-micro text-ink-secondary"
                  >
                    Product
                  </label>
                  <select
                    id="all-done-product-filter"
                    value={allDoneProductId}
                    onChange={(e) => setAllDoneProductId(e.target.value)}
                    className="sv-select sv-filter-control"
                  >
                    <option value="">All Products</option>
                    {allDoneProductOptions.map((prod) => (
                      <option key={prod.id} value={prod.id}>
                        {prod.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sv-filter-field">
                  <label
                    htmlFor="all-done-start-date"
                    className="sv-micro text-ink-secondary"
                  >
                    From Date
                  </label>
                  <input
                    id="all-done-start-date"
                    type="date"
                    value={allDoneStartDate}
                    onChange={(e) => setAllDoneStartDate(e.target.value)}
                    className="sv-select sv-filter-control"
                  />
                </div>

                <div className="sv-filter-field">
                  <label
                    htmlFor="all-done-end-date"
                    className="sv-micro text-ink-secondary"
                  >
                    To Date
                  </label>
                  <input
                    id="all-done-end-date"
                    type="date"
                    value={allDoneEndDate}
                    onChange={(e) => setAllDoneEndDate(e.target.value)}
                    className="sv-select sv-filter-control"
                  />
                </div>

                <div className="sv-filter-search">
                  <label
                    htmlFor="all-done-search"
                    className="sv-micro text-ink-secondary"
                  >
                    Search
                  </label>
                  <Input
                    id="all-done-search"
                    size="lg"
                    type="search"
                    leftIcon={
                      <Search
                        className="w-4 h-4 text-ink-tertiary"
                        aria-hidden="true"
                      />
                    }
                    value={allDoneQuery}
                    onChange={(e) => setAllDoneQuery(e.target.value)}
                    placeholder="Order #, reviewer, mediator, product..."
                  />
                </div>
              </div>

              {allDoneLoading ? (
                <div className="p-4 flex flex-col gap-3">
                  <Skeleton variant="text" />
                  <Skeleton variant="text" />
                  <Skeleton variant="text" />
                </div>
              ) : visibleAllDoneOrders.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No completed deals match these filters"
                    description="Orders appear in All Done once initial verification and final Review/Rating approval are both completed."
                    action={
                      hasAllDoneFilters
                        ? {
                            label: 'Reset filters',
                            onClick: resetAllDoneFilters,
                          }
                        : undefined
                    }
                  />
                </div>
              ) : (
                <div className="sv-sheet-scroll sv-ledger-spreadsheet-scroll w-full overflow-x-auto">
                  <table
                    className="sv-spreadsheet-table sv-spreadsheet-table--xl w-full text-left border-collapse"
                    aria-label="All Done Deals Ledger Spreadsheet"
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
                          Brand
                        </th>
                        <th scope="col" className="text-left whitespace-nowrap">
                          Order No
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
                        <th scope="col" className="text-left whitespace-nowrap">
                          Submitted Type
                        </th>
                        <th scope="col" className="text-left whitespace-nowrap">
                          Review Link
                        </th>
                        <th scope="col" className="text-left whitespace-nowrap">
                          Review / Rating Screenshot
                        </th>
                        <th scope="col" className="text-right whitespace-nowrap">
                          Amount
                        </th>
                        <th scope="col" className="text-left whitespace-nowrap">
                          Mediator
                        </th>
                        <th scope="col" className="text-left whitespace-nowrap">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleAllDoneOrders.map((row) => {
                        const prod = productById.get(row.productId);
                        const bId = prod?.brandId || row.product?.brand?.id;
                        const brandObj = bId ? brandById.get(bId) : undefined;
                        const { productName, productImage, brandName } =
                          resolveOrderDisplayProduct(row, prod, brandObj);
                        const finalType = getFinalSubmissionType(row);
                        const typeLabel = getFinalSubmissionTypeLabel(row);
                        const screenshotLabel = getFinalScreenshotLabel(row);
                        const proofSrc =
                          row.finalReviewScreenshotUrl || row.screenshotUrl;

                        return (
                          <tr key={row.id} className="transition-colors">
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
                                <span
                                  className="font-semibold text-ink truncate max-w-52"
                                  title={productName}
                                >
                                  {productName}
                                </span>
                              </div>
                            </td>

                            <td className="text-left whitespace-nowrap text-xs sm:text-sm text-ink">
                              {brandName}
                            </td>

                            <td className="text-left whitespace-nowrap tabular-nums font-semibold text-ink text-xs sm:text-sm">
                              #{row.orderId || row.id.slice(-6)}
                            </td>

                            <td className="text-left whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                              {row.orderDate || row.submittedAt.slice(0, 10)}
                            </td>

                            <td className="text-left whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                              {formatSubmittedAt(row.createdAt || row.submittedAt)}
                            </td>

                            <td className="text-left whitespace-nowrap text-ink text-xs sm:text-sm font-medium">
                              {row.reviewerProfileName ||
                                row.forUserName ||
                                'Member'}
                            </td>

                            <td className="text-left whitespace-nowrap">
                              {finalType ? (
                                <Chip
                                  tone={finalType === 'RATING' ? 'blue' : 'purple'}
                                >
                                  {typeLabel}
                                </Chip>
                              ) : (
                                <span className="sv-micro text-ink-tertiary">
                                  —
                                </span>
                              )}
                            </td>

                            <td className="text-left whitespace-nowrap text-xs sm:text-sm">
                              {finalType === 'REVIEW' &&
                              isSafeHttpUrl(row.reviewLink) ? (
                                <a
                                  href={row.reviewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="sv-label font-medium text-accent inline-flex items-center gap-1"
                                >
                                  <span>Open</span>
                                  <ExternalLink
                                    className="w-3.5 h-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                </a>
                              ) : (
                                <span className="sv-micro text-ink-tertiary">
                                  —
                                </span>
                              )}
                            </td>

                            <td className="text-left whitespace-nowrap">
                              {proofSrc ? (
                                <button
                                  type="button"
                                  className="sv-proof-thumb-link"
                                  title={screenshotLabel}
                                  onClick={() => setReviewLightboxOrder(row)}
                                  aria-label={`View ${screenshotLabel} for #${row.orderId || row.id.slice(-6)}`}
                                >
                                  <img
                                    src={proofSrc}
                                    alt={screenshotLabel}
                                    loading="lazy"
                                    decoding="async"
                                  />
                                  <span>{screenshotLabel} · View</span>
                                </button>
                              ) : (
                                <span className="sv-micro text-ink-tertiary">
                                  —
                                </span>
                              )}
                            </td>

                            <td className="text-right whitespace-nowrap tabular-nums font-semibold text-ink text-xs sm:text-sm">
                              {formatINR(row.orderAmount)}
                            </td>

                            <td className="text-left whitespace-nowrap text-ink-secondary text-xs sm:text-sm">
                              {row.mediatorName || 'Direct'}
                            </td>

                            <td className="text-left whitespace-nowrap">
                              <Chip tone="success">All Done</Chip>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <div className="px-4 py-2">
                    <InfiniteScrollSentinel
                      hasMore={Boolean(allDoneHasNextPage)}
                      isFetchingNextPage={allDoneFetchingNextPage}
                      onLoadMore={() => void fetchNextAllDonePage()}
                      itemCount={visibleAllDoneOrders.length}
                      variant="list"
                    />
                  </div>
                </div>
              )}
            </section>
          </section>
        )}

        {activeTab === 'Abandoned Carts' && (
          <section
            aria-label="Abandoned carts tracking"
            className="sv-tab-panel flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-0.5 min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="sv-h2 text-ink truncate">Abandoned Carts</h2>
                  <Chip tone="neutral">{abandonedCarts.length} tracked</Chip>
                </div>
                <span className="sv-label text-ink-secondary">
                  Automatic OmniDimension Hindi calls dispatch 10 minutes after drop-off.
                </span>
              </div>

              <Button
                type="button"
                variant="primary"
                size="md"
                loading={testingAiCall}
                leftIcon={<PhoneCall className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleTestAiCall()}
                className="sv-btn-lift shrink-0"
              >
                Test AI Call
              </Button>
            </div>

            {abandonedLoading ? (
              <Card className="p-4 flex flex-col gap-3" aria-busy="true">
                <Skeleton variant="heading" />
                <Skeleton variant="text" />
                <Skeleton variant="text" />
              </Card>
            ) : abandonedError ? (
              <EmptyState
                title="Unable to load abandoned carts"
                description={
                  abandonedErrorObj instanceof Error
                    ? abandonedErrorObj.message
                    : 'Please retry loading abandoned cart events.'
                }
                action={{
                  label: 'Retry',
                  onClick: () => void refetchAbandoned(),
                }}
              />
            ) : abandonedCarts.length === 0 ? (
              <EmptyState
                title="No abandoned carts yet"
                description="Users who open Buy Now without placing an order will appear here."
              />
            ) : (
              <>
                <Table
                  ariaLabel="Abandoned carts and Hindi AI call tracking"
                  columns={abandonedColumns}
                  rows={abandonedCarts}
                  keyExtractor={(r) => r.id}
                />
                <div className="sv-mobile-cards">
                  {abandonedCarts.map((row) => (
                    <Card key={row.id} className="flex flex-col gap-3 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar name={row.userName} size="sm" />
                          <div className="flex flex-col min-w-0">
                            <span className="sv-body font-semibold text-ink truncate">
                              {row.userName}
                            </span>
                            <span className="sv-label text-ink-secondary tabular-nums">
                              {row.userPhone}
                            </span>
                          </div>
                        </div>
                        <span className="sv-micro text-ink-secondary tabular-nums shrink-0">
                          {formatRelativeTimeAgo(row.createdAt)}
                        </span>
                      </div>

                      <span className="sv-body text-ink font-medium">
                        {row.productName.length > 60
                          ? `${row.productName.slice(0, 60).trimEnd()}...`
                          : row.productName}
                      </span>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Chip tone={row.isCalled ? 'success' : 'warning'}>
                            {row.isCalled ? 'Called' : 'Pending'}
                          </Chip>
                          {row.isConverted && <Chip tone="success">Converted</Chip>}
                        </div>

                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          loading={callingCartId === row.id}
                          leftIcon={
                            <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                          }
                          onClick={() => void handleCallSpecificCart(row)}
                        >
                          Call Now
                        </Button>
                      </div>
                    </Card>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {!loading && activeTab === 'Direct Orders' && (
          <AdminDirectOrdersSection
            onNotify={(message, tone = 'success') => {
              setToastTone(tone);
              setToast(message);
            }}
          />
        )}

        {!loading && activeTab === 'Price Requests' && (
          <AdminPriceRequestsSection
            onNotify={(message, tone = 'success') => {
              setToastTone(tone);
              setToast(message);
            }}
          />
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

      {/* Add Funds to Seller Ledger BottomSheet */}
      <BottomSheet
        open={Boolean(fundsBrand)}
        onClose={() => setFundsBrand(null)}
        title={fundsBrand ? `Add Funds — ${fundsBrand.name}` : 'Add Funds'}
      >
        {fundsBrand && (
          <div className="flex flex-col gap-4">
            <p className="sv-label text-ink-secondary m-0">
              Current pending amount from {fundsBrand.name}:{' '}
              <strong className="text-ink tabular-nums">
                {formatINR(fundsBrand.pendingAmount)}
              </strong>
            </p>
            <Input
              type="number"
              min={1}
              label="Amount Received from Seller (₹)"
              leftIcon={<span className="sv-label text-ink-secondary">₹</span>}
              value={fundsAmount}
              onChange={(e) => setFundsAmount(e.target.value)}
              placeholder="e.g. 5000"
            />
            <div className="flex gap-2 pt-2">
              <Button
                type="button"
                variant="primary"
                loading={fundsSaving}
                onClick={handleAddBrandFunds}
              >
                {fundsSaving ? 'Recording...' : 'Record Payment'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setFundsBrand(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Send Order Details to Seller via WhatsApp Modal */}
      <BottomSheet
        open={Boolean(whatsappOrder)}
        onClose={() => setWhatsappOrder(null)}
        title={
          whatsappOrder
            ? `Send Order #${whatsappOrder.orderId || whatsappOrder.id.slice(-6)} to Seller`
            : 'Send Details to Seller'
        }
      >
        {whatsappOrder && (
          <div className="flex flex-col gap-4">
            <img
              src={whatsappOrder.screenshotUrl}
              alt={`Order ${whatsappOrder.orderId || whatsappOrder.id} screenshot`}
              className="sv-sample-img"
            />

            <Input
              type="tel"
              label="Seller WhatsApp Number *"
              value={whatsappPhoneOverride}
              onChange={(e) =>
                setWhatsappPhoneOverride(
                  e.target.value.replace(/\D/g, '').slice(0, 15),
                )
              }
              placeholder="e.g. 9876543210"
            />

            <div className="flex flex-col gap-2">
              <label htmlFor="sv-wa-msg" className="sv-label text-ink">
                Custom WhatsApp Message
              </label>
              <textarea
                id="sv-wa-msg"
                value={whatsappMessage}
                onChange={(e) => setWhatsappMessage(e.target.value)}
                rows={5}
                className="sv-textarea"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <Button
                type="button"
                variant="primary"
                loading={whatsappSending}
                leftIcon={<MessageCircle className="w-4 h-4" aria-hidden="true" />}
                onClick={handleSendWhatsapp}
              >
                Send via WhatsApp
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setWhatsappOrder(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Screenshot Preview Lightbox Modal */}
      <BottomSheet
        open={Boolean(reviewLightboxOrder)}
        onClose={() => setReviewLightboxOrder(null)}
        title={
          reviewLightboxOrder
            ? `Order #${reviewLightboxOrder.orderId || reviewLightboxOrder.id.slice(-6)} Proof`
            : 'Proof Screenshot'
        }
        variant="modal"
      >
        {reviewLightboxOrder && (
          <div className="flex flex-col gap-4">
            {reviewLightboxOrder.finalReviewScreenshotUrl && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-micro text-ink-secondary">
                    {getFinalScreenshotLabel(reviewLightboxOrder).toUpperCase()}
                  </span>
                  {getFinalSubmissionType(reviewLightboxOrder) === 'REVIEW' &&
                    isSafeHttpUrl(reviewLightboxOrder.reviewLink) && (
                      <a
                        href={reviewLightboxOrder.reviewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="sv-label text-accent inline-flex items-center gap-1"
                      >
                        <span>Open Review Link</span>
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    )}
                </div>
                <img
                  src={reviewLightboxOrder.finalReviewScreenshotUrl}
                  alt={getFinalScreenshotLabel(reviewLightboxOrder)}
                  className="sv-sample-img"
                />
              </div>
            )}
            {reviewLightboxOrder.screenshotUrl && (
              <div className="flex flex-col gap-2">
                <span className="sv-micro text-ink-secondary">
                  INITIAL ORDER SCREENSHOT
                </span>
                <img
                  src={reviewLightboxOrder.screenshotUrl}
                  alt="Initial order proof"
                  className="sv-sample-img"
                />
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Reject Review/Rating Reason Sheet (Two-Step Confirmation with Optional Note) */}
      <BottomSheet
        open={Boolean(rejectReviewTarget)}
        onClose={() => {
          setRejectReviewTarget(null);
          setRejectReviewNote('');
        }}
        title={
          rejectReviewTarget
            ? `Reject ${getSubmittedDealTypeLabel(rejectReviewTarget)} — #${rejectReviewTarget.orderId || rejectReviewTarget.id.slice(-6)}`
            : 'Reject Review/Rating'
        }
        variant="modal"
      >
        {rejectReviewTarget && (
          <div className="flex flex-col gap-4">
            <p className="sv-label text-ink-secondary m-0">
              The User/Mediator will be notified and asked to re-upload a clearer proof screenshot.
            </p>
            <Input
              label="Reason / Note (Optional)"
              value={rejectReviewNote}
              onChange={(e) => setRejectReviewNote(e.target.value)}
              placeholder="e.g. Rating stars or order ID is cut off in screenshot"
            />
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <Button
                type="button"
                variant="danger"
                loading={reviewBusyId === rejectReviewTarget.id}
                onClick={() =>
                  reviewApprovalMutation.mutate({
                    order: rejectReviewTarget,
                    decision: 'REJECTED',
                    note: rejectReviewNote.trim() || undefined,
                  })
                }
              >
                Confirm Reject
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setRejectReviewTarget(null);
                  setRejectReviewNote('');
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </BottomSheet>

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />

      <DealDetailModal
        open={detailModalOpen && Boolean(selectedOrder)}
        onClose={closeOrderDetail}
        order={selectedOrder}
        product={
          selectedOrder ? productById.get(selectedOrder.productId) : undefined
        }
        brand={(() => {
          if (!selectedOrder) return undefined;
          const p = productById.get(selectedOrder.productId);
          const bId = p?.brandId || selectedOrder.product?.brand?.id;
          return bId ? brandById.get(bId) : undefined;
        })()}
        viewerRole="admin"
        busyAction={detailBusyAction}
        onVerifyOrder={async (order, decision) => {
          setDetailBusyAction(
            decision === 'VERIFIED' ? 'verify' : 'reject-order',
          );
          try {
            await adminVerifyMutation.mutateAsync({ order, decision });
          } finally {
            setDetailBusyAction(null);
          }
        }}
        onApproveReview={async (order, decision) => {
          setDetailBusyAction(
            decision === 'APPROVED' ? 'approve-review' : 'reject-review',
          );
          try {
            await reviewApprovalMutation.mutateAsync({ order, decision });
          } finally {
            setDetailBusyAction(null);
          }
        }}
        onToggleAmountReceived={async (order, nextValue) => {
          setDetailBusyAction('amountReceived');
          try {
            await amountReceivedMutation.mutateAsync({ order, nextValue });
          } finally {
            setDetailBusyAction(null);
          }
        }}
        onUpdatePayoutStatus={async (order, payload) => {
          const keys = Object.keys(payload);
          setDetailBusyAction(
            keys.length > 1 ? 'mark-all-paid' : (keys[0] ?? 'mark-all-paid'),
          );
          try {
            const updated = await updateOrderTriplePayoutStatus(
              order.id,
              payload,
            );
            replaceOrderInState(updated);
            void queryClient.invalidateQueries({
              queryKey: queryKeys.adminOrders,
            });
            setToastTone('success');
            setToast(
              `Settlement updated for #${order.orderId || order.id.slice(-6)}.`,
            );
          } catch (err) {
            setToastTone('danger');
            setToast(
              err instanceof Error
                ? err.message
                : 'Failed to update payout status.',
            );
          } finally {
            setDetailBusyAction(null);
          }
        }}
      />
    </AppShell>
  );
}
