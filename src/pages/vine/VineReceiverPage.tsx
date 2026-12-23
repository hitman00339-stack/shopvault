import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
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
import {
  clearVineReceiverIdentity,
  fetchVineExpected,
  loadVineReceiverIdentity,
  loginVineReceiver,
  markVineParcelReceived,
  markVineParcelSent,
  reportVineUnknownParcel,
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

function playSuccessFeedback(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([40]);
    }
  } catch {
    // Silent fallback
  }
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Silent fallback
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
  const [matching, setMatching] = useState(false);
  const [matchedItem, setMatchedItem] = useState<VineExpectedItem | null>(null);
  const [lastScanCode, setLastScanCode] = useState('');
  const [unmatchedCode, setUnmatchedCode] = useState<string | null>(null);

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

  const handleReceive = async (item: VineExpectedItem, scanCode?: string) => {
    if (!pin || submittingId === item.id) return;
    setSubmittingId(item.id);
    setReceivedIdsOptimistic((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });

    try {
      await markVineParcelReceived(pin, item.id, { scanCode });
      playSuccessFeedback();
      setMatchedItem(null);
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
      playSuccessFeedback();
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

  const handleScanDetected = useCallback(
    async (code: string) => {
      if (!pin || matching) return;
      setScannerOpen(false);
      setMatching(true);
      setLastScanCode(code);
      try {
        const res = await scanMatchVineParcel(pin, code);
        if (res.matched && res.item) {
          setUnmatchedCode(null);
          setMatchedItem(res.item);
        } else {
          setUnmatchedCode(code);
          showToast('Not in Expected list — save to Unknown Tray?', 'danger');
        }
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Scan match failed.',
          'danger',
        );
      } finally {
        setMatching(false);
      }
    },
    [pin, matching, showToast],
  );

  const handleSaveUnknown = async (e?: React.FormEvent, presetScan?: string) => {
    e?.preventDefault();
    if (!pin || savingUnknown) return;
    setSavingUnknown(true);
    try {
      await reportVineUnknownParcel(pin, {
        note: unknownNote.trim() || undefined,
        memberCode: unknownMember || undefined,
        scanCode: (presetScan ?? unknownScanCode).trim() || undefined,
      });
      setUnknownOpen(false);
      setUnknownNote('');
      setUnknownMember('');
      setUnknownScanCode('');
      setUnmatchedCode(null);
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
            loading={matching}
            onClick={() => setScannerOpen(true)}
            leftIcon={<QrCode className="w-5 h-5" aria-hidden="true" />}
            className="min-h-14"
          >
            {matching ? 'Matching label...' : 'Scan Label QR / Barcode'}
          </Button>

          {unmatchedCode && (
            <Card className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="sv-label font-semibold text-warning">
                  Not in Expected list
                </span>
                <span className="sv-micro text-ink-secondary truncate">
                  Scanned: {unmatchedCode}
                </span>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="md"
                loading={savingUnknown}
                onClick={() => void handleSaveUnknown(undefined, unmatchedCode)}
                className="min-h-11 shrink-0"
              >
                Save to Unknown Tray
              </Button>
            </Card>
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
            setUnknownScanCode(unmatchedCode ?? '');
            setUnknownOpen(true);
          }}
          className="rounded-full shadow-lg min-h-13"
        >
          Unknown Package
        </Button>
      </div>

      {/* Camera Scanner (lazy-loaded only when opened) */}
      {scannerOpen && (
        <Suspense fallback={null}>
          <VineScannerModal
            open={scannerOpen}
            onClose={() => setScannerOpen(false)}
            onDetected={(code) => void handleScanDetected(code)}
          />
        </Suspense>
      )}

      {/* Prefilled Scan Confirm Sheet */}
      <BottomSheet
        open={Boolean(matchedItem)}
        onClose={() => setMatchedItem(null)}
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
