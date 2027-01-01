import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { compressUploadImage } from '../../lib/imageCompression';
import { inspectDealProductOrderUrl } from '../../lib/dealProductUrl';
import { isAllowedImageMime, useImagePaste } from '../../hooks/useImagePaste';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  ImagePlus,
  Lock,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BottomSheet, Button, Chip, Input, Skeleton, Toast } from '../ui';
import type { MediatorProfile } from '../../data/mediator';
import {
  type DealType,
  type OrderSubmission,
  type PriceRequest,
  type Product,
} from '../../data/products';
import {
  fetchCurrentUser,
  fetchMediatorCommissionLookup,
  fetchMediators,
  fetchProductById,
  fetchProductCheckoutFee,
  formatINR,
  loadSession,
  markAbandonedCartConverted,
  submitOrder,
  trackAbandonedCart,
} from '../../lib/api';
import {
  ApiHttpError,
  getAuthToken,
  RequestTimeoutError,
} from '../../lib/apiClient';
import { queryClient, queryKeys } from '../../lib/queryClient';
import {
  getCommissionRefundDisplay,
  sortMediatorsKaleenFirst,
} from '../../lib/utils';

const TWENTY_HOURS_MS = 20 * 60 * 60 * 1000;
const MAX_SCREENSHOT_BYTES = 10 * 1024 * 1024;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TEN_DIGIT_PHONE_REGEX = /^\d{10}$/;

function truncateProductName(name: string, maxChars = 45): string {
  const clean = name.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars).trimEnd()}...`;
}

function getOptionPriceText(item: Product): string {
  const isComm = (item.dealModel ?? item.adminEarningType) === 'COMMISSION';
  const netCost = isComm
    ? Math.max(0, item.dealFee || 0)
    : Math.max(0, item.actualPrice - item.offerPrice);
  return `(${formatINR(netCost)})`;
}

function formatRemainingHms(ms: number): string {
  if (ms <= 0) return '00h 00m 00s';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

function formatDeadlineStamp(iso: string): string {
  const date = new Date(iso);
  const day = date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
  });
  const time = date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${day}, ${time}`;
}

function DeadlineNotice({ countdown }: { countdown?: string }) {
  return (
    <div className="sv-deadline-card flex items-start gap-3">
      <Clock
        className="w-5 h-5 text-warning shrink-0 mt-0.5"
        aria-hidden="true"
      />
      <div className="flex flex-col gap-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="sv-deadline-dot" aria-hidden="true" />
          <span className="sv-micro text-warning">20-HOUR RULE</span>
        </div>
        <p className="sv-label text-ink m-0">
          Please submit your order form within 20 hours of placing the order —
          otherwise your order will not be considered at the offer price.
        </p>
        {countdown && (
          <span className="sv-micro text-warning pt-1 tabular-nums">
            Time remaining: {countdown}
          </span>
        )}
      </div>
    </div>
  );
}

type TouchedState = {
  userEmail: boolean;
  reviewerProfileName: boolean;
  whatsappNumber: boolean;
  orderId: boolean;
  orderDate: boolean;
  orderAmount: boolean;
  mediatorName: boolean;
  screenshot: boolean;
};

const INITIAL_TOUCHED: TouchedState = {
  userEmail: false,
  reviewerProfileName: false,
  whatsappNumber: false,
  orderId: false,
  orderDate: false,
  orderAmount: false,
  mediatorName: false,
  screenshot: false,
};

export interface BuyNowSheetProps {
  product: Product | null;
  priceRequest?: PriceRequest | null;
  products?: Product[];
  open?: boolean;
  replacingOrderId?: string | null;
  onOpened?: () => void;
  onClose: () => void;
  onSubmitted?: (order: OrderSubmission, toastMessage: string) => void;
}

