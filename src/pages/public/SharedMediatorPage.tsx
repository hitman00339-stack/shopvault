import { useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Calendar,
  Clock,
  Layers,
  Moon,
  ShieldCheck,
  Sun,
  Wallet,
} from 'lucide-react';
import {
  Avatar,
  Card,
  Chip,
  EmptyState,
  Logo,
  MediatorOrdersSpreadsheet,
  Skeleton,
  type ChipTone,
  type MediatorSpreadsheetRow,
} from '../../components/ui';
import { fetchPublicMediatorReport } from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useTheme } from '../../lib/theme';
import { formatINR } from '../../lib/utils';

function statusBadge(status: 'approved' | 'pending' | 'rejected'): {
  label: string;
  tone: ChipTone;
} {
  switch (status) {
    case 'approved':
      return { label: 'Verified Mediator', tone: 'success' };
    case 'pending':
      return { label: 'Pending Review', tone: 'warning' };
    case 'rejected':
      return { label: 'Suspended', tone: 'danger' };
  }
}

export function SharedMediatorPage() {
  const { shareId } = useParams<{ shareId: string }>();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();

  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.sharedMediatorView(shareId ?? ''),
    queryFn: () => fetchPublicMediatorReport(shareId ?? ''),
    enabled: Boolean(shareId),
    retry: 1,
  });

  const rows = data?.orders ?? [];

  const spreadsheetRows: MediatorSpreadsheetRow[] = useMemo(
    () =>
      rows.map((row) => ({
        id: row.id,
        orderDate: row.orderDate || row.submittedAt.slice(0, 10),
        orderRef: row.orderRef,
        reviewerName: row.reviewerName,
        productName: row.productName,
        brandName: row.brandName,
        orderAmount: row.orderAmount,
        commission: row.commission,
        commissionPaid: row.commissionPaid,
        statusLabel: row.statusLabel,
        statusTone: row.statusTone,
        screenshotUrl: row.screenshotUrl,
      })),
    [rows],
  );

  const fadeInitial = shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 };
  const fadeAnimate = shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 };

  return (
    <div className="min-h-dvh bg-canvas text-ink flex flex-col">
      {/* Standalone Glass Header (Public & Read-Only — no sidebar or admin nav) */}
      <header className="sv-glass sticky top-0 z-20 border-b border-line">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 md:px-10 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Logo size="md" />
            <Chip tone="neutral" className="hidden sm:inline-flex">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Read-Only Mediator Report</span>
            </Chip>
          </div>

          <button
            type="button"
            onClick={toggle}
            className="sv-icon-btn shrink-0"
            aria-label={
              theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
            }
          >
            {theme === 'dark' ? (
              <Sun className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Moon className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full min-w-0 max-w-6xl mx-auto px-4 sm:px-6 md:px-10 py-6 flex flex-col gap-6">
        {isLoading ? (
          <div className="flex flex-col gap-4" aria-busy="true">
            <Card className="p-5 flex items-center gap-4">
              <Skeleton variant="circle" />
              <div className="flex flex-col gap-2 flex-1">
                <Skeleton variant="heading" />
                <Skeleton variant="text" />
              </div>
            </Card>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[0, 1, 2].map((i) => (
                <Card key={i} className="p-4 flex flex-col gap-2">
                  <Skeleton variant="text" />
                  <Skeleton variant="heading" />
                </Card>
              ))}
            </div>
            <Card className="p-4 flex flex-col gap-3">
              <Skeleton variant="heading" />
              <Skeleton variant="text" />
              <Skeleton variant="text" />
            </Card>
          </div>
        ) : isError || !data ? (
          <EmptyState
            title="Shared mediator report unavailable"
            description={
              error instanceof Error
                ? error.message
                : 'This shared mediator link may be invalid or no longer active.'
            }
          />
        ) : (
          <motion.div
            initial={fadeInitial}
            animate={fadeAnimate}
            transition={{
              duration: shouldReduceMotion ? 0.16 : 0.28,
              ease: [0.2, 0.8, 0.2, 1],
            }}
            className="flex flex-col gap-6 min-w-0"
          >
            {/* Mediator Profile Summary Header Card */}
            <Card className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <Avatar name={data.mediator.name} size="lg" />
                <div className="flex flex-col gap-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="sv-h1 text-ink truncate">
                      {data.mediator.name}
                    </h1>
                    {(() => {
                      const badge = statusBadge(data.mediator.status);
                      return <Chip tone={badge.tone}>{badge.label}</Chip>;
                    })()}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-secondary">
                    <span className="inline-flex items-center gap-1.5 sv-label">
                      <ShieldCheck
                        className="w-3.5 h-3.5 text-accent shrink-0"
                        aria-hidden="true"
                      />
                      <span>Trust Score {data.mediator.trustScore}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 sv-label">
                      <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        Member since{' '}
                        {new Date(data.mediator.joinedAt).toLocaleDateString(
                          'en-IN',
                          { month: 'short', year: 'numeric' },
                        )}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              <Chip tone="neutral" className="self-start sm:self-center shrink-0">
                Generated{' '}
                {new Date(data.createdAt).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })}
              </Chip>
            </Card>

            {/* 3 KPI Summary Cards */}
            <section
              aria-label="Mediator earnings summary"
              className="grid grid-cols-1 sm:grid-cols-3 gap-3"
            >
              <Card className="sv-kpi-card p-4 flex items-center justify-between gap-3">
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="sv-micro text-ink-secondary truncate">
                    Total Commission Paid
                  </span>
                  <span className="sv-h2 font-bold text-success tabular-nums">
                    {formatINR(data.stats.totalPaidCommission)}
                  </span>
                </div>
                <span className="sv-kpi-icon-badge sv-kpi-icon-badge--success">
                  <Wallet className="w-4 h-4" aria-hidden="true" />
                </span>
              </Card>

              <Card className="sv-kpi-card p-4 flex items-center justify-between gap-3">
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="sv-micro text-ink-secondary truncate">
                    Pending Commission
                  </span>
                  <span className="sv-h2 font-bold text-warning tabular-nums">
                    {formatINR(data.stats.pendingCommission)}
                  </span>
                </div>
                <span className="sv-kpi-icon-badge sv-kpi-icon-badge--warning">
                  <Clock className="w-4 h-4" aria-hidden="true" />
                </span>
              </Card>

              <Card className="sv-kpi-card p-4 flex items-center justify-between gap-3">
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="sv-micro text-ink-secondary truncate">
                    Total Orders
                  </span>
                  <span className="sv-h2 font-bold text-ink tabular-nums">
                    {data.stats.totalOrders}
                  </span>
                </div>
                <span className="sv-kpi-icon-badge sv-kpi-icon-badge--accent">
                  <Layers className="w-4 h-4" aria-hidden="true" />
                </span>
              </Card>
            </section>

            {/* Orders Report Table (Desktop) / Stacked Cards (Mobile) */}
            {rows.length === 0 ? (
              <EmptyState
                title="No orders recorded yet"
                description="Orders coordinated under this mediator profile will appear in this report."
              />
            ) : (
              <section
                aria-label="Mediator orders spreadsheet"
                className="sv-med-table-shell"
              >
                <MediatorOrdersSpreadsheet
                  ariaLabel={`${data.mediator.name} read-only orders report`}
                  rows={spreadsheetRows}
                />
              </section>
            )}
          </motion.div>
        )}
      </main>

      <footer className="max-w-6xl w-full mx-auto px-4 sm:px-6 md:px-10 py-6 border-t border-line">
        <p className="sv-micro text-ink-secondary m-0">
          This is a read-only mediator performance report generated by ShopVault.
        </p>
      </footer>
    </div>
  );
}
