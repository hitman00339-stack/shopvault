import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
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
} from 'lucide-react';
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
import { DEFAULT_PRODUCT_IMAGE } from '../../data/products';
import { useDebounce } from '../../lib/useDebounce';
import { playAlreadyBeep, playBeep, unlockAudio } from '../../lib/vineBeep';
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
  type VineMemberCode,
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

const MEMBER_FILTERS: Array<{ id: 'ALL' | VineMemberCode; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'A', label: 'A' },
  { id: 'B', label: 'B' },
  { id: 'C', label: 'C' },
];

const PAGE_LIMIT = 50;

function formatMatchedByLabel(code: string | null): string {
  switch (code) {
    case 'TRACKING_ID':
      return 'TRACKING_ID';
    case 'TRACKING_TOKEN':
      return 'TRACKING_TOKEN';
    case 'ORDER':
    case 'ORDER_NO':
      return 'ORDER';
    case 'ORDER_LAST4':
    case 'LAST4':
      return 'ORDER_LAST4';
    case 'TRACKING':
      return 'TRACKING';
    case 'AMWB':
      return 'AMWB';
    case 'SHIPMENT':
    case 'SHIPMENT_ID':
      return 'SHIPMENT';
    case 'SELLER_REF':
      return 'SELLER_REF';
    case 'PINCODE_MATCH':
      return 'PINCODE_MATCH';
    case 'TOKEN':
      return 'TOKEN';
    case 'MANUAL':
      return 'MANUAL';
    default:
      return code || 'MATCHED';
  }
}

function getMemberChipClass(memberCode: string): string {
  if (memberCode === 'B') return 'sv-chip sv-chip--orange';
  if (memberCode === 'C') return 'sv-chip sv-chip--purple';
  return 'sv-chip sv-chip--blue';
}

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
  const label =
    item.sentToName ||
    (item.sentToMemberCode
      ? `Member ${item.sentToMemberCode}`
      : `Member ${item.memberCode}`);
  return item.sentToPhone ? `${label} (${item.sentToPhone})` : label;
}

function extractCompactShipTo(recipient: string | null): string | null {
  if (!recipient) return null;
  const cleaned = recipient.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  const pinMatch = cleaned.match(/\b[1-9]\d{5}\b/);
  const parts = cleaned
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    const tail = parts[parts.length - 1];
    const cityPart = parts[parts.length - 2];
    if (pinMatch && !tail.includes(pinMatch[0])) {
      return `${cityPart}, ${tail} ${pinMatch[0]}`.slice(0, 72);
    }
    return `${cityPart}, ${tail}`.slice(0, 72);
  }
  return cleaned.slice(0, 72);
}

