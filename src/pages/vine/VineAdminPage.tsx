import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Lock,
  LogOut,
  Package,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Truck,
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
  assignVineUnknownLog,
  clearVinePin,
  deleteVineUnknownLog,
  fetchVineAdminList,
  loadVinePin,
  markVineParcelHandedOver,
  publishVineParcelToFixedStore,
  saveVinePin,
  unpublishVineParcelFromFixedStore,
  VINE_ADMIN_PIN_KEY,
  VineApiError,
  type VineExpectedItem,
  type VineMemberCode,
  type VineStatus,
  type VineUnknownLog,
} from '../../lib/vineHubApi';

const STATUS_TABS: Array<{ id: VineStatus; label: string }> = [
  { id: 'EXPECTED', label: 'In Delivery' },
  { id: 'RECEIVED', label: 'Received at Hub' },
  { id: 'HANDED_OVER', label: 'Handed Over' },
];

const MEMBER_FILTERS: Array<{ id: 'ALL' | VineMemberCode; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'A', label: 'Member A' },
  { id: 'B', label: 'Member B' },
  { id: 'C', label: 'Member C' },
];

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

export function VineAdminPage() {
  const queryClient = useQueryClient();
  const shouldReduceMotion = useReducedMotion();

  const [pin, setPin] = useState<string>(() => loadVinePin(VINE_ADMIN_PIN_KEY));
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinChecking, setPinChecking] = useState(false);

  const [activeTab, setActiveTab] = useState<VineStatus>('RECEIVED');
  const [memberFilter, setMemberFilter] = useState<'ALL' | VineMemberCode>('ALL');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  const [extraItems, setExtraItems] = useState<VineExpectedItem[]>([]);
  const [skipCount, setSkipCount] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [assignTarget, setAssignTarget] = useState<VineUnknownLog | null>(null);
  const [assignMember, setAssignMember] = useState<VineMemberCode>('A');
  const [assignOrderNo, setAssignOrderNo] = useState('');
  const [assignTitle, setAssignTitle] = useState('');
  const [assignAmwb, setAssignAmwb] = useState('');
  const [assignMarkReceived, setAssignMarkReceived] = useState(true);
  const [assigning, setAssigning] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const showToast = useCallback((msg: string, tone: 'success' | 'danger' = 'success') => {
    setToastTone(tone);
    setToast(msg);
  }, []);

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

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['vine', 'admin', 'list', pin, activeTab, memberFilter, debouncedSearch],
    queryFn: () =>
      fetchVineAdminList(pin, {
        status: activeTab,
        member: memberFilter,
        q: debouncedSearch,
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

  const items = useMemo(() => {
    const base = data?.items ?? [];
    const seen = new Set<string>();
    const merged: VineExpectedItem[] = [];
    for (const item of [...base, ...extraItems]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    return merged;
  }, [data, extraItems]);

  const handleLoadOlder = async () => {
    if (!pin || loadingOlder || !data?.hasMore) return;
    setLoadingOlder(true);
    try {
      const nextSkip = skipCount + PAGE_LIMIT;
      const res = await fetchVineAdminList(pin, {
        status: activeTab,
        member: memberFilter,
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

  const resetPagination = () => {
    setExtraItems([]);
    setSkipCount(0);
  };

  const handlePublish = async (item: VineExpectedItem) => {
    if (!pin || busyId === item.id) return;
    setBusyId(item.id);
    try {
      await publishVineParcelToFixedStore(pin, item.id);
      showToast('Published ✓ to Fixed Store (Price on Request).', 'success');
      void queryClient.invalidateQueries({ queryKey: ['vine', 'admin'] });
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
    if (!pin || busyId === item.id) return;
    setBusyId(item.id);
    try {
      await unpublishVineParcelFromFixedStore(pin, item.id);
      showToast('Product hidden from Fixed Store.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['vine', 'admin'] });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to unpublish product.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleHandover = async (item: VineExpectedItem) => {
    if (!pin || busyId === item.id) return;
    setBusyId(item.id);
    try {
      await markVineParcelHandedOver(pin, item.id);
      showToast(`Marked Member ${item.memberCode} parcel Handed Over.`, 'success');
      void queryClient.invalidateQueries({ queryKey: ['vine', 'admin'] });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to mark handed over.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin || !assignTarget || assigning) return;
    if (!assignOrderNo.trim() || !assignTitle.trim()) {
      showToast('Order Number and Product Title are required.', 'danger');
      return;
    }
    setAssigning(true);
    try {
      await assignVineUnknownLog(pin, assignTarget.id, {
        memberCode: assignMember,
        orderNumber: assignOrderNo.trim(),
        productTitle: assignTitle.trim(),
        amwb: assignAmwb.trim() || undefined,
        markReceived: assignMarkReceived,
      });
      setAssignTarget(null);
      setAssignOrderNo('');
      setAssignTitle('');
      setAssignAmwb('');
      showToast('Unknown parcel assigned to Vine Hub.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['vine', 'admin'] });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to assign parcel.',
        'danger',
      );
    } finally {
      setAssigning(false);
    }
  };

  const handleDeleteUnknown = async (log: VineUnknownLog) => {
    if (!pin || busyId === log.id) return;
    setBusyId(log.id);
    try {
      await deleteVineUnknownLog(pin, log.id);
      showToast('Unknown log removed.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['vine', 'admin'] });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to delete log.',
        'danger',
      );
    } finally {
      setBusyId(null);
    }
  };

  if (!pin) {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center px-6 py-10">
        <Card className="w-full max-w-sm p-6 flex flex-col gap-5">
          <div className="flex flex-col items-center gap-2 text-center">
            <Logo size="md" />
            <h1 className="sv-h2 text-ink m-0">Vine Hub Admin Gate</h1>
            <p className="sv-label text-ink-secondary m-0">
              Manage sealed deliveries, handovers &amp; Fixed Store publishing.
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
    handedOver: 0,
    unknown: 0,
  };
  const unknownLogs = data?.unknownLogs ?? [];

  const fadeProps = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };

  return (
    <div className="min-h-dvh bg-canvas text-ink pb-14">
      <header className="sticky top-0 z-20 sv-glass border-b border-line">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Logo size="sm" />
            <div className="flex flex-col min-w-0">
              <span className="sv-label font-semibold text-ink truncate">
                Vine Hub — Admin Control
              </span>
              <span className="sv-micro text-ink-secondary">
                Isolated from core portals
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

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5">
        {/* Top KPI Counters */}
        <section
          aria-label="Vine Hub summary counters"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        >
          {[
            { label: 'In Delivery', value: counters.inDelivery, tone: 'info' as const },
            { label: 'Received at Hub', value: counters.receivedAtHub, tone: 'success' as const },
            { label: 'Handed Over', value: counters.handedOver, tone: 'neutral' as const },
            { label: 'Unknown', value: counters.unknown, tone: 'warning' as const },
          ].map((stat) => (
            <Card key={stat.label} className="p-4 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="sv-micro text-ink-secondary">{stat.label}</span>
                <Chip tone={stat.tone}>{stat.value}</Chip>
              </div>
              <span className="sv-h1 font-bold text-ink tabular-nums">
                {stat.value}
              </span>
            </Card>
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
                onClick={() => {
                  setActiveTab(tab.id);
                  resetPagination();
                }}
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

        {/* Member Filter Pills + Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {MEMBER_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setMemberFilter(f.id);
                  resetPagination();
                }}
                aria-pressed={memberFilter === f.id}
                className={`sv-chip cursor-pointer min-h-10 px-3.5 ${
                  memberFilter === f.id ? 'sv-chip--info' : 'sv-chip--neutral'
                }`.trim()}
              >
                {f.label}
              </button>
            ))}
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
              placeholder="Search order #, AMWB, tracking, title"
              aria-label="Search Vine Hub records"
              leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
            />
          </div>
        </div>

        {/* Status Tab Items */}
        {isLoading ? (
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
            description="Adjust filters or wait for new inbound Amazon shipment emails."
          />
        ) : (
          <>
            <div className="flex flex-col gap-3">
              {items.map((item, idx) => {
                const isBusy = busyId === item.id;
                const isPublished = Boolean(item.publishedProductId);

                return (
                  <motion.div
                    key={item.id}
                    {...fadeProps}
                    transition={{
                      duration: 0.2,
                      delay: shouldReduceMotion ? 0 : Math.min(idx, 10) * 0.025,
                    }}
                  >
                    <Card className="p-4 flex flex-col sm:flex-row gap-4">
                      <div className="w-24 h-24 rounded-[var(--r-md)] overflow-hidden bg-canvas border border-line shrink-0">
                        <img
                          src={item.productImageUrl || DEFAULT_PRODUCT_IMAGE}
                          alt={item.productTitle}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-contain"
                        />
                      </div>

                      <div className="flex-1 min-w-0 flex flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Chip tone="info">Member {item.memberCode}</Chip>
                          <Chip
                            tone={
                              item.status === 'RECEIVED'
                                ? 'success'
                                : item.status === 'HANDED_OVER'
                                  ? 'neutral'
                                  : 'warning'
                            }
                          >
                            {item.status === 'RECEIVED'
                              ? 'Received at Hub'
                              : item.status === 'HANDED_OVER'
                                ? 'Handed Over'
                                : 'In Delivery'}
                          </Chip>
                          {isPublished && <Chip tone="purple">Published ✓</Chip>}
                        </div>

                        <h2 className="sv-body font-semibold text-ink m-0">
                          {item.productTitle}
                        </h2>

                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-ink-secondary">
                          <span className="sv-micro tabular-nums">
                            Order: {item.orderNumber}
                          </span>
                          {item.amwb && (
                            <span className="sv-micro tabular-nums">
                              AMWB: {item.amwb}
                            </span>
                          )}
                          {item.trackingId && (
                            <span className="sv-micro tabular-nums">
                              Tracking: {item.trackingId}
                            </span>
                          )}
                          {item.expectedDate && (
                            <span className="sv-micro">
                              Expected: {item.expectedDate}
                            </span>
                          )}
                          {item.receivedAt && (
                            <span className="sv-micro tabular-nums">
                              Received: {formatDateTime(item.receivedAt)}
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
                                leftIcon={
                                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                                }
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
                              leftIcon={
                                <Sparkles className="w-4 h-4" aria-hidden="true" />
                              }
                              onClick={() => void handlePublish(item)}
                            >
                              Publish to Fixed Store
                            </Button>
                          )}

                          {isPublished && item.publishedProductId && (
                            <>
                              <Link
                                to={`/admin/products/${item.publishedProductId}/edit`}
                                className="sv-btn sv-btn--secondary sv-btn--sm no-underline inline-flex items-center gap-1.5"
                              >
                                <span>Edit Product</span>
                                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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
                              leftIcon={
                                <Truck className="w-4 h-4" aria-hidden="true" />
                              }
                              onClick={() => void handleHandover(item)}
                            >
                              Mark Handed Over
                            </Button>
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
        )}

        {/* Unknown Scanned Secondary Section */}
        <section aria-label="Unknown scanned parcels" className="flex flex-col gap-3 pt-4 border-t border-line">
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
                      {log.memberCode ? `Member ${log.memberCode}` : 'Unassigned'}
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
                        setAssignMember(
                          log.memberCode === 'B' || log.memberCode === 'C'
                            ? log.memberCode
                            : 'A',
                        );
                        setAssignAmwb(log.scanCode ?? '');
                        setAssignOrderNo('');
                        setAssignTitle(log.notes ?? '');
                        setAssignMarkReceived(true);
                      }}
                    >
                      Save as Expected
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      loading={busyId === log.id}
                      leftIcon={<Trash2 className="w-4 h-4 text-danger" aria-hidden="true" />}
                      onClick={() => void handleDeleteUnknown(log)}
                    >
                      Delete
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Manual Assign Unknown Log Modal */}
      <BottomSheet
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title="Assign Unknown Parcel"
        variant="modal"
      >
        <form onSubmit={(e) => void handleAssignSubmit(e)} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="sv-label text-ink">Member</span>
            <div className="flex gap-2">
              {(['A', 'B', 'C'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setAssignMember(m)}
                  className={`sv-chip min-h-10 px-4 cursor-pointer ${
                    assignMember === m ? 'sv-chip--info' : 'sv-chip--neutral'
                  }`.trim()}
                >
                  Member {m}
                </button>
              ))}
            </div>
          </div>

          <Input
            type="text"
            label="Order Number *"
            value={assignOrderNo}
            onChange={(e) => setAssignOrderNo(e.target.value)}
            placeholder="407-6772469-9568368"
            required
          />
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
    </div>
  );
}
