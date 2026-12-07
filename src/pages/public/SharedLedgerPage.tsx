import { useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ExternalLink, Moon, ShieldCheck, Sun } from 'lucide-react';
import {
  Card,
  Chip,
  EmptyState,
  Logo,
  Skeleton,
  Table,
  type TableColumn,
} from '../../components/ui';
import { DEFAULT_PRODUCT_IMAGE, type OrderSubmission } from '../../data/products';
import {
  deriveEscrowOrderState,
  fetchSharedLedger,
  type SharedLedgerOrderRow,
} from '../../lib/api';
import { useTheme } from '../../lib/theme';
import { formatINR } from '../../lib/utils';

function toEscrowInput(row: SharedLedgerOrderRow): OrderSubmission {
  return {
    id: row.id,
    productId: row.productId,
    userId: '',
    submittedAt: row.submittedAt,
    deadline: row.submittedAt,
    orderId: row.orderId,
    userEmail: '',
    reviewerProfileName: row.customerName,
    whatsappNumber: '',
    orderDate: row.orderDate,
    orderAmount: row.orderAmount,
    dealType: row.dealType === 'rating' ? 'rating' : 'review',
    mediatorName: row.mediatorName,
    screenshotUrl: row.screenshotUrl,
    status:
      row.status === 'approved' || row.status === 'rejected'
        ? row.status
        : 'pending',
    mediatorVerification: {
      status:
        row.verificationStatus === 'verified' ||
        row.verificationStatus === 'rejected'
          ? row.verificationStatus
          : 'pending',
      verifiedAt: row.verifiedAt,
    },
    userReviewText: '',
    mediatorCommission: 0,
    adminVerificationStatus:
      row.adminVerificationStatus === 'VERIFIED' ||
      row.adminVerificationStatus === 'REJECTED'
        ? row.adminVerificationStatus
        : 'PENDING',
    payoutStatus:
      row.payoutStatus === 'PAID_TO_USER' ||
      row.payoutStatus === 'COMMISSION_PAID'
        ? row.payoutStatus
        : 'PENDING',
    refundStatus:
      row.refundStatus === 'REQUESTED' ||
      row.refundStatus === 'APPROVED' ||
      row.refundStatus === 'REJECTED'
        ? row.refundStatus
        : 'NONE',
    amountReceived: false,
    reviewLink: row.reviewLink,
    finalReviewScreenshotUrl: row.finalReviewScreenshotUrl,
    reviewApprovalStatus:
      row.reviewApprovalStatus === 'PENDING' ||
      row.reviewApprovalStatus === 'APPROVED' ||
      row.reviewApprovalStatus === 'REJECTED'
        ? row.reviewApprovalStatus
        : 'NONE',
  };
}

