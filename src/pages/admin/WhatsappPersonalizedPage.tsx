import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  Send,
  Trash2,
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
  type ChipTone,
} from '../../components/ui';
import { useImagePaste, isAllowedImageMime } from '../../hooks/useImagePaste';
import { compressUploadImage } from '../../lib/imageCompression';
import { useDebounce } from '../../lib/useDebounce';
import {
  createPersonalizedCampaign,
  fetchEligiblePersonalizedRecipients,
  getPersonalizedCampaignDetail,
  listPersonalizedCampaigns,
  previewPersonalizedCampaign,
  resendFailedPersonalizedCampaign,
  sendPersonalizedCampaign,
  uploadPersonalizedCampaignImage,
  type PersonalizedAudience,
  type PersonalizedCampaign,
} from '../../lib/whatsappPersonalizedApi';

type PageTab = 'compose' | 'history';

const AUDIENCE_OPTIONS: Array<{ value: PersonalizedAudience; label: string }> = [
  { value: 'USERS', label: 'Users' },
  { value: 'MEDIATORS', label: 'Mediators' },
  { value: 'BOTH', label: 'Both' },
  { value: 'SELECTED', label: 'Selected' },
];

const QUICK_TEMPLATES: Array<{ id: string; label: string; text: string }> = [
  {
    id: 'festival',
    label: 'Festival Wish',
    text: '🎉 *Happy Festival, {{first_name}}!*\n\nWishing you and your family joy, health, and prosperity from the ShopVault team.\n\nCheck out our latest verified deals anytime on ShopVault!',
  },
  {
    id: 'offer',
    label: 'Offer Announcement',
    text: '🔥 *Special Offer for {{first_name}}!*\n\nHi {{name}}, fresh high-value deals are now live on ShopVault. Open the marketplace early before slots fill up!\n\nNeed help? Reply anytime.',
  },
  {
    id: 'thankyou',
    label: 'Thank You',
    text: '🙏 *Thank You, {{first_name}}!*\n\nWe appreciate you being part of ShopVault. More curated deals and smooth payouts are on the way.',
  },
  {
    id: 'custom',
    label: 'Custom',
    text: '',
  },
];

const VARIABLES = ['{{name}}', '{{first_name}}', '{{phone_last4}}'];
const SOFT_CHAR_LIMIT = 900;
const DETAIL_STATUS_FILTERS = [
  { value: '', label: 'All' },
  { value: 'SENT', label: 'Sent' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'SKIPPED', label: 'Skipped' },
];

function getCampaignTone(status: string): ChipTone {
  switch (status.toUpperCase()) {
    case 'SENT':
      return 'success';
    case 'SENDING':
    case 'PARTIAL':
    case 'DRAFT':
    case 'READY':
      return 'warning';
    case 'FAILED':
      return 'danger';
    default:
      return 'neutral';
  }
}

function getItemTone(status: string): ChipTone {
  const upper = status.toUpperCase();
  if (upper === 'SENT') return 'success';
  if (upper === 'FAILED') return 'danger';
  if (upper.startsWith('SKIPPED_') || upper === 'PENDING') return 'warning';
  return 'neutral';
}

