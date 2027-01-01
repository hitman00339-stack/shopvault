import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  RotateCw,
  Search,
  UserPlus,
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
import {
  listWhatsappOnboarding,
  resendWhatsappOnboarding,
  triggerManualWhatsappOnboarding,
  type WhatsappOnboardingItem,
} from '../../lib/whatsappOnboardingApi';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'SENT', label: 'Sent' },
  { value: 'SKIPPED_EXISTING', label: 'Skipped (Existing)' },
  { value: 'SKIPPED_QUIET_HOURS', label: 'Quiet Hours' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'PENDING', label: 'Pending' },
];

const SOURCE_OPTIONS = [
  { value: '', label: 'All sources' },
  { value: 'WA_INBOUND', label: 'WA Inbound' },
  { value: 'USER_SIGNUP', label: 'User Signup' },
  { value: 'ORDER', label: 'Deal Order' },
  { value: 'DIRECT_ORDER', label: 'Direct Order' },
  { value: 'SUPPORT', label: 'Support' },
  { value: 'REFERRAL_REGISTER', label: 'Referral' },
  { value: 'MANUAL', label: 'Manual' },
];

function getStatusTone(status: string): ChipTone {
  switch (status.toUpperCase()) {
    case 'SENT':
      return 'success';
    case 'SKIPPED_QUIET_HOURS':
    case 'PENDING':
      return 'warning';
    case 'FAILED':
      return 'danger';
    case 'SKIPPED_EXISTING':
      return 'neutral';
    default:
      return 'neutral';
  }
}

function formatStatusLabel(status: string): string {
  switch (status.toUpperCase()) {
    case 'SENT':
      return 'Sent';
    case 'SKIPPED_EXISTING':
      return 'Existing';
    case 'SKIPPED_QUIET_HOURS':
      return 'Quiet Hours';
    case 'FAILED':
      return 'Failed';
    case 'PENDING':
      return 'Pending';
    default:
      return status;
  }
}

function formatSourceLabel(source: string): string {
  switch (source.toUpperCase()) {
    case 'WA_INBOUND':
      return 'WA Inbound';
    case 'REFERRAL_REGISTER':
      return 'Referral';
    case 'USER_SIGNUP':
      return 'User Signup';
    case 'DIRECT_ORDER':
      return 'Direct Order';
    case 'ORDER':
      return 'Deal Order';
    case 'SUPPORT':
      return 'Support';
    case 'MANUAL':
      return 'Manual';
    default:
      return source;
  }
}

