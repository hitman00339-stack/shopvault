import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckSquare,
  Copy,
  ExternalLink,
  History,
  Info,
  Megaphone,
  MessageCircle,
  Search,
  Send,
  Square,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  ConfirmSheet,
  EmptyState,
  Input,
  Skeleton,
  Toast,
} from '../../components/ui';
import {
  addBroadcastSubscriber,
  createWhatsappBroadcast,
  deactivateBroadcastSubscriber,
  getWhatsappBroadcastDetail,
  listBroadcastSubscribers,
  listWhatsappBroadcasts,
  previewWhatsappBroadcast,
  sendWhatsappBroadcast,
  type BroadcastMode,
  type BroadcastPreviewItem,
  type BroadcastRecord,
  type BroadcastSubscriber,
} from '../../lib/whatsappBroadcastApi';

type TabKey = 'compose' | 'history' | 'subscribers';

function statusChipTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status.toUpperCase()) {
    case 'SENT':
    case 'READY':
      return 'success';
    case 'SENDING':
    case 'PARTIAL':
      return 'warning';
    case 'FAILED':
      return 'danger';
    case 'CHANNEL_NOT_SUPPORTED':
      return 'info';
    default:
      return 'neutral';
  }
}

function formatPriceLabel(item: BroadcastPreviewItem): string {
  if (item.pricingMode.toUpperCase() === 'REQUEST') return 'Price on Request';
  if ((item.dealModel ?? '').toUpperCase() === 'COMMISSION') {
    const fee = Number(item.dealFee ?? 0);
    return fee > 0 ? `Deal Fee ₹${fee}` : 'Full Refund';
  }
  const mrp = Number(item.actualPrice ?? 0);
  const offer = Number(item.offerPrice ?? 0);
  const net = offer > 0 && mrp > offer ? mrp - offer : offer;
  return net > 0 ? `₹${net}` : mrp > 0 ? `₹${mrp}` : 'Check link';
}

function ProductThumb({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className="w-14 h-14 rounded-[var(--r-sm)] border border-line bg-canvas flex items-center justify-center shrink-0">
        <Megaphone className="w-5 h-5 text-ink-tertiary" aria-hidden="true" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className="w-14 h-14 rounded-[var(--r-sm)] object-cover border border-line bg-canvas shrink-0"
    />
  );
}

