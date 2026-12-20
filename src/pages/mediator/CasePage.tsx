import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  MessageSquare,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Toast,
  type ChipTone,
} from '../../components/ui';
import {
  DEFAULT_PRODUCT_IMAGE,
  type OrderSubmission,
  type Product,
  type VerificationStatus,
} from '../../data/products';
import {
  fetchMediatorOrders,
  fetchProducts,
  formatINR,
  loadSession,
  verifyOrder,
} from '../../lib/api';

function verificationTone(status: VerificationStatus): ChipTone {
  switch (status) {
    case 'pending':
      return 'warning';
    case 'verified':
      return 'success';
    case 'rejected':
      return 'danger';
  }
}

function verificationLabel(status: VerificationStatus): string {
  switch (status) {
    case 'pending':
      return 'Pending Verification';
    case 'verified':
      return 'Verified';
    case 'rejected':
      return 'Rejected';
  }
}

export function CasePage() {
  const { id } = useParams<{ id: string }>();
  const currentMediator = loadSession();
  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchMediatorOrders({ take: 100 }).catch(() => []),
      fetchProducts({ take: 100 }).catch(() => []),
    ]).then(([ords, prods]) => {
      if (!active) return;
      setOrders(ords);
      setProducts(prods);
    });
    return () => {
      active = false;
    };
  }, []);

  const targetOrder = useMemo(() => {
    if (id) {
      const exact = orders.find((o) => o.id === id);
      if (exact) return exact;
    }
    const assigned = currentMediator
      ? orders.find(
          (o) =>
            o.mediatorName.trim().toLowerCase() ===
            currentMediator.name.trim().toLowerCase(),
        )
      : undefined;
    return assigned ?? orders[0];
  }, [id, orders, currentMediator]);

  const product = useMemo(
    () =>
      targetOrder
        ? products.find((p) => p.id === targetOrder.productId)
        : undefined,
    [products, targetOrder],
  );

  const [verifySheetOpen, setVerifySheetOpen] = useState(false);
  const [screenshotModalOpen, setScreenshotModalOpen] = useState(false);
  const [note, setNote] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const verifyBtnRef = useRef<HTMLButtonElement>(null);

  const handleDecision = async (decision: 'verified' | 'rejected') => {
    if (!targetOrder) return;
    try {
      const updatedOrder = await verifyOrder(targetOrder.id, decision, note);
      setOrders((prev) =>
        prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o)),
      );
      setVerifySheetOpen(false);
      setNote('');
      setToast(
        decision === 'verified'
          ? `Order #${targetOrder.orderId} marked as Verified.`
          : `Order #${targetOrder.orderId} marked as Rejected.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update verification.',
      );
    }
  };

  if (!targetOrder) {
    return (
      <AppShell variant="mediator" title="Order Verification">
        <EmptyState
          title="No order selected"
          description="Choose an order from your verification queue to inspect screenshot proof."
          action={{
            label: 'Back to Queue',
            onClick: () => window.history.back(),
          }}
        />
      </AppShell>
    );
  }

  const verStatus = targetOrder.mediatorVerification.status;

  return (
    <AppShell variant="mediator" title={`Order #${targetOrder.orderId}`}>
      <div className="sv-case-grid">
        {/* Left 8 Columns: Order & Evidence Details */}
        <div className="lg:col-span-8 flex flex-col gap-6 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              to="/mediator/queue"
              className="sv-btn sv-btn--ghost inline-flex items-center gap-2 px-0"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Queue</span>
            </Link>

            <Link to="/mediator/log" className="sv-btn sv-btn--secondary">
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
              <span>Activity log</span>
            </Link>
          </div>

          <header className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="sv-label text-ink-secondary">
                #{targetOrder.orderId}
              </span>
              <Chip tone={verificationTone(verStatus)}>
                {verificationLabel(verStatus)}
              </Chip>
              <Chip tone="neutral">
                {targetOrder.dealType === 'rating' ? 'Rating' : 'Review'}
              </Chip>
              <Chip tone="info">{formatINR(targetOrder.orderAmount)}</Chip>
            </div>
            <h1 className="sv-h1 text-ink">
              {product?.name ?? 'Shop Product Verification'}
            </h1>
            <p className="sv-body text-ink-secondary m-0">
              Submitted by {targetOrder.reviewerProfileName} (
              {targetOrder.userEmail}) · WhatsApp {targetOrder.whatsappNumber}
            </p>
          </header>

          {/* Reviewer & Review Details */}
          <Card className="flex flex-col gap-3">
            <h2 className="sv-h2 text-ink">User Review / Rating Submission</h2>
            <p className="sv-body text-ink m-0">
              {targetOrder.userReviewText || 'No written review text included.'}
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-line sv-label text-ink-secondary">
              <span>Order Date: {targetOrder.orderDate}</span>
              <span>Assigned Mediator: {targetOrder.mediatorName}</span>
            </div>
          </Card>

          {/* Submitted Screenshot Proof & Product Reference */}
          <section aria-label="Submitted evidence" className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-accent" aria-hidden="true" />
              <h2 className="sv-h2 text-ink">Order Screenshot Proof</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Card
                tappable
                onClick={() => setScreenshotModalOpen(true)}
                media={
                  <div className="sv-deal-thumb">
                    <img
                      src={targetOrder.screenshotUrl}
                      alt={`Order ${targetOrder.orderId} uploaded screenshot`}
                    />
                  </div>
                }
              >
                <div className="flex flex-col gap-1">
                  <span className="sv-body font-medium text-ink">
                    Customer Order Screenshot
                  </span>
                  <span className="sv-label text-ink-secondary">
                    Tap to inspect full confirmation proof
                  </span>
                </div>
              </Card>

              <Card
                media={
                  <div className="sv-deal-thumb">
                    <img
                      src={product?.imageUrl ?? DEFAULT_PRODUCT_IMAGE}
                      alt={product?.name ?? 'Product photo'}
                    />
                  </div>
                }
              >
                <div className="flex flex-col gap-1">
                  <span className="sv-body font-medium text-ink">
                    Catalog Reference
                  </span>
                  <span className="sv-label text-ink-secondary">
                    Offer {product ? formatINR(product.offerPrice) : '—'} · Paid{' '}
                    {formatINR(targetOrder.orderAmount)}
                  </span>
                </div>
              </Card>
            </div>
          </section>

          {/* Verification Audit Summary */}
          <Card className="flex flex-col gap-3">
            <h2 className="sv-h2 text-ink">Verification History</h2>
            <div className="sv-timeline-item flex flex-col gap-1">
              <span className="sv-timeline-dot sv-timeline-dot--resolved" aria-hidden="true" />
              <div className="flex items-center justify-between gap-2">
                <span className="sv-body font-medium text-ink">Order form submitted</span>
                <span className="sv-micro text-ink-tertiary">
                  {new Date(targetOrder.submittedAt).toLocaleString()}
                </span>
              </div>
              <p className="sv-label text-ink-secondary m-0">
                Screenshot uploaded and assigned to {targetOrder.mediatorName}.
              </p>
            </div>

            {verStatus !== 'pending' && (
              <div className="sv-timeline-item flex flex-col gap-1">
                <span
                  className={`sv-timeline-dot ${
                    verStatus === 'verified'
                      ? 'sv-timeline-dot--resolved'
                      : 'sv-timeline-dot--open'
                  }`}
                  aria-hidden="true"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-body font-medium text-ink">
                    Mediator marked as {verStatus === 'verified' ? 'Verified' : 'Rejected'}
                  </span>
                  <span className="sv-micro text-ink-tertiary">
                    {targetOrder.mediatorVerification.verifiedAt
                      ? new Date(targetOrder.mediatorVerification.verifiedAt).toLocaleString()
                      : 'Updated'}
                  </span>
                </div>
                {targetOrder.mediatorVerification.note && (
                  <p className="sv-label text-ink-secondary m-0">
                    {targetOrder.mediatorVerification.note}
                  </p>
                )}
              </div>
            )}
          </Card>
        </div>

        {/* Right 4 Columns (Desktop >= 1024): Sticky Glass Action Rail */}
        <aside
          aria-label="Mediator verification actions"
          className="lg:col-span-4 sv-action-rail sv-glass"
        >
          <span className="sv-micro text-ink-secondary">Verification rail</span>
          <h2 className="sv-h2 text-ink">Order Review</h2>
          <p className="sv-label text-ink-secondary m-0">
            Inspect the user screenshot and Order ID, then approve or reject the claim.
          </p>
          <Button
            ref={verifyBtnRef}
            variant="primary"
            fullWidth
            leftIcon={<ShieldCheck className="w-4 h-4" />}
            onClick={() => setVerifySheetOpen(true)}
          >
            Verify Order
          </Button>
          <Button
            variant="secondary"
            fullWidth
            onClick={() => setScreenshotModalOpen(true)}
          >
            Inspect Screenshot
          </Button>
        </aside>
      </div>

      {/* Mobile Sticky Bottom Action Rail (< 1024px) */}
      <div
        className="sv-mobile-action-rail sv-glass"
        role="region"
        aria-label="Order verification quick actions"
      >
        <Button
          variant="primary"
          size="sm"
          fullWidth
          className="col-span-2"
          onClick={() => setVerifySheetOpen(true)}
        >
          Verify Order
        </Button>
        <Button
          variant="secondary"
          size="sm"
          fullWidth
          onClick={() => setScreenshotModalOpen(true)}
        >
          Screenshot
        </Button>
      </div>

      {/* Verify Order Verification BottomSheet */}
      <BottomSheet
        open={verifySheetOpen}
        onClose={() => setVerifySheetOpen(false)}
        title={`Verify Order #${targetOrder.orderId}`}
        triggerRef={verifyBtnRef}
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="sv-micro text-ink-secondary">
              SUBMITTED SCREENSHOT &amp; ORDER DETAILS
            </span>
            <img
              src={targetOrder.screenshotUrl}
              alt={`Order ${targetOrder.orderId} confirmation screenshot`}
              className="sv-sample-img"
            />
            <div className="flex flex-col gap-1 p-3 rounded-md bg-canvas border border-line">
              <span className="sv-label font-semibold text-ink">
                Order ID: {targetOrder.orderId}
              </span>
              <span className="sv-label text-ink-secondary">
                Reviewer: {targetOrder.reviewerProfileName} · Amount:{' '}
                {formatINR(targetOrder.orderAmount)}
              </span>
              {targetOrder.userReviewText && (
                <span className="sv-label text-ink pt-1">
                  “{targetOrder.userReviewText}”
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="sv-verify-note" className="sv-label text-ink">
              Verification note (optional)
            </label>
            <textarea
              id="sv-verify-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add verification details or rejection reason"
              className="sv-textarea"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Button
              variant="primary"
              fullWidth
              leftIcon={<CheckCircle2 className="w-4 h-4" />}
              onClick={() => handleDecision('verified')}
            >
              Mark as Verified
            </Button>
            <Button
              variant="danger"
              fullWidth
              leftIcon={<XCircle className="w-4 h-4" />}
              onClick={() => handleDecision('rejected')}
            >
              Reject
            </Button>
          </div>
        </div>
      </BottomSheet>

      {/* Full Screenshot Lightbox */}
      <BottomSheet
        open={screenshotModalOpen}
        onClose={() => setScreenshotModalOpen(false)}
        title={`Order #${targetOrder.orderId} Screenshot`}
      >
        <div className="flex flex-col gap-4">
          <img
            src={targetOrder.screenshotUrl}
            alt={`Full order ${targetOrder.orderId} screenshot`}
            className="sv-sample-img"
          />
          <Button
            variant="secondary"
            fullWidth
            onClick={() => setScreenshotModalOpen(false)}
          >
            Close
          </Button>
        </div>
      </BottomSheet>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
