import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ExternalLink,
  Image as ImageIcon,
  Moon,
  Printer,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Logo,
  Skeleton,
  Table,
  type ChipTone,
  type TableColumn,
} from '../../components/ui';
import {
  fetchPublicBrandLedger,
  type SharedBrandLedgerSnapshot,
} from '../../lib/api';
import { useTheme } from '../../lib/theme';
import { formatINR } from '../../lib/utils';

type SnapshotOrder = SharedBrandLedgerSnapshot['orders'][number];

function isSafeHttpUrl(raw?: string | null): raw is string {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!/^https?:\/\/.+/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function statusTone(
  group: SnapshotOrder['statusGroup'],
  label?: string,
): ChipTone {
  if (
    group === 'REJECTED' ||
    (label && /rejected|cancelled/i.test(label))
  ) {
    return 'danger';
  }
  if (group === 'COMPLETED') return 'success';
  return 'warning';
}

export function SharedBrandLedgerPage() {
  const { shareId = '' } = useParams<{ shareId: string }>();
  const { theme, toggle } = useTheme();

  const query = useQuery({
    queryKey: ['public-brand-ledger', shareId],
    queryFn: () => fetchPublicBrandLedger(shareId),
    enabled: Boolean(shareId.trim()),
    staleTime: Infinity,
  });

  const snapshot = query.data?.snapshot;
  const generatedLabel = snapshot?.generatedAt
    ? new Date(snapshot.generatedAt).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  const columns: TableColumn<SnapshotOrder>[] = [
    {
      key: 'order',
      header: 'Order No / Date',
      align: 'left',
      render: (o) => (
        <div className="flex flex-col">
          <span className="sv-label text-ink font-medium tabular-nums">
            #{o.orderNumber}
          </span>
          <span className="sv-micro text-ink-tertiary tabular-nums">
            {o.orderDate}
          </span>
        </div>
      ),
    },
    {
      key: 'product',
      header: 'Product',
      align: 'left',
      render: (o) => (
        <div className="flex items-center gap-3 min-w-0 max-w-xs">
          {o.productImageUrl ? (
            <img
              src={o.productImageUrl}
              alt={o.productName}
              loading="lazy"
              className="w-10 h-10 rounded-sm object-cover border border-line shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-sm bg-canvas border border-line flex items-center justify-center shrink-0">
              <ImageIcon className="w-4 h-4 text-ink-tertiary" aria-hidden="true" />
            </div>
          )}
          <div className="flex flex-col min-w-0">
            <span className="sv-body text-ink truncate">{o.productName}</span>
            <span className="sv-micro text-ink-tertiary">
              {o.type === 'DIRECT' ? 'Direct Order' : o.productCode || 'Normal Deal'}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'left',
      render: (o) => (
        <div className="flex flex-col gap-1 items-start">
          <Chip tone={statusTone(o.statusGroup, o.statusLabel)}>{o.statusLabel}</Chip>
          <div className="flex flex-wrap gap-2">
            {isSafeHttpUrl(o.reviewLink) && (
              <a
                href={o.reviewLink}
                target="_blank"
                rel="noopener noreferrer"
                className="sv-micro text-accent inline-flex items-center gap-1 no-underline"
              >
                <span>Review</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
            {isSafeHttpUrl(o.reviewScreenshotUrl) && (
              <a
                href={o.reviewScreenshotUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="sv-micro text-ink-secondary inline-flex items-center gap-1 no-underline"
              >
                <span>Proof</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
            {isSafeHttpUrl(o.orderScreenshotUrl) && (
              <a
                href={o.orderScreenshotUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="sv-micro text-ink-secondary inline-flex items-center gap-1 no-underline"
              >
                <span>Order Shot</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'people',
      header: 'Reviewer / Mediator',
      align: 'left',
      render: (o) => (
        <div className="flex flex-col">
          <span className="sv-label text-ink">{o.reviewerName}</span>
          <span className="sv-micro text-ink-tertiary">{o.mediatorName}</span>
        </div>
      ),
    },
    {
      key: 'payment',
      header: 'Payment',
      align: 'left',
      render: (o) => (
        <Chip
          tone={
            o.amountReceived || o.sellerPaymentStatus.toUpperCase() === 'PAID'
              ? 'success'
              : 'neutral'
          }
        >
          {o.amountReceived || o.sellerPaymentStatus.toUpperCase() === 'PAID'
            ? 'Paid'
            : 'Unpaid'}
        </Chip>
      ),
    },
    {
      key: 'amount',
      header: 'Order Amount',
      align: 'right',
      render: (o) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(o.orderAmount)}
        </span>
      ),
    },
  ];

  return (
    <div className="min-h-dvh bg-canvas text-ink flex flex-col">
      <header className="sv-glass sticky top-0 z-20 border-b border-line">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Logo size="sm" />
            <Chip tone="neutral">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Read-Only Snapshot</span>
            </Chip>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
              onClick={() => window.print()}
            >
              <span className="hidden sm:inline">Print / PDF</span>
            </Button>
            <button
              type="button"
              onClick={toggle}
              className="sv-icon-btn"
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
        {query.isLoading ? (
          <Card className="p-5 flex flex-col gap-3">
            <Skeleton variant="heading" />
            <Skeleton variant="text" />
            <Skeleton variant="card" />
          </Card>
        ) : query.isError || !snapshot ? (
          <EmptyState
            title="Brand ledger snapshot not found"
            description="This shared snapshot link may be invalid or removed."
          />
        ) : (
          <>
            {(() => {
              const isCompletedSnapshot =
                snapshot.completedOnly === true ||
                String(snapshot.filterLabel ?? '').toUpperCase() === 'COMPLETED' ||
                (snapshot.orders.length > 0 &&
                  snapshot.orders.every((o) => o.isCompleted));
              const visibleOrders = isCompletedSnapshot
                ? snapshot.orders.filter((o) => o.isCompleted)
                : snapshot.orders;
              const completedAmt =
                snapshot.summary.completedOrderAmount ??
                snapshot.summary.totalOrderAmount;
              const completedPending = Math.max(
                0,
                completedAmt - snapshot.summary.amountReceivedFromSeller,
              );
              return (
                <>
            <div className="flex flex-col gap-1">
              <h1 className="sv-h1 text-ink m-0">
                {snapshot.brand.name} —{' '}
                {isCompletedSnapshot ? 'Completed Orders Ledger' : 'Brand Ledger'}
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <span className="sv-label text-ink-secondary">
                  Generated: {generatedLabel}
                </span>
                {snapshot.filterLabel && (
                  <Chip tone={isCompletedSnapshot ? 'success' : 'neutral'}>
                    {isCompletedSnapshot ? 'Completed Orders Only' : `Filter: ${snapshot.filterLabel}`}
                  </Chip>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Card className="p-4 flex flex-col gap-1">
                <span className="sv-micro text-ink-tertiary">
                  {isCompletedSnapshot ? 'Completed Orders' : 'Total Orders'}
                </span>
                <span className="sv-h1 text-ink tabular-nums">
                  {isCompletedSnapshot
                    ? visibleOrders.length
                    : snapshot.summary.totalOrders}
                </span>
                {!isCompletedSnapshot && (
                  <span className="sv-micro text-accent tabular-nums">
                    {snapshot.summary.completedOrders} completed · {snapshot.summary.pendingOrders} pending
                  </span>
                )}
              </Card>
              <Card className="p-4 flex flex-col gap-1">
                <span className="sv-micro text-ink-tertiary">
                  {isCompletedSnapshot ? 'Completed Order Amount' : 'Total Order Amount'}
                </span>
                <span className="sv-h1 text-ink tabular-nums">
                  {formatINR(
                    isCompletedSnapshot
                      ? completedAmt
                      : snapshot.summary.totalOrderAmount,
                  )}
                </span>
              </Card>
              <Card className="p-4 flex flex-col gap-1">
                <span className="sv-micro text-ink-tertiary">Amount Received</span>
                <span className="sv-h1 text-accent tabular-nums">
                  {formatINR(snapshot.summary.amountReceivedFromSeller)}
                </span>
              </Card>
              <Card className="p-4 flex flex-col gap-1">
                <span className="sv-micro text-ink-tertiary">
                  {isCompletedSnapshot
                    ? 'Completed Pending Balance'
                    : 'Pending to be Paid to Us'}
                </span>
                <span className="sv-h1 text-warning tabular-nums">
                  {formatINR(
                    isCompletedSnapshot
                      ? completedPending
                      : snapshot.summary.pendingToBePaidToUs,
                  )}
                </span>
              </Card>
            </div>

            {snapshot.products.length > 0 && (
              <section className="flex flex-col gap-2" aria-label="Brand products">
                <h2 className="sv-label text-ink m-0">
                  Products ({snapshot.products.length})
                </h2>
                <div className="flex gap-3 overflow-x-auto pb-2">
                  {snapshot.products.map((p) => (
                    <div
                      key={p.id}
                      className="shrink-0 w-44 rounded-md border border-line bg-surface p-2 flex flex-col gap-2"
                    >
                      {p.imageUrl ? (
                        <img
                          src={p.imageUrl}
                          alt={p.name}
                          loading="lazy"
                          className="w-full h-24 rounded-sm object-cover border border-line"
                        />
                      ) : (
                        <div className="w-full h-24 rounded-sm bg-canvas border border-line flex items-center justify-center">
                          <ImageIcon className="w-5 h-5 text-ink-tertiary" aria-hidden="true" />
                        </div>
                      )}
                      <span className="sv-label text-ink font-medium truncate">
                        {p.name}
                      </span>
                      <div className="flex items-center justify-between gap-1 sv-micro tabular-nums">
                        <span className="text-accent font-semibold">
                          {formatINR(p.offerPrice)}
                        </span>
                        <span className="text-ink-tertiary">
                          {p.completedOrders}/{p.totalOrders}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="flex flex-col gap-3" aria-label="Orders snapshot">
              <h2 className="sv-h2 text-ink m-0">
                {isCompletedSnapshot
                  ? `Completed Orders (${visibleOrders.length})`
                  : `Orders (${visibleOrders.length})`}
              </h2>
              {visibleOrders.length === 0 ? (
                <EmptyState
                  title="No orders in this snapshot"
                  description="No brand orders matched the selected filter when this snapshot was created."
                />
              ) : (
                <>
                  <Table
                    ariaLabel="Shared brand orders snapshot"
                    columns={columns}
                    rows={visibleOrders}
                    keyExtractor={(o) => `${o.type}-${o.id}`}
                  />
                  <div className="sv-mobile-cards">
                    {visibleOrders.map((o) => (
                      <Card key={`${o.type}-${o.id}`} className="p-4 flex flex-col gap-2">
                        <div className="flex items-start gap-3">
                          {o.productImageUrl ? (
                            <img
                              src={o.productImageUrl}
                              alt={o.productName}
                              loading="lazy"
                              className="w-12 h-12 rounded-sm object-cover border border-line shrink-0"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-sm bg-canvas border border-line flex items-center justify-center shrink-0">
                              <ImageIcon className="w-4 h-4 text-ink-tertiary" aria-hidden="true" />
                            </div>
                          )}
                          <div className="flex flex-col flex-1 min-w-0 gap-1">
                            <span className="sv-body text-ink font-medium truncate">
                              {o.productName}
                            </span>
                            <span className="sv-micro text-ink-tertiary tabular-nums">
                              #{o.orderNumber} · {o.orderDate}
                            </span>
                          </div>
                          <span className="sv-body font-semibold text-ink tabular-nums shrink-0">
                            {formatINR(o.orderAmount)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                          <Chip tone={statusTone(o.statusGroup, o.statusLabel)}>
                            {o.statusLabel}
                          </Chip>
                          <span className="sv-micro text-ink-secondary">
                            {o.reviewerName} · {o.mediatorName}
                          </span>
                        </div>
                        {(isSafeHttpUrl(o.reviewLink) ||
                          isSafeHttpUrl(o.reviewScreenshotUrl) ||
                          isSafeHttpUrl(o.orderScreenshotUrl)) && (
                          <div className="flex flex-wrap gap-3 pt-1">
                            {isSafeHttpUrl(o.reviewLink) && (
                              <a
                                href={o.reviewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="sv-micro text-accent inline-flex items-center gap-1 no-underline"
                              >
                                <span>Review Link</span>
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                            {isSafeHttpUrl(o.reviewScreenshotUrl) && (
                              <a
                                href={o.reviewScreenshotUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="sv-micro text-ink-secondary inline-flex items-center gap-1 no-underline"
                              >
                                <span>Proof Shot</span>
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                            {isSafeHttpUrl(o.orderScreenshotUrl) && (
                              <a
                                href={o.orderScreenshotUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="sv-micro text-ink-secondary inline-flex items-center gap-1 no-underline"
                              >
                                <span>Order Shot</span>
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        )}
                      </Card>
                    ))}
                  </div>
                </>
              )}
            </section>
                </>
              );
            })()}
          </>
        )}
      </main>

      <footer className="border-t border-line py-4 px-4 text-center">
        <span className="sv-micro text-ink-tertiary">
          This is a read-only snapshot generated by ShopVault
        </span>
      </footer>
    </div>
  );
}
