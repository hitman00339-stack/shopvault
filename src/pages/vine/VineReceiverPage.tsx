import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ImagePlus,
  Info,
  Lock,
  LogOut,
  MoreHorizontal,
  PackageCheck,
  Plus,
  RefreshCw,
  ScanBarcode,
  Search,
  Send,
  Share2,
  Trash2,
} from 'lucide-react';
import {
  BottomSheet,
  Button,
  Card,
  EmptyState,
  Input,
  Logo,
  Skeleton,
  Toast,
} from '../../components/ui';
import { useDebounce } from '../../lib/useDebounce';
import {
  playAlreadyBeep,
  playSuccessBeep,
  unlockVineAudio,
} from '../../lib/vineBeep';
import type { VineScanFeedback } from '../../components/vine/VineScannerModal';
import {
  getDeliveredBadgeLabel,
  getDeliverySortKey,
  getUrgentEtaBadge,
  groupExpectedByDeliveryPriority,
  type ExpectedSectionVariant,
} from '../../lib/vineDeliveryPriority';
import {
  clearVineReceiverIdentity,
  fetchVineExpected,
  fetchVineReceivedToday,
  loadVineReceiverIdentity,
  loginVineReceiver,
  markVineParcelReceived,
  markVineParcelSent,
  reportVineUnknownParcel,
  resetVineScanSession,
  saveVineReceiverIdentity,
  scanMatchVineParcel,
  VineApiError,
  type VineExpectedItem,
  type VineStatus,
} from '../../lib/vineHubApi';
import {
  buildSafeFileSlug,
  compressCapturedPhoto,
  copyBlobAsPngToClipboard,
  copyTextToClipboard,
  downloadBlob,
  formatParcelShareText,
  renderParcelShareCardBlob,
  shareParcelViaWebShare,
  type CompressedPhoto,
} from '../../lib/vineReceiverShare';

const VineScannerModal = lazy(() =>
  import('../../components/vine/VineScannerModal').then((m) => ({
    default: m.VineScannerModal,
  })),
);

const STATUS_TABS: Array<{
  id: Extract<VineStatus, 'EXPECTED' | 'RECEIVED' | 'SENT' | 'COMPLETED'>;
  label: string;
}> = [
  { id: 'EXPECTED', label: 'Shared Pending' },
  { id: 'RECEIVED', label: 'My Received' },
  { id: 'SENT', label: 'My Sent' },
  { id: 'COMPLETED', label: 'Completed' },
];

const PAGE_LIMIT = 50;
const EXPECTED_PAGE_LIMIT = 200;

