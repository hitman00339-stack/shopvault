import { useEffect, useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { BottomSheet, Button, Card, Chip, Input, type ChipTone } from '../ui';
import { DEFAULT_PRODUCT_IMAGE } from '../../data/products';
import type { OrderTrackingResponse } from '../../lib/api';
import { formatINR } from '../../lib/utils';

export interface OrderTrackingSearchBarProps {
  loading?: boolean;
  onSearch: (orderId: string) => void;
}

/**
 * Top-of-page order lookup bar shared by User Orders and Mediator Queue.
 */
export function OrderTrackingSearchBar({
  loading = false,
  onSearch,
}: OrderTrackingSearchBarProps) {
  const [query, setQuery] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    onSearch(trimmed);
  };

  return (
    <Card className="p-3 sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="flex flex-col sm:flex-row sm:items-center gap-3"
      >
        <div className="flex-1 min-w-0">
          <Input
            type="search"
            size="lg"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Track any order by Order ID..."
            aria-label="Track any order by Order ID"
          />
        </div>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={loading}
          disabled={!query.trim()}
          leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
          className="shrink-0"
        >
          {loading ? 'Searching...' : 'Track Order'}
        </Button>
      </form>
    </Card>
  );
}

export interface OrderTrackingSheetProps {
  tracking: OrderTrackingResponse | null;
  onClose: () => void;
}

function statusChipTone(statusLabel: string): ChipTone {
  const lower = statusLabel.toLowerCase();
  if (lower.includes('rejected') || lower.includes('declined')) return 'danger';
  if (lower.includes('approved & paid') || lower.includes('refund approved')) {
    return 'success';
  }
  if (lower.includes('approved') || lower.includes('review')) return 'info';
  return 'warning';
}

function dotClass(status: 'completed' | 'active' | 'pending' | 'rejected'): string {
  switch (status) {
    case 'completed':
      return 'sv-timeline-dot--resolved';
    case 'active':
      return 'sv-timeline-dot--open';
    case 'rejected':
      return 'sv-timeline-dot--rejected';
    default:
      return '';
  }
}

function formatStepTimestamp(iso?: string): string {
  if (!iso) return 'Pending';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Pending';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Displays order summary and vertical escrow verification timeline in a BottomSheet.
 */
export function OrderTrackingSheet({
  tracking,
  onClose,
}: OrderTrackingSheetProps) {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px)').matches
      : false,
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const order = tracking?.order;
  const product = tracking?.product;

  return (
    <BottomSheet
      open={Boolean(tracking)}
      onClose={onClose}
      title={
        order
          ? `Track Order #${order.orderId || order.id.slice(-6)}`
          : 'Order Tracking'
      }
      variant={isDesktop ? 'modal' : 'sheet'}
    >
      {tracking && order && (
        <div className="flex flex-col gap-5">
          {/* Header summary */}
          <div className="flex items-start justify-between gap-3 p-3 rounded-md bg-canvas border border-line">
            <div className="flex items-center gap-3 min-w-0">
              <div className="sv-table-thumb shrink-0">
                <img
                  src={product?.imageUrl || DEFAULT_PRODUCT_IMAGE}
                  alt={product?.name || 'Ordered product'}
                />
              </div>
              <div className="flex flex-col gap-1 min-w-0">
                <span className="sv-body font-semibold text-ink truncate">
                  {product?.name || 'ShopVault Order'}
                </span>
                <span className="sv-micro text-ink-secondary tabular-nums">
                  {order.reviewerProfileName} · Mediator: {order.mediatorName} ·{' '}
                  {formatINR(order.orderAmount)}
                </span>
              </div>
            </div>
            <Chip tone={statusChipTone(tracking.trackingStatus)}>
              {tracking.trackingStatus}
            </Chip>
          </div>

          {/* Vertical Timeline */}
          <div className="flex flex-col gap-4 pl-2">
            {tracking.timeline.map((step) => (
              <div
                key={step.key}
                className="sv-timeline-item flex flex-col gap-1 pb-4"
              >
                <span
                  className={`sv-timeline-dot ${dotClass(step.status)}`.trim()}
                  aria-hidden="true"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="sv-body font-semibold text-ink">
                    {step.label}
                  </span>
                  <span className="sv-micro text-ink-secondary tabular-nums">
                    {formatStepTimestamp(step.timestamp)}
                  </span>
                </div>
                <p className="sv-label text-ink-secondary m-0">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
