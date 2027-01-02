import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Card } from '../ui/Card';
import { Chip } from '../ui/Chip';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import {
  fetchVineLedger,
  type VineAdminAuth,
  type VineExpectedItem,
} from '../../lib/vineHubApi';

interface VineLedgerTabProps {
  adminAuth: VineAdminAuth;
  authKey: string;
  receivers: string[];
  onSelectItem: (item: VineExpectedItem) => void;
}

const ACCOUNT_OPTIONS = [
  { id: 'all', label: 'All Accounts' },
  { id: 'rajat', label: 'Rajat' },
  { id: 'vikas', label: 'Vikas' },
  { id: 'satyendra', label: 'Satyendra' },
] as const;

const STATUS_OPTIONS = [
  { id: 'ALL', label: 'All' },
  { id: 'EXPECTED', label: 'Expected' },
  { id: 'RECEIVED', label: 'Received' },
  { id: 'SENT', label: 'Sent' },
  { id: 'COMPLETED', label: 'Completed' },
] as const;

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 12);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function statusChipTone(status: string): 'warning' | 'success' | 'info' | 'neutral' {
  if (status === 'RECEIVED') return 'success';
  if (status === 'SENT') return 'info';
  if (status === 'COMPLETED' || status === 'HANDED_OVER') return 'neutral';
  return 'warning';
}

function accountChipTone(acct: string | null | undefined): 'info' | 'purple' | 'success' | 'neutral' {
  const k = String(acct ?? '').toLowerCase();
  if (k === 'rajat') return 'info';
  if (k === 'vikas') return 'purple';
  if (k === 'satyendra') return 'success';
  return 'neutral';
}