function getStatusBadge(status: VineStatus): { cls: string; label: string } {
  switch (status) {
    case 'RECEIVED':
      return { cls: 'sv-chip sv-chip--success', label: 'Received' };
    case 'SENT':
      return { cls: 'sv-chip sv-chip--blue', label: 'Awaiting Admin Approval' };
    case 'COMPLETED':
    case 'HANDED_OVER':
      return { cls: 'sv-chip sv-chip--success', label: 'Completed' };
    default:
      return { cls: 'sv-chip sv-chip--danger', label: 'Pending' };
  }
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function formatTimeOnly(iso: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function formatHandover(item: VineExpectedItem): string {
  const label = item.sentToName || 'Gone';
  return item.sentToPhone ? `${label} (${item.sentToPhone})` : label;
}

function renderTrackingBoldLast6(trackingId: string) {
  const clean = trackingId.trim().toUpperCase();
  if (clean.length <= 6) {
    return <strong className="font-bold text-ink">{clean}</strong>;
  }
  return (
    <>
      {clean.slice(0, clean.length - 6)}
      <strong className="font-bold text-ink">{clean.slice(-6)}</strong>
    </>
  );
}

function ParcelImage({
  src,
  alt,
  aspectClass = 'aspect-[4/3]',
  roundedClass = 'rounded-[var(--r-md)]',
}: {
  src: string | null;
  alt: string;
  aspectClass?: string;
  roundedClass?: string;
}) {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);
  const initial = (alt || 'P').trim().charAt(0).toUpperCase() || 'P';

  if (!src || errored) {
    return (
      <div
        className={`relative w-full ${aspectClass} ${roundedClass} overflow-hidden flex items-center justify-center border border-line`}
        style={{ backgroundColor: 'var(--info-soft)' }}
        aria-label={alt}
      >
        <span className="text-4xl font-bold text-ink-secondary select-none">
          {initial}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full ${aspectClass} ${roundedClass} overflow-hidden bg-canvas`}
    >
      {!loaded && (
        <div
          className="absolute inset-0 sv-skeleton"
          style={{ borderRadius: 0 }}
          aria-hidden="true"
        />
      )}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(true);
          setErrored(true);
        }}
        className={`w-full h-full object-cover transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}

function RowThumb({ src, alt }: { src: string | null; alt: string }) {
  const [errored, setErrored] = useState(false);
  const initial = (alt || 'P').trim().charAt(0).toUpperCase() || 'P';
  if (!src || errored) {
    return (
      <div
        className="w-14 h-14 rounded-[var(--r-sm)] border border-line flex items-center justify-center shrink-0"
        style={{ backgroundColor: 'var(--info-soft)' }}
      >
        <span className="sv-body font-bold text-ink-secondary">{initial}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className="w-14 h-14 rounded-[var(--r-sm)] object-cover bg-canvas border border-line shrink-0"
    />
  );
}

function SmallThumb({ src, alt }: { src: string | null; alt: string }) {
  const [errored, setErrored] = useState(false);
  const initial = (alt || 'P').trim().charAt(0).toUpperCase() || 'P';
  if (!src || errored) {
    return (
      <div
        className="w-12 h-12 rounded-[var(--r-sm)] border border-line flex items-center justify-center shrink-0"
        style={{ backgroundColor: 'var(--info-soft)' }}
      >
        <span className="sv-label font-bold text-ink-secondary">{initial}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className="w-12 h-12 rounded-[var(--r-sm)] object-cover bg-canvas border border-line shrink-0"
    />
  );
}

export function VineReceiverPage() {
  const queryClient = useQueryClient();
  const shouldReduceMotion = useReducedMotion();

  const initialIdentity = useMemo(() => loadVineReceiverIdentity(), []);
  const [pin, setPin] = useState<string>(initialIdentity.pin);
  const [receiverName, setReceiverName] = useState<string>(
    initialIdentity.name || 'Receiver',
  );
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinChecking, setPinChecking] = useState(false);

  const [activeTab, setActiveTab] = useState<
    'EXPECTED' | 'RECEIVED' | 'SENT' | 'COMPLETED'
  >('EXPECTED');
  const [sortMode, setSortMode] = useState<'orderPlacedAt' | 'receivedAt'>('orderPlacedAt');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  const [extraItems, setExtraItems] = useState<VineExpectedItem[]>([]);
  const [skipCount, setSkipCount] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [receivedTodayOpen, setReceivedTodayOpen] = useState(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanMode, setScanMode] = useState<'receive' | 'photo-share'>('receive');
  const [photoShareOnly, setPhotoShareOnly] = useState(false);
  const scanModeRef = useRef<'receive' | 'photo-share'>('receive');
  const [readCount, setReadCount] = useState(0);
  const [isMatching, setIsMatching] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<VineScanFeedback>({
    state: 'scanning',
  });

  // Smooth Claim Popup state ("OK, Received ✓") + client-side photo/share state
  const [matchedItem, setMatchedItem] = useState<VineExpectedItem | null>(null);
  const [confirmSuccess, setConfirmSuccess] = useState(false);
  const [claimedSnapshot, setClaimedSnapshot] = useState<{
    receivedBy: string;
    receivedAt: string | null;
  } | null>(null);
  const [capturedPhoto, setCapturedPhoto] = useState<CompressedPhoto | null>(
    null,
  );
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [sharingParcel, setSharingParcel] = useState(false);
  const [copyingPhoto, setCopyingPhoto] = useState(false);
  const [buildingCard, setBuildingCard] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const capturedPhotoUrlRef = useRef<string | null>(null);
  const [alreadyReceivedNotice, setAlreadyReceivedNotice] = useState<{
    title: string;
    receivedBy: string | null;
    receivedAt: string | null;
  } | null>(null);
  const [lastScanCode, setLastScanCode] = useState('');
  const [disambiguationCandidates, setDisambiguationCandidates] = useState<
    VineExpectedItem[]
  >([]);

  const scanSessionIdRef = useRef<string | null>(null);
  const pendingCodesRef = useRef<Map<string, number>>(new Map());
  const sessionRawCodesRef = useRef<string[]>([]);
  const codeQueueRef = useRef<string[]>([]);
  const debounceTimerRef = useRef<number | null>(null);
  const flushActiveRef = useRef(false);
  const scanTimerRef = useRef<number | null>(null);
  const scanActiveRef = useRef(false);
  const readCountRef = useRef(0);

  const [submittingId, setSubmittingId] = useState<string | null>(null);

  // Handover recipient sheet
  const [handoverTarget, setHandoverTarget] = useState<VineExpectedItem | null>(
    null,
  );
  const [handoverName, setHandoverName] = useState('');
  const [handoverPhone, setHandoverPhone] = useState('');

  // Unknown Package modal
  const [unknownOpen, setUnknownOpen] = useState(false);
  const [unknownNote, setUnknownNote] = useState('');
  const [unknownScanCode, setUnknownScanCode] = useState('');
  const [savingUnknown, setSavingUnknown] = useState(false);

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
    clearVineReceiverIdentity();
    setPin('');
    setReceiverName('Receiver');
    setPinInput('');
    setPinError(null);
    setExtraItems([]);
    setSkipCount(0);
    setReceivedTodayOpen(false);
    setActiveTab('EXPECTED');
    queryClient.removeQueries({ queryKey: ['vine', 'receiver'] });
  }, [queryClient]);

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.trim();
    if (!cleaned) {
      setPinError('Enter your Receiver PIN.');
      return;
    }
    setPinChecking(true);
    setPinError(null);
    try {
      const res = await loginVineReceiver(cleaned);
      saveVineReceiverIdentity(cleaned, res.receiver);
      setReceiverName(res.receiver.name);
      setPin(cleaned);
    } catch (err) {
      if (err instanceof VineApiError && err.status === 401) {
        setPinError('Invalid PIN. Please check and try again.');
      } else {
        setPinError(
          err instanceof Error
            ? err.message
            : 'Unable to verify PIN right now.',
        );
      }
    } finally {
      setPinChecking(false);
    }
  };

  const activeLimit = activeTab === 'EXPECTED' ? EXPECTED_PAGE_LIMIT : PAGE_LIMIT;

  const {
    data: listData,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['vine', 'receiver', activeTab, sortMode, pin, debouncedSearch, activeLimit],
    queryFn: () =>
      fetchVineExpected(pin, {
        status: activeTab,
        sort: sortMode,
        q: debouncedSearch,
        limit: activeLimit,
        skip: 0,
      }),
    enabled: Boolean(pin),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    retry: (failureCount, err) =>
      !(err instanceof VineApiError && err.status === 401) && failureCount < 1,
  });

  const receivedTodayQuery = useQuery({
    queryKey: ['vine', 'receiver', 'today', pin],
    queryFn: () => fetchVineReceivedToday(pin, 20),
    enabled: Boolean(pin && receivedTodayOpen),
    staleTime: 60_000,
  });

  useEffect(() => {
    if (pin && isError && error instanceof VineApiError && error.status === 401) {
      handleLock();
    }
  }, [pin, isError, error, handleLock]);

  const allItems = useMemo(() => {
    const base = listData?.items ?? [];
    const seen = new Set<string>();
    const merged: VineExpectedItem[] = [];
    for (const item of [...base, ...extraItems]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    if (activeTab !== 'EXPECTED') return merged;
    const now = new Date();
    return merged
      .map((item, idx) => ({ item, idx, key: getDeliverySortKey(item.expectedDate, now) }))
      .sort((a, b) => {
        if (a.key[0] !== b.key[0]) return a.key[0] - b.key[0];
        if (a.key[1] !== b.key[1]) return a.key[1] - b.key[1];
        return a.idx - b.idx;
      })
      .map((entry) => entry.item);
  }, [listData, extraItems, activeTab]);

  const expectedSections = useMemo(() => {
    if (activeTab !== 'EXPECTED') {
      return {
        deliveredPending: [] as VineExpectedItem[],
        todayUrgent: [] as VineExpectedItem[],
        tomorrowUrgent: [] as VineExpectedItem[],
        upcoming: [] as VineExpectedItem[],
      };
    }
    return groupExpectedByDeliveryPriority(allItems);
  }, [allItems, activeTab]);

  const resetPagination = () => {
    setExtraItems([]);
    setSkipCount(0);
  };

  const handleLoadOlder = async () => {
    if (!pin || loadingOlder || !listData?.hasMore) return;
    setLoadingOlder(true);
    try {
      const nextSkip = skipCount + activeLimit;
      const res = await fetchVineExpected(pin, {
        status: activeTab,
        q: debouncedSearch,
        limit: activeLimit,
        skip: nextSkip,
      });
      setExtraItems((prev) => [...prev, ...res.items]);
      setSkipCount(nextSkip);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to load older parcels.',
        'danger',
      );
    } finally {
      setLoadingOlder(false);
    }
  };

  const clearScanTimers = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const cleanupCapturedPhoto = useCallback(() => {
    if (capturedPhotoUrlRef.current) {
      URL.revokeObjectURL(capturedPhotoUrlRef.current);
      capturedPhotoUrlRef.current = null;
    }
    setCapturedPhoto(null);
    if (cameraInputRef.current) cameraInputRef.current.value = '';
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  }, []);

  useEffect(() => {
    return () => {
      if (capturedPhotoUrlRef.current) {
        URL.revokeObjectURL(capturedPhotoUrlRef.current);
        capturedPhotoUrlRef.current = null;
      }
    };
  }, []);

  const resetScanSessionState = useCallback(
    (notifyBackend = false) => {
      const oldSessionId = scanSessionIdRef.current;
      clearScanTimers();
      scanActiveRef.current = false;
      codeQueueRef.current = [];
      flushActiveRef.current = false;
      pendingCodesRef.current.clear();
      sessionRawCodesRef.current = [];
      scanSessionIdRef.current = null;
      readCountRef.current = 0;
      setReadCount(0);
      setIsMatching(false);
      if (notifyBackend && pin && oldSessionId) {
        void resetVineScanSession(pin, oldSessionId).catch(() => {});
      }
    },
    [clearScanTimers, pin],
  );

  useEffect(() => {
    return () => clearScanTimers();
  }, [clearScanTimers]);

  // One-time gesture audio unlock on first tap anywhere on the receiver page
  useEffect(() => {
    const onFirstTap = () => {
      unlockVineAudio();
    };
    document.addEventListener('pointerdown', onFirstTap, {
      once: true,
      passive: true,
    });
    return () => {
      document.removeEventListener('pointerdown', onFirstTap);
    };
  }, []);

  // Lock body scroll cleanly while the full-screen scanner overlay is open
  useEffect(() => {
    if (!scannerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [scannerOpen]);

  const openScanner = useCallback(
    (mode: 'receive' | 'photo-share') => {
      unlockVineAudio();
      resetScanSessionState(true);
      setDisambiguationCandidates([]);
      cleanupCapturedPhoto();
      setClaimedSnapshot(null);
      scanModeRef.current = mode;
      setScanMode(mode);
      setPhotoShareOnly(mode === 'photo-share');
      setMatchedItem(null);
      setConfirmSuccess(false);
      setAlreadyReceivedNotice(null);
      setScanFeedback({ state: 'scanning', hasMiss: false });
      scanActiveRef.current = true;
      setScannerOpen(true);
    },
    [cleanupCapturedPhoto, resetScanSessionState],
  );

  const startContinuousScan = useCallback(
    () => openScanner('receive'),
    [openScanner],
  );

  const startPhotoShareScan = useCallback(
    () => openScanner('photo-share'),
    [openScanner],
  );

  const handleConfirmReceive = async (
    item: VineExpectedItem,
    scanCode?: string,
  ) => {
    unlockVineAudio();
    if (!pin || submittingId === item.id || confirmSuccess) return;
    playSuccessBeep();
    setSubmittingId(item.id);

    try {
      const codeForLog =
        scanCode ||
        sessionRawCodesRef.current.join(' | ').slice(0, 200) ||
        item.trackingId ||
        undefined;
      const saved = await markVineParcelReceived(pin, item.id, {
        scanCode: codeForLog,
      });
      const claimedBy = saved.receivedByReceiverName || receiverName;
      setClaimedSnapshot({
        receivedBy: claimedBy,
        receivedAt: saved.receivedAt ?? new Date().toISOString(),
      });
      setConfirmSuccess(true);
      void queryClient.invalidateQueries({ queryKey: ['vine', 'receiver'] });
      showToast(`Received ✓ by ${claimedBy}`, 'success');
    } catch (err) {
      if (err instanceof VineApiError && err.status === 409) {
        setMatchedItem(null);
        setConfirmSuccess(false);
        resetScanSessionState(true);
        void queryClient.invalidateQueries({ queryKey: ['vine', 'receiver'] });
      }
      showToast(
        err instanceof Error ? err.message : 'Failed to claim parcel.',
        'danger',
      );
    } finally {
      setSubmittingId(null);
    }
  };

  const handleMarkSent = async (
    item: VineExpectedItem,
    recipientOpts?: {
      sentToName?: string;
      sentToPhone?: string;
    },
  ) => {
    if (!pin || submittingId === item.id) return;
    unlockVineAudio();
    setSubmittingId(item.id);
    try {
      await markVineParcelSent(
        pin,
        item.id,
        {
          sentBy: receiverName,
          sentToName: recipientOpts?.sentToName || 'Gone',
          sentToPhone: recipientOpts?.sentToPhone,
        },
        'receiver',
      );
      playSuccessBeep();
      setHandoverTarget(null);
      setHandoverName('');
      setHandoverPhone('');
      showToast('Marked Sent / Gone — awaiting Admin approval.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['vine', 'receiver'] });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to mark Sent / Gone.',
        'danger',
      );
    } finally {
      setSubmittingId(null);
    }
  };

  const handleHandoverSheetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoverTarget) return;
    void handleMarkSent(handoverTarget, {
      sentToName: handoverName.trim() || 'Gone',
      sentToPhone: handoverPhone.trim() || undefined,
    });
  };

  const processScanCode = useCallback(
    async (code: string, attempt = 0): Promise<void> => {
      if (!pin || !scanActiveRef.current) return;
      setIsMatching(true);
      try {
        const res = await scanMatchVineParcel(
          pin,
          code,
          scanSessionIdRef.current,
        );
        if (!scanActiveRef.current) return;
        if (res.sessionId) {
          scanSessionIdRef.current = res.sessionId;
        }

        const matchedCandidates = Array.isArray(res.candidates)
          ? res.candidates
          : [];

        if (res.matched && res.alreadyReceived && res.item) {
          clearScanTimers();
          scanActiveRef.current = false;
          codeQueueRef.current = [];
          const existingItem = res.item;
          const shouldOpenPhotoShare =
            existingItem.status === 'RECEIVED' ||
            scanModeRef.current === 'photo-share';

          if (shouldOpenPhotoShare) {
            setScanFeedback({
              state:
                scanModeRef.current === 'photo-share' ? 'matched' : 'already',
              title: existingItem.productTitle,
              detail: res.receivedAt ? formatDateTime(res.receivedAt) : undefined,
            });
            if (scanModeRef.current === 'photo-share') {
              playSuccessBeep();
            } else {
              playAlreadyBeep();
            }

            scanTimerRef.current = window.setTimeout(() => {
              setScannerOpen(false);
              setScanFeedback({ state: 'scanning' });
              resetScanSessionState(true);
              setClaimedSnapshot({
                receivedBy:
                  res.receivedByReceiverName ??
                  existingItem.receivedByReceiverName ??
                  receiverName,
                receivedAt: res.receivedAt ?? existingItem.receivedAt ?? null,
              });
              setConfirmSuccess(true);
              setPhotoShareOnly(true);
              setMatchedItem(existingItem);
            }, 260);
            return;
          }

          setScanFeedback({
            state: 'already',
            title: existingItem.productTitle,
            detail: res.receivedAt ? formatDateTime(res.receivedAt) : undefined,
          });
          playAlreadyBeep();

          scanTimerRef.current = window.setTimeout(() => {
            setScannerOpen(false);
            setScanFeedback({ state: 'scanning' });
            resetScanSessionState(true);
            setAlreadyReceivedNotice({
              title: existingItem.productTitle,
              receivedBy:
                res.receivedByReceiverName ??
                existingItem.receivedByReceiverName ??
                null,
              receivedAt: res.receivedAt ?? existingItem.receivedAt ?? null,
            });
          }, 650);
          return;
        }

        if (res.matched && (res.item || matchedCandidates.length > 0)) {
          clearScanTimers();
          scanActiveRef.current = false;
          codeQueueRef.current = [];
          setScanFeedback({
            state: 'matched',
            title: (res.item ?? matchedCandidates[0]).productTitle,
          });
          playSuccessBeep();
          setLastScanCode(
            sessionRawCodesRef.current.join(' | ').slice(0, 200) || code,
          );

          scanTimerRef.current = window.setTimeout(() => {
            setScannerOpen(false);
            setScanFeedback({ state: 'scanning' });
            if (matchedCandidates.length > 1) {
              setDisambiguationCandidates(matchedCandidates);
            } else {
              const singleItem = res.item ?? matchedCandidates[0];
              const isAlreadyReceived = singleItem.status === 'RECEIVED';
              if (isAlreadyReceived) {
                setClaimedSnapshot({
                  receivedBy: singleItem.receivedByReceiverName || receiverName,
                  receivedAt: singleItem.receivedAt ?? null,
                });
              }
              setConfirmSuccess(isAlreadyReceived);
              setPhotoShareOnly(
                isAlreadyReceived || scanModeRef.current === 'photo-share',
              );
              setMatchedItem(singleItem);
            }
          }, 260);
          return;
        }

        setScanFeedback((prev) =>
          prev.state === 'scanning' ? { ...prev, hasMiss: true } : prev,
        );
      } catch {
        if (attempt < 1 && scanActiveRef.current) {
          window.setTimeout(() => {
            if (scanActiveRef.current) {
              void processScanCode(code, attempt + 1);
            }
          }, 1500);
        }
      } finally {
        setIsMatching(false);
      }
    },
    [pin, clearScanTimers, resetScanSessionState],
  );

  const flushCodeQueue = useCallback(async () => {
    if (flushActiveRef.current) return;
    flushActiveRef.current = true;
    try {
      while (scanActiveRef.current && codeQueueRef.current.length > 0) {
        const nextCode = codeQueueRef.current.shift();
        if (!nextCode) continue;
        await processScanCode(nextCode);
      }
    } finally {
      flushActiveRef.current = false;
    }
  }, [processScanCode]);

  const handleCodeDetected = useCallback(
    (code: string) => {
      if (!pin || !scanActiveRef.current) return;
      const key = code.trim().toLowerCase();
      if (!key) return;
      const now = Date.now();
      const prevTs = pendingCodesRef.current.get(key);
      if (prevTs !== undefined && now - prevTs < 3000) return;
      pendingCodesRef.current.set(key, now);
      sessionRawCodesRef.current.push(code.trim());
      readCountRef.current += 1;
      setReadCount(readCountRef.current);

      codeQueueRef.current.push(code.trim());
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void flushCodeQueue();
      }, 250);
    },
    [pin, flushCodeQueue],
  );

  const handleScannerClose = useCallback(() => {
    clearScanTimers();
    scanActiveRef.current = false;
    codeQueueRef.current = [];
    setScannerOpen(false);
    setScanFeedback({ state: 'scanning' });
    resetScanSessionState(true);
  }, [clearScanTimers, resetScanSessionState]);

  const handleCancelPopup = useCallback(() => {
    cleanupCapturedPhoto();
    setClaimedSnapshot(null);
    setConfirmSuccess(false);
    setPhotoShareOnly(false);
    setMatchedItem(null);
    setLastScanCode('');
    resetScanSessionState(true);
  }, [cleanupCapturedPhoto, resetScanSessionState]);

  const handlePhotoSelected = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        showToast('Please select a valid image file.', 'danger');
        return;
      }
      setCompressingPhoto(true);
      try {
        const compressed = await compressCapturedPhoto(file, 1080, 0.8);
        if (capturedPhotoUrlRef.current) {
          URL.revokeObjectURL(capturedPhotoUrlRef.current);
        }
        capturedPhotoUrlRef.current = compressed.previewUrl;
        setCapturedPhoto(compressed);
        showToast('Photo ready on device (not uploaded).', 'success');
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'Could not process photo. Try again.',
          'danger',
        );
      } finally {
        setCompressingPhoto(false);
      }
    },
    [showToast],
  );

  const handleCopyParcelDetails = useCallback(async () => {
    if (!matchedItem) return;
    const text = formatParcelShareText(matchedItem);
    const ok = await copyTextToClipboard(text);
    showToast(
      ok ? 'Product name & order number copied.' : 'Could not copy details on this device.',
      ok ? 'success' : 'danger',
    );
  }, [matchedItem, showToast]);

  const handleShareParcel = useCallback(async () => {
    if (!matchedItem || sharingParcel) return;
    setSharingParcel(true);
    try {
      const text = formatParcelShareText(matchedItem);
      const result = await shareParcelViaWebShare({
        title: matchedItem.productTitle,
        text,
        capturedFile: capturedPhoto?.file ?? null,
      });
      if (result.status === 'aborted') return;
      if (result.status === 'shared') {
        if (result.mode === 'text') {
          showToast(
            'Shared details (browser did not attach image files).',
            'success',
          );
        }
        return;
      }
      showToast(
        result.message ||
          'Share is unavailable here. Use Copy Details or Download Share Card.',
        'danger',
      );
    } finally {
      setSharingParcel(false);
    }
  }, [capturedPhoto, matchedItem, sharingParcel, showToast]);

  const handleCopyCapturedPhoto = useCallback(async () => {
    if (!capturedPhoto || copyingPhoto) return;
    setCopyingPhoto(true);
    try {
      const ok = await copyBlobAsPngToClipboard(capturedPhoto.file);
      showToast(
        ok
          ? 'Captured photo copied to clipboard.'
          : 'Image copy is unsupported here. Use Download Share Card.',
        ok ? 'success' : 'danger',
      );
    } finally {
      setCopyingPhoto(false);
    }
  }, [capturedPhoto, copyingPhoto, showToast]);

  const handleShareCard = useCallback(
    async (mode: 'download' | 'copy') => {
      if (!matchedItem || buildingCard) return;
      setBuildingCard(true);
      try {
        const blob = await renderParcelShareCardBlob(matchedItem, {
          capturedPreviewUrl: capturedPhoto?.previewUrl ?? null,
        });
        if (mode === 'download') {
          const slug = buildSafeFileSlug(
            matchedItem.orderNumber || matchedItem.id,
          );
          downloadBlob(blob, `parcel-${slug}.png`);
          showToast('Share card downloaded (PNG).', 'success');
        } else {
          const ok = await copyBlobAsPngToClipboard(blob);
          showToast(
            ok
              ? 'Share card image copied to clipboard.'
              : 'Clipboard image copy unsupported. Tap Download Share Card.',
            ok ? 'success' : 'danger',
          );
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'Could not generate share card.',
          'danger',
        );
      } finally {
        setBuildingCard(false);
      }
    },
    [buildingCard, capturedPhoto, matchedItem, showToast],
  );

  const handleSaveUnknown = async (
    e?: React.FormEvent,
    presetScan?: string,
  ) => {
    e?.preventDefault();
    if (!pin || savingUnknown) return;
    setSavingUnknown(true);
    try {
      const joinedCodes = sessionRawCodesRef.current.join(' | ').slice(0, 200);
      await reportVineUnknownParcel(pin, {
        note: unknownNote.trim() || undefined,
        scanCode:
          (presetScan ?? (unknownScanCode || joinedCodes)).trim() || undefined,
      });
      setUnknownOpen(false);
      setUnknownNote('');
      setUnknownScanCode('');
      resetScanSessionState(true);
      showToast('Saved to Unknown Tray for Admin review.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not save unknown parcel.',
        'danger',
      );
    } finally {
      setSavingUnknown(false);
    }
  };

  if (!pin) {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center px-6 py-10">
        <Card className="w-full max-w-sm p-6 flex flex-col gap-5">
          <div className="flex flex-col items-center gap-2 text-center">
            <Logo size="md" />
            <h1 className="sv-h2 text-ink m-0">Vine Receiver</h1>
            <p className="sv-label text-ink-secondary m-0">
              Sign in with your Receiver PIN to scan and claim parcels.
            </p>
          </div>
          <form onSubmit={handlePinSubmit} className="flex flex-col gap-3">
            <Input
              type="password"
              inputMode="numeric"
              label="Receiver PIN"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="Enter PIN"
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
              className="min-h-14"
            >
              Unlock Receiver
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  const counters = listData?.counters ?? {
    toReceive: 0,
    sharedPending: 0,
    received: 0,
    myReceived: 0,
    sentPending: 0,
    mySent: 0,
    completed: 0,
    receivedToday: 0,
  };

  const todayItems = receivedTodayQuery.data?.items ?? [];

  const fadeProps = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 } };

  const renderParcelCard = (
    item: VineExpectedItem,
    idx: number,
    variant: ExpectedSectionVariant = 'default',
  ) => {
    const isBusy = submittingId === item.id;
    const statusBadge = getStatusBadge(item.status);
    const isCompleted =
      item.status === 'COMPLETED' || item.status === 'HANDED_OVER';
    const last6 =
      item.trackingLast6 || (item.trackingId ? item.trackingId.slice(-6) : '');
    const isExpectedTap = activeTab === 'EXPECTED';
    const bundleCount = Math.max(
      item.bundleCount ?? 1,
      item.bundledItems?.length ?? 0,
    );
    const deliveredBadge =
      variant === 'delivered' ? getDeliveredBadgeLabel(item.expectedDate) : null;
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
            : item.status === 'EXPECTED'
              ? 'var(--line)'
              : item.status === 'RECEIVED'
                ? 'var(--success)'
                : undefined;

    const cardSurfaceBg =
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
          duration: 0.18,
          delay: shouldReduceMotion ? 0 : Math.min(idx, 10) * 0.02,
        }}
        className="min-w-0"
      >
        <Card
          role={isExpectedTap ? 'button' : undefined}
          tabIndex={isExpectedTap ? 0 : undefined}
          aria-label={
            isExpectedTap
              ? `Scan barcode to claim ${item.productTitle}`
              : undefined
          }
          onClick={isExpectedTap ? startContinuousScan : undefined}
          onKeyDown={
            isExpectedTap
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    startContinuousScan();
                  }
                }
              : undefined
          }
          className={`p-3 flex items-start sm:items-center gap-3 w-full min-w-0 ${
            accentBorderColor ? 'border-l-4' : ''
          } ${
            isExpectedTap
              ? 'cursor-pointer min-h-16 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.99] transition-transform'
              : ''
          }`.trim()}
          style={{
            borderLeftColor: accentBorderColor,
            backgroundColor: cardSurfaceBg,
          }}
        >
          <RowThumb src={item.productImageUrl} alt={item.productTitle} />

          <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="flex-1 min-w-0 flex flex-col gap-1">
              {(deliveredBadge || urgentBadge) && (
                <span
                  className={`sv-chip self-start font-bold tracking-wide ${
                    variant === 'delivered'
                      ? 'sv-chip--success'
                      : variant === 'today'
                        ? 'sv-chip--danger'
                        : 'sv-chip--warning'
                  }`.trim()}
                >
                  {deliveredBadge || urgentBadge}
                </span>
              )}

              <h2
                className={`${
                  variant === 'today' ? 'sv-body font-bold' : 'sv-label font-semibold'
                } text-ink m-0 line-clamp-2 leading-snug`.trim()}
              >
                {item.productTitle}
              </h2>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                {item.sourceAccountDisplay && (
                  <span className="sv-chip sv-chip--info font-semibold">
                    {item.sourceAccountDisplay}
                  </span>
                )}
                {item.isNirmalAddress && (
                  <span className="sv-chip sv-chip--purple font-semibold">
                    Nirmal Address
                  </span>
                )}
                {item.orderPlacedAt && (
                  <span className="sv-micro text-ink-secondary tabular-nums">
                    Placed {formatDateTime(item.orderPlacedAt)}
                  </span>
                )}
                {item.trackingId && (
                  <span className="sv-micro text-ink-secondary tabular-nums">
                    …<strong className="font-bold text-ink">{last6.toUpperCase()}</strong>
                  </span>
                )}
                {item.expectedDate &&
                  activeTab === 'EXPECTED' &&
                  variant === 'upcoming' && (
                    <span className="sv-micro text-ink-tertiary">
                      {item.expectedDate}
                    </span>
                  )}
                {(item.shipToName || item.shipToAddress) && (
                  <span className="sv-micro text-ink-secondary truncate max-w-full">
                    Ship to: {[item.shipToName, item.shipToAddress].filter(Boolean).join(' · ')}
                  </span>
                )}
                {item.receivedAt && activeTab === 'RECEIVED' && (
                  <span className="sv-micro text-ink-secondary tabular-nums">
                    {formatTimeOnly(item.receivedAt)}
                  </span>
                )}
                {item.sentAt && (activeTab === 'SENT' || isCompleted) && (
                  <span className="sv-micro text-ink-secondary truncate">
                    → {formatHandover(item)}
                  </span>
                )}
                {bundleCount > 1 && (
                  <span className="sv-chip sv-chip--purple font-bold tabular-nums">
                    *{bundleCount} · {bundleCount} products
                  </span>
                )}
                {activeTab === 'EXPECTED' && variant === 'upcoming' && (
                  <span className="sv-chip sv-chip--neutral">Unclaimed</span>
                )}
                {activeTab === 'SENT' && (
                  <span className="sv-chip sv-chip--blue">
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    <span>Awaiting Approval</span>
                  </span>
                )}
                {isCompleted && (
                  <span className="sv-chip sv-chip--success">
                    {statusBadge.label}
                  </span>
                )}
              </div>
            </div>

            {activeTab === 'RECEIVED' && (
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={isBusy}
                  leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => void handleMarkSent(item)}
                  className="min-h-11 px-3"
                >
                  Sent
                </Button>
                <button
                  type="button"
                  disabled={isBusy}
                  aria-label="Send recipient details"
                  onClick={() => {
                    setHandoverTarget(item);
                    setHandoverName('');
                    setHandoverPhone('');
                  }}
                  className="inline-flex items-center justify-center min-w-11 min-h-11 rounded-[var(--r-sm)] border border-line bg-surface text-ink-secondary cursor-pointer shrink-0"
                >
                  <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </Card>
      </motion.div>
    );
  };

  return (
    <div
      className="min-h-dvh bg-canvas text-ink overflow-x-hidden"
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 96px)' }}
    >
      {/* Sticky 3-Row Glass Top Bar */}
      <header className="sticky top-0 z-20 sv-glass border-b border-line">
        <div className="max-w-5xl mx-auto px-3 sm:px-6 pt-2.5 pb-2 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <Logo size="sm" />
              <span className="sv-label font-semibold text-ink whitespace-nowrap">
                Vine Receiver
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0">
              <span
                className="sv-chip sv-chip--info max-w-44 truncate"
                title={`Logged in as ${receiverName}`}
              >
                Logged in as {receiverName}
              </span>
              <button
                type="button"
                onClick={() => {
                  resetPagination();
                  void refetch();
                }}
                aria-label="Refresh parcels"
                className="inline-flex items-center justify-center min-w-11 min-h-11 rounded-[var(--r-sm)] border-0 bg-transparent text-ink-secondary cursor-pointer shrink-0"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleLock}
                aria-label="Switch or Logout"
                leftIcon={<LogOut className="w-4 h-4" aria-hidden="true" />}
                className="min-h-11 px-2 shrink-0"
              >
                <span className="hidden sm:inline">Switch / Logout</span>
                <span className="sm:hidden">Switch</span>
              </Button>
            </div>
          </div>

          <div
            className="sv-filter-strip flex items-center gap-2 overflow-x-auto"
            aria-label="Parcel counters"
          >
            <span
              className="sv-chip shrink-0 tabular-nums"
              style={{
                backgroundColor: 'var(--danger-soft)',
                color: 'var(--danger)',
              }}
            >
              Shared Pending {counters.sharedPending ?? counters.toReceive}
            </span>
            <span
              className="sv-chip shrink-0 tabular-nums"
              style={{
                backgroundColor: 'var(--success-soft)',
                color: 'var(--success)',
              }}
            >
              My Received {counters.myReceived ?? counters.received}
            </span>
            <span
              className="sv-chip shrink-0 tabular-nums"
              style={{
                backgroundColor: 'var(--warning-soft)',
                color: 'var(--warning)',
              }}
            >
              My Sent {counters.mySent ?? counters.sentPending}
            </span>
          </div>

          <nav
            aria-label="Parcel status filter"
            className="sv-filter-strip flex items-center gap-2 overflow-x-auto pb-0.5"
          >
            {STATUS_TABS.map((tab) => {
              const active = activeTab === tab.id;
              const count =
                tab.id === 'EXPECTED'
                  ? counters.sharedPending ?? counters.toReceive
                  : tab.id === 'RECEIVED'
                    ? counters.myReceived ?? counters.received
                    : tab.id === 'SENT'
                      ? counters.mySent ?? counters.sentPending
                      : counters.completed ?? 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setSortMode(tab.id === 'RECEIVED' ? 'receivedAt' : 'orderPlacedAt');
                    resetPagination();
                  }}
                  aria-pressed={active}
                  className={`sv-chip shrink-0 cursor-pointer min-h-11 px-4 font-medium ${
                    active ? 'sv-chip--success' : 'sv-chip--neutral'
                  }`.trim()}
                >
                  {tab.label} ({count})
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 pt-0.5" role="group" aria-label="Sort parcels">
            <button
              type="button"
              onClick={() => {
                setSortMode('orderPlacedAt');
                resetPagination();
              }}
              aria-pressed={sortMode === 'orderPlacedAt'}
              className={`sv-chip cursor-pointer min-h-10 px-3 ${
                sortMode === 'orderPlacedAt' ? 'sv-chip--info' : 'sv-chip--neutral'
              }`.trim()}
            >
              Recent Ordered
            </button>
            <button
              type="button"
              onClick={() => {
                setSortMode('receivedAt');
                resetPagination();
              }}
              aria-pressed={sortMode === 'receivedAt'}
              className={`sv-chip cursor-pointer min-h-10 px-3 ${
                sortMode === 'receivedAt' ? 'sv-chip--info' : 'sv-chip--neutral'
              }`.trim()}
            >
              Recent Received
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-3 sm:px-6 pt-3 flex flex-col gap-3">
        {/* Two Clearly Separated Scanner Modes: Receive vs Photo & Share */}
        <section aria-label="Barcode scanner modes" className="flex flex-col gap-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Button
              type="button"
              variant="primary"
              size="lg"
              fullWidth
              loading={isMatching && !scannerOpen && scanMode === 'receive'}
              onClick={startContinuousScan}
              leftIcon={<ScanBarcode className="w-5 h-5" aria-hidden="true" />}
              className="min-h-12 py-2.5"
            >
              Scan Barcode
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              fullWidth
              loading={isMatching && !scannerOpen && scanMode === 'photo-share'}
              onClick={startPhotoShareScan}
              className="min-h-12 py-2.5 border border-line"
            >
              📷 Photo &amp; Share
            </Button>
          </div>
          <p className="sv-micro text-ink-secondary m-0 px-1 leading-snug">
            Scan Barcode to claim (2nd scan opens Photo &amp; Share) · Photo &amp; Share for any received or pending parcel.
          </p>
        </section>

        {/* Search (view/filter only) */}
        <div className="w-full sm:max-w-md">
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
            placeholder="Search tracking last6 or product title"
            aria-label="Search parcels"
            leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
          />
        </div>

        {/* Compact Vertical Product List */}
        {isLoading ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            {[0, 1, 2, 3, 4].map((idx) => (
              <Card key={idx} className="p-2.5 flex items-center gap-3">
                <Skeleton variant="card" className="w-14 h-14 shrink-0" />
                <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                  <Skeleton variant="text" />
                  <Skeleton variant="pill" className="w-28" />
                </div>
              </Card>
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            title="Could not load parcels"
            description={
              error instanceof Error
                ? error.message
                : 'Check your connection and try again.'
            }
            action={{
              label: 'Retry',
              onClick: () => void refetch(),
            }}
          />
        ) : allItems.length === 0 ? (
          <EmptyState
            title={
              activeTab === 'EXPECTED'
                ? 'No unclaimed parcels in the shared pool'
                : activeTab === 'RECEIVED'
                  ? 'No parcels currently held by you'
                  : activeTab === 'SENT'
                    ? 'No sent parcels awaiting approval'
                    : 'No completed parcels yet'
            }
            description={
              activeTab === 'EXPECTED'
                ? 'When Admin adds a new parcel, it appears here for every receiver until someone scans and claims it.'
                : 'Scan a barcode from Shared Pending to claim a parcel.'
            }
          />
        ) : (
          <>
            {activeTab === 'EXPECTED' ? (
              <div className="flex flex-col gap-5">
                {expectedSections.deliveredPending.length > 0 && (
                  <section
                    aria-label="Delivered — Pending Receiver Scan"
                    className="rounded-[var(--r-md)] border border-line p-3 flex flex-col gap-2.5 min-w-0"
                    style={{
                      backgroundColor: 'var(--success-soft)',
                      borderColor: 'var(--success)',
                    }}
                  >
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <PackageCheck
                          className="w-4 h-4 shrink-0"
                          style={{ color: 'var(--success)' }}
                          aria-hidden="true"
                        />
                        <h2 className="sv-label font-bold text-ink m-0">
                          Delivered — Pending Receiver Scan
                        </h2>
                        <span className="sv-chip sv-chip--success font-bold tabular-nums">
                          {expectedSections.deliveredPending.length}
                        </span>
                      </div>
                      <p className="sv-micro text-ink-secondary m-0">
                        Amazon says delivered — scan parcel to confirm receipt
                      </p>
                    </div>
                    <div className="flex flex-col gap-2">
                      {expectedSections.deliveredPending.map((item, idx) =>
                        renderParcelCard(item, idx, 'delivered'),
                      )}
                    </div>
                  </section>
                )}

                {expectedSections.todayUrgent.length > 0 && (
                  <section
                    aria-label="Out for Delivery / Arriving Today"
                    className="flex flex-col gap-2 min-w-0"
                  >
                    <div className="flex flex-wrap items-center gap-2 px-1">
                      <Clock
                        className="w-4 h-4 shrink-0"
                        style={{ color: 'var(--danger)' }}
                        aria-hidden="true"
                      />
                      <h2 className="sv-body font-bold text-ink m-0">
                        Out for Delivery / Arriving Today
                      </h2>
                      <span className="sv-chip sv-chip--danger font-bold tabular-nums">
                        {expectedSections.todayUrgent.length}
                      </span>
                    </div>
                    <div className="flex flex-col gap-2">
                      {expectedSections.todayUrgent.map((item, idx) =>
                        renderParcelCard(item, idx, 'today'),
                      )}
                    </div>
                  </section>
                )}

                {expectedSections.tomorrowUrgent.length > 0 && (
                  <section
                    aria-label="Arriving Tomorrow"
                    className="flex flex-col gap-2 min-w-0"
                  >
                    <div className="flex flex-wrap items-center gap-2 px-1">
                      <Clock
                        className="w-4 h-4 shrink-0"
                        style={{ color: 'var(--warning)' }}
                        aria-hidden="true"
                      />
                      <h2 className="sv-label font-bold text-ink m-0">
                        Arriving Tomorrow
                      </h2>
                      <span className="sv-chip sv-chip--warning font-bold tabular-nums">
                        {expectedSections.tomorrowUrgent.length}
                      </span>
                    </div>
                    <div className="flex flex-col gap-2">
                      {expectedSections.tomorrowUrgent.map((item, idx) =>
                        renderParcelCard(item, idx, 'tomorrow'),
                      )}
                    </div>
                  </section>
                )}

                {expectedSections.upcoming.length > 0 && (
                  <section
                    aria-label="Upcoming Deliveries"
                    className="flex flex-col gap-2 min-w-0"
                  >
                    <div className="flex flex-wrap items-center gap-2 px-1">
                      <h2 className="sv-label font-semibold text-ink-secondary m-0">
                        Upcoming Deliveries
                      </h2>
                      <span className="sv-chip sv-chip--neutral font-semibold tabular-nums">
                        {expectedSections.upcoming.length}
                      </span>
                    </div>
                    <div className="flex flex-col gap-2">
                      {expectedSections.upcoming.map((item, idx) =>
                        renderParcelCard(item, idx, 'upcoming'),
                      )}
                    </div>
                  </section>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {allItems.map((item, idx) =>
                  renderParcelCard(item, idx, 'default'),
                )}
              </div>
            )}

            {listData?.hasMore && (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  loading={loadingOlder}
                  onClick={() => void handleLoadOlder()}
                  className="min-h-11"
                >
                  Load older parcels
                </Button>
              </div>
            )}
          </>
        )}

        {/* Received Today Collapsible Section (mine only) */}
        <section aria-label="Received today" className="pt-2 border-t border-line">
          <button
            type="button"
            onClick={() => setReceivedTodayOpen((v) => !v)}
            aria-expanded={receivedTodayOpen}
            className="w-full min-h-12 px-3 py-2.5 rounded-[var(--r-md)] border border-line bg-surface flex items-center justify-between gap-2 cursor-pointer text-left"
          >
            <span className="flex items-center gap-2 min-w-0">
              <PackageCheck className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
              <span className="sv-label font-semibold text-ink">Received Today</span>
              <span
                className="sv-chip tabular-nums"
                style={{
                  backgroundColor: 'var(--success-soft)',
                  color: 'var(--success)',
                }}
              >
                {counters.receivedToday}
              </span>
            </span>
            {receivedTodayOpen ? (
              <ChevronUp className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />
            )}
          </button>

          {receivedTodayOpen && (
            <div className="mt-2 flex flex-col gap-2">
              {receivedTodayQuery.isLoading ? (
                <Card className="p-3 flex flex-col gap-2">
                  <Skeleton variant="text" />
                  <Skeleton variant="text" />
                </Card>
              ) : todayItems.length === 0 ? (
                <p className="sv-label text-ink-secondary text-center py-4 m-0">
                  No parcels claimed by you today yet.
                </p>
              ) : (
                todayItems.map((it) => (
                  <div
                    key={it.id}
                    className="p-2.5 rounded-[var(--r-md)] border border-line bg-surface flex items-center gap-3 min-w-0"
                  >
                    <SmallThumb src={it.productImageUrl} alt={it.productTitle} />
                    <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                      <span className="sv-label font-medium text-ink truncate">
                        {it.productTitle}
                      </span>
                      <span className="sv-micro text-ink-secondary tabular-nums truncate">
                        {it.trackingId ? `…${it.trackingLast6 || it.trackingId.slice(-6)} · ` : ''}
                        {formatTimeOnly(it.receivedAt)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </main>

      {/* Floating + Unknown Button */}
      <div
        className="fixed right-4 z-30"
        style={{ bottom: 'calc(env(safe-area-inset-bottom) + 20px)' }}
      >
        <Button
          type="button"
          variant="secondary"
          size="lg"
          leftIcon={<Plus className="w-5 h-5 text-warning" aria-hidden="true" />}
          onClick={() => {
            setUnknownScanCode(
              sessionRawCodesRef.current.join(' | ').slice(0, 200),
            );
            setUnknownOpen(true);
          }}
          className="rounded-full min-h-13"
          style={{ boxShadow: 'var(--elev-2)' }}
        >
          Unknown
        </Button>
      </div>

      {/* Full-Screen Barcode Scanner Overlay */}
      {scannerOpen && (
        <Suspense fallback={null}>
          <VineScannerModal
            open={scannerOpen}
            continuousMode
            title={scanMode === 'photo-share' ? 'Photo & Share' : 'Scan Barcode'}
            subtitle={
              scanMode === 'photo-share'
                ? 'Scan any received or pending barcode to share'
                : 'Align barcode inside the frame'
            }
            readCount={readCount}
            isMatching={isMatching}
            scanFeedback={scanFeedback}
            onClose={handleScannerClose}
            onCodeDetected={handleCodeDetected}
          />
        </Suspense>
      )}

      {/* Smooth Scan Claim Popup ("OK, Received ✓") + Client-Side Photo & Share */}
      <BottomSheet
        open={Boolean(matchedItem)}
        onClose={handleCancelPopup}
        title={
          photoShareOnly
            ? 'Photo & Share'
            : confirmSuccess
              ? 'Parcel Claimed ✓'
              : 'Confirm & Claim Parcel'
        }
        variant="modal"
      >
        {matchedItem && (() => {
          const popupBundledItems = matchedItem.bundledItems ?? [];
          const popupBundleCount = Math.max(
            matchedItem.bundleCount ?? 1,
            popupBundledItems.length,
          );
          const effectiveReceiver =
            claimedSnapshot?.receivedBy ||
            matchedItem.receivedByReceiverName ||
            receiverName;
          const effectiveReceivedAt =
            claimedSnapshot?.receivedAt ?? matchedItem.receivedAt;
          const canShowCopyCaptured =
            Boolean(capturedPhoto) &&
            typeof ClipboardItem !== 'undefined' &&
            Boolean(navigator.clipboard?.write);

          return (
            <motion.div
              initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
              className="flex flex-col gap-3 min-w-0"
            >
              {/* Hidden file inputs (camera + fallback gallery, 100% client-side) */}
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(e) => void handlePhotoSelected(e)}
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(e) => void handlePhotoSelected(e)}
              />

              {!photoShareOnly && (
                <>
                  {confirmSuccess ? (
                    <div
                      className="p-3 rounded-[var(--r-md)] border border-line flex items-center gap-3"
                      style={{
                        backgroundColor: 'var(--success-soft)',
                        borderColor: 'var(--success)',
                      }}
                    >
                      <CheckCircle2
                        className="w-6 h-6 text-success shrink-0"
                        aria-hidden="true"
                      />
                      <div className="flex-1 min-w-0 flex flex-col">
                        <span className="sv-label font-bold text-ink">
                          Received ✓ · Claimed by {effectiveReceiver}
                        </span>
                        {effectiveReceivedAt && (
                          <span className="sv-micro text-ink-secondary tabular-nums">
                            {formatDateTime(effectiveReceivedAt)}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <span className="sv-chip sv-chip--warning self-start">
                      No receiver yet — you will claim this parcel
                    </span>
                  )}

                  <ParcelImage
                    src={matchedItem.productImageUrl}
                    alt={matchedItem.productTitle}
                    aspectClass="aspect-[4/3]"
                    roundedClass="rounded-[var(--r-md)]"
                  />

                  <h3 className="sv-h2 text-ink m-0 leading-snug">
                    {matchedItem.productTitle}
                  </h3>

                  {popupBundleCount > 1 && (
                    <div
                      className="p-3 rounded-[var(--r-md)] border border-line flex flex-col gap-2"
                      style={{ backgroundColor: 'var(--info-soft)' }}
                    >
                      <span className="sv-chip sv-chip--purple self-start font-bold tabular-nums">
                        *{popupBundleCount} — {popupBundleCount} PRODUCTS IN THIS PARCEL
                      </span>
                      {popupBundledItems.map((bi, bIdx) => (
                        <div
                          key={`${bi.orderNumber || bIdx}-${bIdx}`}
                          className="flex items-center gap-2.5 min-w-0"
                        >
                          <SmallThumb
                            src={bi.productImageUrl}
                            alt={bi.productTitle}
                          />
                          <div className="flex-1 min-w-0 flex flex-col">
                            <span className="sv-label font-medium text-ink line-clamp-2 leading-snug">
                              {bi.productTitle}
                            </span>
                            <span className="sv-micro text-ink-secondary tabular-nums">
                              Qty: {bi.available ?? 1}
                              {bi.orderDate ? ` · Ordered: ${bi.orderDate}` : ''}
                            </span>
                            {bi.orderNumber && (
                              <span className="sv-micro text-ink-secondary tabular-nums break-all">
                                Order: {bi.orderNumber}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <span className="sv-micro text-ink-secondary tabular-nums">
                    Qty: {matchedItem.available ?? 1}
                  </span>

                  {matchedItem.orderDate && (
                    <span className="sv-micro text-ink-secondary tabular-nums">
                      Ordered: {matchedItem.orderDate}
                    </span>
                  )}

                  {matchedItem.trackingId && (
                    <span className="sv-label text-ink-secondary tabular-nums break-all">
                      Tracking ID: {renderTrackingBoldLast6(matchedItem.trackingId)}
                    </span>
                  )}
                </>
              )}

              {/* Minimal Share Details Card: Product Name + Order Number only */}
              <div className="p-3 rounded-[var(--r-md)] border border-line bg-surface flex flex-col gap-1.5 min-w-0 select-text">
                <p className="sv-label text-ink m-0 leading-snug">
                  <strong className="font-semibold">Product:</strong>{' '}
                  {matchedItem.productTitle}
                </p>
                {matchedItem.orderNumber && (
                  <p className="sv-micro text-ink-secondary m-0 tabular-nums break-all">
                    <strong className="text-ink font-semibold">Order Number:</strong>{' '}
                    {matchedItem.orderNumber}
                  </p>
                )}
              </div>

              {/* Client-side Photo Capture & Preview Strip */}
              <div className="p-3 rounded-[var(--r-md)] border border-line bg-surface flex flex-col gap-2.5 min-w-0">
                <div className="flex flex-col gap-0.5">
                  <span className="sv-label font-semibold text-ink">
                    Product Photo &amp; Share
                  </span>
                  <span className="sv-micro text-ink-secondary">
                    Only your camera-clicked photo is shared — never uploaded to the server.
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    fullWidth
                    loading={compressingPhoto}
                    leftIcon={<Camera className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => cameraInputRef.current?.click()}
                    className="min-h-12"
                  >
                    {capturedPhoto ? 'Retake Photo' : 'Take Product Photo'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    fullWidth
                    disabled={compressingPhoto}
                    leftIcon={<ImagePlus className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => galleryInputRef.current?.click()}
                    className="min-h-12 border border-line"
                  >
                    Choose Photo
                  </Button>
                </div>

                {/* Preview thumbnail: Camera-clicked photo only (only this photo is shared) */}
                {capturedPhoto ? (
                  <div className="flex items-start gap-2 pt-2.5 pr-2 pb-1">
                    <div className="relative flex flex-col items-center gap-1 shrink-0 w-20">
                      <img
                        src={capturedPhoto.previewUrl}
                        alt="Captured parcel photo"
                        className="w-16 h-16 rounded-[var(--r-sm)] object-cover border border-accent bg-canvas shrink-0"
                      />
                      <button
                        type="button"
                        onClick={cleanupCapturedPhoto}
                        aria-label="Remove captured photo"
                        className="absolute -top-2 -right-2 inline-flex items-center justify-center min-w-11 min-h-11 rounded-full border-0 bg-transparent text-danger cursor-pointer p-0"
                      >
                        <span
                          className="w-6 h-6 rounded-full flex items-center justify-center border border-line bg-surface"
                          style={{ boxShadow: 'var(--elev-1)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                      </button>
                      <span className="sv-micro text-accent font-semibold text-center leading-tight">
                        Will share
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="sv-micro text-ink-tertiary m-0">
                    No camera photo yet — tap Take Product Photo to attach a photo when sharing (listing thumbnails are never shared).
                  </p>
                )}

                {/* One-tap Copy & Share Actions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    fullWidth
                    loading={sharingParcel}
                    leftIcon={<Share2 className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleShareParcel()}
                    className="min-h-12"
                  >
                    Share Photo + Details
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    fullWidth
                    leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleCopyParcelDetails()}
                    className="min-h-12"
                  >
                    Copy Details
                  </Button>
                </div>

                {/* Desktop / Non-Web-Share Fallback Row */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {canShowCopyCaptured && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      loading={copyingPhoto}
                      leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                      onClick={() => void handleCopyCapturedPhoto()}
                      className="min-h-11 px-3 border border-line"
                    >
                      Copy Photo
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    loading={buildingCard}
                    leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleShareCard('download')}
                    className="min-h-11 px-3 border border-line"
                  >
                    Download Share Card
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    loading={buildingCard}
                    leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleShareCard('copy')}
                    className="min-h-11 px-3 border border-line"
                  >
                    Copy Share Image
                  </Button>
                </div>
              </div>

              {/* Claim / Done CTA */}
              <div className="flex items-center gap-2 pt-2">
                {confirmSuccess || photoShareOnly ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    fullWidth
                    leftIcon={<CheckCircle2 className="w-5 h-5" aria-hidden="true" />}
                    onClick={handleCancelPopup}
                    className="min-h-14"
                  >
                    Done
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="lg"
                      onClick={handleCancelPopup}
                      disabled={submittingId === matchedItem.id}
                      className="min-h-14 px-4"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="lg"
                      fullWidth
                      loading={submittingId === matchedItem.id}
                      leftIcon={<CheckCircle2 className="w-5 h-5" aria-hidden="true" />}
                      onClick={() => void handleConfirmReceive(matchedItem, lastScanCode)}
                      className="min-h-14 flex-1"
                    >
                      OK, Received ✓
                    </Button>
                  </>
                )}
              </div>
            </motion.div>
          );
        })()}
      </BottomSheet>

      {/* Already Received Popup */}
      <BottomSheet
        open={Boolean(alreadyReceivedNotice)}
        onClose={() => setAlreadyReceivedNotice(null)}
        title="Already Received"
        variant="modal"
      >
        {alreadyReceivedNotice && (
          <div className="flex flex-col gap-3">
            <div
              className="p-3.5 rounded-[var(--r-md)] border border-line flex items-start gap-3"
              style={{ backgroundColor: 'var(--info-soft)' }}
            >
              <Info className="w-5 h-5 text-info shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex flex-col gap-1 min-w-0">
                <span className="sv-label font-semibold text-ink">
                  {alreadyReceivedNotice.title}
                </span>
                <span className="sv-micro text-ink-secondary">
                  Already received
                  {alreadyReceivedNotice.receivedBy
                    ? ` by ${alreadyReceivedNotice.receivedBy}`
                    : ''}
                  {alreadyReceivedNotice.receivedAt
                    ? ` on ${formatDateTime(alreadyReceivedNotice.receivedAt)}`
                    : ''}
                </span>
              </div>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              fullWidth
              onClick={() => setAlreadyReceivedNotice(null)}
              className="min-h-12"
            >
              OK
            </Button>
          </div>
        )}
      </BottomSheet>

      {/* Disambiguation Sheet */}
      <BottomSheet
        open={disambiguationCandidates.length > 1}
        onClose={() => {
          setDisambiguationCandidates([]);
          resetScanSessionState(true);
        }}
        title="Which parcel is this?"
        variant="modal"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 max-h-96 overflow-y-auto">
            {disambiguationCandidates.map((cand) => (
              <button
                key={cand.id}
                type="button"
                onClick={() => {
                  setDisambiguationCandidates([]);
                  const isNonExpected = cand.status !== 'EXPECTED';
                  const openAsPhotoShare =
                    cand.status === 'RECEIVED' ||
                    scanModeRef.current === 'photo-share';
                  if (isNonExpected && openAsPhotoShare) {
                    setClaimedSnapshot({
                      receivedBy: cand.receivedByReceiverName || receiverName,
                      receivedAt: cand.receivedAt ?? null,
                    });
                  }
                  setConfirmSuccess(isNonExpected && openAsPhotoShare);
                  setPhotoShareOnly(openAsPhotoShare);
                  setMatchedItem(cand);
                }}
                className="p-3 rounded-[var(--r-md)] border border-line bg-surface flex items-center gap-3 text-left cursor-pointer min-h-16"
              >
                <SmallThumb src={cand.productImageUrl} alt={cand.productTitle} />
                <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <span className="sv-label font-semibold text-ink line-clamp-2">
                    {cand.productTitle}
                  </span>
                  <span className="sv-micro text-ink-secondary tabular-nums">
                    {cand.trackingId ? `…${cand.trackingLast6 || cand.trackingId.slice(-6)}` : ''}
                  </span>
                  <span className={`${getStatusBadge(cand.status).cls} self-start`}>
                    {getStatusBadge(cand.status).label}
                  </span>
                </div>
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="ghost"
            fullWidth
            onClick={() => {
              setDisambiguationCandidates([]);
              resetScanSessionState(true);
            }}
            className="min-h-12"
          >
            Cancel
          </Button>
        </div>
      </BottomSheet>

      {/* Handover Recipient Sheet */}
      <BottomSheet
        open={Boolean(handoverTarget)}
        onClose={() => setHandoverTarget(null)}
        title="Sent / Handover Details"
        variant="modal"
      >
        {handoverTarget && (
          <form onSubmit={handleHandoverSheetSubmit} className="flex flex-col gap-4">
            <p className="sv-label text-ink-secondary m-0">
              Record who received <strong>{handoverTarget.productTitle}</strong>.
              Admin approval is still required after marking Sent / Gone.
            </p>
            <Input
              type="text"
              label="Recipient Name (Optional)"
              value={handoverName}
              onChange={(e) => setHandoverName(e.target.value)}
              placeholder="e.g. Courier / Buyer / Name"
            />
            <Input
              type="tel"
              label="Recipient Phone (Optional)"
              value={handoverPhone}
              onChange={(e) => setHandoverPhone(e.target.value)}
              placeholder="10-digit mobile number"
            />
            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={submittingId === handoverTarget.id}
              leftIcon={<Send className="w-5 h-5" aria-hidden="true" />}
              className="min-h-13"
            >
              Mark Sent / Gone ✓
            </Button>
          </form>
        )}
      </BottomSheet>

      {/* Unknown Package Modal */}
      <BottomSheet
        open={unknownOpen}
        onClose={() => setUnknownOpen(false)}
        title="Add Unknown Package"
        variant="modal"
      >
        <form onSubmit={(e) => void handleSaveUnknown(e)} className="flex flex-col gap-4">
          <p className="sv-label text-ink-secondary m-0">
            Save an unmatched barcode or parcel to the Unknown Tray for Admin review.
          </p>
          <Input
            type="text"
            label="Scan / Tracking Code (Optional)"
            value={unknownScanCode}
            onChange={(e) => setUnknownScanCode(e.target.value)}
            placeholder="e.g. 3763020 21297"
          />
          <Input
            type="text"
            label="Note (Optional)"
            value={unknownNote}
            onChange={(e) => setUnknownNote(e.target.value)}
            placeholder="Box size, details..."
          />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={savingUnknown}
            className="min-h-13"
          >
            Save to Unknown Tray
          </Button>
        </form>
      </BottomSheet>

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </div>
  );
}
