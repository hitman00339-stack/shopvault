import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  ListFilter,
  Lock,
  LogOut,
  MoreHorizontal,
  PackageCheck,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  User,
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
  playBeep,
  triggerHaptic,
  unlockAudio,
} from '../../lib/vineBeep';
import type { VineScanFeedback } from '../../components/vine/VineScannerModal';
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

const VineScannerModal = lazy(() =>
  import('../../components/vine/VineScannerModal').then((m) => ({
    default: m.VineScannerModal,
  })),
);

const STATUS_TABS: Array<{
  id: Extract<VineStatus, 'EXPECTED' | 'RECEIVED' | 'SENT'>;
  label: string;
}> = [
  { id: 'EXPECTED', label: 'Pending' },
  { id: 'RECEIVED', label: 'Received' },
  { id: 'SENT', label: 'Sent' },
];

const PAGE_LIMIT = 50;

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
  const label = item.sentToName || item.assignedToName || 'Gone';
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

function useFinePointer(): boolean {
  const [fine, setFine] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(pointer: fine)');
    const sync = () => setFine(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);
  return fine;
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
      onError={() => setErrored(true)}
      className="w-12 h-12 rounded-[var(--r-sm)] object-cover bg-canvas border border-line shrink-0"
    />
  );
}

export function VineReceiverPage() {
  const queryClient = useQueryClient();
  const shouldReduceMotion = useReducedMotion();
  const isFinePointer = useFinePointer();

  const initialIdentity = useMemo(() => loadVineReceiverIdentity(), []);
  const [pin, setPin] = useState<string>(initialIdentity.pin);
  const [receiverName, setReceiverName] = useState<string>(
    initialIdentity.name || 'Receiver',
  );
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinChecking, setPinChecking] = useState(false);

  const [viewScope, setViewScope] = useState<'MINE' | 'ALL'>('MINE');
  const [activeTab, setActiveTab] = useState<'EXPECTED' | 'RECEIVED' | 'SENT'>(
    'EXPECTED',
  );
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  const [extraItems, setExtraItems] = useState<VineExpectedItem[]>([]);
  const [skipCount, setSkipCount] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [receivedTodayOpen, setReceivedTodayOpen] = useState(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [readCount, setReadCount] = useState(0);
  const [isMatching, setIsMatching] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<VineScanFeedback>({
    state: 'scanning',
  });

  // Smooth Confirm Popup state ("OK, Received ✓")
  const [matchedItem, setMatchedItem] = useState<VineExpectedItem | null>(null);
  const [confirmSuccess, setConfirmSuccess] = useState(false);
  const [alreadyReceivedNotice, setAlreadyReceivedNotice] = useState<{
    title: string;
    receivedBy: string | null;
    receivedAt: string | null;
  } | null>(null);
  const [lastScanCode, setLastScanCode] = useState('');
  const [disambiguationCandidates, setDisambiguationCandidates] = useState<
    VineExpectedItem[]
  >([]);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [fallbackCandidates, setFallbackCandidates] = useState<
    VineExpectedItem[]
  >([]);
  const [fallbackSearch, setFallbackSearch] = useState('');

  const scanSessionIdRef = useRef<string | null>(null);
  const pendingCodesRef = useRef<Map<string, number>>(new Map());
  const sessionRawCodesRef = useRef<string[]>([]);
  const codeQueueRef = useRef<string[]>([]);
  const debounceTimerRef = useRef<number | null>(null);
  const flushActiveRef = useRef(false);
  const scanTimerRef = useRef<number | null>(null);
  const scanActiveRef = useRef(false);
  const readCountRef = useRef(0);

  const [receivedIdsOptimistic, setReceivedIdsOptimistic] = useState<Set<string>>(
    () => new Set(),
  );
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  // Handover recipient sheet
  const [handoverTarget, setHandoverTarget] = useState<VineExpectedItem | null>(
    null,
  );
  const [handoverName, setHandoverName] = useState('');
  const [handoverPhone, setHandoverPhone] = useState('');

  // Unknown Package modal (no A/B/C)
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

  const assignedFilter =
    viewScope === 'MINE' && receiverName && receiverName !== 'Receiver'
      ? receiverName
      : undefined;

  const handleLock = useCallback(() => {
    clearVineReceiverIdentity();
    setPin('');
    setReceiverName('Receiver');
    setPinInput('');
    setPinError(null);
    setExtraItems([]);
    setSkipCount(0);
    setReceivedTodayOpen(false);
    setViewScope('MINE');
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

  const {
    data: listData,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['vine', 'receiver', activeTab, pin, viewScope, assignedFilter ?? 'ALL'],
    queryFn: () =>
      fetchVineExpected(pin, {
        assignedTo: assignedFilter,
        status: activeTab,
        limit: PAGE_LIMIT,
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

  const fallbackExpectedQuery = useQuery({
    queryKey: ['vine', 'receiver', 'fallback-expected', pin],
    queryFn: () =>
      fetchVineExpected(pin, {
        status: 'EXPECTED',
        limit: 50,
        skip: 0,
      }),
    enabled: Boolean(pin && fallbackOpen),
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
    return merged;
  }, [listData, extraItems]);

  const filteredItems = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter((item) => {
      const hay = [
        item.productTitle,
        item.trackingId ?? '',
        item.trackingLast6 ?? '',
        item.assignedToName ?? '',
        item.receivedByReceiverName ?? '',
        item.recipient ?? '',
        item.sentToName ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allItems, debouncedSearch]);

  const resetPagination = () => {
    setExtraItems([]);
    setSkipCount(0);
  };

  const handleLoadOlder = async () => {
    if (!pin || loadingOlder || !listData?.hasMore) return;
    setLoadingOlder(true);
    try {
      const nextSkip = skipCount + PAGE_LIMIT;
      const res = await fetchVineExpected(pin, {
        assignedTo: assignedFilter,
        status: activeTab,
        limit: PAGE_LIMIT,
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

  const startContinuousScan = useCallback(() => {
    unlockAudio();
    resetScanSessionState(true);
    setFallbackOpen(false);
    setFallbackSearch('');
    setDisambiguationCandidates([]);
    setMatchedItem(null);
    setConfirmSuccess(false);
    setAlreadyReceivedNotice(null);
    setFallbackCandidates([]);
    setScanFeedback({ state: 'scanning', hasMiss: false });
    scanActiveRef.current = true;
    setScannerOpen(true);
  }, [resetScanSessionState]);

  const handleConfirmReceive = async (
    item: VineExpectedItem,
    scanCode?: string,
  ) => {
    if (!pin || submittingId === item.id || confirmSuccess) return;
    unlockAudio();
    setSubmittingId(item.id);
    setReceivedIdsOptimistic((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });

    try {
      const codeForLog =
        scanCode ||
        sessionRawCodesRef.current.join(' | ').slice(0, 200) ||
        item.trackingId ||
        undefined;
      const saved = await markVineParcelReceived(pin, item.id, {
        scanCode: codeForLog,
      });
      setConfirmSuccess(true);
      void playBeep();
      void queryClient.invalidateQueries({ queryKey: ['vine', 'receiver'] });

      scanTimerRef.current = window.setTimeout(() => {
        setMatchedItem(null);
        setConfirmSuccess(false);
        setLastScanCode('');
        resetScanSessionState(true);
        showToast(
          `Received ✓ by ${saved.receivedByReceiverName || receiverName}`,
          'success',
        );
      }, 650);
    } catch (err) {
      setReceivedIdsOptimistic((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      showToast(
        err instanceof Error ? err.message : 'Failed to mark parcel received.',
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
    unlockAudio();
    setSubmittingId(item.id);
    try {
      await markVineParcelSent(
        pin,
        item.id,
        {
          sentBy: receiverName,
          sentToName:
            recipientOpts?.sentToName || item.assignedToName || receiverName,
          sentToPhone: recipientOpts?.sentToPhone,
        },
        'receiver',
      );
      void playBeep();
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
    const recipient = handoverName.trim() || handoverTarget.assignedToName || 'Gone';
    void handleMarkSent(handoverTarget, {
      sentToName: recipient,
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
          setScanFeedback({
            state: 'already',
            title: existingItem.productTitle,
            detail: res.receivedAt ? formatDateTime(res.receivedAt) : undefined,
          });
          void playAlreadyBeep();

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
          // Close camera, light tick, open SMOOTH popup with "OK, Received ✓"
          clearScanTimers();
          scanActiveRef.current = false;
          codeQueueRef.current = [];
          setScannerOpen(false);
          setScanFeedback({ state: 'scanning' });
          setLastScanCode(
            sessionRawCodesRef.current.join(' | ').slice(0, 200) || code,
          );
          triggerHaptic(30);

          if (matchedCandidates.length > 1) {
            setDisambiguationCandidates(matchedCandidates);
          } else {
            setConfirmSuccess(false);
            setMatchedItem(res.item ?? matchedCandidates[0]);
          }
          return;
        }

        // Silent miss -> stay RED, keep camera open
        setScanFeedback((prev) =>
          prev.state === 'scanning' ? { ...prev, hasMiss: true } : prev,
        );
        if (Array.isArray(res.candidates)) {
          setFallbackCandidates(res.candidates);
        }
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

  const handlePickManuallyOpen = useCallback(() => {
    clearScanTimers();
    scanActiveRef.current = false;
    codeQueueRef.current = [];
    setScannerOpen(false);
    setFallbackSearch('');
    setFallbackOpen(true);
  }, [clearScanTimers]);

  const handleCancelPopup = useCallback(() => {
    if (confirmSuccess) return;
    setMatchedItem(null);
    setLastScanCode('');
    resetScanSessionState(true);
  }, [confirmSuccess, resetScanSessionState]);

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
      setFallbackOpen(false);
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

  const fallbackSource = useMemo(() => {
    if (fallbackCandidates.length > 0) return fallbackCandidates;
    return fallbackExpectedQuery.data?.items ?? [];
  }, [fallbackCandidates, fallbackExpectedQuery.data]);

  const fallbackList = useMemo(() => {
    const q = fallbackSearch.trim().toLowerCase();
    const list = !q
      ? fallbackSource
      : fallbackSource.filter((item) =>
          [
            item.productTitle,
            item.trackingId ?? '',
            item.trackingLast6 ?? '',
            item.assignedToName ?? '',
          ]
            .join(' ')
            .toLowerCase()
            .includes(q),
        );
    return list.slice(0, 12);
  }, [fallbackSource, fallbackSearch]);

  if (!pin) {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center px-6 py-10">
        <Card className="w-full max-w-sm p-6 flex flex-col gap-5">
          <div className="flex flex-col items-center gap-2 text-center">
            <Logo size="md" />
            <h1 className="sv-h2 text-ink m-0">Vine Receiver</h1>
            <p className="sv-label text-ink-secondary m-0">
              Sign in with your Receiver PIN to scan parcels.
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
    received: 0,
    sentPending: 0,
    receivedToday: 0,
  };

  const todayItems = receivedTodayQuery.data?.items ?? [];

  const fadeProps = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };
  const cardHover =
    !shouldReduceMotion && isFinePointer ? { scale: 1.02 } : undefined;
  const cardTap = !shouldReduceMotion ? { scale: 0.98 } : undefined;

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
              Pending {counters.toReceive}
            </span>
            <span
              className="sv-chip shrink-0 tabular-nums"
              style={{
                backgroundColor: 'var(--success-soft)',
                color: 'var(--success)',
              }}
            >
              Received {counters.received}
            </span>
            <span
              className="sv-chip shrink-0 tabular-nums"
              style={{
                backgroundColor: 'var(--warning-soft)',
                color: 'var(--warning)',
              }}
            >
              Sent {counters.sentPending}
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
                  ? counters.toReceive
                  : tab.id === 'RECEIVED'
                    ? counters.received
                    : counters.sentPending;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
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
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-3 sm:px-6 pt-3 flex flex-col gap-3">
        {/* Scan CTA Block */}
        <section aria-label="Barcode scanner" className="flex flex-col gap-2">
          <Button
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            loading={isMatching && !scannerOpen}
            onClick={startContinuousScan}
            leftIcon={<QrCode className="w-6 h-6" aria-hidden="true" />}
            className="min-h-14"
          >
            Scan Barcode
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="sv-micro text-ink-secondary m-0 leading-snug flex-1 min-w-0">
              RED while scanning · popup opens on match to tap OK, Received ✓.
            </p>
            <button
              type="button"
              onClick={handlePickManuallyOpen}
              className="inline-flex items-center gap-1.5 min-h-11 px-2 border-0 bg-transparent text-accent sv-label font-medium cursor-pointer shrink-0"
            >
              <ListFilter className="w-4 h-4" aria-hidden="true" />
              <span>Pick Manually</span>
            </button>
          </div>
        </section>

        {/* Scope Toggle ("My Products" default vs "All Pending") + Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Product list scope"
            className="flex items-center gap-2 shrink-0"
          >
            <button
              type="button"
              aria-pressed={viewScope === 'MINE'}
              onClick={() => {
                setViewScope('MINE');
                resetPagination();
              }}
              className={`sv-chip cursor-pointer min-h-11 px-4 ${
                viewScope === 'MINE' ? 'sv-chip--info font-semibold' : 'sv-chip--neutral'
              }`.trim()}
            >
              <User className="w-3.5 h-3.5" aria-hidden="true" />
              <span>My Products</span>
            </button>
            <button
              type="button"
              aria-pressed={viewScope === 'ALL'}
              onClick={() => {
                setViewScope('ALL');
                resetPagination();
              }}
              className={`sv-chip cursor-pointer min-h-11 px-4 ${
                viewScope === 'ALL' ? 'sv-chip--info font-semibold' : 'sv-chip--neutral'
              }`.trim()}
            >
              All Pending
            </button>
          </div>

          <div className="w-full sm:flex-1 sm:max-w-sm">
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
              placeholder="Search tracking last6 / title / person"
              aria-label="Search parcels"
              leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
            />
          </div>
        </div>

        {/* Cards Grid */}
        {isLoading ? (
          <div
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3"
            aria-busy="true"
          >
            {[0, 1, 2].map((idx) => (
              <Card key={idx} className="p-0 overflow-hidden flex flex-col">
                <div className="aspect-[4/3] w-full sv-skeleton" />
                <div className="p-3 flex flex-col gap-2">
                  <Skeleton variant="heading" />
                  <Skeleton variant="text" />
                  <Skeleton variant="pill" />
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
        ) : filteredItems.length === 0 ? (
          <EmptyState
            title={
              viewScope === 'MINE'
                ? activeTab === 'EXPECTED'
                  ? `No pending parcels assigned to ${receiverName}`
                  : activeTab === 'RECEIVED'
                    ? 'No received parcels held by you'
                    : 'No sent parcels awaiting approval'
                : activeTab === 'EXPECTED'
                  ? 'No pending parcels waiting'
                  : activeTab === 'RECEIVED'
                    ? 'No received parcels waiting handover'
                    : 'No sent parcels awaiting approval'
            }
            description={
              viewScope === 'MINE' && activeTab === 'EXPECTED'
                ? 'Switch to "All Pending" to check unassigned parcels or scan any barcode directly.'
                : 'Use Scan Barcode above when a parcel arrives.'
            }
            action={
              viewScope === 'MINE'
                ? {
                    label: 'View All Pending',
                    onClick: () => setViewScope('ALL'),
                  }
                : undefined
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredItems.map((item, idx) => {
                const isOptimisticDone = receivedIdsOptimistic.has(item.id);
                const isBusy = submittingId === item.id;
                const statusBadge = getStatusBadge(item.status);
                const assignedLabel = item.assignedToName || 'Unassigned';

                return (
                  <motion.div
                    key={item.id}
                    {...fadeProps}
                    whileHover={cardHover}
                    whileTap={cardTap}
                    transition={{
                      duration: 0.22,
                      delay: shouldReduceMotion ? 0 : Math.min(idx, 8) * 0.03,
                    }}
                    className="flex min-w-0"
                  >
                    <Card
                      className="p-0 overflow-hidden flex flex-col w-full min-w-0"
                      style={{
                        borderLeft:
                          item.status === 'EXPECTED'
                            ? '4px solid var(--danger)'
                            : item.status === 'RECEIVED'
                              ? '4px solid var(--success)'
                              : undefined,
                      }}
                    >
                      <div className="relative p-2 pb-0">
                        <ParcelImage
                          src={item.productImageUrl}
                          alt={item.productTitle}
                          aspectClass="aspect-[4/3]"
                          roundedClass="rounded-[var(--r-md)]"
                        />
                        <span
                          className="absolute top-4 left-4 max-w-[52%] rounded-full bg-surface border border-line inline-flex overflow-hidden"
                          style={{ boxShadow: 'var(--elev-1)' }}
                        >
                          <span className="sv-chip sv-chip--purple truncate">
                            {assignedLabel}
                          </span>
                        </span>
                        <span
                          className="absolute top-4 right-4 max-w-[46%] rounded-full bg-surface border border-line inline-flex overflow-hidden"
                          style={{ boxShadow: 'var(--elev-1)' }}
                        >
                          <span className={`${statusBadge.cls} truncate`}>
                            {statusBadge.label}
                          </span>
                        </span>
                      </div>

                      <div className="p-3 flex flex-col gap-2 flex-1 min-w-0">
                        <h2 className="sv-body font-semibold text-ink m-0 line-clamp-2 leading-snug">
                          {item.productTitle}
                        </h2>

                        <div className="flex flex-col gap-1 text-ink-secondary min-w-0">
                          {item.trackingId && (
                            <span className="sv-label tabular-nums break-all">
                              Tracking: {renderTrackingBoldLast6(item.trackingId)}
                            </span>
                          )}
                          {item.expectedDate && activeTab === 'EXPECTED' && (
                            <span className="sv-micro text-ink-tertiary">
                              Expected: {item.expectedDate}
                            </span>
                          )}
                          {item.receivedAt && activeTab !== 'EXPECTED' && (
                            <span className="sv-chip sv-chip--success self-start tabular-nums">
                              Received ✓
                              {item.receivedByReceiverName
                                ? ` by ${item.receivedByReceiverName}`
                                : ''}{' '}
                              · {formatTimeOnly(item.receivedAt)}
                            </span>
                          )}
                          {item.sentAt &&
                            (activeTab === 'SENT' ||
                              item.status === 'COMPLETED' ||
                              item.status === 'HANDED_OVER') && (
                              <span className="sv-micro text-ink-secondary">
                                Sent by{' '}
                                {item.sentByReceiverName ||
                                  item.sentBy ||
                                  'Receiver'}{' '}
                                → {formatHandover(item)}
                              </span>
                            )}
                        </div>

                        <div className="mt-auto pt-1.5 flex flex-col gap-2">
                          {activeTab === 'EXPECTED' && (
                            <Button
                              type="button"
                              variant={isOptimisticDone ? 'secondary' : 'primary'}
                              size="lg"
                              fullWidth
                              disabled={isOptimisticDone}
                              leftIcon={
                                <CheckCircle2
                                  className={`w-5 h-5 ${
                                    isOptimisticDone ? 'text-success' : ''
                                  }`.trim()}
                                  aria-hidden="true"
                                />
                              }
                              onClick={() => {
                                unlockAudio();
                                setConfirmSuccess(false);
                                setMatchedItem(item);
                              }}
                              className="min-h-13"
                            >
                              Mark Received
                            </Button>
                          )}

                          {activeTab === 'RECEIVED' && (
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                variant="secondary"
                                size="lg"
                                fullWidth
                                loading={isBusy}
                                leftIcon={<Send className="w-5 h-5" aria-hidden="true" />}
                                onClick={() => void handleMarkSent(item)}
                                className="min-h-13 flex-1"
                              >
                                Sent / Gone
                              </Button>
                              <button
                                type="button"
                                disabled={isBusy}
                                aria-label="Send to another person"
                                onClick={() => {
                                  setHandoverTarget(item);
                                  setHandoverName(item.assignedToName || '');
                                  setHandoverPhone('');
                                }}
                                className="inline-flex items-center justify-center min-w-13 min-h-13 rounded-[var(--r-md)] border border-line bg-surface text-ink-secondary cursor-pointer shrink-0"
                              >
                                <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
                              </button>
                            </div>
                          )}

                          {activeTab === 'SENT' && (
                            <div className="pt-2 border-t border-line flex flex-col gap-1">
                              <span className="sv-chip sv-chip--blue self-start">
                                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Sent — Awaiting Admin Approval</span>
                              </span>
                              <span className="sv-micro text-ink-tertiary tabular-nums">
                                Sent at {formatDateTime(item.sentAt)}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </Card>
                  </motion.div>
                );
              })}
            </div>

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

        {/* Received Today Collapsible Section */}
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
                  No parcels marked received today yet.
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
                        {it.assignedToName ? `${it.assignedToName} · ` : ''}
                        {it.receivedByReceiverName
                          ? `by ${it.receivedByReceiverName} · `
                          : ''}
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

      {/* Continuous Barcode Scanner Modal */}
      {scannerOpen && (
        <Suspense fallback={null}>
          <VineScannerModal
            open={scannerOpen}
            continuousMode
            readCount={readCount}
            scanFeedback={scanFeedback}
            onClose={handleScannerClose}
            onCodeDetected={handleCodeDetected}
            onPickManually={handlePickManuallyOpen}
          />
        </Suspense>
      )}

      {/* SMOOTH SCAN MATCH POPUP ("OK, Received ✓") */}
      <BottomSheet
        open={Boolean(matchedItem)}
        onClose={handleCancelPopup}
        title={confirmSuccess ? 'Parcel Received ✓' : 'Confirm Parcel Received'}
        variant="modal"
      >
        {matchedItem && (
          <motion.div
            initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
            className="flex flex-col gap-3"
          >
            {confirmSuccess ? (
              <div className="py-6 flex flex-col items-center justify-center gap-3 text-center">
                <motion.div
                  initial={shouldReduceMotion ? false : { scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                  className="w-16 h-16 rounded-full flex items-center justify-center"
                  style={{ backgroundColor: 'var(--success-soft)' }}
                >
                  <CheckCircle2 className="w-10 h-10 text-success" aria-hidden="true" />
                </motion.div>
                <span className="sv-h2 text-ink">Received ✓</span>
                <span className="sv-label text-ink-secondary">
                  Recorded under {receiverName}
                </span>
              </div>
            ) : (
              <>
                <ParcelImage
                  src={matchedItem.productImageUrl}
                  alt={matchedItem.productTitle}
                  aspectClass="aspect-[4/3]"
                  roundedClass="rounded-[var(--r-md)]"
                />

                <h3 className="sv-h2 text-ink m-0 leading-snug">
                  {matchedItem.productTitle}
                </h3>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="sv-chip sv-chip--purple">
                    Assigned to: {matchedItem.assignedToName || 'Unassigned'}
                  </span>
                  {matchedItem.trackingId && (
                    <span className="sv-chip sv-chip--neutral tabular-nums">
                      …{matchedItem.trackingLast6 || matchedItem.trackingId.slice(-6)}
                    </span>
                  )}
                </div>

                {matchedItem.trackingId && (
                  <span className="sv-micro text-ink-secondary tabular-nums break-all">
                    Tracking ID: {renderTrackingBoldLast6(matchedItem.trackingId)}
                  </span>
                )}

                <div className="flex items-center gap-2 pt-2">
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
                </div>
              </>
            )}
          </motion.div>
        )}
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
                  setConfirmSuccess(false);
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
                    {cand.assignedToName ? `${cand.assignedToName} · ` : ''}
                    {cand.trackingId ? `…${cand.trackingLast6 || cand.trackingId.slice(-6)}` : ''}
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

      {/* Manual Picker Fallback Sheet */}
      <BottomSheet
        open={fallbackOpen}
        onClose={() => {
          setFallbackOpen(false);
          resetScanSessionState(true);
        }}
        title="Pick Parcel Manually"
        variant="modal"
      >
        <div className="flex flex-col gap-3">
          <Input
            type="search"
            value={fallbackSearch}
            onChange={(e) => setFallbackSearch(e.target.value)}
            onClear={() => setFallbackSearch('')}
            placeholder="Filter by tracking last6, title, person"
            aria-label="Filter pending parcels"
            leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
          />

          <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
            {fallbackExpectedQuery.isLoading && fallbackSource.length === 0 ? (
              <Skeleton variant="card" />
            ) : fallbackList.length === 0 ? (
              <p className="sv-label text-ink-secondary text-center py-4 m-0">
                No matching pending parcels found.
              </p>
            ) : (
              fallbackList.map((cand) => (
                <button
                  key={cand.id}
                  type="button"
                  onClick={() => {
                    setFallbackOpen(false);
                    setConfirmSuccess(false);
                    setMatchedItem(cand);
                  }}
                  className="p-2.5 rounded-[var(--r-md)] border border-line bg-surface flex items-center gap-3 text-left cursor-pointer min-h-16"
                >
                  <SmallThumb src={cand.productImageUrl} alt={cand.productTitle} />
                  <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="sv-label font-semibold text-ink line-clamp-2">
                      {cand.productTitle}
                    </span>
                    <span className="sv-micro text-ink-secondary tabular-nums">
                      {cand.assignedToName ? `${cand.assignedToName} · ` : ''}
                      {cand.trackingId ? `…${cand.trackingLast6 || cand.trackingId.slice(-6)}` : ''}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
            <Button
              type="button"
              variant="secondary"
              loading={savingUnknown}
              onClick={() =>
                void handleSaveUnknown(
                  undefined,
                  sessionRawCodesRef.current.join(' | ').slice(0, 200) || undefined,
                )
              }
              className="min-h-12"
            >
              Save as Unknown
            </Button>
            <Button
              type="button"
              variant="primary"
              leftIcon={<QrCode className="w-4 h-4" aria-hidden="true" />}
              onClick={startContinuousScan}
              className="min-h-12"
            >
              Scan Again
            </Button>
          </div>
        </div>
      </BottomSheet>

      {/* Handover Recipient Sheet (no A/B/C) */}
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
              label="Recipient Name"
              value={handoverName}
              onChange={(e) => setHandoverName(e.target.value)}
              placeholder={handoverTarget.assignedToName || 'e.g. Person / Courier'}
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

      {/* Unknown Package Modal (no A/B/C) */}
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
            placeholder="Box size, recipient hint..."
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