export function BuyNowSheet({
  product,
  priceRequest = null,
  products = [],
  open,
  replacingOrderId = null,
  onOpened,
  onClose,
  onSubmitted,
}: BuyNowSheetProps) {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sampleBtnRef = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const trackedCartKeyRef = useRef<string>('');
  const submitLockRef = useRef(false);
  const session = loadSession();
  const isMediator = session?.role === 'mediator';
  const isOpen = open ?? Boolean(product);

  useEffect(() => {
    if (!isOpen || !onOpened) return;
    const raf = window.requestAnimationFrame(() => onOpened());
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, onOpened]);

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px)').matches
      : false,
  );

  const activeCatalog = products.filter((p) => p.status !== 'paused' && p.available > 0);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const activeProduct =
    product ??
    activeCatalog.find((p) => p.id === selectedProductId) ??
    activeCatalog[0] ??
    null;
  const effectiveQuote =
    priceRequest && activeProduct && priceRequest.productId === activeProduct.id
      ? priceRequest
      : activeProduct?.myRequest?.status === 'QUOTED'
        ? activeProduct.myRequest
        : null;
  const [hydratedInstructions, setHydratedInstructions] = useState('');

  const [userEmail, setUserEmail] = useState('');
  const [reviewerProfileName, setReviewerProfileName] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [orderId, setOrderId] = useState('');
  const [orderDate, setOrderDate] = useState('');
  const [orderAmount, setOrderAmount] = useState('');
  const [dealType, setDealType] = useState<DealType>('review');
  const [mediatorName, setMediatorName] = useState('');
  const [screenshotUrl, setScreenshotUrl] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotName, setScreenshotName] = useState('');
  const [screenshotSizeError, setScreenshotSizeError] = useState<string | undefined>();
  const [submitError, setSubmitError] = useState<string | undefined>();
  const [uploadErrorToast, setUploadErrorToast] = useState<string | null>(null);
  const [pasteToast, setPasteToast] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [sampleOpen, setSampleOpen] = useState(false);
  const [approvedMediators, setApprovedMediators] = useState<MediatorProfile[]>([]);
  const [selectedMediatorCommission, setSelectedMediatorCommission] =
    useState(0);
  const [resolvedCommissionKey, setResolvedCommissionKey] = useState('');
  const [checkoutProcessingFee, setCheckoutProcessingFee] = useState(0);

  const [touched, setTouched] = useState<TouchedState>(INITIAL_TOUCHED);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [deadlineEpoch, setDeadlineEpoch] = useState(0);
  const [nowEpoch, setNowEpoch] = useState(0);
  const [submittedOrder, setSubmittedOrder] = useState<OrderSubmission | null>(
    null,
  );

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    fetchMediators()
      .then((list) => {
        if (!active) return;
        const approved = sortMediatorsKaleenFirst(
          list.filter((m) => String(m.status).toLowerCase() === 'approved'),
        );
        setApprovedMediators(approved);
        if (!isMediator) {
          const approvedNames = new Set(
            approved.map((m) => m.name.trim().toLowerCase()),
          );
          setMediatorName((prev) => {
            const clean = prev.trim().toLowerCase();
            if (!clean || approvedNames.has(clean)) return prev;
            return '';
          });
        }
      })
      .catch(() => {
        if (active) setApprovedMediators([]);
      });

    if (!isMediator) {
      fetchCurrentUser()
        .then((profile) => {
          if (!active || !profile) return;
          if (profile.email) {
            setUserEmail((prev) => prev || profile.email);
          }
          if (profile.phone) {
            const digits = profile.phone.replace(/\D/g, '').slice(-10);
            setWhatsappNumber((prev) => prev || digits);
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [isOpen, isMediator]);

  useEffect(() => {
    if (!isOpen) {
      trackedCartKeyRef.current = '';
      return;
    }
    if (!activeProduct || !getAuthToken()) {
      return;
    }
    if (trackedCartKeyRef.current === activeProduct.id) return;
    trackedCartKeyRef.current = activeProduct.id;
    void trackAbandonedCart(activeProduct.id)
      .then(() => {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.abandonedCarts,
        });
      })
      .catch(() => {});
  }, [isOpen, activeProduct?.id]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const now = Date.now();
    const initialProd = product ?? activeCatalog[0] ?? null;
    if (!product && initialProd) {
      setSelectedProductId(initialProd.id);
    }
    setUserEmail(!isMediator && session?.email ? session.email : '');
    setReviewerProfileName('');
    setWhatsappNumber(
      !isMediator && session?.phone
        ? session.phone.replace(/\D/g, '').slice(-10)
        : '',
    );
    setOrderId('');
    setOrderDate(new Date().toISOString().slice(0, 10));
    setOrderAmount('');
    setDealType(initialProd?.dealType === 'rating' ? 'rating' : 'review');
    setMediatorName(isMediator && session?.name ? session.name : '');
    setSelectedMediatorCommission(0);
    setResolvedCommissionKey('');
    setCheckoutProcessingFee(0);
    setScreenshotUrl('');
    setScreenshotFile(null);
    setScreenshotName('');
    setScreenshotSizeError(undefined);
    setSubmitError(undefined);
    setUploadErrorToast(null);
    setPasteToast(null);
    submitLockRef.current = false;
    setIsSubmitting(false);
    setDragOver(false);
    setConfirmed(false);
    setSampleOpen(false);
    setTouched(INITIAL_TOUCHED);
    setSubmitAttempted(false);
    setSubmittedOrder(null);
    setProductPickerOpen(false);
    setProductSearch('');
    setNowEpoch(now);
    setDeadlineEpoch(now + TWENTY_HOURS_MS);

    const interval = window.setInterval(() => {
      setNowEpoch(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isOpen, product]);

  useEffect(() => {
    const isCommissionDeal =
      (activeProduct?.dealModel ?? activeProduct?.adminEarningType) ===
      'COMMISSION';
    if (!isOpen || !activeProduct?.id) {
      setCheckoutProcessingFee(0);
      setHydratedInstructions('');
      return;
    }

    let active = true;
    if (!activeProduct.reviewInstructions?.trim()) {
      fetchProductById(activeProduct.id)
        .then((full) => {
          if (active && full.reviewInstructions) {
            setHydratedInstructions(full.reviewInstructions);
          }
        })
        .catch(() => {});
    } else {
      setHydratedInstructions(activeProduct.reviewInstructions);
    }

    if (effectiveQuote) {
      setCheckoutProcessingFee(Math.max(0, effectiveQuote.quotedDealFee ?? 0));
      return () => {
        active = false;
      };
    }

    if (!isCommissionDeal) {
      setCheckoutProcessingFee(0);
      return () => {
        active = false;
      };
    }
    if (typeof activeProduct.dealFee === 'number') {
      setCheckoutProcessingFee(Math.max(0, activeProduct.dealFee));
      return () => {
        active = false;
      };
    }
    fetchProductCheckoutFee(activeProduct.id)
      .then((fee) => {
        if (active) setCheckoutProcessingFee(fee);
      })
      .catch(() => {
        if (active) setCheckoutProcessingFee(0);
      });
    return () => {
      active = false;
    };
  }, [
    isOpen,
    activeProduct?.id,
    activeProduct?.reviewInstructions,
    activeProduct?.dealModel,
    activeProduct?.adminEarningType,
    activeProduct?.dealFee,
    effectiveQuote?.id,
    effectiveQuote?.quotedDealFee,
  ]);

  useEffect(() => {
    if (!isOpen || !activeProduct?.id || !mediatorName.trim()) {
      setSelectedMediatorCommission(0);
      setResolvedCommissionKey('');
      return;
    }
    const isSelfMediator =
      isMediator &&
      Boolean(session?.name) &&
      mediatorName.trim().toLowerCase() === session!.name.trim().toLowerCase();
    const lookupKey = `${activeProduct.id}:${mediatorName.trim()}`;

    if (isSelfMediator && typeof activeProduct.commissionAmount === 'number') {
      setSelectedMediatorCommission(activeProduct.commissionAmount);
      setResolvedCommissionKey(lookupKey);
      return;
    }

    let active = true;
    const matchedMediator = approvedMediators.find(
      (m) => m.name.toLowerCase() === mediatorName.trim().toLowerCase(),
    );
    const targetMediatorId =
      matchedMediator?.id ?? (isSelfMediator ? session?.id : undefined);
    fetchMediatorCommissionLookup(activeProduct.id, {
      mediatorId: targetMediatorId,
      mediatorName: mediatorName.trim(),
    })
      .then((amount) => {
        if (!active) return;
        setSelectedMediatorCommission(amount);
        setResolvedCommissionKey(lookupKey);
      })
      .catch(() => {
        if (!active) return;
        setSelectedMediatorCommission(0);
        setResolvedCommissionKey(lookupKey);
      });
    return () => {
      active = false;
    };
  }, [
    isOpen,
    isMediator,
    session?.id,
    session?.name,
    activeProduct?.id,
    activeProduct?.commissionAmount,
    mediatorName,
    approvedMediators,
  ]);

  useEffect(() => {
    if (!productPickerOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        pickerRef.current &&
        !pickerRef.current.contains(event.target as Node)
      ) {
        setProductPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [productPickerOpen]);

  const filteredCatalog = activeCatalog.filter((item) => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.sourcePlatform.toLowerCase().includes(q)
    );
  });

  const markTouched = (field: keyof TouchedState) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const handleFile = (file: File | undefined): boolean => {
    markTouched('screenshot');
    if (!file) return false;
    if (!isAllowedImageMime(file.type)) {
      setScreenshotSizeError('Please upload a valid image file (PNG, JPG, or WebP).');
      return false;
    }
    if (file.size > MAX_SCREENSHOT_BYTES) {
      setScreenshotSizeError('Screenshot exceeds 10MB limit. Choose a smaller image.');
      return false;
    }
    setScreenshotSizeError(undefined);
    setScreenshotFile(file);
    setScreenshotName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setScreenshotUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    return true;
  };

  useImagePaste(
    (file) => {
      if (handleFile(file)) {
        setPasteToast('Screenshot pasted');
      }
    },
    { enabled: isOpen && !isSubmitting && !submittedOrder && !sampleOpen },
  );

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    handleFile(e.target.files?.[0]);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    handleFile(e.dataTransfer.files?.[0]);
  };

  const cleanPhoneDigits = whatsappNumber.replace(/\D/g, '');
  const parsedAmount = Number(orderAmount);

  const emailValid = isMediator
    ? userEmail.trim().length === 0 || EMAIL_REGEX.test(userEmail.trim())
    : EMAIL_REGEX.test(userEmail.trim());
  const reviewerValid = reviewerProfileName.trim().length >= 2;
  const phoneValid = TEN_DIGIT_PHONE_REGEX.test(cleanPhoneDigits);
  const cleanOrderId = orderId.trim();
  const orderIdValid =
    cleanOrderId.length >= 6 && /^[A-Za-z0-9-]+$/.test(cleanOrderId);
  const orderDateValid = orderDate.trim().length > 0;
  const amountValid =
    orderAmount.trim().length > 0 &&
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0;
  const mediatorValid = mediatorName.trim().length > 0;
  const screenshotValid =
    screenshotFile !== null &&
    screenshotUrl.trim().length > 0 &&
    !screenshotSizeError;

  const allFieldsValid =
    Boolean(activeProduct) &&
    emailValid &&
    reviewerValid &&
    phoneValid &&
    orderIdValid &&
    orderDateValid &&
    amountValid &&
    mediatorValid &&
    screenshotValid;

  const activeDealFee = effectiveQuote
    ? Math.max(0, effectiveQuote.quotedDealFee ?? 0)
    : (activeProduct?.dealModel ?? activeProduct?.adminEarningType) === 'COMMISSION'
      ? Math.max(0, activeProduct?.dealFee ?? checkoutProcessingFee)
      : 0;

  const activeNetRefund = effectiveQuote
    ? Math.max(0, (effectiveQuote.quotedOfferPrice ?? 0) - activeDealFee)
    : activeProduct
      ? getCommissionRefundDisplay(activeProduct, activeDealFee).netRefund
      : 0;

  const canSubmit = allFieldsValid && confirmed;

  const emailError =
    (touched.userEmail || submitAttempted) && !emailValid
      ? 'Enter a valid email address.'
      : undefined;

  const reviewerError =
    (touched.reviewerProfileName || submitAttempted) && !reviewerValid
      ? reviewerProfileName.trim().length === 0
        ? 'Reviewer profile name is required.'
        : 'Reviewer profile name must be at least 2 characters.'
      : undefined;

  const phoneError =
    (touched.whatsappNumber || submitAttempted) && !phoneValid
      ? 'Enter a valid 10-digit WhatsApp number.'
      : undefined;

  const orderIdError =
    (touched.orderId || submitAttempted) && !orderIdValid
      ? cleanOrderId.length === 0
        ? 'Order number is required.'
        : 'Order number must be at least 6 characters (letters, numbers, or hyphens).'
      : undefined;

  const orderDateError =
    (touched.orderDate || submitAttempted) && !orderDateValid
      ? 'Order date is required.'
      : undefined;

  const amountError =
    (touched.orderAmount || submitAttempted) && !amountValid
      ? 'Enter a valid order amount greater than ₹0.'
      : undefined;

  const mediatorError =
    (touched.mediatorName || submitAttempted) && !mediatorValid
      ? 'Please select an assigned mediator.'
      : undefined;

  const screenshotError =
    screenshotSizeError ??
    ((touched.screenshot || submitAttempted) && !screenshotUrl
      ? 'Order screenshot upload is required.'
      : undefined);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;
    setSubmitAttempted(true);
    setSubmitError(undefined);
    setTouched({
      userEmail: true,
      reviewerProfileName: true,
      whatsappNumber: true,
      orderId: true,
      orderDate: true,
      orderAmount: true,
      mediatorName: true,
      screenshot: true,
    });

    if (!activeProduct || !canSubmit || !screenshotFile) return;

    submitLockRef.current = true;
    setIsSubmitting(true);
    setUploadErrorToast(null);
    setPasteToast(null);

    try {
      const uploadScreenshot = await compressUploadImage(screenshotFile, {
        maxSizeMB: 0.5,
        maxWidthOrHeight: 1200,
        preferredMimeType: 'image/webp',
      });

      const formData = new FormData();
      formData.append('productId', activeProduct.id);
      if (effectiveQuote?.id) {
        formData.append('priceRequestId', effectiveQuote.id);
      }
      formData.append('orderId', cleanOrderId);
      formData.append('platformOrderId', cleanOrderId);
      if (userEmail.trim()) {
        formData.append('userEmail', userEmail.trim());
      }
      formData.append('reviewerProfileName', reviewerProfileName.trim());
      formData.append('whatsappNumber', cleanPhoneDigits);
      formData.append('orderDate', orderDate);
      formData.append('orderAmount', String(parsedAmount));
      formData.append('dealType', dealType);
      formData.append('mediatorName', mediatorName);
      formData.append(
        'screenshot',
        uploadScreenshot,
        uploadScreenshot.name || screenshotFile.name || 'screenshot.jpg',
      );
      if (replacingOrderId) {
        formData.append('replacingOrderId', replacingOrderId);
      }

      const matchedMediator = approvedMediators.find(
        (m) => m.name.toLowerCase() === mediatorName.trim().toLowerCase(),
      );
      const isSelfMediator =
        isMediator &&
        Boolean(session?.name) &&
        mediatorName.trim().toLowerCase() === session!.name.trim().toLowerCase();
      const targetMediatorId =
        matchedMediator?.id ?? (isSelfMediator ? session?.id : undefined);
      const currentLookupKey = `${activeProduct.id}:${mediatorName.trim()}`;
      let finalCommission =
        effectiveQuote && typeof effectiveQuote.quotedMediatorCommission === 'number'
          ? effectiveQuote.quotedMediatorCommission
          : isSelfMediator && typeof activeProduct.commissionAmount === 'number'
            ? activeProduct.commissionAmount
            : selectedMediatorCommission;
      if (
        !effectiveQuote &&
        !(isSelfMediator && typeof activeProduct.commissionAmount === 'number') &&
        resolvedCommissionKey !== currentLookupKey
      ) {
        finalCommission = await fetchMediatorCommissionLookup(activeProduct.id, {
          mediatorId: targetMediatorId,
          mediatorName: mediatorName.trim(),
        }).catch(() => 0);
      }
      if (targetMediatorId) {
        formData.append('mediatorId', targetMediatorId);
      }
      formData.append('mediatorCommission', String(finalCommission));
      if (activeDealFee > 0) {
        formData.append('dealFee', String(activeDealFee));
      }

      const record = await submitOrder(formData);
      void markAbandonedCartConverted(activeProduct.id).catch(() => {});
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      submitLockRef.current = false;
      setIsSubmitting(false);
      setSubmittedOrder(record);
      onSubmitted?.(
        record,
        "Order submitted. Don't forget the 20-hour window.",
      );
    } catch (err) {
      submitLockRef.current = false;
      setIsSubmitting(false);
      const isTimeout =
        err instanceof RequestTimeoutError ||
        (err instanceof ApiHttpError &&
          (err.status === 408 || err.status === 503 || err.status === 504)) ||
        (err instanceof Error &&
          /taking too long|timed?\s*out|timeout/i.test(err.message));

      if (isTimeout) {
        const timeoutMsg =
          'Upload timed out. Please check your internet connection or try a smaller image.';
        setUploadErrorToast(timeoutMsg);
        setSubmitError(timeoutMsg);
      } else {
        setSubmitError(
          err instanceof Error
            ? err.message
            : 'Failed to submit order. Please sign in and try again.',
        );
      }
    }
  };

  return (
    <>
      <BottomSheet
        open={isOpen}
        onClose={() => {
          if (!sampleOpen) onClose();
        }}
        title={
          submittedOrder
            ? 'Order Confirmation'
            : isMediator
              ? 'Place Order for User'
              : 'Order Submission'
        }
        variant={isDesktop ? 'modal' : 'sheet'}
      >
        {isOpen && !activeProduct && !submittedOrder && (
          <div className="flex flex-col gap-4 py-2" aria-busy="true" aria-label="Loading order form">
            <div className="flex items-center gap-3">
              <Skeleton variant="card" className="w-16 h-16 shrink-0" />
              <div className="flex flex-col gap-2 flex-1">
                <Skeleton variant="heading" />
                <Skeleton variant="text" />
              </div>
            </div>
            <Skeleton variant="text" />
            <Skeleton variant="text" />
            <Skeleton variant="pill" />
          </div>
        )}
        {activeProduct && !submittedOrder && (
          <form
            onSubmit={handleSubmit}
            noValidate
            className="sv-checkout-form flex flex-col gap-5 pt-1"
          >
            {!product && activeCatalog.length > 0 && (
              <div ref={pickerRef} className="sv-input-wrap sv-combobox">
                <label htmlFor="sv-mediator-product" className="sv-label text-ink">
                  Select Product *
                </label>
                <button
                  id="sv-mediator-product"
                  type="button"
                  role="combobox"
                  aria-expanded={productPickerOpen}
                  aria-controls="sv-mediator-product-listbox"
                  onClick={() => setProductPickerOpen((prev) => !prev)}
                  className="sv-combobox-trigger"
                >
                  <span className="sv-label font-medium text-ink truncate min-w-0">
                    {truncateProductName(activeProduct.name, 45)}
                  </span>
                  <span className="inline-flex items-center gap-2 shrink-0">
                    <span className="sv-label font-bold text-accent tabular-nums">
                      {getOptionPriceText(activeProduct)}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-ink-secondary transition-transform ${
                        productPickerOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </span>
                </button>

                {productPickerOpen && (
                  <div
                    id="sv-mediator-product-listbox"
                    role="listbox"
                    aria-label="Available deals"
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        setProductPickerOpen(false);
                      }
                    }}
                    className="sv-combobox-panel"
                  >
                    <div className="sv-combobox-search">
                      <Search
                        className="w-4 h-4 text-ink-tertiary shrink-0"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder="Search products..."
                        aria-label="Search products in dropdown"
                        className="sv-combobox-search-input"
                        autoFocus
                      />
                    </div>
                    <div className="sv-combobox-list">
                      {filteredCatalog.length === 0 ? (
                        <span className="sv-label text-ink-secondary px-3 py-2">
                          No matching products.
                        </span>
                      ) : (
                        filteredCatalog.map((item) => {
                          const isSelected = item.id === activeProduct.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => {
                                setSelectedProductId(item.id);
                                setDealType(
                                  item.dealType === 'rating' ? 'rating' : 'review',
                                );
                                setProductPickerOpen(false);
                                setProductSearch('');
                              }}
                              className={`sv-combobox-option ${
                                isSelected ? 'sv-combobox-option--selected' : ''
                              }`.trim()}
                            >
                              <span className="inline-flex items-center gap-2 min-w-0">
                                {isSelected && (
                                  <Check
                                    className="w-4 h-4 text-accent shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="sv-label font-medium text-ink truncate">
                                  {truncateProductName(item.name, 45)}
                                </span>
                              </span>
                              <span className="sv-label font-bold text-accent tabular-nums shrink-0">
                                {getOptionPriceText(item)}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Header Strip */}
            <div className="flex flex-col gap-3 pb-4 border-b border-line">
              <div className="flex items-center justify-between gap-3">
                <p className="sv-label text-ink-secondary m-0">
                  {isMediator
                    ? 'Place a verified escrow order on behalf of your user'
                    : 'Enter your verified purchase details below'}
                </p>
                <Chip tone="success" className="shrink-0">
                  <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Verified &amp; Secure</span>
                </Chip>
              </div>
              <div className="flex items-center gap-3 min-w-0">
                <div className="sv-checkout-thumb">
                  <img src={activeProduct.imageUrl} alt={activeProduct.name} />
                </div>
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="sv-label font-semibold text-ink truncate">
                    {activeProduct.name}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="sv-label font-semibold text-accent tabular-nums">
                      {effectiveQuote
                        ? `Your Private Offer: ${formatINR(effectiveQuote.quotedOfferPrice ?? 0)}`
                        : formatINR(
                            (activeProduct.dealModel ??
                              activeProduct.adminEarningType) === 'COMMISSION'
                              ? activeDealFee
                              : Math.max(
                                  0,
                                  activeProduct.actualPrice -
                                    activeProduct.offerPrice,
                                ),
                          )}
                    </span>
                    {(() => {
                      const linkInfo = inspectDealProductOrderUrl(activeProduct);
                      if (!linkInfo.url) return null;
                      return (
                        <a
                          href={linkInfo.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 sv-micro text-accent no-underline"
                        >
                          <span>Order link</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      );
                    })()}
                    {isMediator && (
                      <Chip tone="success">
                        Your Commission:{' '}
                        {formatINR(
                          effectiveQuote &&
                            typeof effectiveQuote.quotedMediatorCommission ===
                              'number'
                            ? effectiveQuote.quotedMediatorCommission
                            : typeof activeProduct.commissionAmount ===
                                  'number' &&
                                mediatorName.trim().toLowerCase() ===
                                  (session?.name ?? '').trim().toLowerCase()
                              ? activeProduct.commissionAmount
                              : selectedMediatorCommission,
                        )}
                      </Chip>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Prominent Platform Order Page Link */}
            {(() => {
              const linkInfo = inspectDealProductOrderUrl(activeProduct);
              if (!linkInfo.url) return null;
              const ctaText =
                linkInfo.mode === 'dp-link'
                  ? 'Open Amazon Product ↗'
                  : linkInfo.mode === 'exact-search'
                    ? 'Search exact product on Amazon ↗'
                    : `Open ${
                        activeProduct.sourcePlatform === 'flipkart'
                          ? 'Flipkart'
                          : activeProduct.sourcePlatform === 'amazon'
                            ? 'Amazon'
                            : 'Store'
                      } Order Page ↗`;
              return (
                <a
                  href={linkInfo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sv-btn sv-btn--secondary sv-btn--lg sv-btn--full no-underline"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{ctaText}</span>
                </a>
              );
            })()}

            {/* Review / Rating Instructions Callout */}
            {(hydratedInstructions || activeProduct.reviewInstructions) && (
              <div className="sv-instructions-card">
                <div className="flex items-center gap-2">
                  <FileText
                    className="w-4 h-4 text-accent shrink-0"
                    aria-hidden="true"
                  />
                  <span className="sv-micro text-ink-secondary">
                    REVIEW / RATING INSTRUCTIONS ({activeProduct.dealType.toUpperCase()})
                  </span>
                </div>
                <p className="sv-label text-ink m-0">
                  {hydratedInstructions || activeProduct.reviewInstructions}
                </p>
              </div>
            )}

            {/* Product Code (read-only auto-filled) */}
            <Input
              label="Product Code"
              value={activeProduct.id}
              readOnly
              aria-readonly="true"
            />

            {/* Top Row: Mandatory Reviewer Profile Name, Email, Single Mandatory 10-digit WhatsApp Number */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Input
                type="text"
                label="Reviewer Profile Name *"
                value={reviewerProfileName}
                onChange={(e) => setReviewerProfileName(e.target.value)}
                onBlur={() => markTouched('reviewerProfileName')}
                placeholder="Amazon/Flipkart profile name"
                error={reviewerError}
                required
              />
              <Input
                type="email"
                label={isMediator ? 'User Email (Optional)' : 'User Email *'}
                value={userEmail}
                onChange={(e) => setUserEmail(e.target.value)}
                onBlur={() => markTouched('userEmail')}
                placeholder="you@example.com"
                error={emailError}
                required={!isMediator}
              />
              <Input
                type="tel"
                label="WhatsApp Number *"
                value={whatsappNumber}
                onChange={(e) =>
                  setWhatsappNumber(e.target.value.replace(/\D/g, '').slice(0, 10))
                }
                onBlur={() => markTouched('whatsappNumber')}
                placeholder="10-digit WhatsApp number"
                error={phoneError}
                maxLength={10}
                required
              />
            </div>

            {/* Grid Row 2 (3 Columns Desktop, Stacked Mobile) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Input
                type="text"
                label="Order Number *"
                value={orderId}
                onChange={(e) => setOrderId(e.target.value)}
                onBlur={() => markTouched('orderId')}
                placeholder="e.g. 402-1234567-8901234"
                error={orderIdError}
                required
              />
              <Input
                type="date"
                label="Order Date *"
                value={orderDate}
                onChange={(e) => setOrderDate(e.target.value)}
                onBlur={() => markTouched('orderDate')}
                error={orderDateError}
                required
              />
              <Input
                type="number"
                min={1}
                step="any"
                label="Order Amount *"
                leftIcon={<span className="sv-label text-ink-secondary">₹</span>}
                value={orderAmount}
                onChange={(e) => setOrderAmount(e.target.value)}
                onBlur={() => markTouched('orderAmount')}
                placeholder="Actual amount paid"
                error={amountError}
                required
              />
            </div>

            {/* Deal Type: Two Selectable Tiles */}
            <div className="flex flex-col gap-2">
              <span className="sv-label text-ink">Deal Type *</span>
              <div className="grid grid-cols-2 gap-3">
                {(['review', 'rating'] as const).map((dt) => {
                  const selected = dealType === dt;
                  const disabled =
                    activeProduct.dealType !== 'both' &&
                    activeProduct.dealType !== dt;
                  return (
                    <button
                      key={dt}
                      type="button"
                      disabled={disabled}
                      onClick={() => setDealType(dt)}
                      aria-pressed={selected}
                      className={`sv-platform-tile ${
                        selected ? 'sv-platform-tile--selected' : ''
                      } ${disabled ? 'opacity-45 cursor-not-allowed' : ''}`.trim()}
                    >
                      <div className="flex flex-col gap-1 min-w-0">
                        <span className="sv-body font-semibold">
                          {dt === 'review' ? 'Review' : 'Rating'}
                        </span>
                        <span className="sv-micro text-ink-secondary">
                          {dt === 'review'
                            ? 'Written + photo feedback'
                            : 'Star rating submission'}
                        </span>
                      </div>
                      {selected && (
                        <Check
                          className="w-5 h-5 text-accent shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mediator Name Dropdown */}
            <div className="sv-input-wrap">
              <label htmlFor="sv-mediator-select" className="sv-label text-ink">
                Mediator Name *
              </label>
              <select
                id="sv-mediator-select"
                value={mediatorName}
                onChange={(e) => setMediatorName(e.target.value)}
                onBlur={() => markTouched('mediatorName')}
                aria-invalid={Boolean(mediatorError) || undefined}
                className={`sv-select ${
                  mediatorError ? 'sv-select--error' : ''
                }`.trim()}
                required
              >
                <option value="">Select a mediator</option>
                {approvedMediators.map((med) => (
                  <option key={med.id} value={med.name}>
                    {med.name}
                  </option>
                ))}
              </select>
              {mediatorError && (
                <span className="sv-label text-danger" role="alert">
                  {mediatorError}
                </span>
              )}
            </div>

            {/* Order Screenshot Upload + View Sample Pill */}
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="sv-label text-ink">
                  Order Screenshot (Desktop or Full screen only) *
                </span>
                <button
                  ref={sampleBtnRef}
                  type="button"
                  onClick={() => setSampleOpen(true)}
                  className="sv-sample-pill"
                >
                  <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>View Sample</span>
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
                tabIndex={-1}
                aria-hidden="true"
              />

              {screenshotUrl ? (
                <>
                  <div className="flex items-center justify-between gap-3 p-3 rounded-md bg-canvas border border-line">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="sv-admin-thumb sv-admin-thumb--lg">
                        <img src={screenshotUrl} alt="Uploaded order screenshot" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="sv-label font-medium text-ink truncate">
                          {screenshotName || 'order-screenshot.png'}
                        </span>
                        <span className="sv-micro text-success">
                          Ready for submission
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="sv-icon-btn shrink-0"
                      aria-label="Remove uploaded screenshot"
                      onClick={() => {
                        setScreenshotUrl('');
                        setScreenshotFile(null);
                        setScreenshotName('');
                        markTouched('screenshot');
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  <span className="sv-micro text-ink-tertiary">
                    <span className="hidden sm:inline">
                      or press Ctrl+V to paste a screenshot
                    </span>
                    <span className="sm:hidden">
                      Tap remove to upload another or paste from clipboard
                    </span>
                  </span>
                </>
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
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  aria-label="Upload order screenshot (max 10MB)"
                  className={`sv-dropzone ${dragOver ? 'sv-dropzone--active' : ''} ${
                    screenshotError ? 'sv-dropzone--error' : ''
                  }`.trim()}
                >
                  <ImagePlus
                    className="w-6 h-6 text-ink-secondary"
                    aria-hidden="true"
                  />
                  <span className="sv-label font-medium text-ink text-center">
                    <span className="hidden sm:inline">
                      Drop screenshot here, tap to browse, or press Ctrl+V to paste.
                    </span>
                    <span className="sm:hidden">
                      Tap to upload or paste from clipboard
                    </span>
                  </span>
                  <span className="sv-micro text-ink-tertiary">
                    PNG, JPG, or WebP (auto-compressed for fast upload)
                  </span>
                </div>
              )}

              {screenshotError && (
                <span className="sv-label text-danger" role="alert">
                  {screenshotError}
                </span>
              )}
            </div>

            {/* Confirmation Checkbox */}
            <label className="sv-checkbox-row">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="sv-checkbox-input"
              />
              <span className="sv-label text-ink">
                I confirm that all provided information, Order ID, and screenshots
                are authentic and accurate.
              </span>
            </label>

            {/* The 20-Hour Rule Warning Card */}
            <DeadlineNotice
              countdown={formatRemainingHms(deadlineEpoch - nowEpoch)}
            />

            {activeDealFee > 0 && (
              <div className="sv-deadline-card flex items-start gap-3" role="note">
                <Clock
                  className="w-5 h-5 text-warning shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <p className="sv-label text-ink m-0">
                  Note: A Deal Processing Fee of {formatINR(activeDealFee)}{' '}
                  applies to this order. Your net refund will be{' '}
                  <strong className="font-semibold text-accent tabular-nums">
                    {formatINR(activeNetRefund)}
                  </strong>
                  .
                </p>
              </div>
            )}

            {/* Full-width Primary Submit CTA */}
            {submitError && (
              <span className="sv-label text-danger" role="alert">
                {submitError}
              </span>
            )}
            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={isSubmitting}
              disabled={!canSubmit || isSubmitting}
              className="sv-btn-lift"
            >
              {isSubmitting
                ? 'Uploading screenshot... Please wait.'
                : 'Submit Order Form →'}
            </Button>

            {/* SSL Footer Micro Text */}
            <div className="flex items-center gap-2 sv-micro text-ink-secondary">
              <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>SSL Encrypted • Fast &amp; Verified Submission</span>
            </div>
          </form>
        )}

        {activeProduct && submittedOrder && (
          <div className="sv-content-crossfade flex flex-col gap-6 pt-2">
            <div className="flex flex-col items-center gap-3 text-left sm:text-center">
              <CheckCircle2 className="sv-success-icon" aria-hidden="true" />
              <h3 className="sv-h1 text-ink m-0">Order submitted.</h3>
              <p className="sv-body text-ink-secondary m-0">
                Order #{submittedOrder.orderId} (
                {formatINR(submittedOrder.orderAmount)}) assigned to mediator{' '}
                {submittedOrder.mediatorName} is pending verification.
              </p>
            </div>

            <DeadlineNotice />

            <span className="sv-label text-ink-secondary text-left sm:text-center">
              Submission window closes: {formatDeadlineStamp(submittedOrder.deadline)}
            </span>

            <div className="flex flex-col gap-3">
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  onClick={() => {
                    onClose();
                    navigate(isMediator ? '/mediator/queue' : '/user/orders');
                  }}
                >
                  {isMediator ? 'View in Queue' : 'View in Order History'}
                </Button>
              <Button variant="ghost" fullWidth onClick={onClose}>
                Back to shop
              </Button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Valid Screenshot Sample Sheet */}
      <div className="sv-sheet-topmost">
        <BottomSheet
          open={sampleOpen}
          onClose={() => setSampleOpen(false)}
          title="Valid Order Screenshot Sample"
          triggerRef={sampleBtnRef}
          variant={isDesktop ? 'modal' : 'sheet'}
        >
          <div className="flex flex-col gap-4">
            <p className="sv-label text-ink-secondary m-0">
              Capture the full order summary showing the Order ID, item details,
              order date, and total price clearly.
            </p>
            <img
              src="/samples/order-sample.jpg"
              alt="Valid desktop and mobile full-screen order confirmation screenshot examples from Flipkart and Amazon"
              className="sv-sample-img"
            />
            <Button
              variant="secondary"
              fullWidth
              onClick={() => setSampleOpen(false)}
            >
              Got it
            </Button>
          </div>
        </BottomSheet>
      </div>

      <Toast
        message={uploadErrorToast}
        tone="danger"
        onDismiss={() => setUploadErrorToast(null)}
      />
      <Toast
        message={pasteToast}
        tone="success"
        durationMs={1500}
        onDismiss={() => setPasteToast(null)}
      />
    </>
  );
}
