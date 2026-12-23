import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Box,
  CheckCircle2,
  Clock,
  Lock,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  UserCheck,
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
import { playBeep, unlockAudio } from '../../lib/vineBeep';
import {
  clearVineReceiverIdentity,
  fetchVineExpected,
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

const STATUS_TABS: Array<{ id: Extract<VineStatus, 'EXPECTED' | 'RECEIVED' | 'SENT'>; label: string }> = [
  { id: 'EXPECTED', label: 'To Receive' },
  { id: 'RECEIVED', label: 'Received' },
  { id: 'SENT', label: 'Sent' },
];

const MEMBER_FILTERS: Array<{ id: 'ALL' | VineMemberCode; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'A', label: 'Member A' },
  { id: 'B', label: 'Member B' },
  { id: 'C', label: 'Member C' },
];

const PAGE_LIMIT = 50;

function formatMatchedByLabel(code: string | null): string {
  switch (code) {
    case 'ORDER_NO':
      return 'Matched by Order No';
    case 'TRACKING_ID':
      return 'Matched by Tracking ID';
    case 'AMWB':
      return 'Matched by AMWB';
    case 'SHIPMENT_ID':
      return 'Matched by Shipment ID';
    case 'TOKEN':
      return 'Matched by Label Code';
    case 'LAST4':
      return 'Matched by Last-4';
    case 'MANUAL':
      return 'Selected Manually';
    default:
      return 'Matched';
  }
}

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
  const label =
    item.sentToName ||
    (item.sentToMemberCode ? `Member ${item.sentToMemberCode}` : `Member ${item.memberCode}`);
  return item.sentToPhone ? `${label} (${item.sentToPhone})` : label;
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

  const [activeTab, setActiveTab] =
    useState<'EXPECTED' | 'RECEIVED' | 'SENT'>('EXPECTED');
  const [memberFilter, setMemberFilter] = useState<'ALL' | VineMemberCode>('ALL');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  const [extraItems, setExtraItems] = useState<VineExpectedItem[]>([]);
  const [skipCount, setSkipCount] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanSessionId, setScanSessionId] = useState<string | null>(null);
  const [readCount, setReadCount] = useState(0);
  const [isMatching, setIsMatching] = useState(false);
  const [matchedItem, setMatchedItem] = useState<VineExpectedItem | null>(null);
  const [matchedBy, setMatchedBy] = useState<string | null>(null);
  const [lastScanCode, setLastScanCode] = useState('');
  const [disambiguationCandidates, setDisambiguationCandidates] = useState<
    VineExpectedItem[]
  >([]);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [fallbackCandidates, setFallbackCandidates] = useState<VineExpectedItem[]>(
    [],
  );
  const [fallbackSingleCandidate, setFallbackSingleCandidate] =
    useState<VineExpectedItem | null>(null);
  const [fallbackSearch, setFallbackSearch] = useState('');

  const scanSessionIdRef = useRef<string | null>(null);
  const pendingCodesRef = useRef<Set<string>>(new Set());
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

  // Optional handover quick-select modal
  const [handoverTarget, setHandoverTarget] = useState<VineExpectedItem | null>(null);
  const [handoverChoice, setHandoverChoice] = useState<'ORIGINAL' | 'A' | 'B' | 'C' | 'OTHER'>('ORIGINAL');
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
          err instanceof Error ? err.message : 'Unable to verify PIN right now.',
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
    scanActiveRef.current = true;
    setScannerOpen(true);

    // 15s timeout -> gracefully stop camera and open candidate fallback sheet
    scanTimerRef.current = window.setTimeout(() => {
      if (!scanActiveRef.current) return;
      scanActiveRef.current = false;
      setScannerOpen(false);
      setFallbackOpen(true);
    }, 15_000);
  }, [resetScanSessionState]);

  const handleReceive = async (item: VineExpectedItem, scanCode?: string) => {
    if (!pin || submittingId === item.id) return;
    unlockAudio();
    setSubmittingId(item.id);
    setReceivedIdsOptimistic((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });

    try {
      const codeForLog =
        scanCode || sessionRawCodesRef.current.join(' | ').slice(0, 200) || undefined;
      await markVineParcelReceived(pin, item.id, { scanCode: codeForLog });
      void playBeep();
      resetScanSessionState(true);
      setMatchedItem(null);
      setMatchedBy(null);
      setDisambiguationCandidates([]);
      setFallbackOpen(false);
      setLastScanCode('');
      showToast(
        `Received ✓ Member ${item.memberCode} (…${item.last4})`,
        'success',
      );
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
        item.memberCode === 'A' || item.memberCode === 'B' || item.memberCode === 'C'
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

        if (res.matched && res.item) {
          // Stop camera immediately, beep + vibrate, open disambiguation or prefilled Confirm sheet
          clearScanTimers();
          scanActiveRef.current = false;
          codeQueueRef.current = [];
          setScannerOpen(false);
          setLastScanCode(sessionRawCodesRef.current.join(' | ').slice(0, 200) || code);
          setMatchedBy(res.matchedBy ?? 'TOKEN');
          void playBeep();

          if (res.candidates && res.candidates.length > 1) {
            setDisambiguationCandidates(res.candidates);
          } else {
            setMatchedItem(res.item);
          }
          return;
        }

        // Silent miss during continuous scanning — store latest fallback candidates only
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
    [pin, clearScanTimers],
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
      if (!key || pendingCodesRef.current.has(key)) return;
      pendingCodesRef.current.add(key);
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

  const handlePickManuallyFromScanner = useCallback(() => {
    clearScanTimers();
    scanActiveRef.current = false;
    codeQueueRef.current = [];
    setScannerOpen(false);
    setFallbackOpen(true);
  }, [clearScanTimers]);

  const handleSaveUnknown = async (e?: React.FormEvent, presetScan?: string) => {
    e?.preventDefault();
    if (!pin || savingUnknown) return;
    setSavingUnknown(true);
    try {
      const joinedCodes = sessionRawCodesRef.current.join(' | ').slice(0, 200);
      await reportVineUnknownParcel(pin, {
        note: unknownNote.trim() || undefined,
        memberCode: unknownMember || undefined,
        scanCode: (presetScan ?? (unknownScanCode || joinedCodes)).trim() || undefined,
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

  const fallbackList = useMemo(() => {
    const source =
      fallbackCandidates.length > 0
        ? fallbackCandidates
        : activeTab === 'EXPECTED'
          ? allItems.slice(0, 10)
          : [];
    const q = fallbackSearch.trim().toLowerCase();
    if (!q) return source.slice(0, 10);
    return source
      .filter((item) =>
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
      )
      .slice(0, 10);
  }, [fallbackCandidates, activeTab, allItems, fallbackSearch]);

  if (!pin) {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center px-6 py-10">
        <Card className="w-full max-w-sm p-6 flex flex-col gap-5">
          <div className="flex flex-col items-center gap-2 text-center">
            <Logo size="md" />
            <h1 className="sv-h2 text-ink m-0">Vine Receiver Gate</h1>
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
              className="min-h-13"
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

  const fadeProps = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };

  return (
    <div className="min-h-dvh bg-canvas text-ink pb-28">
      <header className="sticky top-0 z-20 sv-glass border-b border-line">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Logo size="sm" />
            <div className="flex flex-col min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="sv-label font-semibold text-ink truncate">
                  Vine Receiver — Sealed Parcels
                </span>
                <Chip tone="info">Logged in as {receiverName}</Chip>
              </div>
              <span className="sv-micro text-ink-secondary tabular-nums">
                To Receive {counters.toReceive} · Received {counters.received} · Sent{' '}
                {counters.sentPending}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={isFetching}
              onClick={() => {
                resetPagination();
                void refetch();
              }}
              aria-label="Refresh parcels"
              leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
            >
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleLock}
              aria-label="Switch receiver or logout"
              leftIcon={<LogOut className="w-4 h-4" aria-hidden="true" />}
            >
              <span>Switch / Logout</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex flex-col gap-4">
        {/* Primary Huge Scan CTA — FIRST element immediately below top bar */}
        <div className="flex flex-col gap-2">
          <Button
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            loading={isMatching && !scannerOpen}
            onClick={startContinuousScan}
            leftIcon={<QrCode className="w-5 h-5" aria-hidden="true" />}
            className="min-h-14"
          >
            Scan Label QR / Barcode
          </Button>
          {scanSessionId && !scannerOpen && readCount > 0 && !matchedItem && (
            <span className="sv-micro text-ink-secondary text-center tabular-nums">
              {readCount === 1 ? '1 code read' : `${readCount} codes read`} in last scan
            </span>
          )}
        </div>

        {/* Always-visible Sealed Box Rule Banner */}
        <Card className="p-4 flex items-start gap-3 border-line bg-surface">
          <Box className="w-5 h-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
          <p className="sv-label text-ink font-medium m-0">
            Do NOT open the box. Scan QR/barcode or tap a card to mark Received.
          </p>
        </Card>

        {/* Status Filter Strip: To Receive | Received | Sent */}
        <nav
          aria-label="Parcel workflow status"
          className="sv-filter-strip flex items-center gap-2 overflow-x-auto pb-1"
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
                className={`sv-chip shrink-0 cursor-pointer min-h-11 px-4 ${
                  active ? 'sv-chip--success' : 'sv-chip--neutral'
                }`.trim()}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </nav>

        {/* Member Filter Pills + Fast Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <nav
            aria-label="Filter by Vine member"
            className="sv-filter-strip flex items-center gap-2 overflow-x-auto pb-1"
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
                  className={`sv-chip shrink-0 cursor-pointer min-h-10 px-3.5 ${
                    active ? 'sv-chip--info' : 'sv-chip--neutral'
                  }`.trim()}
                >
                  {f.label}
                </button>
              );
            })}
          </nav>

          <div className="w-full sm:w-72">
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
              placeholder="Search last-4, AMWB, title, Ship-To"
              aria-label="Search parcels"
              leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
            />
          </div>
        </div>

        {/* Cards Grid */}
        {isLoading ? (
          <div
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
            aria-busy="true"
          >
            {[0, 1, 2].map((idx) => (
              <Card key={idx} className="p-4 flex flex-col gap-3">
                <Skeleton variant="card" />
                <Skeleton variant="heading" />
                <Skeleton variant="pill" />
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
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredItems.map((item, idx) => {
                const isOptimisticDone = receivedIdsOptimistic.has(item.id);
                const isBusy = submittingId === item.id;

                return (
                  <motion.div
                    key={item.id}
                    {...fadeProps}
                    transition={{
                      duration: 0.22,
                      delay: shouldReduceMotion ? 0 : Math.min(idx, 8) * 0.03,
                    }}
                    className="flex"
                  >
                    <Card className="p-4 flex flex-col gap-3 w-full">
                      <div className="w-full aspect-square rounded-[var(--r-md)] overflow-hidden bg-canvas border border-line flex items-center justify-center">
                        <img
                          src={item.productImageUrl || DEFAULT_PRODUCT_IMAGE}
                          alt={item.productTitle}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-contain"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Chip tone="info">Member {item.memberCode}</Chip>
                        <span className="sv-label font-bold text-ink tabular-nums">
                          …{item.last4}
                        </span>
                      </div>

                      <h2 className="sv-body font-semibold text-ink m-0 line-clamp-2">
                        {item.productTitle}
                      </h2>

                      <div className="flex flex-col gap-0.5 text-ink-secondary">
                        <span className="sv-micro tabular-nums">
                          Order: {item.orderNumber}
                        </span>
                        {item.amwb && (
                          <span className="sv-micro tabular-nums">
                            AMWB: {item.amwb}
                          </span>
                        )}
                        {item.expectedDate && activeTab === 'EXPECTED' && (
                          <span className="sv-micro">
                            Expected: {item.expectedDate}
                          </span>
                        )}
                        {item.receivedAt && activeTab !== 'EXPECTED' && (
                          <span className="sv-micro tabular-nums">
                            Received{item.receivedByReceiverName ? ` by ${item.receivedByReceiverName}` : ''}: {formatDateTime(item.receivedAt)}
                          </span>
                        )}
                        {item.recipient && activeTab === 'EXPECTED' && (
                          <span className="sv-micro truncate" title={item.recipient}>
                            Ship-To: {item.recipient}
                          </span>
                        )}
                      </div>

                      {activeTab === 'EXPECTED' && (
                        <Button
                          type="button"
                          variant={isOptimisticDone ? 'secondary' : 'primary'}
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
                          onClick={() => void handleReceive(item)}
                          className="mt-auto min-h-13"
                        >
                          Received ✓
                        </Button>
                      )}

                      {activeTab === 'RECEIVED' && (
                        <div className="mt-auto flex flex-col gap-2">
                          <Button
                            type="button"
                            variant="primary"
                            size="lg"
                            fullWidth
                            loading={isBusy}
                            leftIcon={<Send className="w-5 h-5" aria-hidden="true" />}
                            onClick={() => void handleMarkSent(item)}
                            className="min-h-13"
                          >
                            Sent / Gone
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            fullWidth
                            disabled={isBusy}
                            leftIcon={<UserCheck className="w-4 h-4" aria-hidden="true" />}
                            onClick={() => {
                              setHandoverTarget(item);
                              setHandoverChoice('ORIGINAL');
                              setHandoverName('');
                              setHandoverPhone('');
                            }}
                          >
                            Handover to another person / member
                          </Button>
                        </div>
                      )}

                      {activeTab === 'SENT' && (
                        <div className="mt-auto pt-2 border-t border-line flex flex-col gap-1">
                          <Chip tone="warning">
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Sent — Awaiting Admin Approval</span>
                          </Chip>
                          <span className="sv-micro text-ink-secondary">
                            Sent by {item.sentByReceiverName || item.sentBy || 'Receiver'} →{' '}
                            {formatHandover(item)}
                          </span>
                          <span className="sv-micro text-ink-tertiary tabular-nums">
                            Sent at: {formatDateTime(item.sentAt)}
                          </span>
                        </div>
                      )}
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
      </main>

      {/* Floating Add Unknown Package Button */}
      <div className="fixed bottom-5 right-5 z-30">
        <Button
          type="button"
          variant="secondary"
          size="lg"
          leftIcon={<Plus className="w-5 h-5 text-warning" aria-hidden="true" />}
          onClick={() => {
            setUnknownScanCode(sessionRawCodesRef.current.join(' | ').slice(0, 200));
            setUnknownOpen(true);
          }}
          className="rounded-full shadow-lg min-h-13"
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
            onClose={handleScannerClose}
            onCodeDetected={handleCodeDetected}
            onPickManually={handlePickManuallyFromScanner}
          />
        </Suspense>
      )}

      {/* Disambiguation Sheet (multiple equal-score matches) */}
      <BottomSheet
        open={disambiguationCandidates.length > 1}
        onClose={() => setDisambiguationCandidates([])}
        title="Select Matching Parcel"
        variant="modal"
      >
        <div className="flex flex-col gap-3">
          <p className="sv-label text-ink-secondary m-0">
            Multiple parcels matched the scanned label. Tap the right one:
          </p>
          <div className="flex flex-col gap-2 max-h-96 overflow-y-auto">
            {disambiguationCandidates.map((cand) => (
              <button
                key={cand.id}
                type="button"
                onClick={() => {
                  setDisambiguationCandidates([]);
                  setMatchedItem(cand);
                }}
                className="p-3 rounded-[var(--r-md)] border border-line bg-surface flex items-center gap-3 text-left cursor-pointer"
              >
                <img
                  src={cand.productImageUrl || DEFAULT_PRODUCT_IMAGE}
                  alt={cand.productTitle}
                  className="w-14 h-14 rounded-[var(--r-sm)] object-contain bg-canvas border border-line shrink-0"
                />
                <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <span className="sv-label font-semibold text-ink line-clamp-2">
                    {cand.productTitle}
                  </span>
                  <span className="sv-micro text-ink-secondary tabular-nums">
                    Member {cand.memberCode} · …{cand.last4}
                    {cand.amwb ? ` · AMWB ${cand.amwb}` : ''}
                  </span>
                  {cand.recipient && (
                    <span className="sv-micro text-ink-tertiary truncate">
                      {cand.recipient}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>
      </BottomSheet>

      {/* Timeout / Manual Fallback Candidates Sheet */}
      <BottomSheet
        open={fallbackOpen}
        onClose={() => {
          setFallbackOpen(false);
          resetScanSessionState(true);
        }}
        title="Match Parcel Manually"
        variant="modal"
      >
        <div className="flex flex-col gap-3">
          <p className="sv-label text-ink-secondary m-0">
            No automatic match yet ({readCount === 1 ? '1 code read' : `${readCount} codes read`}).
            Pick the sealed parcel below, save to Unknown Tray, or scan again.
          </p>

          {fallbackSingleCandidate && (
            <button
              type="button"
              onClick={() => {
                setFallbackOpen(false);
                setMatchedBy('MANUAL');
                setMatchedItem(fallbackSingleCandidate);
              }}
              className="p-3.5 rounded-[var(--r-md)] border border-line bg-accent-soft flex items-center gap-3 text-left cursor-pointer"
            >
              <img
                src={fallbackSingleCandidate.productImageUrl || DEFAULT_PRODUCT_IMAGE}
                alt={fallbackSingleCandidate.productTitle}
                className="w-16 h-16 rounded-[var(--r-sm)] object-contain bg-surface border border-line shrink-0"
              />
              <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                <Chip tone="success">Only 1 parcel pending — is this it?</Chip>
                <span className="sv-label font-semibold text-ink line-clamp-2">
                  {fallbackSingleCandidate.productTitle}
                </span>
                <span className="sv-micro text-ink-secondary tabular-nums">
                  Member {fallbackSingleCandidate.memberCode} · …{fallbackSingleCandidate.last4}
                  {fallbackSingleCandidate.expectedDate ? ` · ${fallbackSingleCandidate.expectedDate}` : ''}
                </span>
              </div>
            </button>
          )}

          <Input
            type="search"
            value={fallbackSearch}
            onChange={(e) => setFallbackSearch(e.target.value)}
            onClear={() => setFallbackSearch('')}
            placeholder="Filter by last-4, AMWB, keyword, pincode"
            aria-label="Filter fallback candidates"
            leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
          />

          <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
            {fallbackList.length === 0 ? (
              <p className="sv-label text-ink-secondary text-center py-4 m-0">
                No matching parcels found.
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
                  className="p-3 rounded-[var(--r-md)] border border-line bg-surface flex items-center gap-3 text-left cursor-pointer"
                >
                  <img
                    src={cand.productImageUrl || DEFAULT_PRODUCT_IMAGE}
                    alt={cand.productTitle}
                    loading="lazy"
                    decoding="async"
                    className="w-12 h-12 rounded-[var(--r-sm)] object-contain bg-canvas border border-line shrink-0"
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
                        {cand.recipient}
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
                  sessionRawCodesRef.current.join(' | ').slice(0, 200) || undefined,
                )
              }
            >
              Save as Unknown
            </Button>
            <Button
              type="button"
              variant="primary"
              leftIcon={<QrCode className="w-4 h-4" aria-hidden="true" />}
              onClick={startContinuousScan}
            >
              Scan again
            </Button>
          </div>
        </div>
      </BottomSheet>

      {/* Prefilled Scan Confirm Sheet */}
      <BottomSheet
        open={Boolean(matchedItem)}
        onClose={() => {
          setMatchedItem(null);
          setMatchedBy(null);
        }}
        title="Confirm Sealed Parcel"
        variant="modal"
      >
        {matchedItem && (
          <div className="flex flex-col gap-4">
            <div className="w-full max-w-64 mx-auto aspect-square rounded-[var(--r-md)] overflow-hidden bg-canvas border border-line">
              <img
                src={matchedItem.productImageUrl || DEFAULT_PRODUCT_IMAGE}
                alt={matchedItem.productTitle}
                className="w-full h-full object-contain"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Chip tone="info">Member {matchedItem.memberCode}</Chip>
              <Chip tone="neutral">Order …{matchedItem.last4}</Chip>
              {matchedBy && (
                <Chip tone="purple">{formatMatchedByLabel(matchedBy)}</Chip>
              )}
              {matchedItem.status === 'RECEIVED' && (
                <Chip tone="success">Already Received</Chip>
              )}
            </div>

            <h3 className="sv-h2 text-ink m-0">{matchedItem.productTitle}</h3>

            <div className="flex flex-col gap-1 text-ink-secondary">
              <span className="sv-label tabular-nums">
                Order No: {matchedItem.orderNumber}
              </span>
              {matchedItem.amwb && (
                <span className="sv-label tabular-nums">
                  AMWB: {matchedItem.amwb}
                </span>
              )}
              {matchedItem.trackingId && (
                <span className="sv-label tabular-nums">
                  Tracking: {matchedItem.trackingId}
                </span>
              )}
              {matchedItem.recipient && (
                <span className="sv-label">Ship-To: {matchedItem.recipient}</span>
              )}
            </div>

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
                className="min-h-14"
              >
                Mark Sent / Gone
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="lg"
                fullWidth
                loading={submittingId === matchedItem.id}
                leftIcon={<CheckCircle2 className="w-5 h-5" aria-hidden="true" />}
                onClick={() => void handleReceive(matchedItem, lastScanCode)}
                className="min-h-14"
              >
                Received ✓
              </Button>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Optional Handover Recipient Quick-Select Sheet */}
      <BottomSheet
        open={Boolean(handoverTarget)}
        onClose={() => setHandoverTarget(null)}
        title="Handover Details"
        variant="modal"
      >
        {handoverTarget && (
          <form onSubmit={handleHandoverSheetSubmit} className="flex flex-col gap-4">
            <p className="sv-label text-ink-secondary m-0">
              Choose who received this sealed parcel (…{handoverTarget.last4}).
              Admin approval is still required after marking Sent / Gone.
            </p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'ORIGINAL', label: `Original (Member ${handoverTarget.memberCode})` },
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
                    handoverChoice === opt.id ? 'sv-chip--success' : 'sv-chip--neutral'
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
        <form onSubmit={(e) => void handleSaveUnknown(e)} className="flex flex-col gap-4">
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

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </div>
  );
}
