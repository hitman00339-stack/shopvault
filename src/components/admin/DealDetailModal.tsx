import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  ShieldCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import { BottomSheet, Button, Chip, type ChipTone } from '../ui';
import {
  DEFAULT_PRODUCT_IMAGE,
  withQuotedOrderPricing,
  type Brand,
  type OrderSubmission,
  type Product,
  type TriplePayoutStatus,
} from '../../data/products';
import { deriveEscrowOrderState } from '../../lib/api';
import {
  calculateOrderFinances,
  calculateReviewDaysLeft,
  formatINR,
  formatSubmittedAt,
  getFinalScreenshotLabel,
  getFinalSubmissionType,
  getFinalSubmissionTypeLabel,
  getReviewCountdownInfo,
  resolveOrderDisplayProduct,
} from '../../lib/utils';

export interface DealDetailModalProps {
  open: boolean;
  onClose: () => void;
  order: OrderSubmission | null;
  product?: Product;
  brand?: Brand;
  viewerRole?: 'admin' | 'mediator' | 'user';
  busyAction?: string | null;
  onVerifyOrder?: (
    order: OrderSubmission,
    decision: 'VERIFIED' | 'REJECTED',
  ) => Promise<void> | void;
  onApproveReview?: (
    order: OrderSubmission,
    decision: 'APPROVED' | 'REJECTED',
  ) => Promise<void> | void;
  onUpdatePayoutStatus?: (
    order: OrderSubmission,
    payload: {
      sellerPaymentStatus?: TriplePayoutStatus;
      userPayoutStatus?: TriplePayoutStatus;
      mediatorPayoutStatus?: TriplePayoutStatus;
    },
  ) => Promise<void> | void;
  onToggleAmountReceived?: (
    order: OrderSubmission,
    nextValue: boolean,
  ) => Promise<void> | void;
}

function getReadableStateLabel(code: ReturnType<typeof deriveEscrowOrderState>['code']): string {
  switch (code) {
    case 'AWAITING_ADMIN':
      return 'Pending Admin Verification';
    case 'WAIT_10_DAYS':
      return '10-Day Wait';
    case 'PENDING_REVIEW':
      return 'Pending Review';
    case 'REVIEW_SUBMITTED':
      return 'Review Submitted - Awaiting Admin Approval';
    case 'REVIEW_APPROVED':
      return 'Completed / Approved';
    case 'REVIEW_REJECTED':
      return 'Review Rejected';
    case 'ADMIN_REJECTED':
      return 'Rejected by Admin';
    case 'REFUND_REQUESTED':
      return 'Refund Requested';
    case 'REFUND_APPROVED':
      return 'Refund Approved';
    case 'REFUND_REJECTED':
      return 'Refund Rejected';
  }
}

