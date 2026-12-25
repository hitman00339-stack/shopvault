import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  Layers,
  Lock,
  LogOut,
  MoreHorizontal,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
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
import { uploadProductImage } from '../../lib/api';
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
  fetchVineReceivers,
  loadVinePin,
  markVineParcelSent,
  publishVineParcelToFixedStore,
  rejectVineSent,
  resetVineReceiverPin,
  saveVinePin,
  unpublishVineParcelFromFixedStore,
  upsertVineReceiver,
  VINE_ADMIN_PIN_KEY,
  VineApiError,
  type VineAdminAuth,
  type VineExpectedItem,
  type VineReceiverProfile,
  type VineStatus,
  type VineUnknownLog,
} from '../../lib/vineHubApi';

type AdminTab =
  | 'ADD'
  | 'EXPECTED'
  | 'RECEIVED'
  | 'SENT'
  | 'COMPLETED'
  | 'UNKNOWN'
  | 'BY_PERSON'
  | 'RECEIVERS';

const STATUS_TABS: Array<{ id: AdminTab; label: string }> = [
  { id: 'ADD', label: 'Add Parcel' },
  { id: 'EXPECTED', label: 'Pending (Unclaimed)' },
  { id: 'RECEIVED', label: 'Received at Hub' },
  { id: 'SENT', label: 'Sent (Pending Approval)' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'UNKNOWN', label: 'Unknown' },
  { id: 'BY_PERSON', label: 'By Person' },
  { id: 'RECEIVERS', label: 'Receivers' },
];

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
        onError={() => setErrored(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}

const PAGE_LIMIT = 50;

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
    upper === 'EXPECTED' ||
    upper === 'RECEIVED' ||
    upper === 'SENT' ||
    upper === 'COMPLETED' ||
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
  const [manualTitle, setManualTitle] = useState('');
  const [manualTrackingId, setManualTrackingId] = useState('');
  const [manualImageUrl, setManualImageUrl] = useState('');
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

  // Receivers management state
  const [newReceiverName, setNewReceiverName] = useState('');
  const [newReceiverPin, setNewReceiverPin] = useState('');
  const [newReceiverMediatorName, setNewReceiverMediatorName] = useState('');
  const [newReceiverMediatorId, setNewReceiverMediatorId] = useState('');
  const [savingReceiver, setSavingReceiver] = useState(false);
  const [resetPinTarget, setResetPinTarget] = useState<VineReceiverProfile | null>(null);
  const [resetPinValue, setResetPinValue] = useState('');
  const [resettingPin, setResettingPin] = useState(false);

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

  const queryStatus: VineStatus | 'ALL' =
    activeTab === 'ADD' ||
    activeTab === 'UNKNOWN' ||
    activeTab === 'BY_PERSON' ||
    activeTab === 'RECEIVERS'
      ? 'ALL'
      : activeTab;

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['vine', 'admin', 'list', authKey, queryStatus, holderFilter, debouncedSearch],
    queryFn: () =>
      fetchVineAdminList(adminAuth!, {
        status: queryStatus,
        holder: holderFilter === 'ALL' ? undefined : holderFilter,
        q: debouncedSearch,
        limit: PAGE_LIMIT,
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

  const { data: byPersonData, isLoading: byPersonLoading } = useQuery({
    queryKey: ['vine', 'admin', 'by-person', authKey],
    queryFn: () => fetchVineByPerson(adminAuth!),
    enabled: Boolean(adminAuth) && activeTab === 'BY_PERSON',
    staleTime: 60_000,
  });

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

  const resetPagination = () => {
    setExtraItems([]);
    setSkipCount(0);
    setMenuOpenId(null);
  };

  const handleLoadOlder = async () => {
    if (!adminAuth || loadingOlder || !data?.hasMore) return;
    setLoadingOlder(true);
    try {
      const nextSkip = skipCount + PAGE_LIMIT;
      const res = await fetchVineAdminList(adminAuth, {
        status: queryStatus,
        holder: holderFilter === 'ALL' ? undefined : holderFilter,
        q: debouncedSearch,
        limit: PAGE_LIMIT,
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
        status:
          activeTab === 'ADD' ||
          activeTab === 'UNKNOWN' ||
          activeTab === 'BY_PERSON' ||
          activeTab === 'RECEIVERS'
            ? 'ALL'
            : activeTab,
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

  const handleManualImageFile = async (file: File | null) => {
    if (!file || manualUploadingImg) return;
    setManualUploadingImg(true);
    try {
      const compressed = await compressUploadImage(file);
      const uploadedUrl = await uploadProductImage(compressed);
      setManualImageUrl(uploadedUrl);
      showToast('Product image uploaded.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to upload image.',
        'danger',
      );
    } finally {
      setManualUploadingImg(false);
    }
  };

  const handleManualAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth || manualSaving) return;
    if (!manualTitle.trim() || !manualTrackingId.trim()) {
      showToast('Product Name and Tracking ID are required.', 'danger');
      return;
    }
    setManualSaving(true);
    try {
      await createManualVineItem(adminAuth, {
        productTitle: manualTitle.trim(),
        trackingId: manualTrackingId.trim(),
        productImageUrl: manualImageUrl.trim() || null,
        expectedDate: manualExpectedDate.trim() || null,
        note: manualNote.trim() || null,
      });
      setManualTitle('');
      setManualTrackingId('');
      setManualImageUrl('');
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
                    {embeddedInAdminShell && (
                      <label className="sv-btn sv-btn--secondary sv-btn--sm inline-flex items-center gap-1.5 cursor-pointer shrink-0 min-h-10">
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
                    )}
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
                  {manualImageUrl && (
                    <div className="flex items-center gap-2 pt-1">
                      <img
                        src={manualImageUrl}
                        alt="Preview"
                        className="w-12 h-12 rounded-[var(--r-sm)] object-cover border border-line"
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
        {activeTab !== 'ADD' &&
          activeTab !== 'UNKNOWN' &&
          activeTab !== 'BY_PERSON' &&
          activeTab !== 'RECEIVERS' && (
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
        {activeTab !== 'ADD' &&
          activeTab !== 'UNKNOWN' &&
          activeTab !== 'BY_PERSON' &&
          activeTab !== 'RECEIVERS' &&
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
            <>
              <div className="flex flex-col gap-3">
                {items.map((item, idx) => {
                  const isBusy = busyId === item.id;
                  const isPublished = Boolean(item.publishedProductId);
                  const isCompleted =
                    item.status === 'COMPLETED' || item.status === 'HANDED_OVER';

                  return (
                    <motion.div
                      key={item.id}
                      {...fadeProps}
                      transition={{
                        duration: 0.2,
                        delay: shouldReduceMotion ? 0 : Math.min(idx, 10) * 0.025,
                      }}
                    >
                      <Card className="p-4 flex flex-col sm:flex-row gap-4 relative">
                        <AdminParcelThumb
                          src={item.productImageUrl}
                          alt={item.productTitle}
                        />

                        <div className="flex-1 min-w-0 flex flex-col gap-2">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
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
                              {item.manualEntry && (
                                <Chip tone="neutral">Manual</Chip>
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
                                <Card className="absolute right-0 top-full mt-1 z-20 p-1.5 min-w-36 shadow-lg">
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

                          <h2 className="sv-body font-semibold text-ink m-0">
                            {item.productTitle}
                          </h2>

                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-ink-secondary">
                            {item.trackingId && (
                              <span className="sv-label tabular-nums text-ink-secondary">
                                Tracking: {renderTrackingBoldLast6(item.trackingId)}
                              </span>
                            )}
                            {item.orderNumber && !item.orderNumber.startsWith('MANUAL-') && (
                              <span className="sv-micro tabular-nums">
                                Order: {item.orderNumber}
                              </span>
                            )}
                            {item.amwb && (
                              <span className="sv-micro tabular-nums">
                                AMWB: {item.amwb}
                              </span>
                            )}
                            <span className="sv-micro tabular-nums">
                              Added: {formatDateTime(item.createdAt)}
                            </span>
                            {item.recipient && (
                              <span className="sv-micro">
                                Ship-To: {item.recipient}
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
                                  <span>Open Fixed Catalog</span>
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
                })}
              </div>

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
          ))}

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
