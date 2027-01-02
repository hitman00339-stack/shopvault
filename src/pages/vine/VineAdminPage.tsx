import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  IndianRupee,
  Layers,
  Link2,
  Lock,
  LogOut,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Store,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
  Logo,
  Skeleton,
  Toast,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useCategories } from '../../hooks/useCategories';
import { isAllowedImageMime, useImagePaste } from '../../hooks/useImagePaste';
import { API_BASE_URL } from '../../lib/apiClient';
import { compressUploadImage } from '../../lib/imageCompression';
import { useDebounce } from '../../lib/useDebounce';
import {
  approveVineSent,
  assignVineUnknownLog,
  clearVinePin,
  createBulkManualVineItems,
  createManualVineItem,
  deleteVineItem,
  deleteVineLog,
  disableVineReceiver,
  fetchVineAdminList,
  fetchVineByPerson,
  fetchVineFixedSales,
  fetchVineFixedStoreProducts,
  fetchVineNirmalStatus,
  fetchVineReceiverPdfData,
  fetchVineReceivers,
  linkVineTrackingToProduct,
  loadVinePin,
  markVineFixedSold,
  markVineParcelSent,
  publishVineParcelToFixedStore,
  rejectVineSent,
  resetVineReceiverPin,
  saveVinePin,
  setNirmalWhatsappNumberApi,
  triggerNirmalUnreceivedReminder,
  triggerNirmalWeeklyReport,
  unpublishVineParcelFromFixedStore,
  updateVineExpectedItem,
  uploadVineImage,
  upsertVineReceiver,
  VINE_ADMIN_PIN_KEY,
  VineApiError,
  type VineAdminAuth,
  type VineExpectedItem,
  type VineFixedProductItem,
  type VineFixedSaleRow,
  type VineReceiverProfile,
  type VineStatus,
  type VineUnknownLog,
} from '../../lib/vineHubApi';
import { VineLedgerTab } from '../../components/vine/VineLedgerTab';
import {
  getDeliveredBadgeLabel,
  getUrgentEtaBadge,
  groupExpectedByDeliveryPriority,
  type ExpectedSectionVariant,
} from '../../lib/vineDeliveryPriority';

type AdminTab =
  | 'ADD'
  | 'LEDGER'
  | 'EXPECTED'
  | 'RECEIVED'
  | 'SENT'
  | 'COMPLETED'
  | 'FIXED_PRODUCTS'
  | 'FIXED_SALES'
  | 'UNKNOWN'
  | 'BY_PERSON'
  | 'RECEIVERS';

const STATUS_TABS: Array<{ id: AdminTab; label: string }> = [
  { id: 'LEDGER', label: 'All Vine Ledger' },
  { id: 'ADD', label: 'Add Parcel' },
  { id: 'EXPECTED', label: 'Pending (Unclaimed)' },
  { id: 'RECEIVED', label: 'Received at Hub' },
  { id: 'SENT', label: 'Sent (Pending Approval)' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'FIXED_PRODUCTS', label: 'Fixed Store Products' },
  { id: 'FIXED_SALES', label: 'Fixed Sales' },
  { id: 'UNKNOWN', label: 'Unknown' },
  { id: 'BY_PERSON', label: 'By Person' },
  { id: 'RECEIVERS', label: 'Receivers' },
];

type FixedProductFilter = 'all' | 'active' | 'hidden' | 'linked' | 'unlinked';

const FIXED_FILTER_OPTIONS: Array<{ id: FixedProductFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'hidden', label: 'Hidden' },
  { id: 'linked', label: 'Linked' },
  { id: 'unlinked', label: 'Unlinked' },
];

