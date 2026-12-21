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
} from '../../components/ui';
import { DEFAULT_PRODUCT_IMAGE, type OrderSubmission } from '../../data/products';
import {
  deriveEscrowOrderState,
  fetchSharedLedger,
  type SharedLedgerOrderRow,
} from '../../lib/api';
import { useTheme } from '../../lib/theme';
import {
  formatINR,
  formatSubmittedAt,
  getFinalScreenshotLabel,
  getFinalSubmissionType,
  getFinalSubmissionTypeLabel,
} from '../../lib/utils';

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

function getSubmittedTypeLabel(
  row: Pick<SharedLedgerOrderRow, 'submittedDealType' | 'dealType'>,
): 'Review' | 'Rating' | null {
  const t = getFinalSubmissionType(row);
  if (t === 'RATING') return 'Rating';
  if (t === 'REVIEW') return 'Review';
  return null;
}

function toEscrowInput(row: SharedLedgerOrderRow): OrderSubmission {
  return {
    id: row.id,
    productId: row.productId,
    userId: '',
    submittedAt: row.submittedAt,
    createdAt: row.createdAt || row.submittedAt,
    deadline: row.submittedAt,
    orderId: row.orderId,
    userEmail: '',
    reviewerProfileName: row.reviewerProfileName || row.reviewerName || row.customerName,
    whatsappNumber: '',
    orderDate: row.orderDate,
    orderAmount: row.orderAmount,
    dealType: row.dealType === 'rating' ? 'rating' : 'review',
    submittedDealType:
      row.submittedDealType === 'REVIEW' || row.submittedDealType === 'RATING'
        ? row.submittedDealType
        : undefined,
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
    reviewLink: row.reviewLink ?? undefined,
    finalReviewScreenshotUrl: row.finalReviewScreenshotUrl ?? undefined,
    reviewSubmittedAt: row.reviewSubmittedAt ?? undefined,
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

  const filterChips: string[] = [];
  if (data?.filterSummary.brandName) {
    filterChips.push(`Brand: ${data.filterSummary.brandName}`);
  }
  if (data?.filterSummary.productName) {
    filterChips.push(`Product: ${data.filterSummary.productName}`);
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
  if (
    data?.filterSummary.submittedStartDate ||
    data?.filterSummary.submittedEndDate
  ) {
    filterChips.push(
      `Submitted: ${
        data.filterSummary.submittedStartDate
          ? data.filterSummary.submittedStartDate.slice(0, 10)
          : 'Any'
      } to ${
        data.filterSummary.submittedEndDate
          ? data.filterSummary.submittedEndDate.slice(0, 10)
          : 'Present'
      }`,
    );
  }
  if (data?.filterSummary.statusFilter) {
    filterChips.push(`Status: ${data.filterSummary.statusFilter}`);
  } else if (data?.filterSummary.completedOnly) {
    filterChips.push('Status: All Done');
  }
  if (data?.filterSummary.includeDirectOrders) {
    filterChips.push('Includes Direct Orders');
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

      <main className="flex-1 w-full min-w-0 max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-6 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="sv-label text-ink-secondary m-0">
              This is a read-only view generated by ShopVault.
            </p>
            {data?.createdAt && (
              <Chip tone="neutral">
                Snapshot captured {formatSubmittedAt(data.createdAt)}
              </Chip>
            )}
          </div>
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
          <section className="sv-ledger-shell" aria-label="Shared orders ledger">
            <div className="sv-sheet-scroll sv-ledger-spreadsheet-scroll w-full overflow-x-auto">
              <table
                className="sv-spreadsheet-table sv-spreadsheet-table--xl w-full text-left border-collapse"
                aria-label="Shared ShopVault deals spreadsheet"
              >
                <thead>
                  <tr>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Order No.
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Order Date
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Reviewer Name
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Product
                    </th>
                    <th scope="col" className="text-right whitespace-nowrap">
                      Amount
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Parties
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Status
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Submitted Type
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Review Link
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Review / Rating Screenshot
                    </th>
                    <th scope="col" className="text-left whitespace-nowrap">
                      Order Proof
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const isDirect = Boolean(row.isDirectOrder);
                    const escrow = isDirect
                      ? null
                      : deriveEscrowOrderState(toEscrowInput(row));
                    const directTone: 'warning' | 'info' | 'success' | 'danger' =
                      row.status === 'DELIVERED'
                        ? 'success'
                        : row.status === 'CONFIRMED'
                          ? 'info'
                          : row.status === 'CANCELLED'
                            ? 'danger'
                            : 'warning';
                    const directLabel =
                      row.status === 'DELIVERED'
                        ? 'Direct · Delivered'
                        : row.status === 'CONFIRMED'
                          ? 'Direct · Confirmed'
                          : row.status === 'CANCELLED'
                            ? 'Direct · Cancelled'
                            : 'Direct · Placed';
                    const reviewerName =
                      row.reviewerProfileName ||
                      row.reviewerName ||
                      row.customerName;
                    const finalType = isDirect
                      ? null
                      : getFinalSubmissionType(row);
                    const submittedTypeLabel = isDirect
                      ? null
                      : getSubmittedTypeLabel(row);
                    const finalTypeText = getFinalSubmissionTypeLabel(row);
                    const screenshotLabel = getFinalScreenshotLabel(row);
                    const safeReviewLink =
                      !isDirect &&
                      finalType === 'REVIEW' &&
                      isSafeHttpUrl(row.reviewLink)
                        ? row.reviewLink.trim()
                        : null;
                    const safeReviewScreenshot = isSafeHttpUrl(
                      row.finalReviewScreenshotUrl,
                    )
                      ? row.finalReviewScreenshotUrl.trim()
                      : null;
                    const safeOrderScreenshot = isSafeHttpUrl(row.screenshotUrl)
                      ? row.screenshotUrl.trim()
                      : null;
                    const roleLabel =
                      row.createdByRole === 'mediator'
                        ? 'Mediator'
                        : row.createdByRole === 'guest'
                          ? 'Guest'
                          : 'User';
                    const resolvedProductName =
                      row.productName && row.productName !== 'Shop Product'
                        ? row.productName
                        : row.productId
                          ? `Product Unavailable (#${row.productId})`
                          : 'Product Unavailable';
                    const resolvedBrandName = isDirect
                      ? 'Direct Store'
                      : row.brandName?.trim() || '—';

                    return (
                      <tr key={row.id} className="transition-colors">
                        <td className="text-left whitespace-nowrap tabular-nums font-semibold text-ink text-xs sm:text-sm">
                          #{row.orderId}
                        </td>

                        <td className="text-left whitespace-nowrap tabular-nums text-ink-secondary text-xs sm:text-sm">
                          {row.orderDate || row.submittedAt.slice(0, 10)}
                        </td>

                        <td className="text-left whitespace-nowrap text-xs sm:text-sm text-ink">
                          <span
                            className="font-medium whitespace-nowrap"
                            title={reviewerName}
                          >
                            {reviewerName}
                          </span>
                        </td>

                        <td className="text-left whitespace-nowrap text-xs sm:text-sm">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="sv-ledger-thumb shrink-0">
                              <img
                                src={row.productImageUrl || DEFAULT_PRODUCT_IMAGE}
                                alt={resolvedProductName}
                                loading="lazy"
                                decoding="async"
                              />
                            </div>
                            <div className="flex flex-col min-w-0 max-w-52">
                              <span
                                className="font-semibold text-ink truncate"
                                title={resolvedProductName}
                              >
                                {resolvedProductName}
                              </span>
                              <span className="sv-micro text-ink-secondary truncate">
                                {resolvedBrandName}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td className="text-right whitespace-nowrap tabular-nums font-semibold text-ink text-xs sm:text-sm">
                          {formatINR(row.orderAmount)}
                        </td>

                        <td className="text-left whitespace-nowrap text-xs sm:text-sm">
                          <div className="flex items-center gap-1.5 whitespace-nowrap">
                            <span className="font-medium text-ink whitespace-nowrap">
                              {row.customerName}
                            </span>
                            <Chip tone={isDirect ? 'purple' : 'neutral'}>
                              {roleLabel}
                            </Chip>
                            <ArrowRight
                              className="w-3.5 h-3.5 text-ink-tertiary shrink-0"
                              aria-hidden="true"
                            />
                            <span className="text-ink-secondary whitespace-nowrap">
                              {row.mediatorName || 'Direct'}
                            </span>
                          </div>
                        </td>

                        <td className="text-left whitespace-nowrap">
                          {isDirect ? (
                            <Chip tone={directTone}>{directLabel}</Chip>
                          ) : (
                            <Chip tone={escrow?.tone ?? 'neutral'}>
                              {escrow?.label ?? row.status}
                            </Chip>
                          )}
                        </td>

                        <td className="text-left whitespace-nowrap">
                          {isDirect ? (
                            <span className="sv-micro text-ink-tertiary">—</span>
                          ) : submittedTypeLabel ? (
                            <Chip
                              tone={
                                submittedTypeLabel === 'Rating'
                                  ? 'blue'
                                  : 'purple'
                              }
                            >
                              {finalTypeText}
                            </Chip>
                          ) : (
                            <span className="sv-micro text-ink-tertiary">—</span>
                          )}
                        </td>

                        <td className="text-left whitespace-nowrap text-xs sm:text-sm">
                          {!isDirect && safeReviewLink ? (
                            <a
                              href={safeReviewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="sv-label font-medium text-accent inline-flex items-center gap-1 whitespace-nowrap"
                              aria-label={`Open review link for #${row.orderId}`}
                            >
                              <span>Open Link</span>
                              <ExternalLink
                                className="w-3.5 h-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            </a>
                          ) : (
                            <span className="sv-micro text-ink-tertiary">—</span>
                          )}
                        </td>

                        <td className="text-left whitespace-nowrap">
                          {!isDirect && safeReviewScreenshot ? (
                            <a
                              href={safeReviewScreenshot}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={screenshotLabel}
                              className="sv-proof-thumb-link whitespace-nowrap"
                              aria-label={`View ${screenshotLabel} for #${row.orderId}`}
                            >
                              <img
                                src={safeReviewScreenshot}
                                alt={`Order #${row.orderId} ${screenshotLabel}`}
                                loading="lazy"
                                decoding="async"
                              />
                              <span>{screenshotLabel} · View</span>
                              <ExternalLink
                                className="w-3.5 h-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            </a>
                          ) : (
                            <span className="sv-micro text-ink-tertiary">—</span>
                          )}
                        </td>

                        <td className="text-left whitespace-nowrap">
                          {isDirect ? (
                            <Chip tone="purple">Direct Store</Chip>
                          ) : safeOrderScreenshot ? (
                            <a
                              href={safeOrderScreenshot}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="sv-proof-thumb-link whitespace-nowrap"
                              aria-label={`View order proof for #${row.orderId}`}
                            >
                              <img
                                src={safeOrderScreenshot}
                                alt={`Order #${row.orderId} proof`}
                                loading="lazy"
                                decoding="async"
                              />
                              <span>View</span>
                              <ExternalLink
                                className="w-3.5 h-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            </a>
                          ) : (
                            <span className="sv-micro text-ink-tertiary">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <footer className="sv-ledger-footer">
              <span className="sv-label text-ink-secondary">
                Showing <strong className="text-ink">{rows.length}</strong> orders
              </span>
              <span className="sv-label text-ink-secondary tabular-nums">
                Total Volume:{' '}
                <strong className="text-ink">{formatINR(totalVolume)}</strong>
              </span>
            </footer>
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