export function VineLedgerTab({
  adminAuth,
  authKey,
  receivers,
  onSelectItem,
}: VineLedgerTabProps) {
  const [sourceAccount, setSourceAccount] = useState<string>('all');
  const [status, setStatus] = useState<string>('ALL');
  const [receiver, setReceiver] = useState<string>('all');
  const [shipToSearch, setShipToSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [sortMode, setSortMode] = useState<'orderPlacedAt' | 'receivedAt'>('orderPlacedAt');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQ(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: [
      'vine',
      'admin',
      'ledger',
      authKey,
      sourceAccount,
      status,
      receiver,
      shipToSearch.trim(),
      fromDate,
      toDate,
      debouncedQ,
      sortMode,
      page,
    ],
    queryFn: () =>
      fetchVineLedger(adminAuth, {
        sourceAccount,
        status,
        receiver,
        shipToSearch: shipToSearch.trim(),
        fromDate,
        toDate,
        q: debouncedQ,
        sort: sortMode,
        page,
        limit: 50,
      }),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });

  const summary = data?.summary;
  const items = data?.items ?? [];

  return (
    <section aria-label="All Vine Ledger" className="flex flex-col gap-4">
      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {[
          { label: 'Total', value: summary?.total ?? 0, tone: 'neutral' as const },
          { label: 'Rajat', value: summary?.byAccount.rajat ?? 0, tone: 'info' as const },
          { label: 'Vikas', value: summary?.byAccount.vikas ?? 0, tone: 'purple' as const },
          { label: 'Satyendra', value: summary?.byAccount.satyendra ?? 0, tone: 'success' as const },
          { label: 'Expected', value: summary?.byStatus.EXPECTED ?? 0, tone: 'warning' as const },
          { label: 'Received', value: summary?.byStatus.RECEIVED ?? 0, tone: 'success' as const },
          { label: 'Sent', value: summary?.byStatus.SENT ?? 0, tone: 'info' as const },
          { label: 'Completed', value: summary?.byStatus.COMPLETED ?? 0, tone: 'neutral' as const },
        ].map((kpi) => (
          <Card key={kpi.label} className="p-3 flex flex-col gap-1 min-w-0">
            <span className="sv-micro text-ink-secondary truncate">{kpi.label}</span>
            <div className="flex items-center justify-between gap-1">
              <span className="sv-h2 font-bold text-ink tabular-nums">{kpi.value}</span>
              <Chip tone={kpi.tone}>{kpi.label.slice(0, 1)}</Chip>
            </div>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <Card className="p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by source account">
          {ACCOUNT_OPTIONS.map((opt) => {
            const active = sourceAccount === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSourceAccount(opt.id);
                  setPage(1);
                }}
                className={`sv-chip cursor-pointer min-h-11 px-4 ${
                  active ? 'sv-chip--success' : 'sv-chip--neutral'
                }`.trim()}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
          {STATUS_OPTIONS.map((opt) => {
            const active = status === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setStatus(opt.id);
                  if (opt.id === 'RECEIVED') setSortMode('receivedAt');
                  else setSortMode('orderPlacedAt');
                  setPage(1);
                }}
                className={`sv-chip cursor-pointer min-h-11 px-3 ${
                  active ? 'sv-chip--info' : 'sv-chip--neutral'
                }`.trim()}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
          <div className="relative lg:col-span-2">
            <Search
              className="w-4 h-4 text-ink-tertiary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search order no, ASIN, product, tracking..."
              aria-label="Search Vine ledger"
              className="sv-input w-full min-h-11 pl-9"
            />
          </div>
          <input
            type="text"
            value={shipToSearch}
            onChange={(e) => {
              setShipToSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Ship-to name / address"
            aria-label="Filter by ship-to"
            className="sv-input w-full min-h-11"
          />
          <select
            value={receiver}
            onChange={(e) => {
              setReceiver(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by receiver"
            className="sv-input w-full min-h-11"
          >
            <option value="all">All Receivers</option>
            {receivers.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            aria-label="Order placed from date"
            className="sv-input w-full min-h-11"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            aria-label="Order placed to date"
            className="sv-input w-full min-h-11"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="sv-micro text-ink-secondary tabular-nums">
            Showing {items.length} of {data?.total ?? 0} matching order(s)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSortMode('orderPlacedAt');
                setPage(1);
              }}
              aria-pressed={sortMode === 'orderPlacedAt'}
              className={`sv-chip cursor-pointer min-h-10 px-3 ${
                sortMode === 'orderPlacedAt' ? 'sv-chip--success' : 'sv-chip--neutral'
              }`.trim()}
            >
              Sort: Order Placed ↓
            </button>
            <button
              type="button"
              onClick={() => {
                setSortMode('receivedAt');
                setPage(1);
              }}
              aria-pressed={sortMode === 'receivedAt'}
              className={`sv-chip cursor-pointer min-h-10 px-3 ${
                sortMode === 'receivedAt' ? 'sv-chip--success' : 'sv-chip--neutral'
              }`.trim()}
            >
              Sort: Received At ↓
            </button>
          </div>
        </div>
      </Card>

      {isError && (
        <Card className="p-4 border border-line">
          <p className="sv-label text-danger m-0">
            {error instanceof Error ? error.message : 'Unable to load Vine ledger.'}
          </p>
        </Card>
      )}

      {isLoading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : items.length === 0 ? (
        <Card className="p-6 text-center">
          <p className="sv-body text-ink-secondary m-0">
            No Vine orders match the selected filters.
          </p>
        </Card>
      ) : (
        <>
          {/* Desktop Spreadsheet Table */}
          <Card className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 bg-surface border-b border-line">
                  <tr>
                    <th scope="col" className="sv-micro text-ink-secondary px-3 py-2.5 whitespace-nowrap">Placed</th>
                    <th scope="col" className="sv-micro text-ink-secondary px-3 py-2.5 whitespace-nowrap">Account</th>
                    <th scope="col" className="sv-micro text-ink-secondary px-3 py-2.5 whitespace-nowrap">Order No</th>
                    <th scope="col" className="sv-micro text-ink-secondary px-3 py-2.5 min-w-56">Product</th>
                    <th scope="col" className="sv-micro text-ink-secondary px-3 py-2.5 min-w-44">Ship-To</th>
                    <th scope="col" className="sv-micro text-ink-secondary px-3 py-2.5 whitespace-nowrap">Tracking</th>
                    <th scope="col" className="sv-micro text-ink-secondary px-3 py-2.5 whitespace-nowrap">Delivery</th>
                    <th scope="col" className="sv-micro text-ink-secondary px-3 py-2.5 whitespace-nowrap">Status</th>
                    <th scope="col" className="sv-micro text-ink-secondary px-3 py-2.5 whitespace-nowrap">Received</th>
                    <th scope="col" className="sv-micro text-ink-secondary px-3 py-2.5 whitespace-nowrap">Sent</th>
                    <th scope="col" className="sv-micro text-ink-secondary px-3 py-2.5 whitespace-nowrap">Approved</th>
                    <th scope="col" className="sv-micro text-ink-secondary px-3 py-2.5 whitespace-nowrap">Pub</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => onSelectItem(item)}
                      className="border-b border-line cursor-pointer transition-colors hover:bg-[var(--accent-soft)]"
                    >
                      <td className="px-3 py-2 sv-micro text-ink tabular-nums whitespace-nowrap">
                        {item.orderPlacedAt
                          ? formatShortDate(item.orderPlacedAt)
                          : item.orderDate || '—'}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <Chip tone={accountChipTone(item.sourceAccount)}>
                          {item.sourceAccountDisplay || item.sourceAccount || '—'}
                        </Chip>
                      </td>
                      <td className="px-3 py-2 sv-micro text-ink tabular-nums whitespace-nowrap">
                        {item.orderNumber || '—'}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {item.productImageUrl ? (
                            <img
                              src={item.productImageUrl}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-[var(--r-sm)] object-cover border border-line bg-canvas shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-[var(--r-sm)] border border-line bg-canvas flex items-center justify-center shrink-0">
                              <span className="sv-micro font-bold text-ink-tertiary">
                                {(item.productTitle || 'V').charAt(0).toUpperCase()}
                              </span>
                            </div>
                          )}
                          <div className="min-w-0 flex flex-col">
                            <span className="sv-label text-ink font-medium line-clamp-2 leading-snug">
                              {item.productTitle}
                            </span>
                            {item.asin && (
                              <span className="sv-micro text-ink-tertiary tabular-nums">
                                {item.asin}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 max-w-52">
                        <div className="flex flex-col min-w-0">
                          <span className="sv-micro text-ink font-medium truncate">
                            {item.shipToName || '—'}
                          </span>
                          {item.shipToAddress && (
                            <span className="sv-micro text-ink-tertiary line-clamp-1">
                              {item.shipToAddress}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 sv-micro text-ink-secondary tabular-nums whitespace-nowrap">
                        {item.trackingId || '—'}
                      </td>
                      <td className="px-3 py-2 sv-micro text-ink-secondary whitespace-nowrap">
                        {item.deliveryStatus || item.expectedDelivery || item.expectedDate || '—'}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <Chip tone={statusChipTone(item.status)}>
                          {item.status}
                        </Chip>
                      </td>
                      <td className="px-3 py-2 sv-micro text-ink-secondary whitespace-nowrap">
                        {item.receivedAt ? formatShortDate(item.receivedAt) : '—'}
                        {item.receivedByReceiverName ? ` · ${item.receivedByReceiverName}` : ''}
                      </td>
                      <td className="px-3 py-2 sv-micro text-ink-secondary whitespace-nowrap">
                        {item.sentAt ? formatShortDate(item.sentAt) : '—'}
                        {item.sentToName ? ` → ${item.sentToName}` : ''}
                      </td>
                      <td className="px-3 py-2 sv-micro text-ink-secondary whitespace-nowrap">
                        {item.approvedAt ? formatShortDate(item.approvedAt) : '—'}
                      </td>
                      <td className="px-3 py-2 sv-micro text-ink-secondary whitespace-nowrap">
                        {item.publishedProductId ? 'Yes' : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Mobile Stacked Cards (zero horizontal overflow at 320px) */}
          <div className="flex flex-col gap-2 md:hidden">
            {items.map((item) => (
              <Card
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectItem(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectItem(item);
                  }
                }}
                className="p-3 flex flex-col gap-2 cursor-pointer"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {item.productImageUrl ? (
                    <img
                      src={item.productImageUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-[var(--r-sm)] object-cover border border-line bg-canvas shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-[var(--r-sm)] border border-line bg-canvas flex items-center justify-center shrink-0">
                      <span className="sv-micro font-bold text-ink-tertiary">
                        {(item.productTitle || 'V').charAt(0).toUpperCase()}
                      </span>
                    </div>
                  )}
                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Chip tone={accountChipTone(item.sourceAccount)}>
                        {item.sourceAccountDisplay || item.sourceAccount || '—'}
                      </Chip>
                      <Chip tone={statusChipTone(item.status)}>{item.status}</Chip>
                    </div>
                    <span className="sv-label text-ink font-semibold line-clamp-2 leading-snug">
                      {item.productTitle}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 sv-micro text-ink-secondary">
                  <span className="tabular-nums">
                    Placed: {item.orderPlacedAt ? formatShortDate(item.orderPlacedAt) : item.orderDate || '—'}
                  </span>
                  {item.orderNumber && <span className="tabular-nums">#{item.orderNumber}</span>}
                  {item.asin && <span className="tabular-nums">{item.asin}</span>}
                  {item.trackingId && <span className="tabular-nums">TRK: {item.trackingId}</span>}
                  {item.shipToName && <span>Ship-to: {item.shipToName}</span>}
                  {item.shipToAddress && <span className="w-full text-ink-tertiary">{item.shipToAddress}</span>}
                  {item.deliveryStatus && <span>{item.deliveryStatus}</span>}
                  {item.receivedAt && (
                    <span>
                      Recv: {formatShortDate(item.receivedAt)}
                      {item.receivedByReceiverName ? ` (${item.receivedByReceiverName})` : ''}
                    </span>
                  )}
                  {item.sentAt && (
                    <span>
                      Sent: {formatShortDate(item.sentAt)}
                      {item.sentToName ? ` → ${item.sentToName}` : ''}
                    </span>
                  )}
                </div>
              </Card>
            ))}
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              leftIcon={<ChevronLeft className="w-4 h-4" aria-hidden="true" />}
              className="min-h-11"
            >
              Prev
            </Button>
            <span className="sv-micro text-ink-secondary tabular-nums">
              Page {data?.page ?? page} / {data?.totalPages ?? 1}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!data?.hasMore}
              onClick={() => setPage((p) => p + 1)}
              rightIcon={<ChevronRight className="w-4 h-4" aria-hidden="true" />}
              className="min-h-11"
            >
              Next
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