export function DealDetailModal({
  open,
  onClose,
  order,
  product,
  brand,
  viewerRole = 'admin',
  busyAction,
  onVerifyOrder,
  onApproveReview,
  onUpdatePayoutStatus,
  onToggleAmountReceived,
}: DealDetailModalProps) {
  const isMediatorView = viewerRole === 'mediator';
  const isUserView = viewerRole === 'user';
  const isRestrictedView = isMediatorView || isUserView;
  if (!order) {
    return (
      <div className="sv-command-modal">
        <BottomSheet
          open={false}
          onClose={onClose}
          title="Deal Command Center"
          variant="modal"
        >
          {null}
        </BottomSheet>
      </div>
    );
  }

  const orderRef = order.orderId || `#${order.id.slice(-6)}`;
  const escrow = deriveEscrowOrderState(order);
  const stateLabel = getReadableStateLabel(escrow.code);
  const daysLeft = calculateReviewDaysLeft(order);
  const reviewCountdown = getReviewCountdownInfo(order);
  const effectiveProduct =
    product ??
    (order.product?.id ? (order.product as Partial<Product>) : undefined);
  const effectiveProductForCalc = withQuotedOrderPricing(order, effectiveProduct);
  const { productName, productImage, brandName } = resolveOrderDisplayProduct(
    order,
    effectiveProduct,
    brand,
  );
  const isQuotedOrder =
    Boolean(order.priceRequestId) || typeof order.quotedOfferPrice === 'number';
  const finances = isRestrictedView
    ? null
    : calculateOrderFinances(
        order,
        effectiveProductForCalc,
        order.mediatorCommission ?? 0,
      );
  const userVisiblePayout = isUserView
    ? calculateOrderFinances(order, effectiveProductForCalc, 0).userPayout
    : 0;

  const adminStatus = order.adminVerificationStatus ?? 'PENDING';
  const reviewApproval = order.reviewApprovalStatus ?? 'NONE';
  const sellerPaid =
    order.sellerPaymentStatus === 'PAID' || Boolean(order.amountReceived);
  const userPaid =
    order.userPayoutStatus === 'PAID' || order.payoutStatus === 'PAID_TO_USER';
  const mediatorPaid =
    order.mediatorPayoutStatus === 'PAID' ||
    order.payoutStatus === 'COMMISSION_PAID';
  const hasUnpaidSettlement = !sellerPaid || !userPaid || !mediatorPaid;

  const customerName =
    order.forUserName || order.reviewerProfileName || order.userEmail || 'Member';
  const customerRole =
    order.createdByRole === 'mediator' ? 'Mediator Order' : 'User';

  const submittedAtFormatted = formatSubmittedAt(
    order.createdAt || order.submittedAt,
  );
  const bookingTypeValue = (order as { bookingType?: string }).bookingType;
  const hasFamilyBooking =
    bookingTypeValue === 'FAMILY' ||
    Boolean(order.forUserName?.trim()) ||
    Boolean(order.forUserPhone?.trim());
  const dealModelLabel =
    effectiveProduct?.dealModel || effectiveProduct?.adminEarningType || 'MARGIN';
  const dealCategoryLabel = effectiveProduct?.dealCategory || 'STANDARD';
  const categoryLabel = effectiveProduct?.category || 'Uncategorized';
  const displayEmail = order.userEmail || order.user?.email;
  const displayPhone = order.whatsappNumber || order.user?.phone;

  const submittedFormatted = new Date(
    order.createdAt || order.submittedAt,
  ).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // 4-step milestone status calculation
  const isRejected = adminStatus === 'REJECTED';
  const isVerified = adminStatus === 'VERIFIED';
  const waitCompleted =
    Boolean(order.finalReviewScreenshotUrl) || (isVerified && daysLeft <= 0);
  const waitActive = isVerified && !order.finalReviewScreenshotUrl && daysLeft > 0;

  type StepTone = 'done' | 'active' | 'danger' | 'pending';

  const reviewSubmitted = Boolean(order.finalReviewScreenshotUrl);
  const finalSubmissionType = getFinalSubmissionType(order);
  const submittedTypeLabel = getFinalSubmissionTypeLabel(order);
  const finalScreenshotLabel = getFinalScreenshotLabel(order);
  const allPayoutsSettled = userPaid && mediatorPaid && sellerPaid;
  const orderCompleted = reviewApproval === 'APPROVED' && userPaid;

  const timelineSteps: Array<{
    key: string;
    title: string;
    detail: string;
    tone: StepTone;
  }> = [
    {
      key: 'placed',
      title: 'Order Placed',
      detail: `${order.orderDate || 'Scheduled'} · Submitted ${submittedFormatted}`,
      tone: 'done',
    },
    {
      key: 'verified',
      title: 'Admin Verified',
      detail:
        adminStatus === 'VERIFIED'
          ? 'Approved by Admin'
          : adminStatus === 'REJECTED'
            ? order.mediatorVerification.note || 'Rejected by Admin'
            : 'Awaiting Admin review of order proof',
      tone:
        adminStatus === 'VERIFIED'
          ? 'done'
          : adminStatus === 'REJECTED'
            ? 'danger'
            : 'active',
    },
    {
      key: 'wait',
      title: '10-Day Wait',
      detail: isRejected
        ? 'Halted after order rejection'
        : waitCompleted
          ? '10-day holding window elapsed'
          : waitActive
            ? `${daysLeft} ${daysLeft === 1 ? 'Day' : 'Days'} Left for Review`
            : daysLeft > 0
              ? `${daysLeft} ${daysLeft === 1 ? 'Day' : 'Days'} remaining from order date`
              : 'Waiting period elapsed',
      tone: isRejected
        ? 'danger'
        : waitCompleted
          ? 'done'
          : waitActive
            ? 'active'
            : 'pending',
    },
    {
      key: 'review',
      title:
        finalSubmissionType === 'RATING'
          ? 'Rating Submitted'
          : finalSubmissionType === 'REVIEW'
            ? 'Review Submitted'
            : 'Review/Rating Submitted',
      detail: reviewSubmitted
        ? reviewApproval === 'APPROVED'
          ? `${finalScreenshotLabel} verified & approved`
          : reviewApproval === 'REJECTED'
            ? `${finalScreenshotLabel} rejected — re-upload needed`
            : `${finalScreenshotLabel} submitted ${order.reviewSubmittedAt ? new Date(order.reviewSubmittedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : 'recently'} · Awaiting Admin approval`
        : daysLeft <= 0 && !isRejected
          ? '10-day wait complete — upload Review/Rating proof'
          : 'Awaiting final Review/Rating screenshot after 10-day wait',
      tone: reviewSubmitted
        ? reviewApproval === 'APPROVED'
          ? 'done'
          : reviewApproval === 'REJECTED'
            ? 'danger'
            : 'active'
        : daysLeft <= 0 && !isRejected
          ? 'active'
          : 'pending',
    },
    {
      key: 'completed',
      title: 'Approved by Admin',
      detail: isRejected || order.refundStatus === 'APPROVED'
        ? 'Order closed'
        : isUserView
          ? userPaid
            ? 'Approved by Admin & payout transferred'
            : reviewApproval === 'APPROVED'
              ? 'Approved by Admin · payout queued'
              : reviewApproval === 'REJECTED'
                ? 'Rejected by Admin · re-upload proof'
                : 'Completes after Admin approval & payout'
          : isMediatorView
            ? mediatorPaid
              ? 'Approved by Admin & commission paid'
              : reviewApproval === 'APPROVED'
                ? 'Approved by Admin · commission payout queued'
                : reviewApproval === 'REJECTED'
                  ? 'Rejected by Admin · awaiting re-upload'
                  : 'Completes after Admin approval & payout'
            : orderCompleted
              ? allPayoutsSettled
                ? 'Approved by Admin & all payouts settled'
                : 'Approved by Admin · user payout done, awaiting ledger settlement'
              : reviewApproval === 'APPROVED'
                ? 'Approved by Admin · ready to mark payouts as paid'
                : reviewApproval === 'REJECTED'
                  ? 'Review/Rating rejected by Admin'
                  : 'Completes after Admin approval & payout settlement',
      tone: isRejected || order.refundStatus === 'APPROVED'
        ? 'danger'
        : reviewApproval === 'APPROVED'
          ? 'done'
          : reviewApproval === 'REJECTED'
            ? 'danger'
            : reviewSubmitted
              ? 'active'
              : 'pending',
    },
  ];

  const stepIcon = (tone: StepTone) => {
    if (tone === 'done') return <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />;
    if (tone === 'danger') return <XCircle className="w-3.5 h-3.5" aria-hidden="true" />;
    if (tone === 'active') return <Clock className="w-3.5 h-3.5" aria-hidden="true" />;
    return <Clock className="w-3 h-3" aria-hidden="true" />;
  };

  const profitLabel = finances
    ? finances.adminProfit >= 0
      ? `+ ${formatINR(finances.adminProfit)}`
      : formatINR(finances.adminProfit)
    : '';

  const payoutTone = (paid: boolean): ChipTone => (paid ? 'success' : 'warning');

  return (
    <div className="sv-command-modal">
      <BottomSheet
        open={open}
        onClose={onClose}
        title={`Order ${orderRef}`}
        variant="modal"
      >
        <div className="flex flex-col gap-4">
          {/* Header Meta Strip */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg border border-line bg-canvas">
            <div className="flex items-center gap-3 min-w-0">
              <div className="sv-ledger-thumb">
                <img
                  src={productImage || DEFAULT_PRODUCT_IMAGE}
                  alt={productName}
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div className="flex flex-col min-w-0 gap-0.5">
                <span className="sv-body font-semibold text-ink truncate">
                  {productName}
                </span>
                <span className="sv-micro text-ink-secondary truncate">
                  {!isRestrictedView ? `${brandName} · ` : ''}
                  {categoryLabel} ·{' '}
                  {order.dealType === 'rating' ? 'Rating Deal' : 'Review Deal'} ·{' '}
                  {dealCategoryLabel} / {dealModelLabel}
                </span>
                <span className="sv-micro text-ink-tertiary truncate tabular-nums">
                  Order Date: {order.orderDate || '—'} · Submitted At:{' '}
                  {submittedAtFormatted}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Chip tone={escrow.tone}>{stateLabel}</Chip>
              {isQuotedOrder && <Chip tone="info">Private Quote</Chip>}
              {!order.finalReviewScreenshotUrl && (
                <Chip
                  tone={
                    order.daysOverdue && order.daysOverdue > 0
                      ? order.daysOverdue >= 3
                        ? 'danger'
                        : 'orange'
                      : reviewCountdown.tone
                  }
                >
                  {order.daysOverdue && order.daysOverdue > 0
                    ? `${order.daysOverdue} ${order.daysOverdue === 1 ? 'Day' : 'Days'} Overdue`
                    : reviewCountdown.label}
                </Chip>
              )}
            </div>
          </div>

          {/* Parties & Submission Details Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg border border-line bg-surface">
            <div className="flex flex-col gap-1 min-w-0">
              <span className="sv-micro text-ink-secondary">
                {isUserView ? 'Reviewer Profile' : 'Customer, Reviewer & Submission'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="sv-body font-medium text-ink truncate">
                  {order.reviewerProfileName || customerName}
                </span>
                <Chip tone="neutral">{customerRole}</Chip>
              </div>
              {(displayEmail || displayPhone) && (
                <span className="sv-micro text-ink-secondary truncate tabular-nums">
                  {[displayEmail, displayPhone].filter(Boolean).join(' · ')}
                </span>
              )}
              <span className="sv-micro text-ink-tertiary tabular-nums">
                Submitted: {submittedFormatted}
              </span>
              {hasFamilyBooking && (
                <div className="mt-1 pt-1 border-t border-line flex flex-wrap items-center gap-1.5">
                  <Chip tone="blue">Family Booking</Chip>
                  <span className="sv-micro font-medium text-ink truncate">
                    {[order.forUserName, order.forUserPhone]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1 min-w-0">
              <span className="sv-micro text-ink-secondary">
                {isRestrictedView ? 'Assigned Mediator' : 'Mediator & Settlement Info'}
              </span>
              <span className="sv-body font-medium text-ink truncate">
                {order.mediatorName || 'Direct'}
              </span>
              {!isRestrictedView &&
                (order.userBank?.accountNumber ? (
                  <span className="sv-micro text-ink-secondary truncate">
                    {order.userBank.bankName || 'Bank'} · {order.userBank.accountNumber}{' '}
                    {order.userBank.ifscCode ? `(${order.userBank.ifscCode})` : ''}
                  </span>
                ) : (
                  <span className="sv-micro text-ink-tertiary">
                    Bank details pending from user profile
                  </span>
                ))}
            </div>
          </div>

          {/* Visuals: Order Screenshot + Final Review Screenshot */}
          <section aria-label="Order proof screenshots" className="flex flex-col gap-2">
            <h3 className="sv-micro text-ink-secondary">Proof Screenshots</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Order Screenshot */}
              {order.screenshotUrl ? (
                <a
                  href={order.screenshotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sv-proof-frame sv-proof-frame--link"
                >
                  <img
                    src={order.screenshotUrl}
                    alt={`Order ${orderRef} purchase proof`}
                    loading="lazy"
                    decoding="async"
                    className="sv-proof-img"
                  />
                  <div className="flex items-center justify-between gap-2 p-2.5 border-t border-line bg-surface">
                    <span className="sv-label font-medium text-ink">
                      Order Screenshot
                    </span>
                    <span className="inline-flex items-center gap-1 sv-micro text-accent">
                      Open Full Image
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                  </div>
                </a>
              ) : (
                <div className="sv-proof-frame items-center justify-center p-6 text-center gap-2">
                  <ImageIcon className="w-6 h-6 text-ink-tertiary" aria-hidden="true" />
                  <span className="sv-label text-ink-secondary">
                    No order screenshot attached
                  </span>
                </div>
              )}

              {/* Final Review / Rating Screenshot */}
              {order.finalReviewScreenshotUrl ? (
                <div className="sv-proof-frame sv-proof-frame--link">
                  <a
                    href={order.finalReviewScreenshotUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block"
                  >
                    <img
                      src={order.finalReviewScreenshotUrl}
                      alt={`Order ${orderRef} ${finalScreenshotLabel}`}
                      loading="lazy"
                      decoding="async"
                      className="sv-proof-img"
                    />
                  </a>
                  <div className="flex items-center justify-between gap-2 p-2.5 border-t border-line bg-surface">
                    <div className="inline-flex items-center gap-2 min-w-0">
                      <span className="sv-label font-medium text-ink">
                        {finalScreenshotLabel}
                      </span>
                      {finalSubmissionType && (
                        <Chip
                          tone={
                            finalSubmissionType === 'RATING' ? 'blue' : 'purple'
                          }
                        >
                          {submittedTypeLabel}
                        </Chip>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {finalSubmissionType === 'REVIEW' && order.reviewLink && (
                        <a
                          href={order.reviewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="sv-micro text-info inline-flex items-center gap-1"
                        >
                          Review Link
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      )}
                      <a
                        href={order.finalReviewScreenshotUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="sv-micro text-accent inline-flex items-center gap-1"
                      >
                        Open
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="sv-proof-frame items-center justify-center p-6 text-center gap-2">
                  {daysLeft <= 0 && !isRejected ? (
                    <AlertTriangle className="w-6 h-6 text-danger" aria-hidden="true" />
                  ) : (
                    <Clock className="w-6 h-6 text-ink-tertiary" aria-hidden="true" />
                  )}
                  <span className="sv-label text-ink-secondary">
                    Final {finalScreenshotLabel.toLowerCase()} not submitted
                  </span>
                  <Chip tone={reviewCountdown.tone}>{reviewCountdown.label}</Chip>
                </div>
              )}
            </div>
          </section>

          {/* Financials Breakdown Grid */}
          {isUserView ? (
            <section aria-label="Payout summary" className="flex flex-col gap-2">
              <h3 className="sv-micro text-ink-secondary">Order &amp; Payout</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-3 rounded-lg border border-line bg-surface flex flex-col justify-between gap-1">
                  <span className="sv-micro text-ink-secondary">Order Amount</span>
                  <span className="sv-h2 font-bold text-ink tabular-nums">
                    {formatINR(order.orderAmount)}
                  </span>
                  {typeof order.quotedOfferPrice === 'number' && (
                    <span className="sv-micro text-info tabular-nums">
                      Quoted Offer: {formatINR(order.quotedOfferPrice)}
                      {typeof order.quotedMrp === 'number'
                        ? ` · MRP ${formatINR(order.quotedMrp)}`
                        : ''}
                    </span>
                  )}
                </div>
                <div className="p-3 rounded-lg border border-line bg-surface flex flex-col justify-between gap-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="sv-micro text-ink-secondary">Your Payout</span>
                    <Chip tone={payoutTone(userPaid)}>
                      {userPaid ? 'Received' : 'Pending'}
                    </Chip>
                  </div>
                  <span className="sv-h2 font-bold text-accent tabular-nums">
                    {formatINR(userVisiblePayout)}
                  </span>
                </div>
              </div>
            </section>
          ) : isMediatorView ? (
            <section aria-label="Commission summary" className="flex flex-col gap-2">
              <h3 className="sv-micro text-ink-secondary">Order &amp; Commission</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-3 rounded-lg border border-line bg-surface flex flex-col justify-between gap-1">
                  <span className="sv-micro text-ink-secondary">Order Amount</span>
                  <span className="sv-h2 font-bold text-ink tabular-nums">
                    {formatINR(order.orderAmount)}
                  </span>
                  {typeof order.quotedOfferPrice === 'number' && (
                    <span className="sv-micro text-info tabular-nums">
                      Quoted Offer: {formatINR(order.quotedOfferPrice)}
                      {typeof order.quotedMrp === 'number'
                        ? ` · MRP ${formatINR(order.quotedMrp)}`
                        : ''}
                    </span>
                  )}
                </div>
                <div className="p-3 rounded-lg border border-line bg-surface flex flex-col justify-between gap-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="sv-micro text-ink-secondary">Your Commission</span>
                    <Chip tone={payoutTone(mediatorPaid)}>
                      {mediatorPaid ? 'Paid' : 'Pending'}
                    </Chip>
                  </div>
                  <span className="sv-h2 font-bold text-accent tabular-nums">
                    {formatINR(order.mediatorCommission ?? 0)}
                  </span>
                </div>
              </div>
            </section>
          ) : (
            finances && (
              <section aria-label="Financial breakdown" className="flex flex-col gap-2">
                <h3 className="sv-micro text-ink-secondary">Financial Breakdown</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                  <div className="p-3 rounded-lg border border-line bg-surface flex flex-col justify-between gap-1">
                    <span className="sv-micro text-ink-secondary">Order Amount</span>
                    <span className="sv-h2 font-bold text-ink tabular-nums">
                      {formatINR(order.orderAmount)}
                    </span>
                  </div>

                  <div className="p-3 rounded-lg border border-line bg-surface flex flex-col justify-between gap-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="sv-micro text-ink-secondary">Seller Deal</span>
                      <Chip tone={payoutTone(sellerPaid)}>
                        {sellerPaid ? 'Received' : 'Pending'}
                      </Chip>
                    </div>
                    <span className="sv-body font-semibold text-ink tabular-nums">
                      {formatINR(finances.sellerPaysAdmin)}
                    </span>
                    <span className="sv-micro text-ink-secondary tabular-nums">
                      {finances.dealFee > 0
                        ? `Deal Fee: ${formatINR(finances.dealFee)}`
                        : effectiveProduct?.sellerDealAmount
                          ? `Seller Pool: ${formatINR(effectiveProduct.sellerDealAmount)}`
                          : 'No Deal Fee'}
                    </span>
                  </div>

                  <div className="p-3 rounded-lg border border-line bg-surface flex flex-col justify-between gap-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="sv-micro text-ink-secondary">User Payout</span>
                      <Chip tone={payoutTone(userPaid)}>
                        {userPaid ? 'Paid' : 'Unpaid'}
                      </Chip>
                    </div>
                    <span className="sv-body font-semibold text-ink tabular-nums">
                      {formatINR(finances.userPayout)}
                    </span>
                  </div>

                  <div className="p-3 rounded-lg border border-line bg-surface flex flex-col justify-between gap-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="sv-micro text-ink-secondary">Mediator</span>
                      <Chip tone={payoutTone(mediatorPaid)}>
                        {mediatorPaid ? 'Paid' : 'Unpaid'}
                      </Chip>
                    </div>
                    <span className="sv-body font-semibold text-ink tabular-nums">
                      {formatINR(finances.mediatorPayout)}
                    </span>
                  </div>

                  <div className="col-span-2 sm:col-span-1 p-3 rounded-lg border border-line bg-accent-soft/40 flex flex-col justify-between gap-1">
                    <span className="sv-micro text-ink-secondary">Admin Profit</span>
                    <span
                      className={`sv-h2 font-bold tabular-nums ${
                        finances.adminProfit < 0 ? 'text-danger' : 'text-success'
                      }`}
                    >
                      {profitLabel}
                    </span>
                  </div>
                </div>
              </section>
            )
          )}

          {/* Vertical Milestone Timeline */}
          <section
            aria-label="Order progression timeline"
            className="p-3 sm:p-4 rounded-lg border border-line bg-surface flex flex-col gap-3"
          >
            <h3 className="sv-micro text-ink-secondary">Deal Progression</h3>
            <div className="sv-timeline">
              {timelineSteps.map((step) => (
                <div key={step.key} className="sv-timeline-step">
                  <div className="sv-timeline-rail">
                    <span
                      className={`sv-timeline-dot ${
                        step.tone === 'done'
                          ? 'sv-timeline-dot--done'
                          : step.tone === 'active'
                            ? 'sv-timeline-dot--active'
                            : step.tone === 'danger'
                              ? 'sv-timeline-dot--danger'
                              : ''
                      }`.trim()}
                    >
                      {stepIcon(step.tone)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="sv-label font-semibold text-ink">
                      {step.title}
                    </span>
                    <span className="sv-micro text-ink-secondary">
                      {step.detail}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Quick Command Center Actions (Admin only) */}
          {!isRestrictedView &&
            (onVerifyOrder ||
              onApproveReview ||
              onUpdatePayoutStatus ||
              onToggleAmountReceived) && (
          <section
            aria-label="Quick order actions"
            className="flex flex-col gap-3 pt-3 border-t border-line"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Verification & Review Controls */}
              <div className="flex flex-wrap items-center gap-2">
                {onVerifyOrder && adminStatus === 'PENDING' && (
                  <>
                    <Button
                      variant="primary"
                      size="sm"
                      loading={busyAction === 'verify'}
                      leftIcon={<ShieldCheck className="w-4 h-4" />}
                      onClick={() => onVerifyOrder(order, 'VERIFIED')}
                    >
                      Verify Order
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      loading={busyAction === 'reject-order'}
                      onClick={() => onVerifyOrder(order, 'REJECTED')}
                    >
                      Reject Order
                    </Button>
                  </>
                )}

                {onApproveReview &&
                  order.finalReviewScreenshotUrl &&
                  reviewApproval !== 'APPROVED' && (
                    <>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={busyAction === 'approve-review'}
                        leftIcon={<Check className="w-4 h-4" />}
                        onClick={() => onApproveReview(order, 'APPROVED')}
                      >
                        Approve Review
                      </Button>
                      {reviewApproval !== 'REJECTED' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          loading={busyAction === 'reject-review'}
                          className="text-danger"
                          onClick={() => onApproveReview(order, 'REJECTED')}
                        >
                          Reject Review
                        </Button>
                      )}
                    </>
                  )}
              </div>

              {/* Settlement / Payout Controls */}
              {(onUpdatePayoutStatus || onToggleAmountReceived) && (
              <div className="flex flex-wrap items-center gap-2">
                {onToggleAmountReceived && (
                  <Button
                    variant={order.amountReceived ? 'secondary' : 'ghost'}
                    size="sm"
                    loading={busyAction === 'amountReceived'}
                    onClick={() =>
                      onToggleAmountReceived(order, !Boolean(order.amountReceived))
                    }
                  >
                    {order.amountReceived
                      ? 'Amount Received ✓'
                      : 'Amount Received'}
                  </Button>
                )}
                {onUpdatePayoutStatus && (
                  <>
                    <Button
                      variant={sellerPaid ? 'secondary' : 'ghost'}
                      size="sm"
                      loading={busyAction === 'sellerPaymentStatus'}
                      onClick={() =>
                        onUpdatePayoutStatus(order, {
                          sellerPaymentStatus: sellerPaid ? 'UNPAID' : 'PAID',
                        })
                      }
                    >
                      {sellerPaid ? 'Seller Paid ✓' : 'Seller Paid'}
                    </Button>
                    <Button
                      variant={userPaid ? 'secondary' : 'ghost'}
                      size="sm"
                      loading={busyAction === 'userPayoutStatus'}
                      onClick={() =>
                        onUpdatePayoutStatus(order, {
                          userPayoutStatus: userPaid ? 'UNPAID' : 'PAID',
                        })
                      }
                    >
                      {userPaid ? 'User Paid ✓' : 'User Paid'}
                    </Button>
                    <Button
                      variant={mediatorPaid ? 'secondary' : 'ghost'}
                      size="sm"
                      loading={busyAction === 'mediatorPayoutStatus'}
                      onClick={() =>
                        onUpdatePayoutStatus(order, {
                          mediatorPayoutStatus: mediatorPaid ? 'UNPAID' : 'PAID',
                        })
                      }
                    >
                      {mediatorPaid ? 'Mediator Paid ✓' : 'Mediator Paid'}
                    </Button>
                    {hasUnpaidSettlement && (
                      <Button
                        variant="primary"
                        size="sm"
                        loading={busyAction === 'mark-all-paid'}
                        leftIcon={<Wallet className="w-4 h-4" />}
                        onClick={() =>
                          onUpdatePayoutStatus(order, {
                            sellerPaymentStatus: 'PAID',
                            userPayoutStatus: 'PAID',
                            mediatorPayoutStatus: 'PAID',
                          })
                        }
                      >
                        Mark as Paid
                      </Button>
                    )}
                  </>
                )}
              </div>
              )}
            </div>
          </section>
            )}
        </div>
      </BottomSheet>
    </div>
  );
}
