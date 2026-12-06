import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { ImagePlus, X } from 'lucide-react';
import { BottomSheet, Button, Input } from '../ui';
import type { OrderSubmission, Product } from '../../data/products';
import { formatINR, submitOrderReview } from '../../lib/api';

const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;

export interface SubmitReviewSheetProps {
  order: OrderSubmission | null;
  product?: Product;
  onClose: () => void;
  onSubmitted?: (updated: OrderSubmission, message: string) => void;
}

export function SubmitReviewSheet({
  order,
  product,
  onClose,
  onSubmitted,
}: SubmitReviewSheetProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px)').matches
      : false,
  );
  const [reviewLink, setReviewLink] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState('');
  const [screenshotName, setScreenshotName] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!order) return;
    setReviewLink(order.reviewLink ?? '');
    setScreenshotFile(null);
    setScreenshotPreview('');
    setScreenshotName('');
    setError(undefined);
    setSubmitting(false);
  }, [order]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please upload a valid image file (PNG, JPG, or WebP).');
      return;
    }
    if (file.size > MAX_SCREENSHOT_BYTES) {
      setError('Screenshot exceeds 2MB limit. Choose a smaller image.');
      return;
    }
    setError(undefined);
    setScreenshotFile(file);
    setScreenshotName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setScreenshotPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!order) return;
    if (!screenshotFile) {
      setError('Final Review Screenshot is required.');
      return;
    }

    setError(undefined);
    setSubmitting(true);
    try {
      const formData = new FormData();
      if (reviewLink.trim()) {
        formData.append('reviewLink', reviewLink.trim());
      }
      formData.append('finalReviewScreenshot', screenshotFile);
      const updated = await submitOrderReview(order.id, formData);
      onSubmitted?.(updated, 'Review submitted for Admin approval.');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to submit review proof.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet
      open={Boolean(order)}
      onClose={onClose}
      title={order ? `Submit ${order.dealType === 'rating' ? 'Rating' : 'Review'} Proof` : 'Submit Review'}
      variant={isDesktop ? 'modal' : 'sheet'}
    >
      {order && (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
          <div className="flex flex-col gap-1 p-3 rounded-md bg-canvas border border-line">
            <span className="sv-body font-semibold text-ink">
              {product?.name ?? `Order #${order.orderId || order.id.slice(-6)}`}
            </span>
            <span className="sv-label text-ink-secondary">
              Order #{order.orderId || 'Pending ID'} · {formatINR(order.orderAmount)} ·{' '}
              {order.dealType === 'rating' ? 'Rating only' : 'Written Review'}
            </span>
          </div>

          <Input
            size="lg"
            type="url"
            label={
              order.dealType === 'rating'
                ? 'Review Link (Optional for rating-only deals)'
                : 'Review Link (Optional)'
            }
            value={reviewLink}
            onChange={(e) => setReviewLink(e.target.value)}
            placeholder="https://www.amazon.in/gp/customer-reviews/..."
          />

          <div className="flex flex-col gap-2">
            <span className="sv-label text-ink">
              Final Review Screenshot *
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
            />
            {screenshotPreview ? (
              <div className="flex items-center justify-between gap-3 p-3 rounded-md bg-canvas border border-line">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="sv-admin-thumb sv-admin-thumb--lg">
                    <img src={screenshotPreview} alt="Final review screenshot preview" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="sv-label font-medium text-ink truncate">
                      {screenshotName || 'review-proof.png'}
                    </span>
                    <span className="sv-micro text-success">
                      Ready to submit
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="sv-icon-btn shrink-0"
                  aria-label="Remove review screenshot"
                  onClick={() => {
                    setScreenshotFile(null);
                    setScreenshotPreview('');
                    setScreenshotName('');
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                aria-label="Upload final review screenshot (max 2MB)"
                className={`sv-dropzone ${error ? 'sv-dropzone--error' : ''}`.trim()}
              >
                <ImagePlus
                  className="w-6 h-6 text-ink-secondary"
                  aria-hidden="true"
                />
                <span className="sv-label font-medium text-ink">
                  Tap to upload live review/rating screenshot
                </span>
                <span className="sv-micro text-ink-tertiary">
                  PNG, JPG, or WebP up to 2MB
                </span>
              </div>
            )}
            {error && (
              <span className="sv-label text-danger" role="alert">
                {error}
              </span>
            )}
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            disabled={submitting}
          >
            {submitting ? 'Submitting Review...' : 'Submit Review Proof'}
          </Button>
        </form>
      )}
    </BottomSheet>
  );
}