export function WhatsappBroadcastPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<TabKey>('compose');
  const [mode, setMode] = useState<BroadcastMode>('COPY_READY');

  // Compose filters
  const [category, setCategory] = useState('ALL');
  const [pricingMode, setPricingMode] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('active');
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [messageTemplate, setMessageTemplate] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // UI state
  const [busy, setBusy] = useState(false);
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [detailBroadcast, setDetailBroadcast] = useState<BroadcastRecord | null>(null);
  const [newSubPhone, setNewSubPhone] = useState('');
  const [newSubName, setNewSubName] = useState('');
  const [deactivateTarget, setDeactivateTarget] = useState<BroadcastSubscriber | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const showToast = (msg: string, tone: 'success' | 'danger' = 'success') => {
    setToastTone(tone);
    setToast(msg);
  };

  const previewQuery = useQuery({
    queryKey: ['wa-broadcast-preview', category, pricingMode, statusFilter, search, messageTemplate],
    queryFn: () =>
      previewWhatsappBroadcast({
        filter: {
          category: category === 'ALL' ? undefined : category,
          pricingMode: pricingMode === 'ALL' ? undefined : pricingMode,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          search: search.trim() || undefined,
        },
        messageTemplate: messageTemplate.trim() || undefined,
      }),
    staleTime: 30_000,
  });

  const historyQuery = useQuery({
    queryKey: ['wa-broadcast-history'],
    queryFn: () => listWhatsappBroadcasts(30, 0),
    staleTime: 15_000,
  });

  const subscribersQuery = useQuery({
    queryKey: ['wa-broadcast-subscribers'],
    queryFn: () => listBroadcastSubscribers(true),
    staleTime: 15_000,
  });

  const detailQuery = useQuery({
    queryKey: ['wa-broadcast-detail', detailBroadcast?.id],
    queryFn: () => getWhatsappBroadcastDetail(detailBroadcast!.id),
    enabled: Boolean(detailBroadcast?.id),
  });

  const items = previewQuery.data?.items ?? [];
  const categories = useMemo(() => {
    const set = new Set<string>(['ALL']);
    items.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [items]);

  const selectedItems = useMemo(() => {
    const set = new Set(selectedIds);
    return items.filter((p) => set.has(p.productId));
  }, [items, selectedIds]);

  const activeSubscribersCount = subscribersQuery.data?.activeCount ?? 0;
  const senderStatus =
    previewQuery.data?.senderStatus ?? historyQuery.data?.senderStatus;

  const toggleProduct = (productId: string) => {
    setSelectedIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId],
    );
  };

  const selectAllVisible = () => {
    setSelectedIds(items.map((p) => p.productId));
  };

  const clearSelection = () => setSelectedIds([]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied.`);
    } catch {
      showToast(`Could not copy ${label.toLowerCase()}.`, 'danger');
    }
  };

  const handleCopyAll = async () => {
    if (selectedItems.length === 0) return;
    const joined = selectedItems.map((p) => p.caption).join('\n\n──────────\n\n');
    await copyText(joined, `${selectedItems.length} captions`);
  };

  const handleSaveCopyReady = async () => {
    if (selectedItems.length === 0) {
      showToast('Select at least one product first.', 'danger');
      return;
    }
    setBusy(true);
    try {
      await createWhatsappBroadcast({
        productIds: selectedItems.map((p) => p.productId),
        mode: 'COPY_READY',
        title: title.trim() || `Channel Broadcast (${selectedItems.length} products)`,
        messageTemplate: messageTemplate.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['wa-broadcast-history'] });
      showToast('Copy-ready broadcast saved to history.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save broadcast.', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleSendProviderBroadcast = async () => {
    if (selectedItems.length === 0) return;
    setConfirmSendOpen(false);
    setBusy(true);
    try {
      const created = await createWhatsappBroadcast({
        productIds: selectedItems.map((p) => p.productId),
        mode: 'PROVIDER_BROADCAST',
        title: title.trim() || `Subscriber Broadcast (${selectedItems.length} products)`,
        messageTemplate: messageTemplate.trim() || undefined,
      });
      const sent = await sendWhatsappBroadcast(created.broadcast.id, 'subscribers');
      await queryClient.invalidateQueries({ queryKey: ['wa-broadcast-history'] });
      if (sent.status === 'channel_not_supported') {
        showToast(
          sent.instructions ||
            'Provider unavailable — saved as copy-ready fallback.',
        );
        setDetailBroadcast(created.broadcast);
      } else if (sent.queued) {
        showToast(
          `Broadcast queued for ${sent.subscriberCount} subscribers. Track status in History.`,
        );
        setActiveTab('history');
      } else {
        showToast(
          `Broadcast finished: ${sent.sentCount ?? 0} sent, ${sent.failedCount ?? 0} failed.`,
        );
        setActiveTab('history');
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to send broadcast.',
        'danger',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddSubscriber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubPhone.trim()) return;
    setBusy(true);
    try {
      await addBroadcastSubscriber({
        phone: newSubPhone.trim(),
        name: newSubName.trim() || undefined,
      });
      setNewSubPhone('');
      setNewSubName('');
      await queryClient.invalidateQueries({ queryKey: ['wa-broadcast-subscribers'] });
      showToast('Subscriber added.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add subscriber.', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivateTarget) return;
    setBusy(true);
    try {
      await deactivateBroadcastSubscriber(deactivateTarget.id);
      setDeactivateTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['wa-broadcast-subscribers'] });
      showToast('Subscriber deactivated.');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to deactivate subscriber.',
        'danger',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell variant="admin" title="WhatsApp Broadcast">
      <div className="flex flex-col gap-5 pb-10 min-w-0">
        {/* Header Banner */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="sv-h1 text-ink m-0 flex items-center gap-2">
              <Megaphone className="w-6 h-6 text-accent shrink-0" aria-hidden="true" />
              <span>WhatsApp Product Broadcast</span>
            </h1>
            <p className="sv-label text-ink-secondary m-0 mt-1">
              Build privacy-safe product broadcasts using public deal details only — zero profit or commission fields.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={senderStatus?.configured ? 'success' : 'warning'}>
              {senderStatus?.configured
                ? `Provider: ${senderStatus.provider?.toUpperCase()}`
                : 'Provider unconfigured (Copy-Ready)'}
            </Chip>
            <Chip tone="info">{activeSubscribersCount} opted-in</Chip>
          </div>
        </header>

        {/* Channel Limitation Notice */}
        <Card className="p-4 flex items-start gap-3">
          <Info className="w-5 h-5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
          <p className="sv-label text-ink-secondary m-0 leading-relaxed">
            <strong className="text-ink">WhatsApp Channels don&apos;t support API posting.</strong>{' '}
            Use <strong>Copy-ready for WhatsApp Channel</strong> to copy caption + image and post manually in your Channel, or send directly to opted-in subscribers when your WhatsApp provider supports outbound broadcasts.
          </p>
        </Card>

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
          {(
            [
              { key: 'compose', label: 'Compose Broadcast', icon: MessageCircle },
              { key: 'history', label: 'Broadcast History', icon: History },
              { key: 'subscribers', label: `Subscribers (${activeSubscribersCount})`, icon: Users },
            ] as const
          ).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`min-h-11 px-4 rounded-full inline-flex items-center gap-2 sv-label font-medium border cursor-pointer ${
                activeTab === key
                  ? 'bg-accent text-on-accent border-accent'
                  : 'bg-surface text-ink-secondary border-line'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* COMPOSE TAB */}
        {activeTab === 'compose' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Left: Selection & Filters */}
            <div className="xl:col-span-7 flex flex-col gap-4 min-w-0">
              <Card className="p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('COPY_READY')}
                    className={`min-h-11 px-3.5 rounded-[var(--r-md)] sv-label font-medium border cursor-pointer flex-1 sm:flex-initial ${
                      mode === 'COPY_READY'
                        ? 'bg-accent-soft text-accent border-accent'
                        : 'bg-surface text-ink-secondary border-line'
                    }`}
                  >
                    Copy-ready for WhatsApp Channel
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('PROVIDER_BROADCAST')}
                    className={`min-h-11 px-3.5 rounded-[var(--r-md)] sv-label font-medium border cursor-pointer flex-1 sm:flex-initial ${
                      mode === 'PROVIDER_BROADCAST'
                        ? 'bg-accent-soft text-accent border-accent'
                        : 'bg-surface text-ink-secondary border-line'
                    }`}
                  >
                    Send to opted-in subscribers
                  </button>
                </div>

                {mode === 'PROVIDER_BROADCAST' && (
                  <p className="sv-micro text-warning m-0 leading-relaxed">
                    Note: Meta Cloud API marketing broadcasts require pre-approved templates &amp; explicit opt-in consent; WhatsApp&apos;s 24h session window applies. If provider cannot send, the broadcast safely falls back to Copy-Ready.
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Broadcast Title (optional)"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Weekend Top Deals"
                  />
                  <Input
                    label="Intro Note (optional)"
                    value={messageTemplate}
                    onChange={(e) => setMessageTemplate(e.target.value)}
                    placeholder="Limited slots live today!"
                  />
                </div>
              </Card>

              <Card className="p-4 flex flex-col gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <Input
                    placeholder="Search name / code / ASIN"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
                    aria-label="Search products"
                  />
                  <select
                    aria-label="Filter by category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="min-h-11 px-3 rounded-[var(--r-sm)] border border-line bg-surface text-ink sv-label"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat === 'ALL' ? 'All Categories' : cat}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by pricing mode"
                    value={pricingMode}
                    onChange={(e) => setPricingMode(e.target.value)}
                    className="min-h-11 px-3 rounded-[var(--r-sm)] border border-line bg-surface text-ink sv-label"
                  >
                    <option value="ALL">All Pricing</option>
                    <option value="FIXED">Fixed Price</option>
                    <option value="REQUEST">Price on Request</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Filter by status"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="min-h-11 px-3 rounded-[var(--r-sm)] border border-line bg-surface text-ink sv-label"
                    >
                      <option value="active">Active Only</option>
                      <option value="ALL">All Statuses</option>
                      <option value="paused">Paused</option>
                      <option value="sold_out">Sold Out</option>
                    </select>
                    <Chip tone="neutral">{selectedItems.length} selected</Chip>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={selectAllVisible}
                      className="min-h-11"
                    >
                      Select All Visible
                    </Button>
                    {selectedIds.length > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={clearSelection}
                        className="min-h-11"
                      >
                        Clear
                      </Button>
                    )}
                  </div>
                </div>
              </Card>

              {/* Product List */}
              {previewQuery.isLoading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" aria-busy="true">
                  {[0, 1, 2, 3].map((i) => (
                    <Card key={i} className="p-4 flex gap-3">
                      <Skeleton variant="card" className="w-14 h-14 rounded-[var(--r-sm)] shrink-0" />
                      <div className="flex-1 flex flex-col gap-2">
                        <Skeleton variant="text" />
                        <Skeleton variant="pill" />
                      </div>
                    </Card>
                  ))}
                </div>
              ) : previewQuery.isError ? (
                <Card className="p-6">
                  <EmptyState
                    title="Could not load products"
                    description="Check your connection and retry."
                    action={{ label: 'Retry', onClick: () => void previewQuery.refetch() }}
                  />
                </Card>
              ) : items.length === 0 ? (
                <Card className="p-6">
                  <EmptyState
                    title="No matching products"
                    description="Adjust your filters to see products available for WhatsApp broadcast."
                  />
                </Card>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {items.map((item) => {
                    const checked = selectedIds.includes(item.productId);
                    return (
                      <Card
                        key={item.productId}
                        className={`p-3 flex items-start gap-3 cursor-pointer ${
                          checked ? 'border-accent' : ''
                        }`}
                        onClick={() => toggleProduct(item.productId)}
                      >
                        <button
                          type="button"
                          aria-label={checked ? `Deselect ${item.name}` : `Select ${item.name}`}
                          aria-pressed={checked}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleProduct(item.productId);
                          }}
                          className="min-h-11 min-w-11 flex items-center justify-center bg-transparent border-0 cursor-pointer text-accent shrink-0"
                        >
                          {checked ? (
                            <CheckSquare className="w-5 h-5" aria-hidden="true" />
                          ) : (
                            <Square className="w-5 h-5 text-ink-tertiary" aria-hidden="true" />
                          )}
                        </button>
                        <ProductThumb src={item.imageUrl} alt={item.name} />
                        <div className="min-w-0 flex-1 flex flex-col gap-1">
                          <span className="sv-label font-semibold text-ink line-clamp-2 break-words">
                            {item.name}
                          </span>
                          <span className="sv-micro text-ink-secondary tabular-nums">
                            {item.productCode}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Chip tone="success">{formatPriceLabel(item)}</Chip>
                            {item.actualPrice > 0 && item.pricingMode !== 'REQUEST' && (
                              <span className="sv-micro text-ink-tertiary line-through tabular-nums">
                                ₹{item.actualPrice}
                              </span>
                            )}
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right: Live Preview Panel */}
            <div className="xl:col-span-5 flex flex-col gap-3 min-w-0">
              <Card className="p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="sv-h2 text-ink m-0">
                    WhatsApp Preview ({selectedItems.length})
                  </h2>
                  {selectedItems.length > 0 && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                      onClick={() => void handleCopyAll()}
                      className="min-h-11"
                    >
                      Copy All Captions
                    </Button>
                  )}
                </div>

                {selectedItems.length === 0 ? (
                  <p className="sv-label text-ink-secondary m-0 py-6 text-center">
                    Select one or more products on the left to preview captions, copy for WhatsApp Channel, or send to opted-in subscribers.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      {mode === 'COPY_READY' ? (
                        <Button
                          type="button"
                          variant="primary"
                          loading={busy}
                          onClick={() => void handleSaveCopyReady()}
                          className="min-h-11 flex-1"
                        >
                          Save Copy-Ready Broadcast
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="primary"
                          loading={busy}
                          leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                          onClick={() => setConfirmSendOpen(true)}
                          className="min-h-11 flex-1"
                        >
                          Send Broadcast ({activeSubscribersCount})
                        </Button>
                      )}
                    </div>

                    <div className="flex flex-col gap-3 max-h-[65vh] overflow-y-auto pr-1">
                      {selectedItems.map((item) => (
                        <div
                          key={item.productId}
                          className="p-3 rounded-[var(--r-md)] border border-line bg-canvas flex flex-col gap-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ProductThumb src={item.imageUrl} alt={item.name} />
                            <div className="min-w-0">
                              <div className="sv-label font-semibold text-ink truncate">
                                {item.name}
                              </div>
                              <div className="sv-micro text-ink-secondary">
                                Code: {item.productCode}
                              </div>
                            </div>
                          </div>
                          <pre className="m-0 whitespace-pre-wrap break-words font-sans sv-label text-ink bg-surface border border-line rounded-[var(--r-sm)] p-3 leading-relaxed">
                            {item.caption}
                          </pre>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              leftIcon={<Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                              onClick={() => void copyText(item.caption, 'Caption')}
                              className="min-h-11"
                            >
                              Copy Caption
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => void copyText(item.orderLink, 'Order Link')}
                              className="min-h-11 border border-line"
                            >
                              Copy Order Link
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => void copyText(item.productCode, 'Code')}
                              className="min-h-11 border border-line"
                            >
                              Copy Code
                            </Button>
                            {item.imageUrl && (
                              <a
                                href={item.imageUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-11 px-3 rounded-[var(--r-md)] border border-line bg-surface text-ink sv-label font-medium inline-flex items-center gap-1.5 no-underline"
                              >
                                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Open Image</span>
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* HISTORY TAB */}
        {activeTab === 'history' && (
          <div className="flex flex-col gap-3">
            {historyQuery.isLoading ? (
              <div className="flex flex-col gap-3" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <Card key={i} className="p-4">
                    <Skeleton variant="heading" />
                  </Card>
                ))}
              </div>
            ) : (historyQuery.data?.broadcasts ?? []).length === 0 ? (
              <Card className="p-6">
                <EmptyState
                  title="No broadcasts yet"
                  description="Create your first copy-ready or subscriber broadcast from Compose Broadcast."
                  action={{ label: 'Compose Broadcast', onClick: () => setActiveTab('compose') }}
                />
              </Card>
            ) : (
              (historyQuery.data?.broadcasts ?? []).map((b) => (
                <Card
                  key={b.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
                  onClick={() => setDetailBroadcast(b)}
                >
                  <div className="min-w-0 flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="sv-body font-semibold text-ink">
                        {b.title || 'Untitled Broadcast'}
                      </span>
                      <Chip tone={statusChipTone(b.status)}>{b.status}</Chip>
                      <Chip tone="neutral">
                        {b.mode === 'COPY_READY' ? 'Channel Copy-Ready' : 'Subscriber Send'}
                      </Chip>
                    </div>
                    <span className="sv-micro text-ink-secondary tabular-nums">
                      {new Date(b.createdAt).toLocaleString('en-IN')} · Total: {b.totalCount} · Sent: {b.sentCount} · Failed: {b.failedCount}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDetailBroadcast(b);
                    }}
                    className="min-h-11 shrink-0"
                  >
                    View Details
                  </Button>
                </Card>
              ))
            )}
          </div>
        )}

        {/* SUBSCRIBERS TAB */}
        {activeTab === 'subscribers' && (
          <div className="flex flex-col gap-4">
            <Card className="p-4">
              <form
                onSubmit={(e) => void handleAddSubscriber(e)}
                className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
              >
                <Input
                  label="WhatsApp Number (opted-in)"
                  value={newSubPhone}
                  onChange={(e) => setNewSubPhone(e.target.value)}
                  placeholder="9876543210 or +919876543210"
                  required
                />
                <Input
                  label="Name (optional)"
                  value={newSubName}
                  onChange={(e) => setNewSubName(e.target.value)}
                  placeholder="Subscriber name"
                />
                <Button
                  type="submit"
                  variant="primary"
                  loading={busy}
                  leftIcon={<UserPlus className="w-4 h-4" aria-hidden="true" />}
                  className="min-h-11"
                >
                  Add Subscriber
                </Button>
              </form>
            </Card>

            {subscribersQuery.isLoading ? (
              <Card className="p-4">
                <Skeleton variant="text" />
              </Card>
            ) : (subscribersQuery.data?.subscribers ?? []).length === 0 ? (
              <Card className="p-6">
                <EmptyState
                  title="No broadcast subscribers yet"
                  description="Add opted-in WhatsApp numbers above, or use Copy-Ready mode for your WhatsApp Channel."
                />
              </Card>
            ) : (
              <div className="flex flex-col gap-2.5">
                {(subscribersQuery.data?.subscribers ?? []).map((sub) => (
                  <Card
                    key={sub.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex flex-col gap-0.5">
                      <span className="sv-label font-semibold text-ink break-words">
                        {sub.name || 'Unnamed Subscriber'}
                      </span>
                      <span className="sv-micro text-ink-secondary tabular-nums">
                        {sub.phone} · Opted in {new Date(sub.optedInAt).toLocaleDateString('en-IN')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Chip tone={sub.isActive ? 'success' : 'neutral'}>
                        {sub.isActive ? 'Active' : 'Inactive'}
                      </Chip>
                      {sub.isActive && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          leftIcon={<Trash2 className="w-4 h-4 text-danger" aria-hidden="true" />}
                          onClick={() => setDeactivateTarget(sub)}
                          aria-label={`Deactivate ${sub.phone}`}
                          className="min-h-11 border border-line"
                        >
                          Deactivate
                        </Button>
                      )}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Broadcast Detail BottomSheet */}
      <BottomSheet
        open={Boolean(detailBroadcast)}
        onClose={() => setDetailBroadcast(null)}
        title={detailBroadcast?.title || 'Broadcast Details'}
      >
        <div className="flex flex-col gap-3 max-h-[70vh] overflow-y-auto">
          {detailQuery.isLoading ? (
            <Skeleton variant="card" />
          ) : (
            <>
              {detailQuery.data?.copyReadyText && (
                <Button
                  type="button"
                  variant="secondary"
                  leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                  onClick={() =>
                    void copyText(detailQuery.data!.copyReadyText, 'All captions')
                  }
                  className="min-h-11"
                >
                  Copy All Captions
                </Button>
              )}
              {(detailQuery.data?.items ?? []).map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-[var(--r-md)] border border-line bg-canvas flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="sv-label font-semibold text-ink">
                      {item.preview?.name || item.productId}
                    </span>
                    <Chip tone={statusChipTone(item.status)}>{item.status}</Chip>
                  </div>
                  {item.error && (
                    <span className="sv-micro text-danger">{item.error}</span>
                  )}
                  {item.preview && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        leftIcon={<Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                        onClick={() => void copyText(item.preview!.caption, 'Caption')}
                        className="min-h-11 border border-line"
                      >
                        Copy Caption
                      </Button>
                      {item.preview.imageUrl && (
                        <a
                          href={item.preview.imageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-11 px-3 rounded-[var(--r-md)] border border-line bg-surface text-ink sv-label inline-flex items-center gap-1.5 no-underline"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Open Image</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      </BottomSheet>

      <ConfirmSheet
        open={confirmSendOpen}
        onClose={() => setConfirmSendOpen(false)}
        onConfirm={() => void handleSendProviderBroadcast()}
        title="Send WhatsApp Broadcast?"
        targetLabel={`${selectedItems.length} product(s) → ${activeSubscribersCount} subscriber(s)`}
        consequence="This sends WhatsApp product messages to all active opted-in subscribers using your configured provider."
        confirmLabel="Send Broadcast"
      />

      <ConfirmSheet
        open={Boolean(deactivateTarget)}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={() => void handleConfirmDeactivate()}
        title="Deactivate Subscriber?"
        targetLabel={deactivateTarget?.phone ?? ''}
        consequence="This subscriber will no longer receive WhatsApp product broadcasts."
        confirmLabel="Deactivate"
      />

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