function renderOrderNumberParts(orderNumber: string, last4: string) {
  if (last4 && orderNumber.endsWith(last4)) {
    return (
      <>
        {orderNumber.slice(0, orderNumber.length - last4.length)}
        <strong className="font-bold text-ink">{last4}</strong>
      </>
    );
  }
  return orderNumber;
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

function renderTrackingIdBoldLast6(trackingId: string) {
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
        <span
          className="text-4xl font-bold select-none"
          style={{ color: 'var(--ink-secondary)' }}
        >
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

  const [activeTab, setActiveTab] = useState<'EXPECTED' | 'RECEIVED' | 'SENT'>(
    'EXPECTED',
  );
  const [memberFilter, setMemberFilter] = useState<'ALL' | VineMemberCode>('ALL');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  const [extraItems, setExtraItems] = useState<VineExpectedItem[]>([]);
  const [skipCount, setSkipCount] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [confirmTapId, setConfirmTapId] = useState<string | null>(null);
  const [receivedTodayOpen, setReceivedTodayOpen] = useState(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanSessionId, setScanSessionId] = useState<string | null>(null);
  const [readCount, setReadCount] = useState(0);
  const [isMatching, setIsMatching] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<VineScanFeedback>({
    state: 'scanning',
  });
  const [matchedItem, setMatchedItem] = useState<VineExpectedItem | null>(null);
  const [matchedBy, setMatchedBy] = useState<string | null>(null);
  const [lastScanCode, setLastScanCode] = useState('');
  const [disambiguationCandidates, setDisambiguationCandidates] = useState<
    VineExpectedItem[]
  >([]);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [fallbackCandidates, setFallbackCandidates] = useState<
    VineExpectedItem[]
  >([]);
  const [fallbackSingleCandidate, setFallbackSingleCandidate] =
    useState<VineExpectedItem | null>(null);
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

  // Handover recipient quick-select sheet
  const [handoverTarget, setHandoverTarget] = useState<VineExpectedItem | null>(
    null,
  );
  const [handoverChoice, setHandoverChoice] = useState<
    'ORIGINAL' | 'A' | 'B' | 'C' | 'OTHER'
  >('ORIGINAL');
  const [handoverName, setHandoverName] = useState('');
  const [handoverPhone, setHandoverPhone] = useState('');

  const [unknownOpen, setUnknownOpen] = useState(false);
  const [unknownNote, setUnknownNote] = useState('');
  const [unknownMember, setUnknownMember] = useState<VineMemberCode | ''>('');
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
    setConfirmTapId(null);
    setReceivedTodayOpen(false);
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
    queryKey: ['vine', 'receiver', activeTab, pin, memberFilter],
    queryFn: () =>
      fetchVineExpected(pin, {
        member: memberFilter,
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

  // Lazy-fetch last 20 received-today items only when collapsible section expands
  const receivedTodayQuery = useQuery({
    queryKey: ['vine', 'receiver', 'today', pin],
    queryFn: () => fetchVineReceivedToday(pin, 20),
    enabled: Boolean(pin && receivedTodayOpen),
    staleTime: 60_000,
  });

  // Lazy-fetch pending EXPECTED items if user opens manual picker while on another tab
  const fallbackExpectedQuery = useQuery({
    queryKey: ['vine', 'receiver', 'fallback-expected', pin],
    queryFn: () =>
      fetchVineExpected(pin, {
        status: 'EXPECTED',
        limit: 50,
        skip: 0,
      }),
    enabled: Boolean(
      pin && fallbackOpen && fallbackCandidates.length === 0 && activeTab !== 'EXPECTED',
    ),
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
        item.orderNumber,
        item.last4,
        item.amwb ?? '',
        item.shipmentId ?? '',
        item.trackingId ?? '',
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
    setConfirmTapId(null);
  };

  const handleLoadOlder = async () => {
    if (!pin || loadingOlder || !listData?.hasMore) return;
    setLoadingOlder(true);
    try {
      const nextSkip = skipCount + PAGE_LIMIT;
      const res = await fetchVineExpected(pin, {
        member: memberFilter,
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
      setScanSessionId(null);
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
    setMatchedBy(null);
    setFallbackCandidates([]);
    setFallbackSingleCandidate(null);
    setConfirmTapId(null);
    setScanFeedback({ state: 'scanning', hasMiss: false });
    scanActiveRef.current = true;
    setScannerOpen(true);
  }, [resetScanSessionState]);

  const handleReceive = async (item: VineExpectedItem, scanCode?: string) => {
    if (!pin || submittingId === item.id) return;
    unlockAudio();
    setSubmittingId(item.id);
    setConfirmTapId(null);
    setReceivedIdsOptimistic((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });

    try {
      const codeForLog =
        scanCode ||
        sessionRawCodesRef.current.join(' | ').slice(0, 200) ||
        undefined;
      await markVineParcelReceived(pin, item.id, { scanCode: codeForLog });
      void playBeep();
      resetScanSessionState(true);
      setMatchedItem(null);
      setMatchedBy(null);
      setDisambiguationCandidates([]);
      setFallbackOpen(false);
      setLastScanCode('');
      showToast('Received ✓', 'success');
      void queryClient.invalidateQueries({ queryKey: ['vine', 'receiver'] });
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
      sentToMemberCode?: VineMemberCode | '';
      sentToName?: string;
      sentToPhone?: string;
    },
  ) => {
    if (!pin || submittingId === item.id) return;
    unlockAudio();
    setSubmittingId(item.id);
    try {
      const defaultMember =
        item.memberCode === 'A' ||
        item.memberCode === 'B' ||
        item.memberCode === 'C'
          ? item.memberCode
          : '';
      await markVineParcelSent(
        pin,
        item.id,
        {
          sentBy: receiverName,
          sentToMemberCode: recipientOpts?.sentToMemberCode ?? defaultMember,
          sentToName:
            recipientOpts?.sentToName ?? `Member ${item.memberCode}`,
          sentToPhone: recipientOpts?.sentToPhone,
        },
        'receiver',
      );
      void playBeep();
      setHandoverTarget(null);
      setHandoverName('');
      setHandoverPhone('');
      setHandoverChoice('ORIGINAL');
      showToast(
        item.publishedProductId
          ? 'Marked Sent / Gone — hidden from Fixed Store, awaiting Admin approval.'
          : 'Marked Sent / Gone — awaiting Admin approval.',
        'success',
      );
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
    if (handoverChoice === 'OTHER') {
      if (!handoverName.trim()) {
        showToast('Enter recipient name or select a member.', 'danger');
        return;
      }
      void handleMarkSent(handoverTarget, {
        sentToMemberCode: '',
        sentToName: handoverName.trim(),
        sentToPhone: handoverPhone.trim() || undefined,
      });
      return;
    }
    const code: VineMemberCode =
      handoverChoice === 'ORIGINAL'
        ? handoverTarget.memberCode === 'B' || handoverTarget.memberCode === 'C'
          ? handoverTarget.memberCode
          : 'A'
        : handoverChoice;
    void handleMarkSent(handoverTarget, {
      sentToMemberCode: code,
      sentToName: `Member ${code}`,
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
          setScanSessionId(res.sessionId);
        }

        const matchedCandidates = Array.isArray(res.candidates)
          ? res.candidates
          : [];

        if (res.matched && res.autoReceive && res.item) {
          // Backend auto-received! Turn status bar GREEN, beep/vibrate, auto-close after ~700ms
          clearScanTimers();
          scanActiveRef.current = false;
          codeQueueRef.current = [];
          const receivedItem = res.item;
          setReceivedIdsOptimistic((prev) => {
            const next = new Set(prev);
            next.add(receivedItem.id);
            return next;
          });
          setScanFeedback({
            state: 'matched',
            title: receivedItem.productTitle,
          });
          void playBeep();
          void queryClient.invalidateQueries({ queryKey: ['vine', 'receiver'] });

          scanTimerRef.current = window.setTimeout(() => {
            setScannerOpen(false);
            setScanFeedback({ state: 'scanning' });
            resetScanSessionState(true);
            showToast(
              `Received by ${receivedItem.receivedByReceiverName || receiverName} · ${formatTimeOnly(receivedItem.receivedAt)}`,
              'success',
            );
          }, 700);
          return;
        }

        if (res.matched && res.alreadyReceived && res.item) {
          // Already received earlier -> BLUE/GREY status bar, soft 520Hz beep, auto-close after ~800ms
          clearScanTimers();
          scanActiveRef.current = false;
          codeQueueRef.current = [];
          const existingItem = res.item;
          setScanFeedback({
            state: 'already',
            title: existingItem.productTitle,
            detail: existingItem.receivedAt
              ? formatDateTime(existingItem.receivedAt)
              : undefined,
          });
          void playAlreadyBeep();

          scanTimerRef.current = window.setTimeout(() => {
            setScannerOpen(false);
            setScanFeedback({ state: 'scanning' });
            resetScanSessionState(true);
            showToast(
              existingItem.receivedAt
                ? `Already received on ${formatDateTime(existingItem.receivedAt)}`
                : 'Parcel was already received',
              'success',
            );
          }, 800);
          return;
        }

        if (res.matched && (res.item || matchedCandidates.length > 0)) {
          // Legacy tied match fallback -> close camera & open disambiguation/confirm sheet
          clearScanTimers();
          scanActiveRef.current = false;
          codeQueueRef.current = [];
          setScannerOpen(false);
          setLastScanCode(
            sessionRawCodesRef.current.join(' | ').slice(0, 200) || code,
          );
          setMatchedBy(res.matchedBy ?? 'TRACKING_TOKEN');
          void playBeep();

          if (matchedCandidates.length > 1) {
            setDisambiguationCandidates(matchedCandidates);
          } else {
            setMatchedItem(res.item ?? matchedCandidates[0]);
          }
          return;
        }

        // Silent miss -> stay RED, show quiet hint under status bar
        setScanFeedback((prev) =>
          prev.state === 'scanning' ? { ...prev, hasMiss: true } : prev,
        );
        if (Array.isArray(res.candidates)) {
          setFallbackCandidates(res.candidates);
        }
        setFallbackSingleCandidate(res.singleCandidate ?? null);
      } catch {
        // Silent failure during continuous scan; retry once after 1.5s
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
    [pin, clearScanTimers, queryClient, receiverName, resetScanSessionState, showToast],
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
    const hadReadsWithoutMatch = readCountRef.current > 0;
    clearScanTimers();
    scanActiveRef.current = false;
    codeQueueRef.current = [];
    setScannerOpen(false);
    if (hadReadsWithoutMatch) {
      setFallbackOpen(true);
    } else {
      resetScanSessionState(true);
    }
  }, [clearScanTimers, resetScanSessionState]);

  const handlePickManuallyOpen = useCallback(() => {
    clearScanTimers();
    scanActiveRef.current = false;
    codeQueueRef.current = [];
    setScannerOpen(false);
    setFallbackSearch('');
    setFallbackOpen(true);
  }, [clearScanTimers]);

  const handleCancelConfirm = useCallback(() => {
    setMatchedItem(null);
    setMatchedBy(null);
    setLastScanCode('');
    resetScanSessionState(true);
  }, [resetScanSessionState]);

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
        memberCode: unknownMember || undefined,
        scanCode:
          (presetScan ?? (unknownScanCode || joinedCodes)).trim() || undefined,
      });
      setUnknownOpen(false);
      setFallbackOpen(false);
      setUnknownNote('');
      setUnknownMember('');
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
    if (activeTab === 'EXPECTED') return allItems;
    return fallbackExpectedQuery.data?.items ?? [];
  }, [fallbackCandidates, activeTab, allItems, fallbackExpectedQuery.data]);

  const effectiveSingleCandidate =
    fallbackSingleCandidate ??
    (fallbackSource.length === 1 ? fallbackSource[0] : null);

  const fallbackList = useMemo(() => {
    const q = fallbackSearch.trim().toLowerCase();
    const list = !q
      ? fallbackSource
      : fallbackSource.filter((item) =>
          [
            item.productTitle,
            item.orderNumber,
            item.last4,
            item.amwb ?? '',
            item.recipient ?? '',
          ]
            .join(' ')
            .toLowerCase()
            .includes(q),
        );
    return list.slice(0, 10);
  }, [fallbackSource, fallbackSearch]);

  if (!pin) {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center px-6 py-10">
        <Card className="w-full max-w-sm p-6 flex flex-col gap-5">
          <div className="flex flex-col items-center gap-2 text-center">
            <Logo size="md" />
            <h1 className="sv-h2 text-ink m-0">Vine Receiver</h1>
            <p className="sv-label text-ink-secondary m-0">
              Sealed parcels intake for Members A, B &amp; C.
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
      {/* STICKY 3-ROW GLASS TOP BAR */}
      <header className="sticky top-0 z-20 sv-glass border-b border-line">
        <div className="max-w-5xl mx-auto px-3 sm:px-6 pt-2.5 pb-2 flex flex-col gap-2">
          {/* Row 1: Brand + Receiver pill + Switch/Logout */}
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

          {/* Row 2: Sticky Color-Coded Counters Strip */}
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

          {/* Row 3: Horizontal Filter Tabs */}
          <nav
            aria-label="Parcel workflow status"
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
        {/* SCAN CTA BLOCK — always immediately below sticky top bar */}
        <section
          aria-label="Barcode and QR scanner"
          className="flex flex-col gap-2"
        >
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
              RED while scanning · GREEN on match (auto-saves parcel &amp; time).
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
          {scanSessionId && !scannerOpen && readCount > 0 && !matchedItem && (
            <span className="sv-micro text-ink-tertiary px-1 tabular-nums">
              {readCount === 1 ? '1 code read' : `${readCount} codes read`} in last scan
            </span>
          )}
        </section>

        {/* SEARCH + MEMBER FILTER PILLS */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="w-full sm:flex-1 sm:max-w-sm">
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
              placeholder="Search tracking last6 / product / member"
              aria-label="Search parcels"
              leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
            />
          </div>

          <nav
            aria-label="Filter by Vine member"
            className="sv-filter-strip flex items-center gap-2 overflow-x-auto pb-0.5 shrink-0"
          >
            {MEMBER_FILTERS.map((f) => {
              const active = memberFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setMemberFilter(f.id);
                    resetPagination();
                  }}
                  aria-pressed={active}
                  className={`sv-chip shrink-0 cursor-pointer min-h-11 px-4 ${
                    active ? 'sv-chip--info font-semibold' : 'sv-chip--neutral'
                  }`.trim()}
                >
                  {f.id === 'ALL' ? 'All' : `Member ${f.label}`}
                </button>
              );
            })}
          </nav>
        </div>

        {/* PARCELS GRID */}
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
              activeTab === 'EXPECTED'
                ? 'No expected parcels waiting'
                : activeTab === 'RECEIVED'
                  ? 'No received parcels waiting handover'
                  : 'No sent parcels awaiting approval'
            }
            description={
              activeTab === 'EXPECTED'
                ? 'Forwarded Amazon shipment emails appear here automatically. Unlisted boxes can be saved to the Unknown Tray.'
                : activeTab === 'RECEIVED'
                  ? 'Mark incoming sealed parcels Received ✓ to see them here for Sent / Gone handover.'
                  : 'Parcels you mark Sent / Gone appear here until Admin approves them.'
            }
            action={
              activeTab === 'EXPECTED'
                ? {
                    label: 'Add Unknown Package',
                    onClick: () => setUnknownOpen(true),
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
                const isConfirmingTap = confirmTapId === item.id;
                const statusBadge = getStatusBadge(item.status);
                const compactShipTo = extractCompactShipTo(item.recipient);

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
                      {/* Large product image with floating Member & Status badges */}
                      <div className="relative p-2 pb-0">
                        <ParcelImage
                          src={item.productImageUrl}
                          alt={item.productTitle}
                          aspectClass="aspect-[4/3]"
                          roundedClass="rounded-[var(--r-md)]"
                        />
                        <span
                          className="absolute top-4 left-4 rounded-full bg-surface border border-line inline-flex"
                          style={{ boxShadow: 'var(--elev-1)' }}
                        >
                          <span className={getMemberChipClass(item.memberCode)}>
                            Member {item.memberCode}
                          </span>
                        </span>
                        <span
                          className="absolute top-4 right-4 max-w-[60%] rounded-full bg-surface border border-line inline-flex overflow-hidden"
                          style={{ boxShadow: 'var(--elev-1)' }}
                        >
                          <span className={`${statusBadge.cls} truncate`}>
                            {statusBadge.label}
                          </span>
                        </span>
                      </div>

                      {/* Card Body */}
                      <div className="p-3 flex flex-col gap-2 flex-1 min-w-0">
                        <h2 className="sv-body font-semibold text-ink m-0 line-clamp-2 leading-snug">
                          {item.productTitle}
                        </h2>

                        <div className="flex flex-col gap-1 text-ink-secondary min-w-0">
                          {item.trackingId ? (
                            <span className="sv-label text-ink-secondary tabular-nums break-all">
                              Tracking:{' '}
                              {renderTrackingIdBoldLast6(item.trackingId)}
                            </span>
                          ) : (
                            <span className="sv-micro tabular-nums break-all">
                              Order{' '}
                              {renderOrderNumberParts(
                                item.orderNumber,
                                item.last4,
                              )}
                            </span>
                          )}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            {item.expectedDate && activeTab === 'EXPECTED' && (
                              <span className="sv-micro text-ink-tertiary">
                                Expected: {item.expectedDate}
                              </span>
                            )}
                            {item.amwb && (
                              <span className="sv-micro tabular-nums">
                                AMWB {item.amwb}
                              </span>
                            )}
                          </div>

                          {compactShipTo && (
                            <span
                              className="sv-micro text-ink-tertiary truncate"
                              title={item.recipient ?? undefined}
                            >
                              {compactShipTo}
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

                        {/* Card Primary Actions pinned to bottom */}
                        <div className="mt-auto pt-1.5 flex flex-col gap-2">
                          {activeTab === 'EXPECTED' && (
                            <>
                              {isConfirmingTap && !isOptimisticDone ? (
                                <div className="flex items-center gap-2">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="md"
                                    disabled={isBusy}
                                    onClick={() => setConfirmTapId(null)}
                                    className="min-h-13 px-3"
                                  >
                                    Cancel
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="primary"
                                    size="lg"
                                    fullWidth
                                    loading={isBusy}
                                    leftIcon={
                                      <CheckCircle2
                                        className="w-5 h-5"
                                        aria-hidden="true"
                                      />
                                    }
                                    onClick={() => void handleReceive(item)}
                                    className="min-h-13 flex-1"
                                  >
                                    Mark as Received?
                                  </Button>
                                </div>
                              ) : (
                                <Button
                                  type="button"
                                  variant={
                                    isOptimisticDone ? 'secondary' : 'primary'
                                  }
                                  size="lg"
                                  fullWidth
                                  loading={isBusy}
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
                                    setConfirmTapId(item.id);
                                  }}
                                  className="min-h-13"
                                >
                                  Mark Received
                                </Button>
                              )}
                            </>
                          )}

                          {activeTab === 'RECEIVED' && (
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                variant="secondary"
                                size="lg"
                                fullWidth
                                loading={isBusy}
                                leftIcon={
                                  <Send
                                    className="w-5 h-5"
                                    aria-hidden="true"
                                  />
                                }
                                onClick={() => void handleMarkSent(item)}
                                className="min-h-13 flex-1"
                              >
                                Sent / Gone
                              </Button>
                              <button
                                type="button"
                                disabled={isBusy}
                                aria-label="Sent to other receiver"
                                onClick={() => {
                                  setHandoverTarget(item);
                                  setHandoverChoice('ORIGINAL');
                                  setHandoverName('');
                                  setHandoverPhone('');
                                }}
                                className="inline-flex items-center justify-center min-w-13 min-h-13 rounded-[var(--r-md)] border border-line bg-surface text-ink-secondary cursor-pointer shrink-0"
                              >
                                <MoreHorizontal
                                  className="w-5 h-5"
                                  aria-hidden="true"
                                />
                              </button>
                            </div>
                          )}

                          {activeTab === 'SENT' && (
                            <div className="pt-2 border-t border-line flex flex-col gap-1">
                              <span className="sv-chip sv-chip--blue self-start">
                                <Clock
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                                <span>Sent — Awaiting Admin Approval</span>
                              </span>
                              <span className="sv-micro text-ink-tertiary tabular-nums">
                                Sent at {formatDateTime(item.sentAt)}
                              </span>
                            </div>
                          )}

                          {(item.status === 'COMPLETED' ||
                            item.status === 'HANDED_OVER') &&
                            activeTab !== 'SENT' && (
                              <div className="pt-2 border-t border-line flex items-center justify-between gap-2">
                                <span className="sv-chip sv-chip--success">
                                  Completed
                                </span>
                                {item.approvedAt && (
                                  <span className="sv-micro text-ink-tertiary tabular-nums">
                                    {formatDateTime(item.approvedAt)}
                                  </span>
                                )}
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

        {/* COLLAPSIBLE RECEIVED TODAY SECTION */}
        <section
          aria-label="Received today"
          className="pt-2 border-t border-line"
        >
          <button
            type="button"
            onClick={() => setReceivedTodayOpen((v) => !v)}
            aria-expanded={receivedTodayOpen}
            className="w-full min-h-12 px-3 py-2.5 rounded-[var(--r-md)] border border-line bg-surface flex items-center justify-between gap-2 cursor-pointer text-left"
          >
            <span className="flex items-center gap-2 min-w-0">
              <PackageCheck
                className="w-4 h-4 text-success shrink-0"
                aria-hidden="true"
              />
              <span className="sv-label font-semibold text-ink">
                Received Today
              </span>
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
              <ChevronUp
                className="w-4 h-4 text-ink-secondary shrink-0"
                aria-hidden="true"
              />
            ) : (
              <ChevronDown
                className="w-4 h-4 text-ink-secondary shrink-0"
                aria-hidden="true"
              />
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
                    <img
                      src={it.productImageUrl || DEFAULT_PRODUCT_IMAGE}
                      alt={it.productTitle}
                      loading="lazy"
                      decoding="async"
                      className="w-12 h-12 rounded-[var(--r-sm)] object-cover bg-canvas shrink-0"
                    />
                    <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                      <span className="sv-label font-medium text-ink truncate">
                        {it.productTitle}
                      </span>
                      <span className="sv-micro text-ink-secondary tabular-nums truncate">
                        Member {it.memberCode} · …{it.last4}
                        {it.receivedByReceiverName
                          ? ` · ${it.receivedByReceiverName}`
                          : ''}{' '}
                        · {formatTimeOnly(it.receivedAt)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </main>

      {/* FLOATING + UNKNOWN PACKAGE BUTTON */}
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
          Unknown Package
        </Button>
      </div>

      {/* Camera Scanner (lazy-loaded continuous multi-code session) */}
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

      {/* Disambiguation Sheet (multiple matches) */}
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
                  setMatchedItem(cand);
                }}
                className="p-3 rounded-[var(--r-md)] border border-line bg-surface flex items-center gap-3 text-left cursor-pointer min-h-16"
              >
                <img
                  src={cand.productImageUrl || DEFAULT_PRODUCT_IMAGE}
                  alt={cand.productTitle}
                  loading="lazy"
                  decoding="async"
                  className="w-16 h-16 rounded-[var(--r-sm)] object-cover bg-canvas border border-line shrink-0"
                />
                <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <span className="sv-label font-semibold text-ink line-clamp-2">
                    {cand.productTitle}
                  </span>
                  <span className="sv-micro text-ink-secondary tabular-nums">
                    Member {cand.memberCode} · …{cand.last4}
                    {cand.amwb ? ` · AMWB ${cand.amwb}` : ''}
                    {cand.expectedDate ? ` · ${cand.expectedDate}` : ''}
                  </span>
                  {cand.recipient && (
                    <span className="sv-micro text-ink-tertiary truncate">
                      {extractCompactShipTo(cand.recipient) || cand.recipient}
                    </span>
                  )}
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

      {/* Timeout / Manual Fallback Panel */}
      <BottomSheet
        open={fallbackOpen}
        onClose={() => {
          setFallbackOpen(false);
          resetScanSessionState(true);
        }}
        title="No direct match yet — pick the parcel"
        variant="modal"
      >
        <div className="flex flex-col gap-3">
          {readCount > 0 && (
            <p className="sv-micro text-ink-secondary m-0">
              {readCount === 1 ? '1 code read' : `${readCount} codes read`} — pick the matching sealed parcel below or save as unknown.
            </p>
          )}

          {effectiveSingleCandidate && (
            <button
              type="button"
              onClick={() => {
                setFallbackOpen(false);
                setMatchedBy('MANUAL');
                setMatchedItem(effectiveSingleCandidate);
              }}
              className="p-3 rounded-[var(--r-md)] border border-line flex items-center gap-3 text-left cursor-pointer"
              style={{ backgroundColor: 'var(--success-soft)' }}
            >
              <img
                src={
                  effectiveSingleCandidate.productImageUrl ||
                  DEFAULT_PRODUCT_IMAGE
                }
                alt={effectiveSingleCandidate.productTitle}
                className="w-16 h-16 rounded-[var(--r-sm)] object-cover bg-surface border border-line shrink-0"
              />
              <div className="flex-1 min-w-0 flex flex-col gap-1">
                <span className="sv-chip sv-chip--success self-start">
                  Only 1 parcel pending — is this it?
                </span>
                <span className="sv-label font-semibold text-ink line-clamp-2">
                  {effectiveSingleCandidate.productTitle}
                </span>
                <span className="sv-micro text-ink-secondary tabular-nums">
                  Member {effectiveSingleCandidate.memberCode} · …
                  {effectiveSingleCandidate.last4}
                  {effectiveSingleCandidate.expectedDate
                    ? ` · ${effectiveSingleCandidate.expectedDate}`
                    : ''}
                </span>
              </div>
            </button>
          )}

          <Input
            type="search"
            value={fallbackSearch}
            onChange={(e) => setFallbackSearch(e.target.value)}
            onClear={() => setFallbackSearch('')}
            placeholder="Filter by last4, AMWB, title, pincode"
            aria-label="Filter fallback candidates"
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
                    setMatchedBy('MANUAL');
                    setMatchedItem(cand);
                  }}
                  className="p-2.5 rounded-[var(--r-md)] border border-line bg-surface flex items-center gap-3 text-left cursor-pointer min-h-16"
                >
                  <img
                    src={cand.productImageUrl || DEFAULT_PRODUCT_IMAGE}
                    alt={cand.productTitle}
                    loading="lazy"
                    decoding="async"
                    className="w-14 h-14 rounded-[var(--r-sm)] object-cover bg-canvas border border-line shrink-0"
                  />
                  <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="sv-label font-semibold text-ink line-clamp-2">
                      {cand.productTitle}
                    </span>
                    <span className="sv-micro text-ink-secondary tabular-nums">
                      Member {cand.memberCode} · …{cand.last4}
                      {cand.amwb ? ` · AMWB ${cand.amwb}` : ''}
                      {cand.expectedDate ? ` · ${cand.expectedDate}` : ''}
                    </span>
                    {cand.recipient && (
                      <span className="sv-micro text-ink-tertiary truncate">
                        {extractCompactShipTo(cand.recipient) || cand.recipient}
                      </span>
                    )}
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
                  sessionRawCodesRef.current.join(' | ').slice(0, 200) ||
                    undefined,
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

      {/* Prefilled Confirm Received BottomSheet */}
      <BottomSheet
        open={Boolean(matchedItem)}
        onClose={handleCancelConfirm}
        title="Confirm Received"
        variant="modal"
      >
        {matchedItem && (
          <div className="flex flex-col gap-3">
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
              <span className={getMemberChipClass(matchedItem.memberCode)}>
                Member {matchedItem.memberCode}
              </span>
              <Chip tone="neutral">Order …{matchedItem.last4}</Chip>
              {matchedItem.amwb && (
                <Chip tone="neutral">AMWB {matchedItem.amwb}</Chip>
              )}
              {matchedBy && (
                <Chip tone="purple">{formatMatchedByLabel(matchedBy)}</Chip>
              )}
              {matchedItem.status === 'RECEIVED' && (
                <Chip tone="success">Already Received</Chip>
              )}
            </div>

            <div className="flex flex-col gap-1 text-ink-secondary pt-1 border-t border-line">
              {matchedItem.recipient && (
                <span className="sv-label">
                  Ship-To: {matchedItem.recipient}
                </span>
              )}
              {matchedItem.expectedDate && (
                <span className="sv-label">
                  Expected Date: {matchedItem.expectedDate}
                </span>
              )}
              <span className="sv-micro text-ink-tertiary">
                Verify with the label before confirming.
              </span>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="lg"
                onClick={handleCancelConfirm}
                className="min-h-14 px-4"
              >
                Cancel
              </Button>
              {matchedItem.status === 'RECEIVED' ? (
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={submittingId === matchedItem.id}
                  leftIcon={<Send className="w-5 h-5" aria-hidden="true" />}
                  onClick={() => {
                    const target = matchedItem;
                    setMatchedItem(null);
                    void handleMarkSent(target);
                  }}
                  className="min-h-14 flex-1"
                >
                  Sent / Gone
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={submittingId === matchedItem.id}
                  leftIcon={
                    <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                  }
                  onClick={() => void handleReceive(matchedItem, lastScanCode)}
                  className="min-h-14 flex-1"
                >
                  Received ✓
                </Button>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Handover Recipient Quick-Select Sheet */}
      <BottomSheet
        open={Boolean(handoverTarget)}
        onClose={() => setHandoverTarget(null)}
        title="Sent to Other Receiver"
        variant="modal"
      >
        {handoverTarget && (
          <form
            onSubmit={handleHandoverSheetSubmit}
            className="flex flex-col gap-4"
          >
            <p className="sv-label text-ink-secondary m-0">
              Choose who received this sealed parcel (…{handoverTarget.last4}).
              Admin approval is still required after marking Sent / Gone.
            </p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  {
                    id: 'ORIGINAL',
                    label: `Original (Member ${handoverTarget.memberCode})`,
                  },
                  { id: 'A', label: 'Member A' },
                  { id: 'B', label: 'Member B' },
                  { id: 'C', label: 'Member C' },
                  { id: 'OTHER', label: 'Other receiver' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setHandoverChoice(opt.id)}
                  className={`sv-chip min-h-11 px-3.5 cursor-pointer ${
                    handoverChoice === opt.id
                      ? 'sv-chip--success'
                      : 'sv-chip--neutral'
                  }`.trim()}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {handoverChoice === 'OTHER' && (
              <Input
                type="text"
                label="Recipient Name *"
                value={handoverName}
                onChange={(e) => setHandoverName(e.target.value)}
                placeholder="e.g. Courier / Neighbor / Name"
                required
              />
            )}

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

      {/* Unknown Package Tray Modal */}
      <BottomSheet
        open={unknownOpen}
        onClose={() => setUnknownOpen(false)}
        title="Add Unknown Package"
        variant="modal"
      >
        <form
          onSubmit={(e) => void handleSaveUnknown(e)}
          className="flex flex-col gap-4"
        >
          <p className="sv-label text-ink-secondary m-0">
            Save an unmatched sealed parcel to the Unknown Tray without opening it.
          </p>
          <Input
            type="text"
            label="Scan / Waybill Code (Optional)"
            value={unknownScanCode}
            onChange={(e) => setUnknownScanCode(e.target.value)}
            placeholder="e.g. 3763020 21297"
          />
          <div className="flex flex-col gap-1.5">
            <span className="sv-label text-ink">Member (Optional)</span>
            <div className="flex flex-wrap gap-2">
              {(['', 'A', 'B', 'C'] as const).map((m) => (
                <button
                  key={m || 'none'}
                  type="button"
                  onClick={() => setUnknownMember(m)}
                  className={`sv-chip min-h-11 px-4 cursor-pointer ${
                    unknownMember === m ? 'sv-chip--success' : 'sv-chip--neutral'
                  }`.trim()}
                >
                  {m ? `Member ${m}` : 'Unsure'}
                </button>
              ))}
            </div>
          </div>
          <Input
            type="text"
            label="Note (Optional)"
            value={unknownNote}
            onChange={(e) => setUnknownNote(e.target.value)}
            placeholder="Grey poly bag, size, Ship-To name..."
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

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
