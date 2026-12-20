import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { compressUploadImage } from '../../lib/imageCompression';
import { isAllowedImageMime, useImagePaste } from '../../hooks/useImagePaste';
import { Clock, ImagePlus, Star, MessageSquareText, X } from 'lucide-react';
import { BottomSheet, Button, Chip, Input, Toast } from '../ui';
import type {
  OrderSubmission,
  Product,
  SubmittedDealType,
} from '../../data/products';
import {
  formatINR,
  isOrderEligibleAfterTenDays,
  submitOrderReview,
} from '../../lib/api';
import { calculateReviewDaysLeft } from '../../lib/utils';

const MAX_RAW_SCREENSHOT_BYTES = 8 * 1024 * 1024;

const SUBMISSION_TYPES: Array<{ id: SubmittedDealType; label: string }> = [
  { id: 'REVIEW', label: 'Review' },
  { id: 'RATING', label: 'Rating' },
];

function isValidHttpsUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!/^https:\/\/.+/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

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
  const [submittedDealType, setSubmittedDealType] =
    useState<SubmittedDealType>('REVIEW');
  const [reviewLink, setReviewLink] = useState('');
  const [reviewLinkTouched, setReviewLinkTouched] = useState(false);
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState('');
  const [screenshotName, setScreenshotName] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [pasteToast, setPasteToast] = useState<string | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!order) return;
    const rawDefault = (
      order.submittedDealType ??
      product?.dealType ??
      order.dealType ??
      ''
    )
      .toString()
      .trim()
      .toUpperCase();
    const initialType: SubmittedDealType =
      rawDefault === 'RATING' ? 'RATING' : 'REVIEW';

    setSubmittedDealType(initialType);
    setReviewLink(order.reviewLink ?? '');
    setReviewLinkTouched(false);
    setScreenshotFile(null);
    setScreenshotPreview('');
    setScreenshotName('');
    setError(undefined);
    setSubmitting(false);
    setPasteToast(null);
  }, [order, product]);

  const tenDaysElapsed = useMemo(
    () => (order ? isOrderEligibleAfterTenDays(order) : false),
    [order],
  );
  const waitDaysRemaining = useMemo(
    () => (order ? Math.max(0, calculateReviewDaysLeft(order)) : 0),
    [order],
  );

  const isReviewMode = submittedDealType === 'REVIEW';
  const reviewLinkValid = !isReviewMode || isValidHttpsUrl(reviewLink);
  const reviewLinkError =
    isReviewMode && reviewLinkTouched && !reviewLinkValid
      ? 'Enter a valid Review Link starting with https://'
      : undefined;

  const canSubmit = Boolean(
    order &&
      tenDaysElapsed &&
      screenshotFile &&
      reviewLinkValid &&
      !submitting,
  );

  const handleFile = (file: File | undefined): boolean => {
    if (!file) return false;
    if (!isAllowedImageMime(file.type)) {
      setError('Please upload a valid image file (PNG, JPG, or WebP).');
      return false;
    }
    if (file.size > MAX_RAW_SCREENSHOT_BYTES) {
      setError('Screenshot exceeds 8MB limit. Choose a smaller image.');
      return false;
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
    return true;
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    handleFile(e.target.files?.[0]);
  };

  useImagePaste(
    (file) => {
      if (handleFile(file)) {
        setPasteToast('Screenshot pasted');
      }
    },
    { enabled: Boolean(order) && tenDaysElapsed && !submitting },
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!order || submitting) return;

    if (!tenDaysElapsed) {
      setError('Available after 10-day wait.');
      return;
    }

    setReviewLinkTouched(true);
    if (isReviewMode && !isValidHttpsUrl(reviewLink)) {
      setError('Review Link (starting with https://) is required for Review submissions.');
      return;
    }

    if (!screenshotFile) {
      setError('Screenshot upload is required.');
      return;
    }

    setError(undefined);
    setSubmitting(true);
    try {
      const uploadFile = await compressUploadImage(screenshotFile, {
        maxSizeMB: 0.5,
        maxWidthOrHeight: 1200,
        preferredMimeType: 'image/webp',
      });

      const formData = new FormData();
      formData.append('submittedDealType', submittedDealType);
      if (isReviewMode && reviewLink.trim()) {
        formData.append('reviewLink', reviewLink.trim());
      }
      formData.append(
        'finalReviewScreenshot',
        uploadFile,
        uploadFile.name || screenshotFile.name || 'review-proof.jpg',
      );
      const updated = await submitOrderReview(order.id, formData);
      onSubmitted?.(
        updated,
        `${submittedDealType === 'RATING' ? 'Rating' : 'Review'} proof submitted for Admin approval.`,
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to submit review/rating proof.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const selectedIndex = submittedDealType === 'REVIEW' ? 0 : 1;

  return (
    <>
    <BottomSheet
      open={Boolean(order)}
      onClose={onClose}
      title={
        submittedDealType === 'RATING'
          ? 'Submit Rating Proof'
          : 'Submit Review Proof'
      }
      variant={isDesktop ? 'modal' : 'sheet'}
    >
      {order && (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
          <div className="flex flex-col gap-1 p-3 rounded-md bg-canvas border border-line">
            <span className="sv-body font-semibold text-ink">
              {product?.name ??
                order.product?.name ??
                order.productName ??
                `Order #${order.orderId || order.id.slice(-6)}`}
            </span>
            <span className="sv-label text-ink-secondary">
              Order #{order.orderId || 'Pending ID'} · {formatINR(order.orderAmount)}
            </span>
          </div>

          {!tenDaysElapsed && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 p-3 rounded-md border border-line bg-canvas"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
                <span className="sv-label font-medium text-warning">
                  Available after 10-day wait
                </span>
              </div>
              {waitDaysRemaining > 0 && (
                <Chip tone="warning">
                  {waitDaysRemaining} {waitDaysRemaining === 1 ? 'day' : 'days'} left
                </Chip>
              )}
            </div>
          )}

          {/* Pill Segmented Toggle: Review | Rating */}
          <div className="flex flex-col gap-2">
            <span className="sv-label text-ink">Submission Type</span>
            <div
              role="group"
              aria-label="Choose Review or Rating submission"
              className="sv-segmented-control"
            >
              <span
                aria-hidden="true"
                className="sv-segmented-slider"
                style={{
                  width: 'calc((100% - var(--space-8)) / 2)',
                  transform: `translateX(${selectedIndex * 100}%)`,
                }}
              />
              {SUBMISSION_TYPES.map((option) => {
                const selected = submittedDealType === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={!tenDaysElapsed || submitting}
                    onClick={() => {
                      setSubmittedDealType(option.id);
                      setError(undefined);
                    }}
                    aria-pressed={selected}
                    className={`sv-segmented-option ${
                      selected ? 'sv-segmented-option--active' : ''
                    }`.trim()}
                  >
                    {option.id === 'REVIEW' ? (
                      <MessageSquareText
                        className="w-3.5 h-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <Star className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {isReviewMode && (
            <Input
              size="lg"
              type="url"
              required
              disabled={!tenDaysElapsed || submitting}
              label="Review Link *"
              value={reviewLink}
              onChange={(e) => {
                setReviewLink(e.target.value);
                if (!reviewLinkTouched) setReviewLinkTouched(true);
              }}
              onBlur={() => setReviewLinkTouched(true)}
              error={reviewLinkError}
              placeholder="https://www.amazon.in/gp/customer-reviews/..."
            />
          )}

          <div className="flex flex-col gap-2">
            <span className="sv-label text-ink">
              {isReviewMode ? 'Live Review Screenshot *' : 'Live Rating Screenshot *'}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              disabled={!tenDaysElapsed || submitting}
              onChange={handleFileChange}
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
            />
            {screenshotPreview ? (
              <>
                <div className="flex items-center justify-between gap-3 p-3 rounded-md bg-canvas border border-line">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="sv-admin-thumb sv-admin-thumb--lg">
                      <img
                        src={screenshotPreview}
                        alt="Final review/rating screenshot preview"
                      />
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
                    disabled={!tenDaysElapsed || submitting}
                    className="sv-icon-btn shrink-0"
                    aria-label="Remove screenshot"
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
                {tenDaysElapsed && (
                  <span className="sv-micro text-ink-tertiary">
                    <span className="hidden sm:inline">
                      or press Ctrl+V to paste a screenshot
                    </span>
                    <span className="sm:hidden">
                      Tap upload or paste from clipboard
                    </span>
                  </span>
                )}
              </>
            ) : (
              <div
                role="button"
                tabIndex={tenDaysElapsed ? 0 : -1}
                aria-disabled={!tenDaysElapsed || submitting}
                onClick={() => {
                  if (tenDaysElapsed && !submitting) fileInputRef.current?.click();
                }}
                onKeyDown={(e) => {
                  if (
                    tenDaysElapsed &&
                    !submitting &&
                    (e.key === 'Enter' || e.key === ' ')
                  ) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                aria-label="Upload live review or rating screenshot"
                className={`sv-dropzone ${error ? 'sv-dropzone--error' : ''} ${
                  !tenDaysElapsed ? 'opacity-60 cursor-not-allowed' : ''
                }`.trim()}
              >
                <ImagePlus
                  className="w-6 h-6 text-ink-secondary"
                  aria-hidden="true"
                />
                <span className="sv-label font-medium text-ink">
                  {isReviewMode
                    ? 'Tap to upload live review screenshot'
                    : 'Tap to upload live 5-star rating screenshot'}
                </span>
                <span className="sv-micro text-ink-tertiary">
                  PNG, JPG, or WebP (auto-compressed)
                </span>
                {tenDaysElapsed && (
                  <span className="sv-micro text-ink-tertiary">
                    <span className="hidden sm:inline">
                      or press Ctrl+V to paste a screenshot
                    </span>
                    <span className="sm:hidden">
                      Tap to upload or paste from clipboard
                    </span>
                  </span>
                )}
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
            loading={submitting}
            disabled={!canSubmit}
          >
            {!tenDaysElapsed
              ? 'Available after 10-day wait'
              : submitting
                ? 'Submitting Proof...'
                : submittedDealType === 'RATING'
                  ? 'Submit Rating Proof'
                  : 'Submit Review Proof'}
          </Button>
        </form>
      )}
    </BottomSheet>
    <Toast
      message={pasteToast}
      tone="success"
      durationMs={1500}
      onDismiss={() => setPasteToast(null)}
    />
    </>
  );
}