function formatINR(amount: number | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₹0';
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function todayDateInput(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateOnly(iso: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function isNonItemTab(tab: AdminTab): boolean {
  return (
    tab === 'ADD' ||
    tab === 'LEDGER' ||
    tab === 'FIXED_PRODUCTS' ||
    tab === 'FIXED_SALES' ||
    tab === 'UNKNOWN' ||
    tab === 'BY_PERSON' ||
    tab === 'RECEIVERS'
  );
}

function renderTrackingBoldLast6(trackingId: string) {
  const clean = trackingId.trim().toUpperCase();
  if (clean.length <= 6) return <strong className="font-bold text-ink">{clean}</strong>;
  return (
    <>
      {clean.slice(0, clean.length - 6)}
      <strong className="font-bold text-ink">{clean.slice(-6)}</strong>
    </>
  );
}

function AdminParcelThumb({ src, alt }: { src: string | null; alt: string }) {
  const [errored, setErrored] = useState(false);
  useEffect(() => {
    setErrored(false);
  }, [src]);
  const initial = (alt || 'P').trim().charAt(0).toUpperCase() || 'P';
  if (!src || errored) {
    return (
      <div
        className="w-24 h-24 rounded-[var(--r-md)] border border-line shrink-0 flex items-center justify-center"
        style={{ backgroundColor: 'var(--info-soft)' }}
        aria-label={alt}
      >
        <span className="text-2xl font-bold text-ink-secondary select-none">
          {initial}
        </span>
      </div>
    );
  }
  return (
    <div className="w-24 h-24 rounded-[var(--r-md)] overflow-hidden bg-canvas border border-line shrink-0">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setErrored(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}

const PAGE_LIMIT = 50;
const EXPECTED_PAGE_LIMIT = 200;

function formatDateTime(iso: string | null): string {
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

function formatHandover(item: VineExpectedItem): string {
  const base = item.sentToName || 'Gone';
  return item.sentToPhone ? `${base} (${item.sentToPhone})` : base;
}

export interface VineAdminPageProps {
  embeddedInAdminShell?: boolean;
}

function parseInitialTab(raw: string | null): AdminTab {
  const upper = (raw ?? '').trim().toUpperCase();
  if (
    upper === 'ADD' ||
    upper === 'LEDGER' ||
    upper === 'EXPECTED' ||
    upper === 'RECEIVED' ||
    upper === 'SENT' ||
    upper === 'COMPLETED' ||
    upper === 'FIXED_PRODUCTS' ||
    upper === 'FIXED_SALES' ||
    upper === 'UNKNOWN' ||
    upper === 'BY_PERSON' ||
    upper === 'RECEIVERS'
  ) {
    return upper;
  }
  return 'EXPECTED';
}

export function VineAdminPage({ embeddedInAdminShell = false }: VineAdminPageProps = {}) {
  const queryClient = useQueryClient();
  const shouldReduceMotion = useReducedMotion();
  const { user: authUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [pin, setPin] = useState<string>(() => loadVinePin(VINE_ADMIN_PIN_KEY));
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinChecking, setPinChecking] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>(() =>
    parseInitialTab(searchParams.get('tab')),
  );
  const [holderFilter, setHolderFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab) {
      setActiveTab(parseInitialTab(paramTab));
    }
  }, [searchParams]);

  const selectTab = (tab: AdminTab) => {
    setActiveTab(tab);
    resetPagination();
    if (embeddedInAdminShell) {
      const next = new URLSearchParams(searchParams);
      next.set('tab', tab);
      setSearchParams(next, { replace: true });
    }
  };

  const adminAuth: VineAdminAuth | null = embeddedInAdminShell
    ? { mode: 'jwt' }
    : pin || null;
  const authKey = embeddedInAdminShell ? 'jwt' : pin;

  const invalidateVineCaches = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['vine', 'admin'] });
  }, [queryClient]);

  const [extraItems, setExtraItems] = useState<VineExpectedItem[]>([]);
  const [skipCount, setSkipCount] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);

  // Reject / revert Sent modal
  const [rejectTarget, setRejectTarget] = useState<VineExpectedItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Edit VineExpected modal state
  const [editTarget, setEditTarget] = useState<VineExpectedItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTrackingId, setEditTrackingId] = useState('');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editOrderDate, setEditOrderDate] = useState('');
  const [editExpectedDate, setEditExpectedDate] = useState('');
  const [editAvailable, setEditAvailable] = useState('1');
  const [editCategory, setEditCategory] = useState('Other');
  const [editPricingMode, setEditPricingMode] = useState<'REQUEST' | 'FIXED'>('REQUEST');
  const [editSellingPrice, setEditSellingPrice] = useState('');
  const [editMrp, setEditMrp] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editRecipient, setEditRecipient] = useState('');
  const [editUploadingImg, setEditUploadingImg] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [copyingImageUrl, setCopyingImageUrl] = useState<string | null>(null);

  // Explicit Confirmation Delete Modal (for VineExpected items or Unknown logs)
  const [deleteItemTarget, setDeleteItemTarget] = useState<VineExpectedItem | null>(null);
  const [deleteLogTarget, setDeleteLogTarget] = useState<VineUnknownLog | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteHideProduct, setDeleteHideProduct] = useState(true);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteConfirmChecked, setDeleteConfirmChecked] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Assign unknown log modal
  const [assignTarget, setAssignTarget] = useState<VineUnknownLog | null>(null);
  const [assignPersonName, setAssignPersonName] = useState('');
  const [assignTrackingId, setAssignTrackingId] = useState('');
  const [assignOrderNo, setAssignOrderNo] = useState('');
  const [assignTitle, setAssignTitle] = useState('');
  const [assignAmwb, setAssignAmwb] = useState('');
  const [assignMarkReceived, setAssignMarkReceived] = useState(true);
  const [assigning, setAssigning] = useState(false);

  // Manual single + bulk parcel entry state (Shared Pool: NO assigned person)
  const { categories: storeCategories } = useCategories();
  const categoryOptions = useMemo(() => {
    const set = new Set<string>(storeCategories);
    set.add('Other');
    return Array.from(set);
  }, [storeCategories]);

  const [manualTitle, setManualTitle] = useState('');
  const [manualTrackingId, setManualTrackingId] = useState('');
  const [manualImageUrl, setManualImageUrl] = useState('');
  const [manualCategory, setManualCategory] = useState('Other');
  const [manualPricingMode, setManualPricingMode] = useState<'REQUEST' | 'FIXED'>('REQUEST');
  const [manualSellingPrice, setManualSellingPrice] = useState('');
  const [manualMrp, setManualMrp] = useState('');
  const [manualAvailable, setManualAvailable] = useState('1');
  const [manualDescription, setManualDescription] = useState('');
  const [manualExpectedDate, setManualExpectedDate] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualUploadingImg, setManualUploadingImg] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkReport, setBulkReport] = useState<{
    created: number;
    skipped: number;
    errors: string[];
  } | null>(null);

  // Fixed Store Products tab state
  const [fixedFilter, setFixedFilter] = useState<FixedProductFilter>('all');
  const [fixedSearch, setFixedSearch] = useState('');
  const debouncedFixedSearch = useDebounce(fixedSearch, 300);
  const [fixedExtra, setFixedExtra] = useState<VineFixedProductItem[]>([]);
  const [fixedSkip, setFixedSkip] = useState(0);
  const [fixedLoadingMore, setFixedLoadingMore] = useState(false);

  // Link Tracking modal state
  const [linkTarget, setLinkTarget] = useState<VineFixedProductItem | null>(null);
  const [linkTrackingId, setLinkTrackingId] = useState('');
  const [linkExpectedDate, setLinkExpectedDate] = useState('');
  const [linkingTracking, setLinkingTracking] = useState(false);

  // Fixed Sales tab + Mark as Sold modal state
  const [salesSearch, setSalesSearch] = useState('');
  const debouncedSalesSearch = useDebounce(salesSearch, 300);
  const [salesDateFrom, setSalesDateFrom] = useState('');
  const [salesDateTo, setSalesDateTo] = useState('');
  const [salesExtra, setSalesExtra] = useState<VineFixedSaleRow[]>([]);
  const [salesSkip, setSalesSkip] = useState(0);
  const [salesLoadingMore, setSalesLoadingMore] = useState(false);

  const [saleModalOpen, setSaleModalOpen] = useState(false);
  const [saleProduct, setSaleProduct] = useState<VineFixedProductItem | null>(null);
  const [saleProductName, setSaleProductName] = useState('');
  const [saleAmount, setSaleAmount] = useState('');
  const [saleBuyerName, setSaleBuyerName] = useState('');
  const [saleBuyerPhone, setSaleBuyerPhone] = useState('');
  const [saleQuantity, setSaleQuantity] = useState('1');
  const [saleDate, setSaleDate] = useState(() => todayDateInput());
  const [saleNote, setSaleNote] = useState('');
  const [savingSale, setSavingSale] = useState(false);

  // Receivers management state
  const [newReceiverName, setNewReceiverName] = useState('');
  const [newReceiverPin, setNewReceiverPin] = useState('');
  const [newReceiverMediatorName, setNewReceiverMediatorName] = useState('');
  const [newReceiverMediatorId, setNewReceiverMediatorId] = useState('');
  const [savingReceiver, setSavingReceiver] = useState(false);
  const [resetPinTarget, setResetPinTarget] = useState<VineReceiverProfile | null>(null);
  const [resetPinValue, setResetPinValue] = useState('');
  const [resettingPin, setResettingPin] = useState(false);

  // Receiver-wise PDF & Nirmal WhatsApp reports state
  const [receiverPdfFilter, setReceiverPdfFilter] = useState('all');
  const [receiverPdfFrom, setReceiverPdfFrom] = useState('');
  const [receiverPdfTo, setReceiverPdfTo] = useState('');
  const [receiverPdfStatus, setReceiverPdfStatus] = useState('ALL');
  const [downloadingReceiverPdf, setDownloadingReceiverPdf] = useState(false);
  const [sendingNirmalReminder, setSendingNirmalReminder] = useState(false);
  const [sendingNirmalWeekly, setSendingNirmalWeekly] = useState(false);
  const [nirmalPhoneInput, setNirmalPhoneInput] = useState('');
  const [savingNirmalPhone, setSavingNirmalPhone] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const showToast = useCallback(
    (msg: string, tone: 'success' | 'danger' = 'success') => {
      setToastTone(tone);
      setToast(msg);
    },
    [],
  );

  const handleLock = useCallback(() => {
    clearVinePin(VINE_ADMIN_PIN_KEY);
    setPin('');
    setPinInput('');
    setPinError(null);
    setExtraItems([]);
    setSkipCount(0);
    queryClient.removeQueries({ queryKey: ['vine', 'admin'] });
  }, [queryClient]);

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.trim();
    if (!cleaned) {
      setPinError('Enter the Admin PIN.');
      return;
    }
    setPinChecking(true);
    setPinError(null);
    try {
      await fetchVineAdminList(cleaned, { limit: 1, skip: 0 });
      saveVinePin(VINE_ADMIN_PIN_KEY, cleaned);
      setPin(cleaned);
    } catch (err) {
      if (err instanceof VineApiError && err.status === 401) {
        setPinError('Invalid Admin PIN. Please check and try again.');
      } else {
        setPinError(
          err instanceof Error ? err.message : 'Unable to verify Admin PIN.',
        );
      }
    } finally {
      setPinChecking(false);
    }
  };

  const queryStatus: VineStatus | 'ALL' = isNonItemTab(activeTab)
    ? 'ALL'
    : (activeTab as VineStatus);

  const activeListLimit = activeTab === 'EXPECTED' ? EXPECTED_PAGE_LIMIT : PAGE_LIMIT;

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['vine', 'admin', 'list', authKey, queryStatus, holderFilter, debouncedSearch, activeListLimit],
    queryFn: () =>
      fetchVineAdminList(adminAuth!, {
        status: queryStatus,
        holder: holderFilter === 'ALL' ? undefined : holderFilter,
        q: debouncedSearch,
        limit: activeListLimit,
        skip: 0,
      }),
    enabled: Boolean(adminAuth),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    retry: (failureCount, err) =>
      !(err instanceof VineApiError && err.status === 401) && failureCount < 1,
  });

  const {
    data: receiversData,
    isLoading: receiversLoading,
    refetch: refetchReceivers,
  } = useQuery({
    queryKey: ['vine', 'admin', 'receivers', authKey],
    queryFn: () => fetchVineReceivers(adminAuth!),
    enabled: Boolean(adminAuth) && (activeTab === 'RECEIVERS' || activeTab === 'UNKNOWN'),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  const {
    data: receiverSummaryData,
    refetch: refetchReceiverSummary,
  } = useQuery({
    queryKey: ['vine', 'admin', 'receiver-pdf-summary', authKey],
    queryFn: () => fetchVineReceiverPdfData(adminAuth!, { receiver: 'all' }),
    enabled: Boolean(adminAuth) && activeTab === 'RECEIVERS',
    staleTime: 60_000,
  });

  const {
    data: nirmalStatusData,
    refetch: refetchNirmalStatus,
  } = useQuery({
    queryKey: ['vine', 'admin', 'nirmal-status', authKey],
    queryFn: () => fetchVineNirmalStatus(adminAuth!),
    enabled: Boolean(adminAuth) && activeTab === 'RECEIVERS',
    staleTime: 60_000,
  });

  const handleDownloadReceiverPdf = async () => {
    if (!adminAuth || downloadingReceiverPdf) return;
    setDownloadingReceiverPdf(true);
    try {
      const reportData = await fetchVineReceiverPdfData(adminAuth, {
        receiver: receiverPdfFilter,
        from: receiverPdfFrom || undefined,
        to: receiverPdfTo || undefined,
        status: receiverPdfStatus,
      });
      const { exportVineReceiverPdf } = await import('../../lib/vineHubPdf');
      await exportVineReceiverPdf(reportData);
      showToast(
        `Receiver PDF downloaded (${reportData.items.length} item(s)).`,
        'success',
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to generate receiver PDF.',
        'danger',
      );
    } finally {
      setDownloadingReceiverPdf(false);
    }
  };

  const handleSendNirmalReminder = async () => {
    if (!adminAuth || sendingNirmalReminder) return;
    setSendingNirmalReminder(true);
    try {
      const res = await triggerNirmalUnreceivedReminder(adminAuth, { force: false });
      if (res.skipped && res.reason === 'none_overdue') {
        showToast('No 10+ day unreceived Nirmal parcels pending.', 'success');
      } else if (res.skipped && res.reason === 'no_phone') {
        showToast('Nirmal WhatsApp number not configured.', 'danger');
      } else if (res.ok) {
        showToast(`10-day Hindi reminder sent (${res.count} parcel(s)) ✅`, 'success');
      } else {
        showToast(res.reason || 'Could not send reminder.', 'danger');
      }
      void refetchNirmalStatus();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to send unreceived reminder.',
        'danger',
      );
    } finally {
      setSendingNirmalReminder(false);
    }
  };

  const handleSaveNirmalPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth || savingNirmalPhone) return;
    const cleaned = nirmalPhoneInput.trim();
    if (!cleaned) {
      showToast('Enter Nirmal WhatsApp number.', 'danger');
      return;
    }
    setSavingNirmalPhone(true);
    try {
      const res = await setNirmalWhatsappNumberApi(adminAuth, cleaned);
      if (!res.ok) {
        showToast(res.error || 'Could not save Nirmal WhatsApp number.', 'danger');
        return;
      }
      setNirmalPhoneInput('');
      showToast(
        res.envOverrides
          ? `Saved ${res.phoneMasked} (note: NIRMAL_WHATSAPP_NUMBER env overrides it)`
          : `Nirmal WhatsApp saved: ${res.phoneMasked} ✅`,
        'success',
      );
      void refetchNirmalStatus();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to save Nirmal WhatsApp number.',
        'danger',
      );
    } finally {
      setSavingNirmalPhone(false);
    }
  };

  const handleSendNirmalWeeklyReport = async () => {
    if (!adminAuth || sendingNirmalWeekly) return;
    setSendingNirmalWeekly(true);
    try {
      const res = await triggerNirmalWeeklyReport(adminAuth, { force: false });
      if (res.skipped && res.reason === 'already_sent') {
        showToast(`Weekly report already sent for ${res.weekKey}.`, 'success');
      } else if (res.skipped && res.reason === 'no_phone') {
        showToast('Nirmal WhatsApp number not configured.', 'danger');
      } else if (res.ok) {
        showToast(`Nirmal weekly report sent (${res.weekKey}) ✅`, 'success');
      } else {
        showToast(res.reason || 'Could not send weekly report.', 'danger');
      }
      void refetchNirmalStatus();
      void refetchReceiverSummary();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to send weekly report.',
        'danger',
      );
    } finally {
      setSendingNirmalWeekly(false);
    }
  };

  const { data: byPersonData, isLoading: byPersonLoading } = useQuery({
    queryKey: ['vine', 'admin', 'by-person', authKey],
    queryFn: () => fetchVineByPerson(adminAuth!),
    enabled: Boolean(adminAuth) && activeTab === 'BY_PERSON',
    staleTime: 60_000,
  });

  const {
    data: fixedProductsData,
    isLoading: fixedProductsLoading,
    isError: fixedProductsError,
    error: fixedProductsErrObj,
    refetch: refetchFixedProducts,
  } = useQuery({
    queryKey: ['vine', 'admin', 'fixed-products', authKey, fixedFilter, debouncedFixedSearch],
    queryFn: () =>
      fetchVineFixedStoreProducts(adminAuth!, {
        filter: fixedFilter,
        q: debouncedFixedSearch,
        limit: PAGE_LIMIT,
        skip: 0,
      }),
    enabled: Boolean(adminAuth) && activeTab === 'FIXED_PRODUCTS',
    staleTime: 60_000,
  });

  const {
    data: fixedSalesData,
    isLoading: fixedSalesLoading,
    isError: fixedSalesError,
    error: fixedSalesErrObj,
    refetch: refetchFixedSales,
  } = useQuery({
    queryKey: [
      'vine',
      'admin',
      'fixed-sales',
      authKey,
      debouncedSalesSearch,
      salesDateFrom,
      salesDateTo,
    ],
    queryFn: () =>
      fetchVineFixedSales(adminAuth!, {
        q: debouncedSalesSearch,
        startDate: salesDateFrom || undefined,
        endDate: salesDateTo || undefined,
        limit: PAGE_LIMIT,
        skip: 0,
      }),
    enabled: Boolean(adminAuth) && activeTab === 'FIXED_SALES',
    staleTime: 60_000,
  });

  const fixedProductsList = useMemo(() => {
    const base = fixedProductsData?.items ?? [];
    const seen = new Set<string>();
    const merged: VineFixedProductItem[] = [];
    for (const p of [...base, ...fixedExtra]) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      merged.push(p);
    }
    return merged;
  }, [fixedProductsData, fixedExtra]);

  const fixedSalesList = useMemo(() => {
    const base = fixedSalesData?.items ?? [];
    const seen = new Set<string>();
    const merged: VineFixedSaleRow[] = [];
    for (const s of [...base, ...salesExtra]) {
      const k = `${s.source}:${s.id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push(s);
    }
    return merged;
  }, [fixedSalesData, salesExtra]);

  const holderOptions = useMemo(() => {
    const names = new Set<string>();
    for (const n of data?.holders ?? []) {
      if (n.trim()) names.add(n.trim());
    }
    for (const r of receiversData?.receivers ?? []) {
      if (r.name?.trim()) names.add(r.name.trim());
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [data?.holders, receiversData?.receivers]);

  useEffect(() => {
    if (
      !embeddedInAdminShell &&
      pin &&
      isError &&
      error instanceof VineApiError &&
      error.status === 401
    ) {
      handleLock();
    }
  }, [embeddedInAdminShell, pin, isError, error, handleLock]);

  const items = useMemo(() => {
    const base = data?.items ?? [];
    const seen = new Set<string>();
    const merged: VineExpectedItem[] = [];
    for (const item of [...base, ...extraItems]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    if (!dateFrom && !dateTo) return merged;
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;
    return merged.filter((item) => {
      const refIso = item.sentAt || item.receivedAt || item.createdAt;
      const ms = new Date(refIso).getTime();
      if (!Number.isFinite(ms)) return true;
      if (fromMs !== null && ms < fromMs) return false;
      if (toMs !== null && ms > toMs) return false;
      return true;
    });
  }, [data, extraItems, dateFrom, dateTo]);

  const expectedSections = useMemo(() => {
    if (activeTab !== 'EXPECTED') {
      return {
        deliveredPending: [] as VineExpectedItem[],
        todayUrgent: [] as VineExpectedItem[],
        tomorrowUrgent: [] as VineExpectedItem[],
        upcoming: [] as VineExpectedItem[],
      };
    }
    return groupExpectedByDeliveryPriority(items);
  }, [items, activeTab]);

  const resetPagination = () => {
    setExtraItems([]);
    setSkipCount(0);
    setFixedExtra([]);
    setFixedSkip(0);
    setSalesExtra([]);
    setSalesSkip(0);
    setMenuOpenId(null);
  };

  const handleLoadMoreFixedProducts = async () => {
    if (!adminAuth || fixedLoadingMore || !fixedProductsData?.hasMore) return;
    setFixedLoadingMore(true);
    try {
      const nextSkip = fixedSkip + PAGE_LIMIT;
      const res = await fetchVineFixedStoreProducts(adminAuth, {
        filter: fixedFilter,
        q: debouncedFixedSearch,
        limit: PAGE_LIMIT,
        skip: nextSkip,
      });
      setFixedExtra((prev) => [...prev, ...res.items]);
      setFixedSkip(nextSkip);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to load more products.',
        'danger',
      );
    } finally {
      setFixedLoadingMore(false);
    }
  };

  const handleLoadMoreSales = async () => {
    if (!adminAuth || salesLoadingMore || !fixedSalesData?.hasMore) return;
    setSalesLoadingMore(true);
    try {
      const nextSkip = salesSkip + PAGE_LIMIT;
      const res = await fetchVineFixedSales(adminAuth, {
        q: debouncedSalesSearch,
        startDate: salesDateFrom || undefined,
        endDate: salesDateTo || undefined,
        limit: PAGE_LIMIT,
        skip: nextSkip,
      });
      setSalesExtra((prev) => [...prev, ...res.items]);
      setSalesSkip(nextSkip);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to load more sales.',
        'danger',
      );
    } finally {
      setSalesLoadingMore(false);
    }
  };

  const handleLoadOlder = async () => {
    if (!adminAuth || loadingOlder || !data?.hasMore) return;
    setLoadingOlder(true);
    try {
      const nextSkip = skipCount + activeListLimit;
      const res = await fetchVineAdminList(adminAuth, {
        status: queryStatus,
        holder: holderFilter === 'ALL' ? undefined : holderFilter,
        q: debouncedSearch,
        limit: activeListLimit,
        skip: nextSkip,
      });
      setExtraItems((prev) => [...prev, ...res.items]);
      setSkipCount(nextSkip);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to load older items.',
        'danger',
      );
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!adminAuth || exportingPdf) return;
    setExportingPdf(true);
    try {
      const pdfTarget = await fetchVineAdminList(adminAuth, {
        status: isNonItemTab(activeTab) ? 'ALL' : (activeTab as VineStatus),
        holder: holderFilter === 'ALL' ? undefined : holderFilter,
        q: debouncedSearch,
        limit: 200,
        skip: 0,
      });
      const { exportVineHubPdf } = await import('../../lib/vineHubPdf');
      const tabLabel =
        STATUS_TABS.find((t) => t.id === activeTab)?.label ?? 'All';
      await exportVineHubPdf(pdfTarget.items, {
        filterLabel: `${tabLabel} · ${holderFilter === 'ALL' ? 'All Holders' : holderFilter}`,
      });
      showToast(`PDF downloaded (${pdfTarget.items.length} item(s)).`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to generate PDF.',
        'danger',
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePublish = async (item: VineExpectedItem) => {
    if (!adminAuth || busyId === item.id) return;
    setBusyId(item.id);
    try {
      await publishVineParcelToFixedStore(adminAuth, item.id);
      showToast('Published ✓ to Fixed Store (Price on Request).', 'success');
      invalidateVineCaches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to publish product.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleUnpublish = async (item: VineExpectedItem) => {
    if (!adminAuth || busyId === item.id) return;
    setBusyId(item.id);
    try {
      await unpublishVineParcelFromFixedStore(adminAuth, item.id);
      showToast('Product hidden from Fixed Store.', 'success');
      invalidateVineCaches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to unpublish product.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleAdminMarkSent = async (item: VineExpectedItem) => {
    if (!adminAuth || busyId === item.id) return;
    setBusyId(item.id);
    try {
      await markVineParcelSent(
        adminAuth,
        item.id,
        {
          sentBy: authUser?.name || 'Admin',
          sentToName: 'Gone',
        },
        'admin',
      );
      showToast(
        item.publishedProductId
          ? 'Marked Sent / Gone — Fixed Store product hidden.'
          : 'Marked Sent / Gone.',
        'success',
      );
      invalidateVineCaches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to mark Sent / Gone.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveSent = async (item: VineExpectedItem) => {
    if (!adminAuth || busyId === item.id) return;
    setBusyId(item.id);
    try {
      await approveVineSent(adminAuth, item.id, authUser?.name || 'Admin');
      showToast(
        `Handover approved ✓${item.receivedByReceiverName ? ` (${item.receivedByReceiverName})` : ''}.`,
        'success',
      );
      invalidateVineCaches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to approve handover.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth || !rejectTarget || busyId === rejectTarget.id) return;
    setBusyId(rejectTarget.id);
    try {
      await rejectVineSent(adminAuth, rejectTarget.id, rejectReason.trim() || undefined);
      setRejectTarget(null);
      setRejectReason('');
      showToast('Reverted back to Received at Hub.', 'success');
      invalidateVineCaches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to revert parcel.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  const openDeleteItemModal = (item: VineExpectedItem) => {
    setMenuOpenId(null);
    setDeleteLogTarget(null);
    setDeleteItemTarget(item);
    setDeleteReason('');
    setDeleteHideProduct(Boolean(item.publishedProductId));
    setDeleteConfirmText('');
    setDeleteConfirmChecked(false);
  };

  const openDeleteLogModal = (log: VineUnknownLog) => {
    setDeleteItemTarget(null);
    setDeleteLogTarget(log);
    setDeleteReason('');
    setDeleteHideProduct(false);
    setDeleteConfirmText('');
    setDeleteConfirmChecked(false);
  };

  const closeDeleteModal = () => {
    if (deleting) return;
    setDeleteItemTarget(null);
    setDeleteLogTarget(null);
    setDeleteConfirmText('');
    setDeleteConfirmChecked(false);
  };

  const isDeleteConfirmed =
    deleteConfirmChecked || deleteConfirmText.trim().toUpperCase() === 'DELETE';

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth || !isDeleteConfirmed || deleting) return;
    setDeleting(true);
    try {
      if (deleteItemTarget) {
        await deleteVineItem(adminAuth, deleteItemTarget.id, {
          confirm: true,
          hideProduct: deleteHideProduct,
        });
        showToast('Vine item deleted.', 'success');
      } else if (deleteLogTarget) {
        await deleteVineLog(adminAuth, deleteLogTarget.id, true);
        showToast('Unknown log deleted.', 'success');
      }
      closeDeleteModal();
      invalidateVineCaches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to delete entry.',
        'danger',
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleManualImageFile = useCallback(
    async (file: File | null) => {
      if (!file || !adminAuth || manualUploadingImg) return;
      if (!isAllowedImageMime(file.type)) {
        showToast('Only PNG, JPG, or WebP images are supported.', 'danger');
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        showToast('Image is too large (max 15 MB before compression).', 'danger');
        return;
      }
      setManualUploadingImg(true);
      try {
        const compressed = await compressUploadImage(file);
        const uploaded = await uploadVineImage(adminAuth, compressed);
        setManualImageUrl(uploaded.url || uploaded.imageUrl);
        showToast('Product image uploaded ✓', 'success');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Failed to upload image.',
          'danger',
        );
      } finally {
        setManualUploadingImg(false);
      }
    },
    [adminAuth, manualUploadingImg, showToast],
  );

  useImagePaste(
    (file) => {
      void handleManualImageFile(file);
    },
    { enabled: activeTab === 'ADD' && !editTarget && Boolean(adminAuth) },
  );

  const openEditItemModal = (item: VineExpectedItem) => {
    setMenuOpenId(null);
    setEditTarget(item);
    setEditTitle(item.productTitle || '');
    setEditTrackingId(item.trackingId || '');
    setEditImageUrl(item.productImageUrl || '');
    setEditOrderDate(item.orderDate || '');
    setEditExpectedDate(item.expectedDate || '');
    setEditAvailable(String(item.available ?? 1));
    setEditCategory(item.category || 'Other');
    setEditPricingMode(
      item.pricingMode?.toUpperCase() === 'FIXED' ? 'FIXED' : 'REQUEST',
    );
    setEditSellingPrice(
      item.sellingPrice && item.sellingPrice > 0 ? String(item.sellingPrice) : '',
    );
    setEditMrp(item.mrp && item.mrp > 0 ? String(item.mrp) : '');
    setEditDescription(item.description || '');
    setEditRecipient(item.recipient || '');
  };

  const handleEditImageFile = useCallback(
    async (file: File | null) => {
      if (!file || !adminAuth || editUploadingImg) return;
      if (!isAllowedImageMime(file.type)) {
        showToast('Only PNG, JPG, or WebP images are supported.', 'danger');
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        showToast('Image is too large (max 15 MB before compression).', 'danger');
        return;
      }
      setEditUploadingImg(true);
      try {
        const compressed = await compressUploadImage(file);
        const uploaded = await uploadVineImage(adminAuth, compressed);
        setEditImageUrl(uploaded.url || uploaded.imageUrl);
        showToast('Image uploaded ✓', 'success');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Failed to upload image.',
          'danger',
        );
      } finally {
        setEditUploadingImg(false);
      }
    },
    [adminAuth, editUploadingImg, showToast],
  );

  useImagePaste(
    (file) => {
      void handleEditImageFile(file);
    },
    { enabled: Boolean(editTarget) && Boolean(adminAuth) },
  );

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth || !editTarget || savingEdit) return;
    if (!editTitle.trim()) {
      showToast('Product Name is required.', 'danger');
      return;
    }
    const sellingNum = Number(editSellingPrice);
    const mrpNum = Number(editMrp);
    const qtyNum = Number(editAvailable);
    if (
      editPricingMode === 'FIXED' &&
      (!Number.isFinite(sellingNum) || sellingNum <= 0)
    ) {
      showToast('Selling price (> 0) is required for Direct Buy mode.', 'danger');
      return;
    }
    setSavingEdit(true);
    try {
      await updateVineExpectedItem(adminAuth, editTarget.id, {
        productTitle: editTitle.trim(),
        trackingId: editTrackingId.trim() || null,
        productImageUrl: editImageUrl.trim() || null,
        orderDate: editOrderDate.trim() || null,
        expectedDate: editExpectedDate.trim() || null,
        available: Number.isFinite(qtyNum) && qtyNum >= 1 ? Math.floor(qtyNum) : 1,
        category: editCategory.trim() || 'Other',
        pricingMode: editPricingMode,
        sellingPrice:
          editPricingMode === 'FIXED' && Number.isFinite(sellingNum) && sellingNum > 0
            ? sellingNum
            : null,
        mrp:
          editPricingMode === 'FIXED' && Number.isFinite(mrpNum) && mrpNum > 0
            ? mrpNum
            : null,
        description: editDescription.trim() || null,
        recipient: editRecipient.trim() || null,
      });
      setEditTarget(null);
      showToast('Parcel updated ✓', 'success');
      invalidateVineCaches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to update parcel.',
        'danger',
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCopyImage = useCallback(
    async (rawUrl: string | null) => {
      const url = (rawUrl ?? '').trim();
      if (!url || copyingImageUrl === url) return;
      setCopyingImageUrl(url);
      const copyUrlFallback = async () => {
        try {
          await navigator.clipboard.writeText(url);
          showToast('Image URL copied (fallback) ✓', 'success');
        } catch {
          showToast('Could not access clipboard.', 'danger');
        }
      };
      try {
        if (
          typeof ClipboardItem === 'undefined' ||
          !navigator.clipboard?.write
        ) {
          await copyUrlFallback();
          return;
        }
        const candidates = [
          url,
          `${API_BASE_URL}/api/fixed-catalog/image-proxy?url=${encodeURIComponent(url)}`,
        ];
        let blob: Blob | null = null;
        for (const candidate of candidates) {
          try {
            const res = await fetch(candidate);
            if (!res.ok) continue;
            const fetched = await res.blob();
            if (fetched.type.startsWith('image/')) {
              blob = fetched;
              break;
            }
          } catch {
            // Try proxy fallback on CORS/network failure
          }
        }
        if (!blob) {
          await copyUrlFallback();
          return;
        }
        // Convert to PNG blob so ClipboardItem works reliably across Chromium/Safari
        let pngBlob: Blob = blob;
        if (blob.type !== 'image/png') {
          const objectUrl = URL.createObjectURL(blob);
          try {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            await new Promise<void>((resolve, reject) => {
              img.onload = () => resolve();
              img.onerror = () => reject(new Error('Image decode failed'));
              img.src = objectUrl;
            });
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width || 1;
            canvas.height = img.naturalHeight || img.height || 1;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas unavailable');
            ctx.drawImage(img, 0, 0);
            pngBlob = await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob(
                (out) => (out ? resolve(out) : reject(new Error('PNG encode failed'))),
                'image/png',
              );
            });
          } finally {
            URL.revokeObjectURL(objectUrl);
          }
        }
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': pngBlob }),
        ]);
        showToast('Image copied ✓ — paste with Ctrl+V', 'success');
      } catch {
        await copyUrlFallback();
      } finally {
        setCopyingImageUrl(null);
      }
    },
    [copyingImageUrl, showToast],
  );

  const handleManualAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth || manualSaving) return;
    if (!manualTitle.trim() || !manualTrackingId.trim()) {
      showToast('Product Name and Tracking ID are required.', 'danger');
      return;
    }
    const sellingNum = Number(manualSellingPrice);
    const mrpNum = Number(manualMrp);
    const stockNum = Number(manualAvailable);
    if (
      manualPricingMode === 'FIXED' &&
      (!Number.isFinite(sellingNum) || sellingNum <= 0)
    ) {
      showToast('Selling price (> 0) is required for Direct Buy mode.', 'danger');
      return;
    }
    setManualSaving(true);
    try {
      await createManualVineItem(adminAuth, {
        productTitle: manualTitle.trim(),
        trackingId: manualTrackingId.trim(),
        productImageUrl: manualImageUrl.trim() || null,
        category: manualCategory.trim() || 'Other',
        pricingMode: manualPricingMode,
        sellingPrice:
          manualPricingMode === 'FIXED' && Number.isFinite(sellingNum) && sellingNum > 0
            ? sellingNum
            : null,
        mrp:
          manualPricingMode === 'FIXED' && Number.isFinite(mrpNum) && mrpNum > 0
            ? mrpNum
            : null,
        available:
          Number.isFinite(stockNum) && stockNum >= 1 ? Math.floor(stockNum) : 1,
        description: manualDescription.trim() || null,
        expectedDate: manualExpectedDate.trim() || null,
        note: manualNote.trim() || null,
      });
      setManualTitle('');
      setManualTrackingId('');
      setManualImageUrl('');
      setManualCategory('Other');
      setManualPricingMode('REQUEST');
      setManualSellingPrice('');
      setManualMrp('');
      setManualAvailable('1');
      setManualDescription('');
      setManualExpectedDate('');
      setManualNote('');
      showToast('Parcel added to Shared Pending pool ✓', 'success');
      invalidateVineCaches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to add parcel.',
        'danger',
      );
    } finally {
      setManualSaving(false);
    }
  };

  const openLinkTrackingModal = (product: VineFixedProductItem) => {
    setLinkTarget(product);
    setLinkTrackingId('');
    setLinkExpectedDate('');
  };

  const handleLinkTrackingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth || !linkTarget || linkingTracking) return;
    if (!linkTrackingId.trim()) {
      showToast('Tracking ID / Barcode is required.', 'danger');
      return;
    }
    setLinkingTracking(true);
    try {
      await linkVineTrackingToProduct(adminAuth, {
        productId: linkTarget.id,
        trackingId: linkTrackingId.trim(),
        expectedDate: linkExpectedDate.trim() || null,
      });
      setLinkTarget(null);
      setLinkTrackingId('');
      setLinkExpectedDate('');
      showToast('Tracking ID linked to Fixed Store product ✓', 'success');
      invalidateVineCaches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to link tracking ID.',
        'danger',
      );
    } finally {
      setLinkingTracking(false);
    }
  };

  const openMarkSoldModal = (product: VineFixedProductItem | null) => {
    setSaleProduct(product);
    setSaleProductName(product?.name ?? '');
    setSaleAmount(
      product && product.offerPrice > 0 ? String(product.offerPrice) : '',
    );
    setSaleBuyerName('');
    setSaleBuyerPhone('');
    setSaleQuantity('1');
    setSaleDate(todayDateInput());
    setSaleNote('');
    setSaleModalOpen(true);
  };

  const handleMarkSoldSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth || savingSale) return;
    const amountNum = Number(saleAmount);
    const qtyNum = Number(saleQuantity);
    if (!saleProduct && !saleProductName.trim()) {
      showToast('Product name is required.', 'danger');
      return;
    }
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      showToast('Enter a valid sale amount (> 0).', 'danger');
      return;
    }
    if (!saleBuyerName.trim()) {
      showToast('Buyer name is required.', 'danger');
      return;
    }
    setSavingSale(true);
    try {
      await markVineFixedSold(adminAuth, {
        productId: saleProduct?.id ?? null,
        productName: (saleProduct?.name ?? saleProductName).trim(),
        amount: amountNum,
        buyerName: saleBuyerName.trim(),
        buyerPhone: saleBuyerPhone.trim() || null,
        quantity: Number.isFinite(qtyNum) && qtyNum >= 1 ? Math.floor(qtyNum) : 1,
        soldAt: saleDate || undefined,
        note: saleNote.trim() || null,
      });
      setSaleModalOpen(false);
      setSaleProduct(null);
      showToast('Fixed Store sale recorded ✓', 'success');
      invalidateVineCaches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to record sale.',
        'danger',
      );
    } finally {
      setSavingSale(false);
    }
  };

  const handleBulkAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth || bulkSaving) return;
    if (!bulkText.trim()) {
      showToast('Paste at least one line to bulk add.', 'danger');
      return;
    }
    setBulkSaving(true);
    setBulkReport(null);
    try {
      const res = await createBulkManualVineItems(adminAuth, bulkText);
      setBulkReport({
        created: res.created,
        skipped: res.skipped,
        errors: res.errors,
      });
      if (res.created > 0) {
        setBulkText('');
        invalidateVineCaches();
      }
      showToast(
        `Bulk import done: ${res.created} added, ${res.skipped} skipped.`,
        res.errors.length > 0 && res.created === 0 ? 'danger' : 'success',
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Bulk import failed.',
        'danger',
      );
    } finally {
      setBulkSaving(false);
    }
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth || !assignTarget || assigning) return;
    if (!assignTitle.trim()) {
      showToast('Product Title is required.', 'danger');
      return;
    }
    setAssigning(true);
    try {
      await assignVineUnknownLog(adminAuth, assignTarget.id, {
        assignedToName: assignPersonName.trim() || undefined,
        trackingId: assignTrackingId.trim() || undefined,
        orderNumber: assignOrderNo.trim() || undefined,
        productTitle: assignTitle.trim(),
        amwb: assignAmwb.trim() || undefined,
        markReceived: assignMarkReceived,
      });
      setAssignTarget(null);
      setAssignPersonName('');
      setAssignTrackingId('');
      setAssignOrderNo('');
      setAssignTitle('');
      setAssignAmwb('');
      showToast('Unknown parcel converted to Vine Hub.', 'success');
      invalidateVineCaches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to convert parcel.',
        'danger',
      );
    } finally {
      setAssigning(false);
    }
  };

  const handleSaveReceiver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth || savingReceiver) return;
    if (newReceiverName.trim().length < 2 || newReceiverPin.trim().length < 3) {
      showToast('Enter receiver name and a PIN (min 3 characters).', 'danger');
      return;
    }
    setSavingReceiver(true);
    try {
      await upsertVineReceiver(adminAuth, {
        name: newReceiverName.trim(),
        pin: newReceiverPin.trim(),
        linkedMediatorName: newReceiverMediatorName.trim() || null,
        linkedMediatorId: newReceiverMediatorId.trim() || null,
        isActive: true,
      });
      setNewReceiverName('');
      setNewReceiverPin('');
      setNewReceiverMediatorName('');
      setNewReceiverMediatorId('');
      showToast('Receiver saved.', 'success');
      void refetchReceivers();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to save receiver.',
        'danger',
      );
    } finally {
      setSavingReceiver(false);
    }
  };

  const handleResetPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth || !resetPinTarget || resettingPin) return;
    if (resetPinValue.trim().length < 3) {
      showToast('New PIN must be at least 3 characters.', 'danger');
      return;
    }
    setResettingPin(true);
    try {
      await resetVineReceiverPin(adminAuth, resetPinTarget.id, resetPinValue.trim());
      setResetPinTarget(null);
      setResetPinValue('');
      showToast(`PIN reset for ${resetPinTarget.name}.`, 'success');
      void refetchReceivers();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to reset PIN.',
        'danger',
      );
    } finally {
      setResettingPin(false);
    }
  };

  const handleDisableReceiver = async (r: VineReceiverProfile) => {
    if (!adminAuth || busyId === r.id) return;
    setBusyId(r.id);
    try {
      await disableVineReceiver(adminAuth, r.id);
      showToast(`${r.name} disabled.`, 'success');
      void refetchReceivers();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to disable receiver.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  if (!embeddedInAdminShell && authUser?.role === 'admin') {
    return <Navigate to="/admin/vine" replace />;
  }

  if (!embeddedInAdminShell && !pin) {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center px-6 py-10">
        <Card className="w-full max-w-sm p-6 flex flex-col gap-5">
          <div className="flex flex-col items-center gap-2 text-center">
            <Logo size="md" />
            <h1 className="sv-h2 text-ink m-0">Vine Hub Admin Gate</h1>
            <p className="sv-label text-ink-secondary m-0">
              Manage sealed deliveries, handover approvals &amp; Fixed Store publishing.
            </p>
          </div>
          <form onSubmit={handlePinSubmit} className="flex flex-col gap-3">
            <Input
              type="password"
              inputMode="numeric"
              label="Admin PIN"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="Enter Admin PIN"
              leftIcon={<Lock className="w-4 h-4" aria-hidden="true" />}
              error={pinError ?? undefined}
              autoFocus
            />
            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={pinChecking}
              className="min-h-13"
            >
              Unlock Vine Admin
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  const counters = data?.counters ?? {
    inDelivery: 0,
    receivedAtHub: 0,
    sentPendingApproval: 0,
    completed: 0,
    handedOver: 0,
    unknown: 0,
  };
  const unknownLogs = data?.unknownLogs ?? [];

  const fadeProps = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };

  const mainContent = (
    <div className="flex flex-col gap-5 pb-20 md:pb-6">
      {embeddedInAdminShell && (
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Package className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
              <h1 className="sv-h1 text-ink m-0">Vine Hub</h1>
              <Chip tone="info">Shared Pool</Chip>
            </div>
            <p className="sv-label text-ink-secondary m-0">
              Manually add expected parcels + Tracking IDs, approve handovers, manage receiver PINs &amp; track deliveries.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => selectTab('ADD')}
              leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
            >
              Add Parcel
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={exportingPdf}
              onClick={() => void handleDownloadPdf()}
              leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
            >
              Download PDF
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={isFetching}
              onClick={() => {
                resetPagination();
                void refetch();
              }}
              aria-label="Refresh Vine Hub list"
              leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
            >
              Refresh
            </Button>
            <Link
              to="/vine-scan-receiver"
              target="_blank"
              rel="noopener noreferrer"
              className="sv-btn sv-btn--ghost sv-btn--sm no-underline inline-flex items-center gap-1"
            >
              <span>Receiver Page</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </header>
      )}

        {/* Top KPI Counters */}
        <section
          aria-label="Vine Hub summary counters"
          className="grid grid-cols-2 lg:grid-cols-5 gap-3"
        >
          {[
            { label: 'Pending', value: counters.inDelivery, tone: 'danger' as const, tab: 'EXPECTED' as AdminTab },
            { label: 'Received at Hub', value: counters.receivedAtHub, tone: 'success' as const, tab: 'RECEIVED' as AdminTab },
            { label: 'Sent (Pending)', value: counters.sentPendingApproval, tone: 'warning' as const, tab: 'SENT' as AdminTab },
            { label: 'Completed', value: counters.completed, tone: 'neutral' as const, tab: 'COMPLETED' as AdminTab },
            { label: 'Unknown', value: counters.unknown, tone: 'warning' as const, tab: 'UNKNOWN' as AdminTab },
          ].map((stat) => (
            <button
              key={stat.label}
              type="button"
              onClick={() => selectTab(stat.tab)}
              className="text-left border-0 bg-transparent p-0 cursor-pointer"
            >
              <Card className="p-4 flex flex-col gap-1.5 h-full">
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-micro text-ink-secondary">{stat.label}</span>
                  <Chip tone={stat.tone}>{stat.value}</Chip>
                </div>
                <span className="sv-h1 font-bold text-ink tabular-nums">
                  {stat.value}
                </span>
              </Card>
            </button>
          ))}
        </section>

        <p className="sv-label text-ink-secondary px-1">
          Order Sync updates delivery details only and never removes or resets Received, Sent, or Completed orders.
        </p>

        {/* Tabs */}
        <nav
          aria-label="Vine shipment status tabs"
          className="sv-filter-strip flex items-center gap-2 overflow-x-auto pb-1"
        >
          {STATUS_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectTab(tab.id)}
                aria-pressed={active}
                className={`sv-chip shrink-0 cursor-pointer min-h-11 px-4 ${
                  active ? 'sv-chip--success' : 'sv-chip--neutral'
                }`.trim()}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* All Vine Ledger Tab */}
        {activeTab === 'LEDGER' && adminAuth && (
          <VineLedgerTab
            adminAuth={adminAuth}
            authKey={authKey}
            receivers={(receiverSummaryData?.receiversSummary ?? [])
              .filter((r) => r.key !== 'NIRMAL_ADDRESS')
              .map((r) => r.name)}
            onSelectItem={openEditItemModal}
          />
        )}

        {/* Add Parcel Tab (Single + Bulk Manual Entry) */}
        {activeTab === 'ADD' && (
          <section aria-label="Add expected Vine parcels manually" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-4 sm:p-5 flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <Plus className="w-5 h-5 text-accent" aria-hidden="true" />
                <h2 className="sv-h2 text-ink m-0">Add Single Parcel</h2>
              </div>
              <form onSubmit={(e) => void handleManualAddSubmit(e)} className="flex flex-col gap-3">
                <Input
                  type="text"
                  label="Product Name *"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="Full product name"
                  required
                />
                <Input
                  type="text"
                  label="Tracking ID / Barcode *"
                  value={manualTrackingId}
                  onChange={(e) => setManualTrackingId(e.target.value.toUpperCase())}
                  placeholder="e.g. 376272876524 or TBA123456789"
                  required
                />
                <p className="sv-micro text-ink-secondary m-0">
                  Shared pool — visible to all receivers until the first receiver scans &amp; claims it.
                </p>

                <div className="flex flex-col gap-1.5">
                  <span className="sv-label text-ink">Product Image (Optional)</span>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <label className="sv-btn sv-btn--secondary sv-btn--sm inline-flex items-center gap-1.5 cursor-pointer shrink-0 min-h-11">
                      <Upload className="w-4 h-4" aria-hidden="true" />
                      <span>{manualUploadingImg ? 'Uploading…' : 'Upload Photo'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        disabled={manualUploadingImg}
                        onChange={(e) => {
                          const f = e.target.files?.[0] ?? null;
                          e.target.value = '';
                          void handleManualImageFile(f);
                        }}
                      />
                    </label>
                    <div className="flex-1 min-w-0">
                      <Input
                        type="url"
                        value={manualImageUrl}
                        onChange={(e) => setManualImageUrl(e.target.value)}
                        placeholder="https://... (optional)"
                        aria-label="Product image URL"
                      />
                    </div>
                  </div>
                  <p className="sv-micro text-ink-secondary m-0 inline-flex items-center gap-1.5">
                    <ClipboardPaste className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>or press Ctrl+V (Cmd+V) to paste a screenshot</span>
                  </p>
                  {manualImageUrl && (
                    <div className="flex items-center gap-2 pt-1">
                      <img
                        src={manualImageUrl}
                        alt="Preview"
                        className="w-14 h-14 rounded-[var(--r-sm)] object-cover border border-line"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setManualImageUrl('')}
                      >
                        Remove
                      </Button>
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="manual-category-select" className="sv-label text-ink">
                    Category (Fixed Store)
                  </label>
                  <select
                    id="manual-category-select"
                    value={manualCategory}
                    onChange={(e) => setManualCategory(e.target.value)}
                    className="sv-input w-full min-h-11"
                  >
                    {categoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-2">
                  <span className="sv-label text-ink">Fixed Store Pricing Mode</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-pressed={manualPricingMode === 'REQUEST'}
                      onClick={() => setManualPricingMode('REQUEST')}
                      className={`sv-chip cursor-pointer min-h-11 justify-center px-3 ${
                        manualPricingMode === 'REQUEST' ? 'sv-chip--info' : 'sv-chip--neutral'
                      }`}
                    >
                      Price on Request
                    </button>
                    <button
                      type="button"
                      aria-pressed={manualPricingMode === 'FIXED'}
                      onClick={() => setManualPricingMode('FIXED')}
                      className={`sv-chip cursor-pointer min-h-11 justify-center px-3 ${
                        manualPricingMode === 'FIXED' ? 'sv-chip--success' : 'sv-chip--neutral'
                      }`}
                    >
                      Direct Buy (Fixed Price)
                    </button>
                  </div>
                </div>

                {manualPricingMode === 'FIXED' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="1"
                      label="Selling Price (₹) *"
                      value={manualSellingPrice}
                      onChange={(e) => setManualSellingPrice(e.target.value)}
                      placeholder="e.g. 999"
                      required
                    />
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      label="MRP (₹) (Optional)"
                      value={manualMrp}
                      onChange={(e) => setManualMrp(e.target.value)}
                      placeholder="e.g. 1999"
                    />
                    <Input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      label="Stock"
                      value={manualAvailable}
                      onChange={(e) => setManualAvailable(e.target.value)}
                      placeholder="1"
                    />
                  </div>
                ) : (
                  <div className="w-full sm:w-40">
                    <Input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      label="Stock"
                      value={manualAvailable}
                      onChange={(e) => setManualAvailable(e.target.value)}
                      placeholder="1"
                    />
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="manual-description-textarea" className="sv-label text-ink">
                    Product Description / Details (Optional)
                  </label>
                  <textarea
                    id="manual-description-textarea"
                    value={manualDescription}
                    onChange={(e) => setManualDescription(e.target.value)}
                    rows={3}
                    placeholder="Key specs, condition, warranty or box details shown on Fixed Store"
                    className="w-full rounded-[var(--r-sm)] border border-line bg-surface p-3 sv-label text-ink resize-y focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    type="text"
                    label="Expected Date (Optional)"
                    value={manualExpectedDate}
                    onChange={(e) => setManualExpectedDate(e.target.value)}
                    placeholder="e.g. 28 Dec 2026"
                  />
                  <Input
                    type="text"
                    label="Note (Optional)"
                    value={manualNote}
                    onChange={(e) => setManualNote(e.target.value)}
                    placeholder="Size, box color, address hint"
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={manualSaving}
                  disabled={manualUploadingImg}
                  leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                  className="min-h-12 mt-1"
                >
                  Add Item
                </Button>
              </form>
            </Card>

            <Card className="p-4 sm:p-5 flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <Package className="w-5 h-5 text-accent" aria-hidden="true" />
                <h2 className="sv-h2 text-ink m-0">Bulk Paste Parcels</h2>
              </div>
              <p className="sv-label text-ink-secondary m-0">
                One per line: <code>Product Name | Tracking ID | Expected Date (optional)</code>. Tab-separated sheets also work.
              </p>
              <form onSubmit={(e) => void handleBulkAddSubmit(e)} className="flex flex-col gap-3 flex-1">
                <textarea
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  rows={8}
                  placeholder={`Wireless Earbuds | 376272876524 | 28 Dec\nSmart Watch | TBA99887766 | 29 Dec`}
                  aria-label="Bulk paste parcels"
                  className="w-full rounded-[var(--r-sm)] border border-line bg-surface p-3 sv-label text-ink resize-y focus:outline-none"
                />
                {bulkReport && (
                  <div
                    className="p-3 rounded-[var(--r-sm)] border border-line flex flex-col gap-1.5"
                    style={{ backgroundColor: 'var(--info-soft)' }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip tone="success">{bulkReport.created} added</Chip>
                      <Chip tone="neutral">{bulkReport.skipped} skipped</Chip>
                      {bulkReport.errors.length > 0 && (
                        <Chip tone="danger">{bulkReport.errors.length} errors</Chip>
                      )}
                    </div>
                    {bulkReport.errors.length > 0 && (
                      <ul className="m-0 pl-4 sv-micro text-danger">
                        {bulkReport.errors.slice(0, 8).map((errLine, i) => (
                          <li key={i}>{errLine}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={bulkSaving}
                  className="min-h-12 mt-auto"
                >
                  Bulk Add
                </Button>
              </form>
            </Card>
          </section>
        )}

        {/* Holder Dropdown + Date Filter + Search (for item tabs) */}
        {!isNonItemTab(activeTab) && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <label className="sv-label text-ink-secondary inline-flex items-center gap-2">
                  <span>Holder:</span>
                  <select
                    aria-label="Filter by holder"
                    value={holderFilter}
                    onChange={(e) => {
                      setHolderFilter(e.target.value);
                      resetPagination();
                    }}
                    className="sv-input min-h-10 py-1.5 px-3"
                  >
                    <option value="ALL">All Holders</option>
                    {holderOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="w-full sm:w-80">
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    resetPagination();
                  }}
                  onClear={() => {
                    setSearch('');
                    resetPagination();
                  }}
                  placeholder="Search order #, AMWB, tracking, recipient"
                  aria-label="Search Vine Hub records"
                  leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <div className="w-40">
                <Input
                  type="date"
                  label="From Date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </div>
              <div className="w-40">
                <Input
                  type="date"
                  label="To Date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </div>
              {(dateFrom || dateTo) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="min-h-10"
                >
                  Clear Dates
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Item Tabs Content */}
        {!isNonItemTab(activeTab) &&
          (isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-busy="true">
              {[0, 1, 2, 3].map((idx) => (
                <Card key={idx} className="p-4 flex gap-3">
                  <Skeleton variant="card" className="w-20 h-20 shrink-0" />
                  <div className="flex-1 flex flex-col gap-2">
                    <Skeleton variant="heading" />
                    <Skeleton variant="text" />
                  </div>
                </Card>
              ))}
            </div>
          ) : isError ? (
            <EmptyState
              title="Unable to load Vine Hub records"
              description={
                error instanceof Error ? error.message : 'Please retry loading.'
              }
              action={{
                label: 'Retry',
                onClick: () => void refetch(),
              }}
            />
          ) : items.length === 0 ? (
            <EmptyState
              title="No parcels in this view"
              description="Add a parcel manually with its Tracking ID or adjust your filters."
              action={
                activeTab === 'EXPECTED'
                  ? { label: 'Add Parcel', onClick: () => selectTab('ADD') }
                  : undefined
              }
            />
          ) : (
            (() => {
              const renderAdminParcelCard = (
                item: VineExpectedItem,
                idx: number,
                variant: ExpectedSectionVariant = 'default',
              ) => {
                const isBusy = busyId === item.id;
                const isPublished = Boolean(item.publishedProductId);
                const isCompleted =
                  item.status === 'COMPLETED' || item.status === 'HANDED_OVER';
                const deliveredBadge =
                  variant === 'delivered'
                    ? getDeliveredBadgeLabel(item.expectedDate)
                    : null;
                const urgentBadge =
                  variant === 'today' || variant === 'tomorrow'
                    ? getUrgentEtaBadge(item.expectedDate)
                    : null;
                const accentBorderColor =
                  variant === 'delivered'
                    ? 'var(--success)'
                    : variant === 'today'
                      ? 'var(--danger)'
                      : variant === 'tomorrow'
                        ? 'var(--warning)'
                        : undefined;
                const cardBg =
                  variant === 'today'
                    ? 'var(--danger-soft)'
                    : variant === 'tomorrow'
                      ? 'var(--warning-soft)'
                      : undefined;

                return (
                  <motion.div
                    key={item.id}
                    {...fadeProps}
                    transition={{
                      duration: 0.2,
                      delay: shouldReduceMotion ? 0 : Math.min(idx, 10) * 0.025,
                    }}
                  >
                    <Card
                      className={`p-4 flex flex-col sm:flex-row gap-4 relative ${
                        accentBorderColor ? 'border-l-4' : ''
                      }`.trim()}
                      style={{
                        borderLeftColor: accentBorderColor,
                        backgroundColor: cardBg,
                      }}
                    >
                      <AdminParcelThumb
                        src={item.productImageUrl}
                        alt={item.productTitle}
                      />

                      <div className="flex-1 min-w-0 flex flex-col gap-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {(deliveredBadge || urgentBadge) && (
                              <Chip
                                tone={
                                  variant === 'delivered'
                                    ? 'success'
                                    : variant === 'today'
                                      ? 'danger'
                                      : 'warning'
                                }
                              >
                                {deliveredBadge || urgentBadge}
                              </Chip>
                            )}
                            <Chip tone={item.status === 'EXPECTED' ? 'warning' : 'purple'}>
                              {item.status === 'EXPECTED'
                                ? 'Unclaimed'
                                : item.receivedByReceiverName || 'Claimed'}
                            </Chip>
                            <Chip
                              tone={
                                item.status === 'RECEIVED'
                                  ? 'success'
                                  : item.status === 'SENT'
                                    ? 'warning'
                                    : isCompleted
                                      ? 'neutral'
                                      : 'danger'
                              }
                            >
                              {item.status === 'RECEIVED'
                                ? 'Received at Hub'
                                : item.status === 'SENT'
                                  ? 'Sent (Pending Approval)'
                                  : isCompleted
                                    ? 'Completed'
                                    : 'Pending'}
                            </Chip>
                            {item.sourceAccountDisplay && (
                              <Chip tone="info">{item.sourceAccountDisplay}</Chip>
                            )}
                            {item.manualEntry && (
                              <Chip tone="neutral">Manual</Chip>
                            )}
                            {item.linkedProductId && (
                              <Chip tone="info">Linked Product</Chip>
                            )}
                            {((item.bundleCount ?? 1) > 1 || (item.bundledItems?.length ?? 0) > 1) && (
                              <Chip tone="purple">
                                *{Math.max(item.bundleCount ?? 1, item.bundledItems?.length ?? 0)}{' '}
                                · {Math.max(item.bundleCount ?? 1, item.bundledItems?.length ?? 0)} PRODUCTS IN THIS PARCEL
                              </Chip>
                            )}
                            {isPublished && (
                              <Chip tone={item.status === 'RECEIVED' ? 'purple' : 'neutral'}>
                                {item.status === 'RECEIVED'
                                  ? item.autoPublished
                                    ? 'Auto-published ✓'
                                    : 'Published ✓'
                                  : 'Hidden on handover'}
                              </Chip>
                            )}
                          </div>

                          <div className="relative">
                            <button
                              type="button"
                              className="sv-icon-btn"
                              aria-label={`More actions for ${item.trackingId || item.orderNumber || item.productTitle}`}
                              onClick={() =>
                                setMenuOpenId((prev) =>
                                  prev === item.id ? null : item.id,
                                )
                              }
                            >
                              <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                            </button>
                            {menuOpenId === item.id && (
                              <Card className="absolute right-0 top-full mt-1 z-20 p-1.5 min-w-36 shadow-lg flex flex-col gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => openEditItemModal(item)}
                                  className="w-full flex items-center gap-2 px-3 py-2 rounded-[var(--r-sm)] border-0 bg-transparent text-ink sv-label font-medium cursor-pointer"
                                >
                                  <Pencil className="w-4 h-4 shrink-0" aria-hidden="true" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openDeleteItemModal(item)}
                                  className="w-full flex items-center gap-2 px-3 py-2 rounded-[var(--r-sm)] border-0 bg-transparent text-danger sv-label font-medium cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                                  <span>Delete</span>
                                </button>
                              </Card>
                            )}
                          </div>
                        </div>

                        <h2
                          className={`sv-body ${
                            variant === 'today' ? 'font-bold' : 'font-semibold'
                          } text-ink m-0`.trim()}
                        >
                          {item.productTitle}
                        </h2>

                        {((item.bundleCount ?? 1) > 1 || (item.bundledItems?.length ?? 0) > 1) &&
                          (item.bundledItems ?? []).length > 0 && (
                            <div
                              className="p-2.5 rounded-[var(--r-sm)] border border-line flex flex-col gap-2"
                              style={{ backgroundColor: 'var(--info-soft)' }}
                            >
                              <span className="sv-micro font-semibold text-ink">
                                {Math.max(item.bundleCount ?? 1, item.bundledItems?.length ?? 0)} products inside this parcel
                              </span>
                              {(item.bundledItems ?? []).map((bi, bIdx) => (
                                <div
                                  key={`${bi.orderNumber || bIdx}-${bIdx}`}
                                  className="flex items-center gap-2 min-w-0"
                                >
                                  {bi.productImageUrl ? (
                                    <img
                                      src={bi.productImageUrl}
                                      alt={bi.productTitle}
                                      referrerPolicy="no-referrer"
                                      className="w-9 h-9 rounded-[var(--r-sm)] object-cover border border-line bg-canvas shrink-0"
                                    />
                                  ) : (
                                    <div className="w-9 h-9 rounded-[var(--r-sm)] border border-line bg-surface flex items-center justify-center shrink-0">
                                      <span className="sv-micro font-bold text-ink-secondary">
                                        {(bi.productTitle || 'P').charAt(0).toUpperCase()}
                                      </span>
                                    </div>
                                  )}
                                  <div className="flex-1 min-w-0 flex flex-col">
                                    <span className="sv-micro font-medium text-ink line-clamp-1">
                                      {bi.productTitle}
                                    </span>
                                    <span className="sv-micro text-ink-secondary tabular-nums truncate">
                                      Qty: {bi.available ?? 1}
                                      {bi.orderNumber ? ` · ${bi.orderNumber}` : ''}
                                      {bi.orderDate ? ` · Ordered: ${bi.orderDate}` : ''}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-ink-secondary">
                          {item.trackingId && (
                            <span className="sv-label tabular-nums text-ink-secondary">
                              Tracking: {renderTrackingBoldLast6(item.trackingId)}
                            </span>
                          )}
                          {item.pricingMode === 'FIXED' && (item.sellingPrice ?? 0) > 0 && (
                            <span className="sv-micro font-semibold text-accent tabular-nums">
                              Direct Buy: {formatINR(item.sellingPrice)}
                            </span>
                          )}
                          {item.category && (
                            <span className="sv-micro">
                              Category: {item.category}
                            </span>
                          )}
                          {item.linkedOrderNumbers ? (
                            <span className="sv-micro tabular-nums">
                              Orders: {item.linkedOrderNumbers}
                            </span>
                          ) : (
                            item.orderNumber &&
                            !item.orderNumber.startsWith('MANUAL-') && (
                              <span className="sv-micro tabular-nums">
                                Order: {item.orderNumber}
                              </span>
                            )
                          )}
                          {item.amwb && (
                            <span className="sv-micro tabular-nums">
                              AMWB: {item.amwb}
                            </span>
                          )}
                          {item.orderPlacedAt ? (
                            <span className="sv-micro tabular-nums">
                              Placed: {formatDateTime(item.orderPlacedAt)}
                            </span>
                          ) : item.orderDate ? (
                            <span className="sv-micro tabular-nums">
                              Ordered: {item.orderDate}
                            </span>
                          ) : null}
                          <span className="sv-micro tabular-nums">
                            Added: {formatDateTime(item.createdAt)}
                          </span>
                          {(item.shipToName || item.recipient) && (
                            <span className="sv-micro">
                              Ship-To: {item.shipToName || item.recipient}
                              {item.shipToAddress ? ` · ${item.shipToAddress}` : ''}
                            </span>
                          )}
                          {item.expectedDate && (
                            <span className="sv-micro">
                              Expected: {item.expectedDate}
                            </span>
                          )}
                          {item.linkedMediatorName && (
                            <Link
                              to="/admin/users"
                              className="sv-micro text-accent no-underline font-medium"
                            >
                              Linked Mediator: {item.linkedMediatorName}
                            </Link>
                          )}
                          {item.publishedProductId && (
                            <Link
                              to={`/admin/products/${item.publishedProductId}/edit`}
                              className="sv-micro text-accent no-underline font-medium tabular-nums"
                            >
                              Published to Fixed Store: Product #
                              {item.publishedProductId.slice(-6)} (Edit)
                            </Link>
                          )}
                          {item.receivedAt && (
                            <span className="sv-micro tabular-nums">
                              Received by {item.receivedByReceiverName || 'Receiver'} at{' '}
                              {formatDateTime(item.receivedAt)}
                            </span>
                          )}
                          {item.sentAt && (
                            <span className="sv-micro tabular-nums">
                              Sent by {item.sentByReceiverName || item.sentBy || 'Receiver'} at{' '}
                              {formatDateTime(item.sentAt)} → {formatHandover(item)}
                            </span>
                          )}
                          {item.approvedAt && (
                            <span className="sv-micro tabular-nums">
                              Approved by {item.approvedBy || 'Admin'} at{' '}
                              {formatDateTime(item.approvedAt)}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            leftIcon={<Pencil className="w-4 h-4" aria-hidden="true" />}
                            onClick={() => openEditItemModal(item)}
                          >
                            Edit
                          </Button>

                          {item.productImageUrl && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              loading={copyingImageUrl === item.productImageUrl}
                              leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                              onClick={() => void handleCopyImage(item.productImageUrl)}
                            >
                              Copy Image
                            </Button>
                          )}

                          {item.status === 'EXPECTED' && (
                            <span title="Available after Received">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled
                                leftIcon={<Sparkles className="w-4 h-4" aria-hidden="true" />}
                              >
                                Publish to Fixed Store
                              </Button>
                            </span>
                          )}

                          {item.status === 'RECEIVED' && !isPublished && (
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              loading={isBusy}
                              leftIcon={<Sparkles className="w-4 h-4" aria-hidden="true" />}
                              onClick={() => void handlePublish(item)}
                            >
                              Publish to Fixed Store
                            </Button>
                          )}

                          {item.status === 'RECEIVED' && isPublished && item.publishedProductId && (
                            <>
                              <Link
                                to={`/admin/products/${item.publishedProductId}/edit`}
                                className="sv-btn sv-btn--secondary sv-btn--sm no-underline inline-flex items-center gap-1.5"
                              >
                                <span>Edit Fixed Product</span>
                                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </Link>
                              <Link
                                to="/admin/fixed-catalog"
                                className="sv-btn sv-btn--ghost sv-btn--sm no-underline inline-flex items-center gap-1.5"
                              >
                                <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>View in Fixed Store</span>
                              </Link>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                loading={isBusy}
                                onClick={() => void handleUnpublish(item)}
                              >
                                Unpublish
                              </Button>
                            </>
                          )}

                          {item.status === 'RECEIVED' && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              loading={isBusy}
                              leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                              onClick={() => void handleAdminMarkSent(item)}
                            >
                              Mark Sent / Gone
                            </Button>
                          )}

                          {item.status === 'SENT' && (
                            <>
                              <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                loading={isBusy}
                                leftIcon={<CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
                                onClick={() => void handleApproveSent(item)}
                              >
                                Approve Handover ✓
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={isBusy}
                                leftIcon={<RotateCcw className="w-4 h-4" aria-hidden="true" />}
                                onClick={() => {
                                  setRejectTarget(item);
                                  setRejectReason('');
                                }}
                              >
                                Reject / Revert
                              </Button>
                            </>
                          )}

                          {isCompleted && item.publishedProductId && (
                            <Link
                              to={`/admin/products/${item.publishedProductId}/edit`}
                              className="sv-btn sv-btn--ghost sv-btn--sm no-underline inline-flex items-center gap-1"
                            >
                              <span>View Product</span>
                              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            </Link>
                          )}
                        </div>
                      </div>
                    </Card>
                  </motion.div>
                );
              };

              return (
                <>
                  {activeTab === 'EXPECTED' ? (
                    <div className="flex flex-col gap-5">
                      {expectedSections.deliveredPending.length > 0 && (
                        <section
                          aria-label="Delivered — Pending Receiver Scan"
                          className="rounded-[var(--r-md)] border p-3.5 flex flex-col gap-3 min-w-0"
                          style={{
                            backgroundColor: 'var(--success-soft)',
                            borderColor: 'var(--success)',
                          }}
                        >
                          <div className="flex flex-col gap-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <CheckCircle2
                                className="w-4 h-4 shrink-0"
                                style={{ color: 'var(--success)' }}
                                aria-hidden="true"
                              />
                              <h2 className="sv-label font-bold text-ink m-0">
                                Delivered — Pending Receiver Scan
                              </h2>
                              <Chip tone="success">
                                {expectedSections.deliveredPending.length}
                              </Chip>
                            </div>
                            <p className="sv-micro text-ink-secondary m-0">
                              Amazon says delivered — scan parcel to confirm receipt
                            </p>
                          </div>
                          <div className="flex flex-col gap-3">
                            {expectedSections.deliveredPending.map((item, idx) =>
                              renderAdminParcelCard(item, idx, 'delivered'),
                            )}
                          </div>
                        </section>
                      )}

                      {expectedSections.todayUrgent.length > 0 && (
                        <section
                          aria-label="Out for Delivery / Arriving Today"
                          className="flex flex-col gap-3 min-w-0"
                        >
                          <div className="flex flex-wrap items-center gap-2 px-1">
                            <h2 className="sv-body font-bold text-ink m-0">
                              Out for Delivery / Arriving Today
                            </h2>
                            <Chip tone="danger">
                              {expectedSections.todayUrgent.length}
                            </Chip>
                          </div>
                          <div className="flex flex-col gap-3">
                            {expectedSections.todayUrgent.map((item, idx) =>
                              renderAdminParcelCard(item, idx, 'today'),
                            )}
                          </div>
                        </section>
                      )}

                      {expectedSections.tomorrowUrgent.length > 0 && (
                        <section
                          aria-label="Arriving Tomorrow"
                          className="flex flex-col gap-3 min-w-0"
                        >
                          <div className="flex flex-wrap items-center gap-2 px-1">
                            <h2 className="sv-label font-bold text-ink m-0">
                              Arriving Tomorrow
                            </h2>
                            <Chip tone="warning">
                              {expectedSections.tomorrowUrgent.length}
                            </Chip>
                          </div>
                          <div className="flex flex-col gap-3">
                            {expectedSections.tomorrowUrgent.map((item, idx) =>
                              renderAdminParcelCard(item, idx, 'tomorrow'),
                            )}
                          </div>
                        </section>
                      )}

                      {expectedSections.upcoming.length > 0 && (
                        <section
                          aria-label="Upcoming Deliveries"
                          className="flex flex-col gap-3 min-w-0"
                        >
                          <div className="flex flex-wrap items-center gap-2 px-1">
                            <h2 className="sv-label font-semibold text-ink-secondary m-0">
                              Upcoming Deliveries
                            </h2>
                            <Chip tone="neutral">
                              {expectedSections.upcoming.length}
                            </Chip>
                          </div>
                          <div className="flex flex-col gap-3">
                            {expectedSections.upcoming.map((item, idx) =>
                              renderAdminParcelCard(item, idx, 'upcoming'),
                            )}
                          </div>
                        </section>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {items.map((item, idx) =>
                        renderAdminParcelCard(item, idx, 'default'),
                      )}
                    </div>
                  )}

                  {data?.hasMore && (
                    <div className="flex justify-center pt-1">
                      <Button
                        type="button"
                        variant="secondary"
                        loading={loadingOlder}
                        onClick={() => void handleLoadOlder()}
                      >
                        Load older items
                      </Button>
                    </div>
                  )}
                </>
              );
            })()
          ))}

        {/* Fixed Store Products Tab */}
        {activeTab === 'FIXED_PRODUCTS' && (
          <section aria-label="Fixed Store products" className="flex flex-col gap-4">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Store className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
                  <h2 className="sv-h2 text-ink m-0">
                    Fixed Store Products ({fixedProductsData?.total ?? 0})
                  </h2>
                </div>
                <div className="w-full sm:w-80">
                  <Input
                    type="search"
                    value={fixedSearch}
                    onChange={(e) => {
                      setFixedSearch(e.target.value);
                      setFixedExtra([]);
                      setFixedSkip(0);
                    }}
                    onClear={() => {
                      setFixedSearch('');
                      setFixedExtra([]);
                      setFixedSkip(0);
                    }}
                    placeholder="Search product or category"
                    aria-label="Search Fixed Store products"
                    leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
                  />
                </div>
              </div>

              <div className="sv-filter-strip flex items-center gap-2 overflow-x-auto pb-1">
                {FIXED_FILTER_OPTIONS.map((opt) => {
                  const active = fixedFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setFixedFilter(opt.id);
                        setFixedExtra([]);
                        setFixedSkip(0);
                      }}
                      className={`sv-chip shrink-0 cursor-pointer min-h-11 px-4 ${
                        active ? 'sv-chip--success' : 'sv-chip--neutral'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {fixedProductsLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3" aria-busy="true">
                {[0, 1, 2, 3].map((idx) => (
                  <Card key={idx} className="p-4 flex gap-3">
                    <Skeleton variant="card" className="w-24 h-24 shrink-0" />
                    <div className="flex-1 flex flex-col gap-2">
                      <Skeleton variant="heading" />
                      <Skeleton variant="text" />
                    </div>
                  </Card>
                ))}
              </div>
            ) : fixedProductsError ? (
              <EmptyState
                title="Unable to load Fixed Store products"
                description={
                  fixedProductsErrObj instanceof Error
                    ? fixedProductsErrObj.message
                    : 'Please retry.'
                }
                action={{ label: 'Retry', onClick: () => void refetchFixedProducts() }}
              />
            ) : fixedProductsList.length === 0 ? (
              <EmptyState
                title="No Fixed Store products found"
                description="Try another filter or add a new parcel with Fixed Store details."
                action={{ label: 'Add Parcel', onClick: () => selectTab('ADD') }}
              />
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {fixedProductsList.map((product, idx) => {
                    const isDirectPrice =
                      product.pricingMode?.toUpperCase() === 'FIXED' &&
                      product.offerPrice > 0;
                    const vLink = product.vineLink;
                    return (
                      <motion.div
                        key={product.id}
                        {...fadeProps}
                        transition={{
                          duration: 0.2,
                          delay: shouldReduceMotion ? 0 : Math.min(idx, 10) * 0.025,
                        }}
                      >
                        <Card className="p-4 flex flex-col sm:flex-row gap-4 h-full">
                          <AdminParcelThumb
                            src={product.imageUrl || null}
                            alt={product.name}
                          />
                          <div className="flex-1 min-w-0 flex flex-col gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Chip tone={product.isVisible ? 'success' : 'neutral'}>
                                {product.isVisible ? 'Active' : 'Hidden'}
                              </Chip>
                              <Chip tone="neutral">{product.category || 'Other'}</Chip>
                              {vLink && <Chip tone="info">Linked</Chip>}
                            </div>

                            <h3 className="sv-body font-semibold text-ink m-0 line-clamp-2">
                              {product.name}
                            </h3>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-secondary">
                              {isDirectPrice ? (
                                <span className="sv-label font-semibold text-ink tabular-nums">
                                  {formatINR(product.offerPrice)}
                                  {product.actualPrice > product.offerPrice && (
                                    <span className="ml-1.5 sv-micro line-through text-ink-secondary">
                                      {formatINR(product.actualPrice)}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="sv-label text-ink-secondary">
                                  Price on Request
                                </span>
                              )}
                              <span className="sv-micro tabular-nums">
                                Stock: {product.available}
                              </span>
                            </div>

                            {vLink && (
                              <div
                                className="p-2.5 rounded-[var(--r-sm)] border border-line flex flex-wrap items-center justify-between gap-2"
                                style={{ backgroundColor: 'var(--info-soft)' }}
                              >
                                <span className="sv-micro text-ink-secondary tabular-nums">
                                  Tracking:{' '}
                                  {vLink.trackingId
                                    ? renderTrackingBoldLast6(vLink.trackingId)
                                    : '—'}
                                  {vLink.receivedByReceiverName
                                    ? ` · ${vLink.receivedByReceiverName}`
                                    : ''}
                                </span>
                                <Chip
                                  tone={
                                    vLink.status === 'RECEIVED'
                                      ? 'success'
                                      : vLink.status === 'SENT'
                                        ? 'warning'
                                        : vLink.status === 'EXPECTED'
                                          ? 'danger'
                                          : 'neutral'
                                  }
                                >
                                  {vLink.status === 'EXPECTED'
                                    ? 'Pending Scan'
                                    : vLink.status === 'RECEIVED'
                                      ? 'Received'
                                      : vLink.status === 'SENT'
                                        ? 'Sent'
                                        : 'Completed'}
                                </Chip>
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-2 pt-1 mt-auto">
                              <Button
                                type="button"
                                variant={vLink ? 'secondary' : 'primary'}
                                size="sm"
                                className="min-h-10"
                                leftIcon={<Link2 className="w-4 h-4" aria-hidden="true" />}
                                onClick={() => openLinkTrackingModal(product)}
                              >
                                Add Tracking ID
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="min-h-10"
                                leftIcon={<IndianRupee className="w-4 h-4" aria-hidden="true" />}
                                onClick={() => openMarkSoldModal(product)}
                              >
                                Mark as Sold
                              </Button>
                              {embeddedInAdminShell && (
                                <Link
                                  to={`/admin/products/${product.id}/edit`}
                                  className="sv-btn sv-btn--ghost sv-btn--sm no-underline inline-flex items-center gap-1 min-h-10"
                                >
                                  <span>Edit</span>
                                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                                </Link>
                              )}
                            </div>
                          </div>
                        </Card>
                      </motion.div>
                    );
                  })}
                </div>

                {fixedProductsData?.hasMore && (
                  <div className="flex justify-center pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      loading={fixedLoadingMore}
                      onClick={() => void handleLoadMoreFixedProducts()}
                    >
                      Load more products
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* Fixed Sales Tab (Manual Sales + Read-Only Direct Orders) */}
        {activeTab === 'FIXED_SALES' && (
          <section aria-label="Fixed Store sales ledger" className="flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
                <h2 className="sv-h2 text-ink m-0">Fixed Store Sales</h2>
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="min-h-11 sm:min-h-10"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => openMarkSoldModal(null)}
              >
                Record Manual Sale
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Card className="p-4 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-micro text-ink-secondary">Manual Sales</span>
                  <Chip tone="info">Manual</Chip>
                </div>
                <span className="sv-h1 font-bold text-ink tabular-nums">
                  {formatINR(fixedSalesData?.totals?.manualTotal ?? 0)}
                </span>
              </Card>
              <Card className="p-4 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-micro text-ink-secondary">Direct Orders</span>
                  <Chip tone="purple">Orders</Chip>
                </div>
                <span className="sv-h1 font-bold text-ink tabular-nums">
                  {formatINR(fixedSalesData?.totals?.ordersTotal ?? 0)}
                </span>
              </Card>
              <Card className="p-4 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-micro text-ink-secondary">Total Fixed Sales</span>
                  <Chip tone="success">Combined</Chip>
                </div>
                <span className="sv-h1 font-bold text-accent tabular-nums">
                  {formatINR(fixedSalesData?.totals?.grandTotal ?? 0)}
                </span>
              </Card>
            </div>

            <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-2">
                <div className="w-40">
                  <Input
                    type="date"
                    label="From Date"
                    value={salesDateFrom}
                    onChange={(e) => {
                      setSalesDateFrom(e.target.value);
                      setSalesExtra([]);
                      setSalesSkip(0);
                    }}
                  />
                </div>
                <div className="w-40">
                  <Input
                    type="date"
                    label="To Date"
                    value={salesDateTo}
                    onChange={(e) => {
                      setSalesDateTo(e.target.value);
                      setSalesExtra([]);
                      setSalesSkip(0);
                    }}
                  />
                </div>
                {(salesDateFrom || salesDateTo) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-10"
                    onClick={() => {
                      setSalesDateFrom('');
                      setSalesDateTo('');
                      setSalesExtra([]);
                      setSalesSkip(0);
                    }}
                  >
                    Clear Dates
                  </Button>
                )}
              </div>

              <div className="w-full md:w-80">
                <Input
                  type="search"
                  value={salesSearch}
                  onChange={(e) => {
                    setSalesSearch(e.target.value);
                    setSalesExtra([]);
                    setSalesSkip(0);
                  }}
                  onClear={() => {
                    setSalesSearch('');
                    setSalesExtra([]);
                    setSalesSkip(0);
                  }}
                  placeholder="Search product, buyer or phone"
                  aria-label="Search Fixed Store sales"
                  leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
                />
              </div>
            </div>

            {fixedSalesLoading ? (
              <div className="flex flex-col gap-3" aria-busy="true">
                {[0, 1, 2].map((idx) => (
                  <Card key={idx} className="p-4 flex flex-col gap-2">
                    <Skeleton variant="heading" />
                    <Skeleton variant="text" />
                  </Card>
                ))}
              </div>
            ) : fixedSalesError ? (
              <EmptyState
                title="Unable to load Fixed Store sales"
                description={
                  fixedSalesErrObj instanceof Error
                    ? fixedSalesErrObj.message
                    : 'Please retry.'
                }
                action={{ label: 'Retry', onClick: () => void refetchFixedSales() }}
              />
            ) : fixedSalesList.length === 0 ? (
              <EmptyState
                title="No Fixed Store sales yet"
                description="Mark a Fixed Store product as sold or wait for a direct order."
                action={{
                  label: 'Record Manual Sale',
                  onClick: () => openMarkSoldModal(null),
                }}
              />
            ) : (
              <>
                {/* Desktop table */}
                <Card className="hidden md:block overflow-hidden p-0">
                  <div className="w-full overflow-x-auto">
                    <table className="w-full border-collapse text-left">
                      <thead
                        className="sticky top-0 z-10 border-b border-line"
                        style={{ backgroundColor: 'var(--surface-elevated)' }}
                      >
                        <tr>
                          <th scope="col" className="py-3 px-4 sv-micro text-ink-secondary whitespace-nowrap">
                            Date
                          </th>
                          <th scope="col" className="py-3 px-4 sv-micro text-ink-secondary">
                            Product
                          </th>
                          <th scope="col" className="py-3 px-4 sv-micro text-ink-secondary">
                            Buyer
                          </th>
                          <th scope="col" className="py-3 px-4 sv-micro text-ink-secondary text-right whitespace-nowrap">
                            Qty
                          </th>
                          <th scope="col" className="py-3 px-4 sv-micro text-ink-secondary text-right whitespace-nowrap">
                            Amount
                          </th>
                          <th scope="col" className="py-3 px-4 sv-micro text-ink-secondary whitespace-nowrap">
                            Source
                          </th>
                          <th scope="col" className="py-3 px-4 sv-micro text-ink-secondary">
                            Note
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {fixedSalesList.map((row) => (
                          <tr key={`${row.source}:${row.id}`} className="h-14">
                            <td className="py-3 px-4 sv-label text-ink-secondary whitespace-nowrap tabular-nums">
                              {formatDateOnly(row.soldAt)}
                            </td>
                            <td className="py-3 px-4 sv-label font-medium text-ink max-w-xs">
                              {row.productName}
                            </td>
                            <td className="py-3 px-4 sv-label text-ink">
                              <div>{row.buyerName}</div>
                              {row.buyerPhone && (
                                <div className="sv-micro text-ink-secondary tabular-nums">
                                  {row.buyerPhone}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 sv-label text-ink text-right tabular-nums whitespace-nowrap">
                              {row.quantity}
                            </td>
                            <td className="py-3 px-4 sv-label font-semibold text-accent text-right tabular-nums whitespace-nowrap">
                              {formatINR(row.amount)}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <Chip tone={row.source === 'MANUAL' ? 'info' : 'purple'}>
                                {row.source === 'MANUAL' ? 'Manual' : 'Direct Order'}
                              </Chip>
                            </td>
                            <td className="py-3 px-4 sv-micro text-ink-secondary max-w-xs truncate">
                              {row.note || row.status || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>

                {/* Mobile stacked cards */}
                <div className="flex flex-col gap-3 md:hidden">
                  {fixedSalesList.map((row) => (
                    <Card key={`${row.source}:${row.id}`} className="p-4 flex flex-col gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Chip tone={row.source === 'MANUAL' ? 'info' : 'purple'}>
                            {row.source === 'MANUAL' ? 'Manual' : 'Direct Order'}
                          </Chip>
                          <span className="sv-micro text-ink-secondary tabular-nums">
                            {formatDateOnly(row.soldAt)}
                          </span>
                        </div>
                        <span className="sv-body font-bold text-accent tabular-nums shrink-0">
                          {formatINR(row.amount)}
                        </span>
                      </div>
                      <span className="sv-body font-semibold text-ink">
                        {row.productName}
                      </span>
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 sv-label text-ink-secondary">
                        <span>Buyer: {row.buyerName}</span>
                        {row.buyerPhone && (
                          <span className="tabular-nums">{row.buyerPhone}</span>
                        )}
                        <span className="tabular-nums">Qty: {row.quantity}</span>
                      </div>
                      {row.note && (
                        <p className="sv-micro text-ink-secondary m-0">{row.note}</p>
                      )}
                    </Card>
                  ))}
                </div>

                {fixedSalesData?.hasMore && (
                  <div className="flex justify-center pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      loading={salesLoadingMore}
                      onClick={() => void handleLoadMoreSales()}
                    >
                      Load more sales
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* By Person Tab (Unclaimed Shared Pool + Held / Sent / Done per receiver) */}
        {activeTab === 'BY_PERSON' && (
          <section aria-label="Products grouped by holder" className="flex flex-col gap-4">
            {byPersonLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[0, 1].map((idx) => (
                  <Card key={idx} className="p-4 flex flex-col gap-3">
                    <Skeleton variant="heading" />
                    <Skeleton variant="text" />
                  </Card>
                ))}
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <Card className="p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="sv-h2 text-ink m-0">Unclaimed (Shared Pool)</h2>
                    <Chip tone="warning">
                      {byPersonData?.unclaimed?.count ?? 0} unclaimed
                    </Chip>
                  </div>
                  {(byPersonData?.unclaimed?.items ?? []).length === 0 ? (
                    <p className="sv-label text-ink-secondary m-0">
                      Every parcel has been claimed by a receiver.
                    </p>
                  ) : (
                    <div className="flex flex-col divide-y divide-line max-h-72 overflow-y-auto">
                      {(byPersonData?.unclaimed?.items ?? []).map((uItem) => (
                        <div
                          key={uItem.id}
                          className="py-2.5 flex items-center justify-between gap-3 min-w-0"
                        >
                          <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                            <span className="sv-label font-medium text-ink truncate">
                              {uItem.productTitle}
                            </span>
                            <span className="sv-micro text-ink-secondary tabular-nums">
                              {uItem.trackingId ? renderTrackingBoldLast6(uItem.trackingId) : 'No tracking'}
                            </span>
                          </div>
                          <Chip tone="warning">Unclaimed</Chip>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {(byPersonData?.people ?? []).map((person) => (
                    <Card key={person.name} className="p-4 flex flex-col gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="sv-h2 text-ink m-0">{person.name}</h2>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Chip tone="success">{person.receivedHeld} held</Chip>
                          <Chip tone="warning">{person.sentPending} sent</Chip>
                          <Chip tone="neutral">{person.completed} done</Chip>
                        </div>
                      </div>

                      {person.items.length === 0 ? (
                        <p className="sv-label text-ink-secondary m-0">
                          No claimed parcels yet.
                        </p>
                      ) : (
                        <div className="flex flex-col divide-y divide-line max-h-80 overflow-y-auto">
                          {person.items.map((pItem) => (
                            <div
                              key={pItem.id}
                              className="py-2.5 flex items-center justify-between gap-3 min-w-0"
                            >
                              <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                                <span className="sv-label font-medium text-ink truncate">
                                  {pItem.productTitle}
                                </span>
                                <span className="sv-micro text-ink-secondary tabular-nums">
                                  {pItem.trackingId ? renderTrackingBoldLast6(pItem.trackingId) : 'No tracking'}
                                </span>
                              </div>
                              <Chip
                                tone={
                                  pItem.status === 'RECEIVED'
                                    ? 'success'
                                    : pItem.status === 'SENT'
                                      ? 'warning'
                                      : 'neutral'
                                }
                              >
                                {pItem.status === 'RECEIVED'
                                  ? 'Held'
                                  : pItem.status === 'SENT'
                                    ? 'Sent'
                                    : 'Done'}
                              </Chip>
                            </div>
                          ))}
                        </div>
                      )}
                    </Card>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Receivers Management Tab */}
        {activeTab === 'RECEIVERS' && (
          <section aria-label="Manage Vine receivers" className="flex flex-col gap-4">
            {/* Receiver Summary Counters */}
            {(receiverSummaryData?.receiversSummary ?? []).length > 0 && (
              <Card className="p-4 sm:p-5 flex flex-col gap-3">
                <h2 className="sv-h2 text-ink m-0">Receiver Summary</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {(receiverSummaryData?.receiversSummary ?? []).map((rs) => (
                    <div
                      key={rs.key}
                      className="p-3 rounded-[var(--r-md)] border border-line bg-canvas flex flex-col gap-1"
                    >
                      <span className="sv-label text-ink font-semibold truncate">
                        {rs.name}
                      </span>
                      <span className="sv-micro text-ink-secondary tabular-nums">
                        Total: {rs.total} · Received: {rs.received} · Sent: {rs.sent}
                      </span>
                      <span className="sv-micro text-ink-tertiary tabular-nums">
                        Held: {rs.held} · Pending: {rs.pending}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {/* Download Receiver-wise Watermarked PDF */}
            <Card className="p-4 sm:p-5 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Download className="w-5 h-5 text-accent" aria-hidden="true" />
                <h2 className="sv-h2 text-ink m-0">Download Receiver PDF</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                <div className="flex flex-col gap-1">
                  <label className="sv-label text-ink-secondary font-medium">
                    Receiver
                  </label>
                  <select
                    value={receiverPdfFilter}
                    onChange={(e) => setReceiverPdfFilter(e.target.value)}
                    aria-label="Filter PDF by receiver"
                    className="min-h-11 px-3 rounded-[var(--r-sm)] border border-line bg-surface text-ink sv-body"
                  >
                    <option value="all">All Receivers</option>
                    <option value="NIRMAL_ADDRESS">Nirmal Address</option>
                    {(receiversData?.receivers ?? []).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <Input
                  type="date"
                  label="From Date (Optional)"
                  value={receiverPdfFrom}
                  onChange={(e) => setReceiverPdfFrom(e.target.value)}
                />
                <Input
                  type="date"
                  label="To Date (Optional)"
                  value={receiverPdfTo}
                  onChange={(e) => setReceiverPdfTo(e.target.value)}
                />
                <div className="flex flex-col gap-1">
                  <label className="sv-label text-ink-secondary font-medium">
                    Status
                  </label>
                  <select
                    value={receiverPdfStatus}
                    onChange={(e) => setReceiverPdfStatus(e.target.value)}
                    aria-label="Filter PDF by status"
                    className="min-h-11 px-3 rounded-[var(--r-sm)] border border-line bg-surface text-ink sv-body"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="EXPECTED">Pending / Expected</option>
                    <option value="RECEIVED">Received</option>
                    <option value="SENT">Sent / Handed Over</option>
                    <option value="COMPLETED">Completed</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="primary"
                  className="min-h-11"
                  loading={downloadingReceiverPdf}
                  leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => void handleDownloadReceiverPdf()}
                >
                  Download Receiver PDF
                </Button>
              </div>
            </Card>

            {/* Nirmal WhatsApp Alerts & Weekly Report */}
            <Card className="p-4 sm:p-5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Send className="w-5 h-5 text-accent" aria-hidden="true" />
                  <h2 className="sv-h2 text-ink m-0">Nirmal WhatsApp Reports</h2>
                </div>
                <Chip tone={nirmalStatusData?.configured ? 'success' : 'warning'}>
                  {nirmalStatusData?.configured
                    ? `WhatsApp: ${nirmalStatusData.phoneDigits || nirmalStatusData.phoneMasked || 'Configured'}`
                    : 'Number missing'}
                </Chip>
              </div>
              <form
                onSubmit={(e) => void handleSaveNirmalPhone(e)}
                className="flex flex-col sm:flex-row sm:items-end gap-2"
              >
                <div className="flex-1 min-w-0">
                  <Input
                    type="tel"
                    label={`Nirmal WhatsApp Number${nirmalStatusData?.phoneSource && nirmalStatusData.phoneSource !== 'none' ? ` (${nirmalStatusData.phoneSource})` : ''}`}
                    value={nirmalPhoneInput}
                    onChange={(e) => setNirmalPhoneInput(e.target.value)}
                    placeholder={nirmalStatusData?.phoneDigits || '8175044956'}
                  />
                </div>
                <Button
                  type="submit"
                  variant="secondary"
                  className="min-h-11 shrink-0"
                  loading={savingNirmalPhone}
                >
                  Save Number
                </Button>
              </form>
              <p className="sv-label text-ink-secondary m-0 tabular-nums">
                Total: {nirmalStatusData?.stats.totalAssigned ?? 0} · Received:{' '}
                {nirmalStatusData?.stats.receivedCount ?? 0} · Sent:{' '}
                {nirmalStatusData?.stats.sentCount ?? 0} · Held:{' '}
                {nirmalStatusData?.stats.currentlyHeld ?? 0} · Pending:{' '}
                {nirmalStatusData?.stats.pendingUnreceived ?? 0} · Overdue (10d+):{' '}
                {nirmalStatusData?.pending10DayCount ?? 0}
              </p>
              <p className="sv-micro text-ink-tertiary m-0">
                Last weekly report:{' '}
                {nirmalStatusData?.lastWeeklyReport
                  ? `${nirmalStatusData.lastWeeklyReport.weekKey} · ${formatDateTime(nirmalStatusData.lastWeeklyReport.sentAt)}`
                  : 'Never sent'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-11"
                  loading={sendingNirmalReminder}
                  onClick={() => void handleSendNirmalReminder()}
                >
                  Send Unreceived Reminder
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  className="min-h-11"
                  loading={sendingNirmalWeekly}
                  onClick={() => void handleSendNirmalWeeklyReport()}
                >
                  Send Nirmal Weekly Report Now
                </Button>
              </div>
            </Card>

            <Card className="p-4 sm:p-5 flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-accent" aria-hidden="true" />
                <h2 className="sv-h2 text-ink m-0">Add / Update Receiver</h2>
              </div>
              <form
                onSubmit={(e) => void handleSaveReceiver(e)}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
              >
                <Input
                  type="text"
                  label="Receiver Name *"
                  value={newReceiverName}
                  onChange={(e) => setNewReceiverName(e.target.value)}
                  placeholder="e.g. Sudhanshu"
                  required
                />
                <Input
                  type="password"
                  label="PIN *"
                  value={newReceiverPin}
                  onChange={(e) => setNewReceiverPin(e.target.value)}
                  placeholder="Min 3 chars"
                  required
                />
                <Input
                  type="text"
                  label="Linked Mediator Name (Optional)"
                  value={newReceiverMediatorName}
                  onChange={(e) => setNewReceiverMediatorName(e.target.value)}
                  placeholder="e.g. Sudhanshu (Mediator)"
                />
                <Input
                  type="text"
                  label="Linked Mediator ID (Optional)"
                  value={newReceiverMediatorId}
                  onChange={(e) => setNewReceiverMediatorId(e.target.value)}
                  placeholder="User.id"
                />
                <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
                  <Button
                    type="submit"
                    variant="primary"
                    loading={savingReceiver}
                    leftIcon={<UserPlus className="w-4 h-4" aria-hidden="true" />}
                  >
                    Save Receiver
                  </Button>
                </div>
              </form>
            </Card>

            <Card className="p-4 sm:p-5 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-accent" aria-hidden="true" />
                <h2 className="sv-h2 text-ink m-0">Configured Receivers</h2>
              </div>
              {receiversLoading ? (
                <Skeleton variant="text" />
              ) : (receiversData?.receivers ?? []).length === 0 ? (
                <p className="sv-label text-ink-secondary m-0">
                  No receivers found.
                </p>
              ) : (
                <div className="divide-y divide-line">
                  {(receiversData?.receivers ?? []).map((r) => (
                    <div
                      key={r.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="sv-body font-semibold text-ink">
                            {r.name}
                          </span>
                          <Chip tone={r.isActive ? 'success' : 'neutral'}>
                            {r.isActive ? 'Active' : 'Disabled'}
                          </Chip>
                          {r.linkedMediatorName && (
                            <Link to="/admin/users" className="no-underline">
                              <Chip tone="info">{r.linkedMediatorName}</Chip>
                            </Link>
                          )}
                        </div>
                        <span className="sv-micro text-ink-secondary tabular-nums">
                          Added: {formatDateTime(r.createdAt ?? null)} · PIN hidden
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setResetPinTarget(r);
                            setResetPinValue('');
                          }}
                        >
                          Reset PIN
                        </Button>
                        {r.isActive && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            loading={busyId === r.id}
                            onClick={() => void handleDisableReceiver(r)}
                          >
                            Disable
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </section>
        )}

        {/* Unknown Scanned Section */}
        {activeTab !== 'ADD' &&
          activeTab !== 'FIXED_PRODUCTS' &&
          activeTab !== 'FIXED_SALES' &&
          activeTab !== 'BY_PERSON' &&
          activeTab !== 'RECEIVERS' &&
          (activeTab === 'UNKNOWN' || unknownLogs.length > 0) && (
          <section
            aria-label="Unknown scanned parcels"
            className="flex flex-col gap-3 pt-4 border-t border-line"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Package className="w-5 h-5 text-warning" aria-hidden="true" />
                <h2 className="sv-h2 text-ink m-0">
                  Unknown Scanned ({unknownLogs.length})
                </h2>
              </div>
              <Link
                to="/vine-scan-receiver"
                className="sv-label text-accent no-underline inline-flex items-center gap-1"
              >
                <span>Open Receiver</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>

            {unknownLogs.length === 0 ? (
              <Card className="p-4">
                <p className="sv-label text-ink-secondary m-0">
                  No unmatched parcels in the Unknown Tray.
                </p>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {unknownLogs.map((log) => (
                  <Card key={log.id} className="p-4 flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Chip tone="warning">
                        {log.receivedBy ? `By ${log.receivedBy}` : 'Unassigned'}
                      </Chip>
                      <span className="sv-micro text-ink-secondary tabular-nums">
                        {formatDateTime(log.receivedAt)}
                      </span>
                    </div>
                    {log.scanCode && (
                      <span className="sv-label font-semibold text-ink tabular-nums">
                        Code: {log.scanCode}
                      </span>
                    )}
                    {log.notes && (
                      <p className="sv-label text-ink-secondary m-0">{log.notes}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        leftIcon={<CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
                        onClick={() => {
                          setAssignTarget(log);
                          setAssignPersonName(log.receivedBy ?? '');
                          setAssignTrackingId(log.scanCode?.toUpperCase() ?? '');
                          setAssignAmwb('');
                          setAssignOrderNo('');
                          setAssignTitle(log.notes ?? '');
                          setAssignMarkReceived(true);
                        }}
                      >
                        Convert to Parcel
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        leftIcon={<Trash2 className="w-4 h-4 text-danger" aria-hidden="true" />}
                        onClick={() => openDeleteLogModal(log)}
                      >
                        Delete
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </section>
        )}
    </div>
  );

  const modals = (
    <>
      {/* Reset Receiver PIN Modal */}
      <BottomSheet
        open={Boolean(resetPinTarget)}
        onClose={() => setResetPinTarget(null)}
        title={resetPinTarget ? `Reset PIN — ${resetPinTarget.name}` : 'Reset PIN'}
        variant="modal"
      >
        {resetPinTarget && (
          <form onSubmit={(e) => void handleResetPinSubmit(e)} className="flex flex-col gap-3">
            <Input
              type="password"
              label="New PIN *"
              value={resetPinValue}
              onChange={(e) => setResetPinValue(e.target.value)}
              placeholder="Enter new unique PIN (min 3 chars)"
              required
            />
            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={resettingPin}
            >
              Update PIN
            </Button>
          </form>
        )}
      </BottomSheet>

      {/* Reject / Revert Sent Modal */}
      <BottomSheet
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject / Revert Handover"
        variant="modal"
      >
        {rejectTarget && (
          <form onSubmit={(e) => void handleRejectSubmit(e)} className="flex flex-col gap-3">
            <p className="sv-label text-ink-secondary m-0">
              Revert Order {rejectTarget.orderNumber} back to Received at Hub.
            </p>
            <Input
              type="text"
              label="Reason / Note (Optional)"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Wrong recipient marked"
            />
            <Button
              type="submit"
              variant="danger"
              size="lg"
              fullWidth
              loading={busyId === rejectTarget.id}
            >
              Revert to Received
            </Button>
          </form>
        )}
      </BottomSheet>

      {/* Explicit Confirmation Delete Modal */}
      <BottomSheet
        open={Boolean(deleteItemTarget || deleteLogTarget)}
        onClose={closeDeleteModal}
        title="Confirm Delete"
        variant="modal"
      >
        <form onSubmit={(e) => void handleConfirmDelete(e)} className="flex flex-col gap-4">
          <div className="p-3 rounded-[var(--r-md)] border border-line bg-canvas flex flex-col gap-1">
            {deleteItemTarget ? (
              <>
                <span className="sv-label font-semibold text-ink">
                  {deleteItemTarget.productTitle}
                </span>
                <span className="sv-micro text-ink-secondary tabular-nums">
                  {deleteItemTarget.trackingId
                    ? `Tracking: ${deleteItemTarget.trackingId}`
                    : `Order: ${deleteItemTarget.orderNumber || '—'}`}
                  {deleteItemTarget.receivedByReceiverName
                    ? ` · Holder: ${deleteItemTarget.receivedByReceiverName}`
                    : ''}
                </span>
              </>
            ) : deleteLogTarget ? (
              <>
                <span className="sv-label font-semibold text-ink">
                  Unknown Log Entry
                </span>
                <span className="sv-micro text-ink-secondary tabular-nums">
                  {deleteLogTarget.scanCode || deleteLogTarget.notes || 'No code'}
                </span>
              </>
            ) : null}
          </div>

          {deleteItemTarget?.publishedProductId && (
            <label className="inline-flex items-start gap-2 sv-label text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={deleteHideProduct}
                onChange={(e) => setDeleteHideProduct(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Also hide published Fixed Store product (soft hide only — order
                history preserved)
              </span>
            </label>
          )}

          <Input
            type="text"
            label="Reason (Optional)"
            value={deleteReason}
            onChange={(e) => setDeleteReason(e.target.value)}
            placeholder="Duplicate email / cancelled parcel"
          />

          <Input
            type="text"
            label="Type DELETE to confirm"
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            placeholder="DELETE"
          />

          <label className="inline-flex items-center gap-2 sv-label text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={deleteConfirmChecked}
              onChange={(e) => setDeleteConfirmChecked(e.target.checked)}
            />
            <span>I confirm deleting this record from Vine Hub</span>
          </label>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={deleting}
              onClick={closeDeleteModal}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              loading={deleting}
              disabled={!isDeleteConfirmed || deleting}
            >
              Confirm Delete
            </Button>
          </div>
        </form>
      </BottomSheet>

      {/* Manual Convert Unknown Log Modal */}
      <BottomSheet
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title="Convert to Parcel"
        variant="modal"
      >
        <form onSubmit={(e) => void handleAssignSubmit(e)} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="assign-person-input" className="sv-label text-ink">
              Holder (Optional)
            </label>
            <input
              id="assign-person-input"
              type="text"
              list="assign-person-options"
              value={assignPersonName}
              onChange={(e) => setAssignPersonName(e.target.value)}
              placeholder="e.g. Sudhanshu"
              className="sv-input w-full"
            />
            <datalist id="assign-person-options">
              {holderOptions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>

          <Input
            type="text"
            label="Product Title *"
            value={assignTitle}
            onChange={(e) => setAssignTitle(e.target.value)}
            placeholder="Full product title"
            required
          />
          <Input
            type="text"
            label="Tracking ID / Barcode"
            value={assignTrackingId}
            onChange={(e) => setAssignTrackingId(e.target.value.toUpperCase())}
            placeholder="e.g. 376272876524"
          />
          <Input
            type="text"
            label="Order Number (Optional)"
            value={assignOrderNo}
            onChange={(e) => setAssignOrderNo(e.target.value)}
            placeholder="Auto-generated if blank"
          />
          <Input
            type="text"
            label="AMWB / Waybill (Optional)"
            value={assignAmwb}
            onChange={(e) => setAssignAmwb(e.target.value)}
            placeholder="376272876524"
          />
          <label className="inline-flex items-center gap-2 sv-label text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={assignMarkReceived}
              onChange={(e) => setAssignMarkReceived(e.target.checked)}
            />
            <span>Mark as Received at Hub immediately</span>
          </label>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={assigning}
            className="mt-1"
          >
            Save to Vine Hub
          </Button>
        </form>
      </BottomSheet>

      {/* Link Tracking ID to Existing Fixed Store Product Modal */}
      <BottomSheet
        open={Boolean(linkTarget)}
        onClose={() => {
          if (!linkingTracking) setLinkTarget(null);
        }}
        title="Add Tracking ID"
        variant="modal"
      >
        {linkTarget && (
          <form onSubmit={(e) => void handleLinkTrackingSubmit(e)} className="flex flex-col gap-3">
            <div className="p-3 rounded-[var(--r-md)] border border-line bg-canvas flex flex-col gap-0.5">
              <span className="sv-label font-semibold text-ink">{linkTarget.name}</span>
              <span className="sv-micro text-ink-secondary">
                {linkTarget.category || 'Other'} · Existing Fixed Store product (no duplicate created)
              </span>
            </div>
            <Input
              type="text"
              label="Tracking ID / Barcode *"
              value={linkTrackingId}
              onChange={(e) => setLinkTrackingId(e.target.value.toUpperCase())}
              placeholder="e.g. 376272876524 or TBA123456789"
              required
              autoFocus
            />
            <Input
              type="text"
              label="Expected Date (Optional)"
              value={linkExpectedDate}
              onChange={(e) => setLinkExpectedDate(e.target.value)}
              placeholder="e.g. 28 Dec 2026"
            />
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                disabled={linkingTracking}
                onClick={() => setLinkTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={linkingTracking}
                leftIcon={<Link2 className="w-4 h-4" aria-hidden="true" />}
              >
                Link Tracking ID
              </Button>
            </div>
          </form>
        )}
      </BottomSheet>

      {/* Mark Fixed Store Product as Sold Modal */}
      <BottomSheet
        open={saleModalOpen}
        onClose={() => {
          if (!savingSale) setSaleModalOpen(false);
        }}
        title="Mark as Sold"
        variant="modal"
      >
        <form onSubmit={(e) => void handleMarkSoldSubmit(e)} className="flex flex-col gap-3">
          {saleProduct ? (
            <div className="p-3 rounded-[var(--r-md)] border border-line bg-canvas flex flex-col gap-0.5">
              <span className="sv-label font-semibold text-ink">{saleProduct.name}</span>
              <span className="sv-micro text-ink-secondary tabular-nums">
                Stock: {saleProduct.available}
                {saleProduct.offerPrice > 0 ? ` · Listed: ${formatINR(saleProduct.offerPrice)}` : ''}
              </span>
            </div>
          ) : (
            <Input
              type="text"
              label="Product Name *"
              value={saleProductName}
              onChange={(e) => setSaleProductName(e.target.value)}
              placeholder="Product sold"
              required
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="1"
              label="Sale Amount (₹) *"
              value={saleAmount}
              onChange={(e) => setSaleAmount(e.target.value)}
              placeholder="e.g. 999"
              required
            />
            <Input
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              label="Quantity"
              value={saleQuantity}
              onChange={(e) => setSaleQuantity(e.target.value)}
              placeholder="1"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              type="text"
              label="Buyer Name *"
              value={saleBuyerName}
              onChange={(e) => setSaleBuyerName(e.target.value)}
              placeholder="Customer name"
              required
            />
            <Input
              type="tel"
              label="Buyer Phone (Optional)"
              value={saleBuyerPhone}
              onChange={(e) => setSaleBuyerPhone(e.target.value)}
              placeholder="10-digit phone"
            />
          </div>

          <Input
            type="date"
            label="Sale Date"
            value={saleDate}
            onChange={(e) => setSaleDate(e.target.value)}
          />

          <Input
            type="text"
            label="Note (Optional)"
            value={saleNote}
            onChange={(e) => setSaleNote(e.target.value)}
            placeholder="Payment mode, UPI ref, delivery note"
          />

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              disabled={savingSale}
              onClick={() => setSaleModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={savingSale}
              leftIcon={<IndianRupee className="w-4 h-4" aria-hidden="true" />}
            >
              Save Sale
            </Button>
          </div>
        </form>
      </BottomSheet>

      {/* Edit VineExpected Parcel Modal */}
      <BottomSheet
        open={Boolean(editTarget)}
        onClose={() => {
          if (!savingEdit) setEditTarget(null);
        }}
        title="Edit Parcel"
        variant="modal"
      >
        {editTarget && (
          <form onSubmit={(e) => void handleEditSubmit(e)} className="flex flex-col gap-3">
            <Input
              type="text"
              label="Product Name *"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="Full product title"
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                type="text"
                label="Tracking ID / Barcode"
                value={editTrackingId}
                onChange={(e) => setEditTrackingId(e.target.value.toUpperCase())}
                placeholder="Optional before shipment"
              />
              <Input
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                label="Quantity / Stock"
                value={editAvailable}
                onChange={(e) => setEditAvailable(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                type="text"
                label="Order Placed Date"
                value={editOrderDate}
                onChange={(e) => setEditOrderDate(e.target.value)}
                placeholder="e.g. 25 December 2026"
              />
              <Input
                type="text"
                label="Expected Delivery / ETA"
                value={editExpectedDate}
                onChange={(e) => setEditExpectedDate(e.target.value)}
                placeholder="e.g. Arriving Today by 9 PM"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="sv-label text-ink">Product Image</span>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <label className="sv-btn sv-btn--secondary sv-btn--sm inline-flex items-center gap-1.5 cursor-pointer shrink-0 min-h-11">
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>{editUploadingImg ? 'Uploading…' : 'Upload Photo'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    disabled={editUploadingImg}
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      e.target.value = '';
                      void handleEditImageFile(f);
                    }}
                  />
                </label>
                <div className="flex-1 min-w-0">
                  <Input
                    type="url"
                    value={editImageUrl}
                    onChange={(e) => setEditImageUrl(e.target.value)}
                    placeholder="https://... (or Ctrl+V paste image)"
                    aria-label="Edit product image URL"
                  />
                </div>
              </div>
              {editImageUrl && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <img
                    src={editImageUrl}
                    alt="Preview"
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-[var(--r-sm)] object-cover border border-line bg-canvas"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={copyingImageUrl === editImageUrl}
                    leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleCopyImage(editImageUrl)}
                  >
                    Copy Image
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditImageUrl('')}
                  >
                    Remove
                  </Button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="edit-category-select" className="sv-label text-ink">
                  Category
                </label>
                <select
                  id="edit-category-select"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="sv-input w-full min-h-11"
                >
                  {categoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="sv-label text-ink">Pricing Mode</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    aria-pressed={editPricingMode === 'REQUEST'}
                    onClick={() => setEditPricingMode('REQUEST')}
                    className={`sv-chip cursor-pointer min-h-11 justify-center px-2 ${
                      editPricingMode === 'REQUEST' ? 'sv-chip--info' : 'sv-chip--neutral'
                    }`}
                  >
                    Request
                  </button>
                  <button
                    type="button"
                    aria-pressed={editPricingMode === 'FIXED'}
                    onClick={() => setEditPricingMode('FIXED')}
                    className={`sv-chip cursor-pointer min-h-11 justify-center px-2 ${
                      editPricingMode === 'FIXED' ? 'sv-chip--success' : 'sv-chip--neutral'
                    }`}
                  >
                    Fixed
                  </button>
                </div>
              </div>
            </div>

            {editPricingMode === 'FIXED' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="1"
                  label="Selling Price (₹) *"
                  value={editSellingPrice}
                  onChange={(e) => setEditSellingPrice(e.target.value)}
                  required
                />
                <Input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  label="MRP (₹)"
                  value={editMrp}
                  onChange={(e) => setEditMrp(e.target.value)}
                />
              </div>
            )}

            <Input
              type="text"
              label="Note / Recipient (Optional)"
              value={editRecipient}
              onChange={(e) => setEditRecipient(e.target.value)}
              placeholder="Box color, hint, note"
            />

            <div className="flex flex-col gap-1.5">
              <label htmlFor="edit-description-textarea" className="sv-label text-ink">
                Description / Details (Optional)
              </label>
              <textarea
                id="edit-description-textarea"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                rows={3}
                className="w-full rounded-[var(--r-sm)] border border-line bg-surface p-3 sv-label text-ink resize-y focus:outline-none"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                disabled={savingEdit}
                onClick={() => setEditTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={savingEdit}
                disabled={editUploadingImg}
              >
                Save Changes
              </Button>
            </div>
          </form>
        )}
      </BottomSheet>

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </>
  );

  if (embeddedInAdminShell) {
    return (
      <AppShell variant="admin" title="Vine Hub">
        {mainContent}
        {modals}
      </AppShell>
    );
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink pb-14">
      <header className="sticky top-0 z-20 sv-glass border-b border-line">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Logo size="sm" />
            <div className="flex flex-col min-w-0">
              <span className="sv-label font-semibold text-ink truncate">
                Vine Hub — Admin Control
              </span>
              <span className="sv-micro text-ink-secondary">
                Legacy PIN mode
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={exportingPdf}
              onClick={() => void handleDownloadPdf()}
              leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
            >
              Download PDF
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={isFetching}
              onClick={() => {
                resetPagination();
                void refetch();
              }}
              aria-label="Refresh Vine Hub list"
              leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
            >
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleLock}
              aria-label="Lock Vine Admin"
              leftIcon={<LogOut className="w-4 h-4" aria-hidden="true" />}
            >
              <span className="hidden sm:inline">Lock</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-5">
        {mainContent}
      </main>
      {modals}
    </div>
  );
}