export function SharedLedgerPage() {
  const { id } = useParams<{ id: string }>();
  const { theme, toggle } = useTheme();

  const {
    data,
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: ['shared-ledger', id ?? ''] as const,
    queryFn: () => fetchSharedLedger(id ?? ''),
    enabled: Boolean(id),
    retry: 1,
  });

  const rows = data?.orders ?? [];
  const totalVolume = useMemo(
    () => rows.reduce((sum, r) => sum + (Number(r.orderAmount) || 0), 0),
    [rows],
  );

  const columns: TableColumn<SharedLedgerOrderRow>[] = [
    {
      key: 'product',
      header: 'Product',
      align: 'left',
      render: (row) => (
        <div className="flex items-center gap-3 min-w-0 max-w-xs">
          <div className="sv-ledger-thumb">
            <img
              src={row.productImageUrl || DEFAULT_PRODUCT_IMAGE}
              alt={row.productName}
              loading="lazy"
              decoding="async"
            />
          </div>
          <div className="flex flex-col min-w-0">
            <span
              className="sv-body font-semibold text-ink truncate"
              title={row.productName}
            >
              {row.productName}
            </span>
            <span className="sv-micro text-ink-secondary truncate">
              {row.brandName}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'orderId',
      header: 'Order ID',
      align: 'left',
      render: (row) => (
        <span className="sv-label font-semibold text-ink tabular-nums">
          #{row.orderId}
        </span>
      ),
    },
    {
      key: 'orderDate',
      header: 'Date',
      align: 'left',
      render: (row) => (
        <span className="sv-label text-ink-secondary tabular-nums whitespace-nowrap">
          {row.orderDate}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(row.orderAmount)}
        </span>
      ),
    },
    {
      key: 'parties',
      header: 'Parties',
      align: 'left',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="sv-label font-medium text-ink truncate">
            {row.customerName}
          </span>
          <ArrowRight
            className="w-3.5 h-3.5 text-ink-tertiary shrink-0"
            aria-hidden="true"
          />
          <span className="sv-label text-ink-secondary truncate">
            {row.mediatorName || 'Direct'}
          </span>
        </div>
      ),
    },
    {
      key: 'screenshot',
      header: 'Screenshot',
      align: 'left',
      render: (row) => (
        <div className="flex items-center gap-2">
          {row.screenshotUrl ? (
            <a
              href={row.screenshotUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 sv-label font-medium text-accent no-underline"
            >
              <span className="sv-ledger-thumb">
                <img
                  src={row.screenshotUrl}
                  alt={`Order #${row.orderId} proof`}
                  loading="lazy"
                />
              </span>
              <span>Order Proof</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <Chip tone="neutral">No proof</Chip>
          )}
        </div>
      ),
    },
    {
      key: 'state',
      header: 'State',
      align: 'left',
      render: (row) => {
        const escrow = deriveEscrowOrderState(toEscrowInput(row));
        return <Chip tone={escrow.tone}>{escrow.label}</Chip>;
      },
    },
  ];

  const filterChips: string[] = [];
  if (data?.filterSummary.brandName) {
    filterChips.push(`Brand: ${data.filterSummary.brandName}`);
  }
  if (data?.filterSummary.mediatorName) {
    filterChips.push(`Mediator: ${data.filterSummary.mediatorName}`);
  }
  if (data?.filterSummary.startDate || data?.filterSummary.endDate) {
    filterChips.push(
      `Date: ${data.filterSummary.startDate || 'Any'} to ${
        data.filterSummary.endDate || 'Present'
      }`,
    );
  }
  if (data?.filterSummary.statusFilter) {
    filterChips.push(`Status: ${data.filterSummary.statusFilter}`);
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink flex flex-col">
      {/* Standalone Read-Only Top Bar (No sidebar, no admin navigation) */}
      <header className="sv-glass sticky top-0 z-20 border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Logo size="md" />
            <Chip tone="neutral" className="hidden sm:inline-flex">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Read-Only Ledger</span>
            </Chip>
          </div>

          <button
            type="button"
            onClick={toggle}
            className="sv-icon-btn"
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

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-6 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="sv-label text-ink-secondary m-0">
            This is a read-only view generated by ShopVault.
          </p>
          {!isLoading && !isError && data && (
            <div className="flex flex-wrap items-center gap-3">
              <Chip tone="neutral">{rows.length} orders</Chip>
              <span className="sv-label font-semibold text-ink tabular-nums">
                Total Volume: {formatINR(totalVolume)}
              </span>
            </div>
          )}
        </div>

        {filterChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {filterChips.map((chip) => (
              <Chip key={chip} tone="info">
                {chip}
              </Chip>
            ))}
          </div>
        )}

        {isLoading ? (
          <Card className="p-4 flex flex-col gap-3" aria-busy="true">
            <Skeleton variant="heading" />
            <Skeleton variant="text" />
            <Skeleton variant="text" />
            <Skeleton variant="text" />
          </Card>
        ) : isError || !data ? (
          <EmptyState
            title="Shared ledger unavailable"
            description={
              error instanceof Error
                ? error.message
                : 'This shared ledger link may be invalid or no longer available.'
            }
          />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No orders in this shared view"
            description="No orders matched the filters included when this ledger link was created."
          />
        ) : (
          <section className="sv-ledger-shell" aria-label="Shared orders table">
            <Table
              ariaLabel="Shared ShopVault deals ledger"
              columns={columns}
              rows={rows}
              keyExtractor={(row) => row.id}
            />

            <div className="sv-mobile-cards p-3">
              {rows.map((row) => {
                const escrow = deriveEscrowOrderState(toEscrowInput(row));
                return (
                  <Card key={row.id} className="flex flex-col gap-3 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="sv-ledger-thumb">
                          <img
                            src={row.productImageUrl || DEFAULT_PRODUCT_IMAGE}
                            alt={row.productName}
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="sv-body font-semibold text-ink truncate">
                            {row.productName}
                          </span>
                          <span className="sv-micro text-ink-secondary truncate">
                            {row.brandName} · #{row.orderId} · {row.orderDate}
                          </span>
                        </div>
                      </div>
                      <span className="sv-body font-semibold text-ink tabular-nums shrink-0">
                        {formatINR(row.orderAmount)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="sv-label font-medium text-ink truncate">
                        {row.customerName}
                      </span>
                      <ArrowRight
                        className="w-3.5 h-3.5 text-ink-tertiary shrink-0"
                        aria-hidden="true"
                      />
                      <span className="sv-label text-ink-secondary truncate">
                        {row.mediatorName || 'Direct'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                      <Chip tone={escrow.tone}>{escrow.label}</Chip>
                      {row.screenshotUrl && (
                        <a
                          href={row.screenshotUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="sv-tap-link sv-label font-medium text-accent no-underline"
                        >
                          <span>Order Proof</span>
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          </section>
        )}
      </main>

      <footer className="max-w-7xl w-full mx-auto px-4 sm:px-6 md:px-10 py-6 border-t border-line">
        <p className="sv-micro text-ink-secondary m-0">
          This is a read-only view generated by ShopVault.
        </p>
      </footer>
    </div>
  );
}