function formatStatusLabel(status: string): string {
  switch (status.toUpperCase()) {
    case 'SKIPPED_HUMAN_ACTIVE':
      return 'Human Active';
    case 'SKIPPED_NO_PHONE':
      return 'No Phone';
    case 'SKIPPED_QUIET_HOURS':
      return 'Quiet Hours';
    case 'SKIPPED_OPT_OUT':
      return 'Opted Out';
    case 'PARTIAL':
      return 'Partial';
    case 'SENDING':
      return 'Sending';
    case 'SENT':
      return 'Sent';
    case 'FAILED':
      return 'Failed';
    case 'PENDING':
      return 'Pending';
    case 'DRAFT':
      return 'Draft';
    default:
      return status;
  }
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function WhatsappPersonalizedPage() {
  const queryClient = useQueryClient();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composeAreaRef = useRef<HTMLDivElement>(null);

  const [tab, setTab] = useState<PageTab>('compose');
  const [title, setTitle] = useState('');
  const [audience, setAudience] = useState<PersonalizedAudience>('USERS');
  const [templateText, setTemplateText] = useState(QUICK_TEMPLATES[0].text);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [recipientSearch, setRecipientSearch] = useState('');
  const debouncedRecipientSearch = useDebounce(recipientSearch, 250);
  const debouncedTemplate = useDebounce(templateText, 300);

  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [sendingNow, setSendingNow] = useState(false);
  const [activeSendingId, setActiveSendingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // History state
  const [historySearch, setHistorySearch] = useState('');
  const debouncedHistorySearch = useDebounce(historySearch, 250);
  const [historyPage, setHistoryPage] = useState(1);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [detailStatusFilter, setDetailStatusFilter] = useState('');
  const [detailPage, setDetailPage] = useState(1);

  const selectedIdsSet = useMemo(
    () => new Set(selectedUserIds),
    [selectedUserIds],
  );

  const previewQuery = useQuery({
    queryKey: [
      'wa-personalized-preview',
      audience,
      debouncedTemplate,
      imageUrl,
      audience === 'SELECTED' ? selectedUserIds.join(',') : '',
    ],
    queryFn: () =>
      previewPersonalizedCampaign({
        audience,
        templateText: debouncedTemplate || 'Hi {{name}}',
        imageUrl,
        selectedUserIds: audience === 'SELECTED' ? selectedUserIds : undefined,
      }),
    enabled: tab === 'compose',
    staleTime: 15_000,
  });

  const recipientsQuery = useQuery({
    queryKey: ['wa-personalized-recipients', debouncedRecipientSearch],
    queryFn: () =>
      fetchEligiblePersonalizedRecipients({ q: debouncedRecipientSearch }),
    enabled: tab === 'compose' && audience === 'SELECTED',
    staleTime: 30_000,
  });

  const historyQuery = useQuery({
    queryKey: ['wa-personalized-history', historyPage, debouncedHistorySearch],
    queryFn: () =>
      listPersonalizedCampaigns({
        page: historyPage,
        limit: 15,
        q: debouncedHistorySearch || undefined,
      }),
    enabled: tab === 'history' || Boolean(activeSendingId),
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      return activeSendingId || items.some((c) => c.status === 'SENDING')
        ? 3000
        : false;
    },
  });

  const detailQuery = useQuery({
    queryKey: [
      'wa-personalized-detail',
      selectedCampaignId,
      detailPage,
      detailStatusFilter,
    ],
    queryFn: () =>
      getPersonalizedCampaignDetail(selectedCampaignId!, {
        page: detailPage,
        limit: 30,
        status: detailStatusFilter || undefined,
      }),
    enabled: Boolean(selectedCampaignId),
    refetchInterval: (query) =>
      query.state.data?.campaign.status === 'SENDING' ? 3000 : false,
  });

  useEffect(() => {
    if (!activeSendingId) return;
    const match = historyQuery.data?.items.find((c) => c.id === activeSendingId);
    if (match && match.status !== 'SENDING') {
      setActiveSendingId(null);
      setToast(
        `Campaign "${match.title}" finished: ${match.sentCount} sent, ${match.failedCount} failed, ${match.skippedCount} skipped.`,
      );
    }
  }, [activeSendingId, historyQuery.data]);

  const handleUploadFile = async (file: File) => {
    if (!isAllowedImageMime(file.type)) {
      setToast('Please choose a JPEG, PNG, WebP, or GIF image.');
      return;
    }
    setUploadingImage(true);
    try {
      const compressed = await compressUploadImage(file, {
        maxSizeMB: 0.8,
        maxWidthOrHeight: 1200,
        preferredMimeType: 'image/webp',
      });
      if (compressed.size > 2 * 1024 * 1024) {
        setToast('Image must be 2MB or smaller after compression.');
        return;
      }
      const res = await uploadPersonalizedCampaignImage(compressed);
      setImageUrl(res.url);
      setToast('Image uploaded and attached.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  useImagePaste(
    (file) => {
      void handleUploadFile(file);
    },
    { enabled: tab === 'compose', containerRef: composeAreaRef },
  );

  const insertVariable = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setTemplateText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`);
      return;
    }
    const start = el.selectionStart ?? templateText.length;
    const end = el.selectionEnd ?? templateText.length;
    const next = `${templateText.slice(0, start)}${token}${templateText.slice(end)}`;
    setTemplateText(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const toggleSelectedUser = (userId: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId],
    );
  };

  const saveDraftMutation = useMutation({
    mutationFn: async () =>
      createPersonalizedCampaign({
        title: title.trim(),
        audience,
        templateText: templateText.trim(),
        imageUrl,
        selectedUserIds: audience === 'SELECTED' ? selectedUserIds : undefined,
      }),
    onSuccess: (res) => {
      setToast(`Draft "${res.campaign.title}" saved (${res.campaign.totalCount} recipients).`);
      void queryClient.invalidateQueries({ queryKey: ['wa-personalized-history'] });
      setTitle('');
    },
    onError: (err) => {
      setToast(err instanceof Error ? err.message : 'Failed to save draft.');
    },
  });

  const resendFailedMutation = useMutation({
    mutationFn: (campaignId: string) => resendFailedPersonalizedCampaign(campaignId),
    onSuccess: (res, campaignId) => {
      if (res.async) {
        setActiveSendingId(campaignId);
        setToast('Resending failed messages in the background…');
      } else {
        setToast(
          `Resend complete: ${res.sentDelta ?? 0} sent, ${res.failedDelta ?? 0} failed, ${res.skippedDelta ?? 0} skipped.`,
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['wa-personalized-detail', campaignId] });
      void queryClient.invalidateQueries({ queryKey: ['wa-personalized-history'] });
    },
    onError: (err) => {
      setToast(err instanceof Error ? err.message : 'Resend failed.');
    },
  });

  const handleConfirmSend = async () => {
    setConfirmSendOpen(false);
    setSendingNow(true);
    try {
      const created = await createPersonalizedCampaign({
        title: title.trim(),
        audience,
        templateText: templateText.trim(),
        imageUrl,
        selectedUserIds: audience === 'SELECTED' ? selectedUserIds : undefined,
      });
      const sentRes = await sendPersonalizedCampaign(created.id);
      void queryClient.invalidateQueries({ queryKey: ['wa-personalized-history'] });
      if (sentRes.async) {
        setActiveSendingId(created.id);
        setToast(
          `Campaign started for ${sentRes.pendingCount ?? created.sendableCount} recipients (batched in background).`,
        );
      } else {
        setToast(
          `Sent: ${sentRes.sentDelta ?? 0} delivered, ${sentRes.failedDelta ?? 0} failed, ${sentRes.skippedDelta ?? 0} skipped.`,
        );
      }
      setTitle('');
      setSelectedCampaignId(created.id);
      setDetailPage(1);
      setDetailStatusFilter('');
      setTab('history');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to send campaign.');
    } finally {
      setSendingNow(false);
    }
  };

  const canSubmit =
    title.trim().length > 0 &&
    templateText.trim().length > 0 &&
    templateText.length <= 1000 &&
    (audience !== 'SELECTED' || selectedUserIds.length > 0) &&
    !sendingNow &&
    !uploadingImage &&
    !saveDraftMutation.isPending;

  const audienceCounts = previewQuery.data?.audienceCounts ?? {
    users: 0,
    mediators: 0,
  };
  const sendableCount = previewQuery.data?.sendableCount ?? 0;
  const skippedNoPhone = previewQuery.data?.skippedNoPhoneCount ?? 0;
  const charCount = templateText.length;
  const overSoftLimit = charCount > SOFT_CHAR_LIMIT;
  const detailCampaign: PersonalizedCampaign | null =
    detailQuery.data?.campaign ?? null;

  return (
    <AppShell variant="admin" title="WA Personalized">
      <div className="flex flex-col gap-5 pb-12">
        {/* Header & Tab Strip */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="sv-h1 text-ink m-0">Personalized WhatsApp Campaigns</h1>
            <p className="sv-body text-ink-secondary m-0">
              Send name-personalized wishes, offers, or announcements to Users and Approved Mediators.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0" role="tablist" aria-label="Campaign tabs">
            <Button
              type="button"
              role="tab"
              aria-selected={tab === 'compose'}
              variant={tab === 'compose' ? 'primary' : 'secondary'}
              className="min-h-11"
              onClick={() => setTab('compose')}
            >
              Compose
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={tab === 'history'}
              variant={tab === 'history' ? 'primary' : 'secondary'}
              className="min-h-11"
              onClick={() => setTab('history')}
            >
              History
            </Button>
          </div>
        </div>

        {tab === 'compose' ? (
          <div ref={composeAreaRef} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Compose Form */}
            <div className="lg:col-span-7 flex flex-col gap-4 min-w-0">
              <Card className="p-4 sm:p-5 flex flex-col gap-4">
                <Input
                  label="Campaign Title"
                  placeholder="e.g. Diwali Wishes 2027"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />

                {/* Audience Picker */}
                <div className="flex flex-col gap-2">
                  <span className="sv-label text-ink">Audience</span>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Campaign audience">
                    {AUDIENCE_OPTIONS.map((opt) => (
                      <Button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={audience === opt.value}
                        variant={audience === opt.value ? 'primary' : 'secondary'}
                        className="min-h-11"
                        onClick={() => setAudience(opt.value)}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Chip tone="neutral">
                      <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        Users: {audienceCounts.users} • Mediators: {audienceCounts.mediators}
                      </span>
                    </Chip>
                    {skippedNoPhone > 0 && (
                      <Chip tone="warning">
                        {skippedNoPhone} skipped (no valid phone)
                      </Chip>
                    )}
                  </div>
                </div>

                {/* Selected Multi-Select List */}
                {audience === 'SELECTED' && (
                  <div className="flex flex-col gap-2 pt-2 border-t border-line">
                    <div className="flex items-center justify-between gap-2">
                      <span className="sv-label text-ink">
                        Choose Recipients ({selectedUserIds.length} selected)
                      </span>
                      {selectedUserIds.length > 0 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="min-h-11"
                          onClick={() => setSelectedUserIds([])}
                        >
                          Clear
                        </Button>
                      )}
                    </div>
                    <Input
                      placeholder="Search name, email, or phone…"
                      value={recipientSearch}
                      onChange={(e) => setRecipientSearch(e.target.value)}
                      aria-label="Search eligible recipients"
                    />
                    <div className="max-h-64 overflow-y-auto flex flex-col divide-y divide-line border border-line rounded-md bg-canvas">
                      {recipientsQuery.isLoading ? (
                        <div className="p-3 flex flex-col gap-2">
                          <Skeleton variant="text" />
                          <Skeleton variant="text" />
                          <Skeleton variant="text" />
                        </div>
                      ) : (recipientsQuery.data?.recipients.length ?? 0) === 0 ? (
                        <div className="p-4 sv-label text-ink-secondary">
                          No matching Users or Approved Mediators found.
                        </div>
                      ) : (
                        recipientsQuery.data!.recipients.map((rec) => {
                          const checked = selectedIdsSet.has(rec.id);
                          return (
                            <label
                              key={rec.id}
                              className="flex items-center justify-between gap-3 px-3 py-2 min-h-11 cursor-pointer hover:bg-accent-soft/40"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSelectedUser(rec.id)}
                                  className="w-4 h-4 accent-[var(--accent)] shrink-0"
                                />
                                <div className="flex flex-col min-w-0">
                                  <span className="sv-body text-ink truncate">
                                    {rec.name}
                                  </span>
                                  <span className="sv-micro text-ink-tertiary">
                                    {rec.phoneMasked}
                                  </span>
                                </div>
                              </div>
                              <Chip tone={rec.role === 'MEDIATOR' ? 'success' : 'neutral'}>
                                {rec.role === 'MEDIATOR' ? 'Mediator' : 'User'}
                              </Chip>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* Quick Templates */}
                <div className="flex flex-col gap-2 pt-2 border-t border-line">
                  <span className="sv-label text-ink">Quick Templates</span>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_TEMPLATES.map((tpl) => (
                      <Button
                        key={tpl.id}
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="min-h-11"
                        onClick={() => {
                          if (tpl.id !== 'custom') {
                            setTemplateText(tpl.text);
                            if (!title.trim()) setTitle(tpl.label);
                          } else {
                            textareaRef.current?.focus();
                          }
                        }}
                      >
                        {tpl.label}
                      </Button>
                    ))}
                  </div>
                </div>

                {/* Message Template */}
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="wa-personalized-template" className="sv-label text-ink">
                      Message Template
                    </label>
                    <span
                      className={`sv-micro tabular-nums ${
                        charCount > 1000
                          ? 'text-danger'
                          : overSoftLimit
                            ? 'text-warning'
                            : 'text-ink-tertiary'
                      }`}
                    >
                      {charCount} / {SOFT_CHAR_LIMIT}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {VARIABLES.map((token) => (
                      <Button
                        key={token}
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="min-h-11"
                        onClick={() => insertVariable(token)}
                      >
                        + {token}
                      </Button>
                    ))}
                  </div>
                  <textarea
                    id="wa-personalized-template"
                    ref={textareaRef}
                    rows={6}
                    value={templateText}
                    onChange={(e) => setTemplateText(e.target.value)}
                    placeholder="Hi {{first_name}}, wishing you a great week ahead!"
                    className="w-full rounded-sm border border-line bg-surface p-3 text-ink sv-body focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring-accent)]"
                  />
                  <span className="sv-micro text-ink-tertiary">
                    WhatsApp markdown supported (*bold*, ~strikethrough~). Contacts in human-takeover cooldown or outside IST 09:00–20:59 quiet hours are skipped automatically.
                  </span>
                </div>

                {/* Image Attachment */}
                <div className="flex flex-col gap-2 pt-2 border-t border-line">
                  <span className="sv-label text-ink">Image Attachment (Optional)</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void handleUploadFile(f);
                    }}
                  />
                  {imageUrl ? (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-md border border-line bg-canvas">
                      <img
                        src={imageUrl}
                        alt="Campaign attachment preview"
                        className="w-24 h-24 object-cover rounded-sm border border-line shrink-0"
                      />
                      <div className="flex flex-col gap-2 min-w-0 flex-1">
                        <span className="sv-label text-ink truncate">
                          Image attached
                        </span>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-11"
                            disabled={uploadingImage}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            Replace
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="min-h-11 text-danger"
                            leftIcon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                            onClick={() => setImageUrl(null)}
                          >
                            Remove
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-11 w-fit"
                      disabled={uploadingImage}
                      leftIcon={<ImagePlus className="w-4 h-4" aria-hidden="true" />}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {uploadingImage ? 'Uploading…' : 'Upload Image (or Paste Ctrl+V)'}
                    </Button>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-line">
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11 flex-1"
                    disabled={!canSubmit}
                    leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => saveDraftMutation.mutate()}
                  >
                    {saveDraftMutation.isPending ? 'Saving…' : 'Save Draft'}
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    className="min-h-11 flex-1"
                    disabled={!canSubmit || sendableCount === 0}
                    leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => setConfirmSendOpen(true)}
                  >
                    {sendingNow ? 'Sending…' : 'Send Campaign'}
                  </Button>
                </div>
              </Card>
            </div>

            {/* Live Preview Panel */}
            <div className="lg:col-span-5 flex flex-col gap-4 min-w-0">
              <Card className="p-4 sm:p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="sv-h2 text-ink m-0">Live Preview</h2>
                  <Chip tone="success">{sendableCount} ready</Chip>
                </div>

                {previewQuery.isLoading ? (
                  <div className="flex flex-col gap-3">
                    <Skeleton variant="card" />
                    <Skeleton variant="text" />
                  </div>
                ) : (previewQuery.data?.sampleRendered.length ?? 0) === 0 ? (
                  <EmptyState
                    title="No recipients to preview"
                    description="Pick an audience or select at least one User or Approved Mediator."
                  />
                ) : (
                  <div className="flex flex-col gap-3">
                    {previewQuery.data!.sampleRendered.map((sample, idx) => (
                      <div
                        key={`${sample.phoneMasked}-${idx}`}
                        className="rounded-md border border-line bg-canvas p-3 flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="sv-label text-ink truncate">
                            {sample.name} ({sample.phoneMasked})
                          </span>
                          <Chip tone={sample.role === 'MEDIATOR' ? 'success' : 'neutral'}>
                            {sample.role === 'MEDIATOR' ? 'Mediator' : 'User'}
                          </Chip>
                        </div>
                        {idx === 0 && imageUrl && (
                          <img
                            src={imageUrl}
                            alt="Preview attachment"
                            className="w-full max-h-48 object-cover rounded-sm border border-line"
                          />
                        )}
                        <p className="sv-body text-ink m-0 whitespace-pre-line break-words">
                          {sample.renderedText}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        ) : (
          /* History Tab */
          <Card className="p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex-1 max-w-md relative">
                <Input
                  placeholder="Search campaigns…"
                  value={historySearch}
                  onChange={(e) => {
                    setHistorySearch(e.target.value);
                    setHistoryPage(1);
                  }}
                  aria-label="Search campaigns"
                  leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                className="min-h-11 w-fit"
                leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void historyQuery.refetch()}
              >
                Refresh
              </Button>
            </div>

            {historyQuery.isLoading ? (
              <div className="flex flex-col gap-3">
                <Skeleton variant="card" />
                <Skeleton variant="card" />
              </div>
            ) : (historyQuery.data?.items.length ?? 0) === 0 ? (
              <EmptyState
                title="No campaigns yet"
                description="Save a draft or send your first personalized WhatsApp campaign."
                action={{
                  label: 'Compose Campaign',
                  onClick: () => setTab('compose'),
                }}
              />
            ) : (
              <>
                {/* Mobile stacked cards */}
                <div className="flex flex-col gap-3 md:hidden">
                  {historyQuery.data!.items.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedCampaignId(c.id);
                        setDetailPage(1);
                        setDetailStatusFilter('');
                      }}
                      className="text-left w-full p-4 rounded-md border border-line bg-canvas flex flex-col gap-2 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="sv-body font-medium text-ink break-words">
                          {c.title}
                        </span>
                        <Chip tone={getCampaignTone(c.status)}>
                          {formatStatusLabel(c.status)}
                        </Chip>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Chip tone="neutral">{c.audience}</Chip>
                        <span className="sv-micro text-ink-tertiary">
                          {formatDateTime(c.sentAt ?? c.createdAt)}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-3 sv-label text-ink-secondary tabular-nums">
                        <span>Total: {c.totalCount}</span>
                        <span className="text-accent">Sent: {c.sentCount}</span>
                        <span className="text-danger">Failed: {c.failedCount}</span>
                        <span>Skipped: {c.skippedCount}</span>
                      </div>
                    </button>
                  ))}
                </div>

                {/* Desktop table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="border-b border-line text-left">
                        <th scope="col" className="sv-micro text-ink-tertiary py-3 pr-3">Campaign</th>
                        <th scope="col" className="sv-micro text-ink-tertiary py-3 px-3">Audience</th>
                        <th scope="col" className="sv-micro text-ink-tertiary py-3 px-3">Status</th>
                        <th scope="col" className="sv-micro text-ink-tertiary py-3 px-3 text-right">Total</th>
                        <th scope="col" className="sv-micro text-ink-tertiary py-3 px-3 text-right">Sent</th>
                        <th scope="col" className="sv-micro text-ink-tertiary py-3 px-3 text-right">Failed</th>
                        <th scope="col" className="sv-micro text-ink-tertiary py-3 px-3 text-right">Skipped</th>
                        <th scope="col" className="sv-micro text-ink-tertiary py-3 pl-3 text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyQuery.data!.items.map((c) => (
                        <tr
                          key={c.id}
                          onClick={() => {
                            setSelectedCampaignId(c.id);
                            setDetailPage(1);
                            setDetailStatusFilter('');
                          }}
                          className="border-b border-line cursor-pointer hover:bg-accent-soft/30"
                        >
                          <td className="sv-body text-ink py-3 pr-3 font-medium">{c.title}</td>
                          <td className="py-3 px-3"><Chip tone="neutral">{c.audience}</Chip></td>
                          <td className="py-3 px-3">
                            <Chip tone={getCampaignTone(c.status)}>
                              {formatStatusLabel(c.status)}
                            </Chip>
                          </td>
                          <td className="sv-body text-ink py-3 px-3 text-right tabular-nums">{c.totalCount}</td>
                          <td className="sv-body text-accent py-3 px-3 text-right tabular-nums">{c.sentCount}</td>
                          <td className="sv-body text-danger py-3 px-3 text-right tabular-nums">{c.failedCount}</td>
                          <td className="sv-body text-ink-secondary py-3 px-3 text-right tabular-nums">{c.skippedCount}</td>
                          <td className="sv-label text-ink-secondary py-3 pl-3 text-right tabular-nums">
                            {formatDateTime(c.sentAt ?? c.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                {historyQuery.data!.pagination.totalPages > 1 && (
                  <div className="flex items-center justify-between gap-2 pt-2">
                    <span className="sv-label text-ink-secondary tabular-nums">
                      Page {historyQuery.data!.pagination.page} of{' '}
                      {historyQuery.data!.pagination.totalPages}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="min-h-11"
                        disabled={historyPage <= 1}
                        leftIcon={<ChevronLeft className="w-4 h-4" aria-hidden="true" />}
                        onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                      >
                        Prev
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="min-h-11"
                        disabled={historyPage >= historyQuery.data!.pagination.totalPages}
                        onClick={() => setHistoryPage((p) => p + 1)}
                      >
                        Next
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </Card>
        )}
      </div>

      {/* Confirm Send Sheet */}
      <ConfirmSheet
        open={confirmSendOpen}
        onClose={() => setConfirmSendOpen(false)}
        onConfirm={() => void handleConfirmSend()}
        title="Send Personalized Campaign"
        targetLabel={title.trim() || 'Untitled Campaign'}
        consequence={`Send personalized WhatsApp to ${audienceCounts.users} Users and ${audienceCounts.mediators} Mediators? This cannot be undone.`}
        confirmLabel="Send Campaign"
      />

      {/* Campaign Detail Sheet */}
      <BottomSheet
        open={Boolean(selectedCampaignId)}
        onClose={() => setSelectedCampaignId(null)}
        title={detailCampaign?.title || 'Campaign Details'}
      >
        {detailQuery.isLoading || !detailCampaign ? (
          <div className="flex flex-col gap-3">
            <Skeleton variant="text" />
            <Skeleton variant="card" />
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone={getCampaignTone(detailCampaign.status)}>
                  {formatStatusLabel(detailCampaign.status)}
                </Chip>
                <Chip tone="neutral">{detailCampaign.audience}</Chip>
                <span className="sv-label text-ink-secondary tabular-nums">
                  {detailCampaign.sentCount} sent · {detailCampaign.failedCount} failed ·{' '}
                  {detailCampaign.skippedCount} skipped
                </span>
              </div>
              {detailCampaign.failedCount > 0 && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="min-h-11"
                  disabled={resendFailedMutation.isPending}
                  leftIcon={<RotateCw className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => resendFailedMutation.mutate(detailCampaign.id)}
                >
                  {resendFailedMutation.isPending ? 'Resending…' : 'Resend Failed'}
                </Button>
              )}
            </div>

            {detailCampaign.status === 'DRAFT' && (
              <Button
                type="button"
                variant="primary"
                className="min-h-11"
                leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                onClick={async () => {
                  try {
                    const res = await sendPersonalizedCampaign(detailCampaign.id);
                    if (res.async) {
                      setActiveSendingId(detailCampaign.id);
                      setToast('Campaign sending in background…');
                    } else {
                      setToast(
                        `Sent: ${res.sentDelta ?? 0}, Failed: ${res.failedDelta ?? 0}, Skipped: ${res.skippedDelta ?? 0}.`,
                      );
                    }
                    void queryClient.invalidateQueries({ queryKey: ['wa-personalized-detail', detailCampaign.id] });
                    void queryClient.invalidateQueries({ queryKey: ['wa-personalized-history'] });
                  } catch (err) {
                    setToast(err instanceof Error ? err.message : 'Failed to send.');
                  }
                }}
              >
                Send Draft Now
              </Button>
            )}

            <div className="flex flex-wrap gap-2">
              {DETAIL_STATUS_FILTERS.map((f) => (
                <Button
                  key={f.value || 'all'}
                  type="button"
                  variant={detailStatusFilter === f.value ? 'primary' : 'secondary'}
                  size="sm"
                  className="min-h-11"
                  onClick={() => {
                    setDetailStatusFilter(f.value);
                    setDetailPage(1);
                  }}
                >
                  {f.label}
                </Button>
              ))}
            </div>

            <div className="flex flex-col divide-y divide-line border border-line rounded-md bg-canvas max-h-96 overflow-y-auto">
              {(detailQuery.data?.items.length ?? 0) === 0 ? (
                <div className="p-4 sv-label text-ink-secondary">
                  No recipients match this status filter.
                </div>
              ) : (
                detailQuery.data!.items.map((item) => (
                  <div key={item.id} className="p-3 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="sv-body text-ink font-medium truncate">
                          {item.name}
                        </span>
                        <Chip tone={item.role === 'MEDIATOR' ? 'success' : 'neutral'}>
                          {item.role === 'MEDIATOR' ? 'Mediator' : 'User'}
                        </Chip>
                      </div>
                      <Chip tone={getItemTone(item.status)}>
                        {formatStatusLabel(item.status)}
                      </Chip>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="sv-micro text-ink-tertiary tabular-nums">
                        {item.phoneMasked}
                      </span>
                      {item.sentAt && (
                        <span className="sv-micro text-ink-tertiary tabular-nums">
                          {formatDateTime(item.sentAt)}
                        </span>
                      )}
                    </div>
                    {item.error && (
                      <span className="sv-micro text-danger break-words">
                        {item.error}
                      </span>
                    )}
                    {item.status === 'SENT' && (
                      <span className="sv-micro text-accent inline-flex items-center gap-1">
                        <Check className="w-3 h-3" aria-hidden="true" />
                        Delivered to provider
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>

            {(detailQuery.data?.pagination.totalPages ?? 1) > 1 && (
              <div className="flex items-center justify-between gap-2">
                <span className="sv-label text-ink-secondary tabular-nums">
                  Page {detailQuery.data!.pagination.page} of{' '}
                  {detailQuery.data!.pagination.totalPages}
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-11"
                    disabled={detailPage <= 1}
                    onClick={() => setDetailPage((p) => Math.max(1, p - 1))}
                  >
                    Prev
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-11"
                    disabled={detailPage >= detailQuery.data!.pagination.totalPages}
                    onClick={() => setDetailPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