function formatTimestamp(iso: string | null): string {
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

export function WhatsappOnboardingPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualPhone, setManualPhone] = useState('');
  const [manualSkipQuiet, setManualSkipQuiet] = useState(false);
  const [forceTarget, setForceTarget] = useState<WhatsappOnboardingItem | null>(null);
  const [toast, setToast] = useState<{ message: string | null; tone: 'success' | 'danger' }>({
    message: null,
    tone: 'success',
  });

  const showToast = (message: string, tone: 'success' | 'danger' = 'success') => {
    setToast({ message, tone });
  };

  const queryKey = ['admin-whatsapp-onboarding', page, statusFilter, sourceFilter, searchQuery] as const;

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey,
    queryFn: () =>
      listWhatsappOnboarding({
        page,
        limit: 25,
        status: statusFilter || undefined,
        source: sourceFilter || undefined,
        q: searchQuery || undefined,
      }),
  });

  const invalidateList = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-whatsapp-onboarding'] });
  };

  const resendMutation = useMutation({
    mutationFn: ({ id, force, skipQuietHours }: { id: string; force?: boolean; skipQuietHours?: boolean }) =>
      resendWhatsappOnboarding(id, { force, skipQuietHours }),
    onSuccess: (res) => {
      invalidateList();
      if (res.ok) {
        showToast('Onboarding message sent.', 'success');
      } else {
        showToast(`Status: ${res.result.status}${res.result.reason ? ` (${res.result.reason})` : ''}`, 'success');
      }
      setForceTarget(null);
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Resend failed.', 'danger');
      setForceTarget(null);
    },
  });

  const manualMutation = useMutation({
    mutationFn: () =>
      triggerManualWhatsappOnboarding({
        phone: manualPhone.trim(),
        skipQuietHours: manualSkipQuiet,
      }),
    onSuccess: (res) => {
      invalidateList();
      setManualOpen(false);
      setManualPhone('');
      setManualSkipQuiet(false);
      if (res.ok) {
        showToast('Welcome message sent to new number.', 'success');
      } else {
        showToast(`Completed with status: ${formatStatusLabel(res.result.status)}.`, 'success');
      }
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not send onboarding.', 'danger');
    },
  });

  const counts = data?.counts ?? {
    total: 0,
    sent: 0,
    skippedExisting: 0,
    skippedQuietHours: 0,
    failed: 0,
    pending: 0,
  };
  const items = data?.items ?? [];
  const pagination = data?.pagination ?? { page: 1, limit: 25, total: 0, totalPages: 1 };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSearchQuery(searchInput.trim());
  };

  const handleRowResend = (row: WhatsappOnboardingItem) => {
    if (row.messageSent || row.status === 'SENT' || row.status === 'SKIPPED_EXISTING') {
      setForceTarget(row);
      return;
    }
    resendMutation.mutate({
      id: row.id,
      skipQuietHours: row.status === 'SKIPPED_QUIET_HOURS',
    });
  };

  return (
    <AppShell variant="admin" title="WA Onboarding">
      <div className="flex flex-col gap-6 w-full">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-h1 text-ink">WhatsApp Onboarding</h1>
            <p className="text-body text-ink-secondary">
              One-time welcome message sent to new numbers not already in Referral or Broadcast lists.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              onClick={() => void refetch()}
              disabled={isFetching}
              aria-label="Refresh onboarding list"
            >
              <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </Button>
            <Button
              variant="primary"
              onClick={() => setManualOpen(true)}
            >
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              <span>Manual Add</span>
            </Button>
          </div>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[
            { label: 'Total Tracked', value: counts.total },
            { label: 'Sent', value: counts.sent },
            { label: 'Skipped Existing', value: counts.skippedExisting },
            { label: 'Quiet Hours', value: counts.skippedQuietHours },
            { label: 'Failed', value: counts.failed },
          ].map((stat) => (
            <Card key={stat.label} className="p-4 flex flex-col gap-1">
              <span className="text-micro uppercase text-ink-secondary">{stat.label}</span>
              {isLoading ? (
                <Skeleton variant="heading" className="w-16" />
              ) : (
                <span className="text-h2 text-ink tabular-nums">{stat.value}</span>
              )}
            </Card>
          ))}
        </div>

        {/* Filters */}
        <Card className="p-4 flex flex-col gap-3">
          <form onSubmit={handleSearchSubmit} className="flex flex-col md:flex-row gap-3">
            <div className="flex-1 min-w-0">
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search last 4 digits, source, or error"
                aria-label="Search onboarding contacts"
                leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value);
              }}
              aria-label="Filter by status"
              className="min-h-11 md:min-h-10 rounded-sm border border-line bg-surface px-3 text-body text-ink focus:outline-none focus:ring-2 focus:ring-accent/40 focus:ring-offset-2 focus:ring-offset-canvas"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <select
              value={sourceFilter}
              onChange={(e) => {
                setPage(1);
                setSourceFilter(e.target.value);
              }}
              aria-label="Filter by source"
              className="min-h-11 md:min-h-10 rounded-sm border border-line bg-surface px-3 text-body text-ink focus:outline-none focus:ring-2 focus:ring-accent/40 focus:ring-offset-2 focus:ring-offset-canvas"
            >
              {SOURCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <Button type="submit" variant="secondary">
              Apply
            </Button>
          </form>
        </Card>

        {/* Content */}
        {isLoading ? (
          <Card className="p-4 flex flex-col gap-3" aria-busy="true">
            {[0, 1, 2, 3].map((idx) => (
              <Skeleton key={idx} variant="text" className="h-12 w-full" />
            ))}
          </Card>
        ) : items.length === 0 ? (
          <EmptyState
            title="No onboarding contacts yet"
            description="New numbers seen via WhatsApp, signup, orders, or support will appear here once processed."
            action={{
              label: 'Add Number Manually',
              onClick: () => setManualOpen(true),
            }}
          />
        ) : (
          <>
            {/* Desktop table */}
            <Card className="hidden md:block overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead className="bg-canvas border-b border-line">
                    <tr>
                      <th scope="col" className="px-4 py-3 text-micro uppercase text-ink-secondary">Phone</th>
                      <th scope="col" className="px-4 py-3 text-micro uppercase text-ink-secondary">Source</th>
                      <th scope="col" className="px-4 py-3 text-micro uppercase text-ink-secondary">Status</th>
                      <th scope="col" className="px-4 py-3 text-micro uppercase text-ink-secondary">Error / Note</th>
                      <th scope="col" className="px-4 py-3 text-micro uppercase text-ink-secondary text-right">Sent At</th>
                      <th scope="col" className="px-4 py-3 text-micro uppercase text-ink-secondary text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-line last:border-b-0 hover:bg-accent-soft transition-colors"
                      >
                        <td className="px-4 py-3 text-body font-medium text-ink tabular-nums">
                          {row.phoneMasked}
                        </td>
                        <td className="px-4 py-3 text-body text-ink-secondary">
                          {formatSourceLabel(row.source)}
                        </td>
                        <td className="px-4 py-3">
                          <Chip tone={getStatusTone(row.status)}>
                            {formatStatusLabel(row.status)}
                          </Chip>
                        </td>
                        <td className="px-4 py-3 text-label text-ink-secondary max-w-xs truncate" title={row.error ?? ''}>
                          {row.error || '—'}
                        </td>
                        <td className="px-4 py-3 text-label text-ink-secondary text-right tabular-nums whitespace-nowrap">
                          {formatTimestamp(row.sentAt || row.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={resendMutation.isPending}
                            onClick={() => handleRowResend(row)}
                          >
                            <RotateCw className="w-4 h-4" aria-hidden="true" />
                            <span>
                              {row.status === 'FAILED' || row.status === 'SKIPPED_QUIET_HOURS' || row.status === 'PENDING'
                                ? 'Retry'
                                : 'Resend'}
                            </span>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            {/* Mobile stacked cards */}
            <div className="flex flex-col gap-3 md:hidden">
              {items.map((row) => (
                <Card key={row.id} className="p-4 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="text-body font-semibold text-ink tabular-nums">
                        {row.phoneMasked}
                      </span>
                      <span className="text-label text-ink-secondary">
                        {formatSourceLabel(row.source)}
                      </span>
                    </div>
                    <Chip tone={getStatusTone(row.status)}>
                      {formatStatusLabel(row.status)}
                    </Chip>
                  </div>
                  {row.error && (
                    <p className="text-label text-ink-secondary break-words">{row.error}</p>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                    <span className="text-label text-ink-secondary tabular-nums">
                      {formatTimestamp(row.sentAt || row.createdAt)}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={resendMutation.isPending}
                      onClick={() => handleRowResend(row)}
                    >
                      <RotateCw className="w-4 h-4" aria-hidden="true" />
                      <span>
                        {row.status === 'FAILED' || row.status === 'SKIPPED_QUIET_HOURS' || row.status === 'PENDING'
                          ? 'Retry'
                          : 'Resend'}
                      </span>
                    </Button>
                  </div>
                </Card>
              ))}
            </div>

            {/* Pagination */}
            {pagination.totalPages > 1 && (
              <div className="flex items-center justify-between gap-3 pt-2">
                <span className="text-label text-ink-secondary tabular-nums">
                  Page {pagination.page} of {pagination.totalPages} ({pagination.total})
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page >= pagination.totalPages}
                    onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Manual Add BottomSheet */}
      <BottomSheet
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        title="Manual WhatsApp Onboarding"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (manualPhone.trim().length < 10) {
              showToast('Enter a valid 10-digit WhatsApp number.', 'danger');
              return;
            }
            manualMutation.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <p className="text-body text-ink-secondary">
            Sends the welcome message only if this number is not already in Referral, Broadcast, or Onboarding records.
          </p>
          <Input
            label="WhatsApp Number"
            value={manualPhone}
            onChange={(e) => setManualPhone(e.target.value)}
            placeholder="e.g. 9876543210 or +919876543210"
            inputMode="tel"
            required
          />
          <label className="flex items-center gap-3 min-h-11 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={manualSkipQuiet}
              onChange={(e) => setManualSkipQuiet(e.target.checked)}
              className="w-4 h-4 accent-accent"
            />
            <span className="text-body text-ink">Send now even outside 9 AM–9 PM IST window</span>
          </label>
          <div className="flex flex-col sm:flex-row gap-2 justify-end pt-2">
            <Button type="button" variant="secondary" onClick={() => setManualOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={manualMutation.isPending}>
              {manualMutation.isPending ? 'Sending...' : 'Send Welcome'}
            </Button>
          </div>
        </form>
      </BottomSheet>

      {/* Force Resend Confirmation */}
      <ConfirmSheet
        open={Boolean(forceTarget)}
        onClose={() => setForceTarget(null)}
        title="Force resend onboarding?"
        targetLabel={forceTarget?.phoneMasked ?? ''}
        consequence={`This contact is already marked ${forceTarget ? formatStatusLabel(forceTarget.status) : ''}. Resending bypasses the one-time dedupe guard and sends the welcome message again.`}
        confirmLabel={resendMutation.isPending ? 'Sending...' : 'Force Resend'}
        onConfirm={() => {
          if (!forceTarget) return;
          resendMutation.mutate({
            id: forceTarget.id,
            force: true,
            skipQuietHours: true,
          });
        }}
      />

      <Toast
        message={toast.message}
        tone={toast.tone}
        onDismiss={() => setToast((prev) => ({ ...prev, message: null }))}
      />
    </AppShell>
  );
}
