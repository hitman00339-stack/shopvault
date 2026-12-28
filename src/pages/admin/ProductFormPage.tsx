import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, Copy, ImagePlus, Minus, Plus } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ProductCard } from '../../components/shop/ProductCard';
import { FixedProductCard } from '../../components/shop/FixedProductCard';
import { RequestPriceCard } from '../../components/shop/RequestPriceCard';
import { Button, Card, Chip, Input, Toast } from '../../components/ui';
import { useCategories } from '../../hooks/useCategories';
import { compressUploadImage } from '../../lib/imageCompression';
import {
  extractAmazonAsin,
  inspectDealProductOrderUrl,
  normalizeAmazonAsin,
} from '../../lib/dealProductUrl';
import { isAllowedImageMime, useImagePaste } from '../../hooks/useImagePaste';
import {
  DEFAULT_PRODUCT_IMAGE,
  type Brand,
  type CatalogType,
  type DealCategory,
  type DealModel,
  type PricingMode,
  type Product,
  type ProductDealType,
  type ProductStatus,
  type SourcePlatform,
} from '../../data/products';
import {
  createProduct,
  fetchBrands,
  fetchProductById,
  resolveAmazonLink,
  updateProduct,
  uploadProductImage,
} from '../../lib/api';

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

const DEAL_TYPES: { id: ProductDealType; label: string; caption: string }[] = [
  { id: 'review', label: 'Review', caption: 'Detailed review required' },
  { id: 'rating', label: 'Rating', caption: 'Star rating required' },
  { id: 'both', label: 'Both', caption: 'Review or rating eligible' },
];

const DEAL_CATEGORIES: { id: DealCategory; label: string }[] = [
  { id: 'STANDARD', label: 'Standard' },
  { id: 'EXCHANGE', label: 'Exchange' },
  { id: 'EMPTY_BOX', label: 'Empty Box' },
];

function toDateTimeLocalValue(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ProductFormPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const initialTypeParam = (searchParams.get('type') ?? '').trim().toUpperCase();
  const initialCatalogType: CatalogType =
    initialTypeParam === 'FIXED' ? 'FIXED' : 'NORMAL';

  const { categories: dynamicCategories } = useCategories();
  const [brands, setBrands] = useState<Brand[]>([]);
  const [existing, setExisting] = useState<Product | undefined>(undefined);
  const isEdit = Boolean(id);

  const [name, setName] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageError, setImageError] = useState<string | undefined>();
  const [uploadingImage, setUploadingImage] = useState(false);
  const [platform, setPlatform] = useState<SourcePlatform>('amazon');
  const [sourceUrl, setSourceUrl] = useState('');
  const [amazonAsin, setAmazonAsin] = useState('');
  const [resolvingLink, setResolvingLink] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [brandId, setBrandId] = useState('');
  const [pricingMode, setPricingMode] = useState<PricingMode>('FIXED');
  const [catalogType, setCatalogType] = useState<CatalogType>(initialCatalogType);
  const [description, setDescription] = useState('');
  const [dealType, setDealType] = useState<ProductDealType>('review');
  const [dealCategory, setDealCategory] = useState<DealCategory>('STANDARD');
  const [category, setCategory] = useState<string>('Electronics');
  const [reviewInstructions, setReviewInstructions] = useState('');
  const [available, setAvailable] = useState(10);
  const [actualPrice, setActualPrice] = useState('');
  const [offerPrice, setOfferPrice] = useState('');
  const [dealModel, setDealModel] = useState<DealModel>('MARGIN');
  const [sellerCommission, setSellerCommission] = useState('');
  const [sellerDealAmount, setSellerDealAmount] = useState('');
  const [dealFee, setDealFee] = useState('');
  const [dealEndsAt, setDealEndsAt] = useState('');
  const [isVisible, setIsVisible] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | undefined>();
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('danger');
  const [toastDurationMs, setToastDurationMs] = useState(4000);
  const [dragOver, setDragOver] = useState(false);
  const [copiedOrderUrl, setCopiedOrderUrl] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchBrands().catch(() => []),
      id ? fetchProductById(id).catch(() => null) : Promise.resolve(null),
    ]).then(([brandList, found]) => {
      if (!active) return;
      setBrands(brandList);
      if (found) {
        setExisting(found);
        setName(found.name);
        setImageUrl(found.imageUrl);
        setPlatform(found.sourcePlatform || 'amazon');
        setSourceUrl(found.sourceUrl ?? '');
        setAmazonAsin(found.amazonAsin ?? '');
        setBrandId(found.brandId ?? '');
        const resolvedCatalogType: CatalogType =
          found.catalogType === 'FIXED' ? 'FIXED' : 'NORMAL';
        setCatalogType(resolvedCatalogType);
        setPricingMode(
          found.pricingMode === 'REQUEST' ? 'REQUEST' : 'FIXED',
        );
        setDescription(found.description ?? '');
        setDealType(found.dealType);
        setDealCategory(
          found.dealCategory === 'EXCHANGE' || found.dealCategory === 'EMPTY_BOX'
            ? found.dealCategory
            : 'STANDARD',
        );
        setCategory(found.category?.trim() || 'Electronics');
        setReviewInstructions(found.reviewInstructions ?? '');
        setAvailable(found.available);
        setActualPrice(
          resolvedCatalogType === 'FIXED' && (!found.actualPrice || found.actualPrice <= 0)
            ? ''
            : String(found.actualPrice ?? 0),
        );
        setOfferPrice(
          resolvedCatalogType === 'FIXED' && (!found.offerPrice || found.offerPrice <= 0)
            ? ''
            : String(found.offerPrice ?? 0),
        );
        const resolvedModel: DealModel =
          found.dealModel === 'COMMISSION' || found.adminEarningType === 'COMMISSION'
            ? 'COMMISSION'
            : 'MARGIN';
        setDealModel(resolvedModel);
        setSellerCommission(String(found.sellerCommission ?? 0));
        setSellerDealAmount(String(found.sellerDealAmount ?? 0));
        setDealFee(String(found.dealFee ?? 0));
        setDealEndsAt(toDateTimeLocalValue(found.dealEndsAt));
        setIsVisible(found.isVisible !== false);
      } else if (brandList.length > 0) {
        setBrandId((prev) => prev || brandList[0].id);
      }
    });
    return () => {
      active = false;
    };
  }, [id]);

  const mrpNum = Number(actualPrice);
  const offerNum = Number(offerPrice || 0);
  const sellerCommissionNum = Number(sellerCommission || 0);
  const sellerDealAmountNum = Number(sellerDealAmount || 0);
  const dealFeeNum = Number(dealFee || 0);

  const nameError =
    submitted && name.trim().length === 0
      ? 'Product name is required.'
      : name.length > 200
        ? 'Maximum 200 characters allowed.'
        : undefined;

  const isValidSourceUrl = (rawUrl: string, selectedPlatform: SourcePlatform): boolean => {
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (selectedPlatform === 'amazon') {
        return (
          host === 'amzn.in' ||
          host.endsWith('.amzn.in') ||
          host === 'amzn.to' ||
          host.endsWith('.amzn.to') ||
          host === 'amazon.in' ||
          host.endsWith('.amazon.in') ||
          host === 'amazon.com' ||
          host.endsWith('.amazon.com') ||
          host.includes('amazon.')
        );
      }
      return host.includes('flipkart.') || host === 'fkrt.it' || host.endsWith('.fkrt.it');
    } catch {
      return false;
    }
  };

  const isFixedCatalog = catalogType === 'FIXED';
  const isNormalRequestMode = !isFixedCatalog && pricingMode === 'REQUEST';
  const isFixedRequestMode = isFixedCatalog && pricingMode === 'REQUEST';
  const isRequestMode = isNormalRequestMode;

  const urlValid = isFixedCatalog ? true : isValidSourceUrl(sourceUrl, platform);
  const urlError =
    !isFixedCatalog &&
    (submitted || sourceUrl.trim().length > 0) &&
    !urlValid
      ? 'URL must be a valid Amazon or Flipkart link (e.g., amazon.in, amzn.in, flipkart.com)'
      : undefined;

  const fixedSellingPriceError =
    isFixedCatalog &&
    !isFixedRequestMode &&
    submitted &&
    (offerPrice.trim().length === 0 ||
      !Number.isFinite(offerNum) ||
      offerNum <= 0)
      ? 'Enter a valid selling price greater than ₹0.'
      : undefined;

  const fixedMrpError =
    isFixedCatalog &&
    !isFixedRequestMode &&
    actualPrice.trim().length > 0 &&
    (!Number.isFinite(mrpNum) || mrpNum < 0)
      ? 'Compare-at MRP cannot be negative.'
      : undefined;

  const brandError =
    !isFixedCatalog && !isRequestMode && submitted && !brandId
      ? 'Please select an internal brand.'
      : undefined;

  const instructionsError =
    !isFixedCatalog && !isRequestMode && submitted && reviewInstructions.trim().length === 0
      ? 'Review instructions are required.'
      : undefined;

  const mrpError =
    !isFixedCatalog &&
    !isRequestMode &&
    submitted &&
    (!Number.isFinite(mrpNum) || mrpNum <= 0)
      ? 'Enter a valid MRP greater than ₹0.'
      : undefined;

  const offerError =
    !isFixedCatalog &&
    !isRequestMode &&
    dealModel === 'MARGIN' &&
    (submitted || (offerPrice.trim().length > 0 && actualPrice.trim().length > 0)) &&
    (!Number.isFinite(offerNum) || offerNum < 0 || (mrpNum > 0 && offerNum >= mrpNum))
      ? 'User cashback must be ₹0 or more and strictly less than MRP.'
      : undefined;

  const sellerCommissionError =
    !isFixedCatalog &&
    !isRequestMode &&
    dealModel === 'COMMISSION' &&
    submitted &&
    (sellerCommission.trim().length === 0 ||
      !Number.isFinite(sellerCommissionNum) ||
      sellerCommissionNum < 0)
      ? 'Enter a valid seller commission (₹0 or greater).'
      : undefined;

  const sellerDealAmountError =
    !isFixedCatalog &&
    !isRequestMode &&
    dealModel === 'MARGIN' &&
    submitted &&
    (sellerDealAmount.trim().length === 0 ||
      !Number.isFinite(sellerDealAmountNum) ||
      sellerDealAmountNum < 0)
      ? 'Enter a valid seller deal amount (₹0 or greater).'
      : undefined;

  const dealFeeError =
    !isFixedCatalog &&
    !isRequestMode &&
    dealModel === 'COMMISSION' &&
    submitted &&
    dealFee.trim().length > 0 &&
    (!Number.isFinite(dealFeeNum) || dealFeeNum < 0)
      ? 'Deal fee cannot be negative.'
      : undefined;

  const handleImageFile = async (
    file: File | undefined,
    source: 'picker' | 'drop' | 'paste' = 'picker',
  ) => {
    if (!file || uploadingImage) return;
    if (!isAllowedImageMime(file.type)) {
      setImageError('Please select a PNG, JPG, or WebP image.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES * 3) {
      const oversizeMsg = 'Original file exceeds 9MB. Please select a smaller image.';
      setImageError(oversizeMsg);
      setToastTone('danger');
      setToastDurationMs(4000);
      setToast(oversizeMsg);
      return;
    }

    setImageError(undefined);
    if (source === 'paste') {
      setToastTone('success');
      setToastDurationMs(1500);
      setToast('Screenshot pasted');
    }
    setUploadingImage(true);
    try {
      const compressed = await compressUploadImage(file, {
        maxSizeMB: 0.5,
        maxWidthOrHeight: 1200,
        preferredMimeType: 'image/webp',
      });
      const uploadedUrl = await uploadProductImage(compressed);
      setImageUrl(uploadedUrl);
      setToastTone('success');
      setToastDurationMs(4000);
      setToast('Product image compressed and uploaded to storage.');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to upload compressed product image.';
      setImageError(msg);
      setToastTone('danger');
      setToastDurationMs(4000);
      setToast(msg);
    } finally {
      setUploadingImage(false);
    }
  };

  const handleImageSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    try {
      await handleImageFile(file, 'picker');
    } finally {
      e.target.value = '';
    }
  };

  const handleImageDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    void handleImageFile(e.dataTransfer.files?.[0], 'drop');
  };

  useImagePaste(
    (file) => {
      void handleImageFile(file, 'paste');
    },
    { enabled: !uploadingImage && !saving },
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || uploadingImage) return;
    setSubmitted(true);
    setSubmitError(undefined);

    const hasName = name.trim().length > 0 && name.length <= 200;
    if (isFixedCatalog) {
      const hasFixedPrices =
        isFixedRequestMode ||
        (offerPrice.trim().length > 0 &&
          Number.isFinite(offerNum) &&
          offerNum > 0 &&
          (!actualPrice.trim() || (Number.isFinite(mrpNum) && mrpNum >= 0)));
      if (!hasName || !hasFixedPrices || Boolean(imageError)) {
        return;
      }
    } else {
      const hasPrices =
        isRequestMode ||
        (Number.isFinite(mrpNum) &&
          mrpNum > 0 &&
          (dealModel === 'COMMISSION' ||
            (offerPrice.trim().length > 0 &&
              Number.isFinite(offerNum) &&
              offerNum >= 0 &&
              offerNum < mrpNum)));
      const hasBrand = isRequestMode || Boolean(brandId);
      const hasInstructions =
        isRequestMode || reviewInstructions.trim().length > 0;
      const hasModelFinance =
        isRequestMode ||
        (dealModel === 'COMMISSION'
          ? sellerCommission.trim().length > 0 &&
            Number.isFinite(sellerCommissionNum) &&
            sellerCommissionNum >= 0
          : sellerDealAmount.trim().length > 0 &&
            Number.isFinite(sellerDealAmountNum) &&
            sellerDealAmountNum >= 0);

      if (
        !hasName ||
        !urlValid ||
        !hasPrices ||
        !hasBrand ||
        !hasInstructions ||
        !hasModelFinance ||
        Boolean(dealFeeError) ||
        Boolean(imageError)
      ) {
        return;
      }
    }

    const resolvedStatus: ProductStatus =
      available <= 0 ? 'sold_out' : existing?.status === 'paused' ? 'paused' : 'active';

    const payload = isFixedCatalog
      ? {
          name: name.trim(),
          imageUrl: imageUrl || DEFAULT_PRODUCT_IMAGE,
          category: category.trim() || 'Electronics',
          description: description.trim(),
          sourcePlatform: '' as const,
          sourceUrl: '',
          amazonAsin: null,
          available,
          pricingMode: (isFixedRequestMode ? 'REQUEST' : 'FIXED') as PricingMode,
          catalogType: 'FIXED' as const,
          actualPrice: isFixedRequestMode
            ? 0
            : actualPrice.trim().length > 0 &&
                Number.isFinite(mrpNum) &&
                mrpNum > 0
              ? mrpNum
              : 0,
          offerPrice: isFixedRequestMode ? 0 : Math.max(0, offerNum),
          status: resolvedStatus,
          isVisible,
          dealEndsAt: null,
          brandId: null,
          dealType: 'rating' as const,
          dealCategory: 'STANDARD' as const,
          reviewInstructions: '',
          dealModel: 'COMMISSION' as const,
          sellerCommission: 0,
          sellerDealAmount: 0,
          dealFee: 0,
          adminProfit: 0,
          adminEarningType: 'COMMISSION' as const,
        }
      : {
          name: name.trim(),
          imageUrl: imageUrl || DEFAULT_PRODUCT_IMAGE,
          sourcePlatform: platform,
          sourceUrl: sourceUrl.trim(),
          amazonAsin: normalizeAmazonAsin(amazonAsin),
          available,
          pricingMode,
          catalogType: 'NORMAL' as const,
          actualPrice: isRequestMode ? 0 : mrpNum,
          offerPrice: isRequestMode
            ? 0
            : dealModel === 'COMMISSION'
              ? 0
              : Math.max(0, offerNum),
          status: resolvedStatus,
          isVisible,
          dealEndsAt: dealEndsAt ? new Date(dealEndsAt).toISOString() : null,
          brandId: brandId || null,
          dealType,
          dealCategory,
          category: category.trim() || 'Electronics',
          reviewInstructions:
            reviewInstructions.trim() ||
            'Submit a 5-star review or rating as instructed.',
          dealModel,
          sellerCommission:
            !isRequestMode && dealModel === 'COMMISSION'
              ? Math.max(0, sellerCommissionNum)
              : 0,
          sellerDealAmount:
            !isRequestMode && dealModel === 'MARGIN'
              ? Math.max(0, sellerDealAmountNum)
              : 0,
          dealFee:
            !isRequestMode && dealModel === 'COMMISSION'
              ? Math.max(0, dealFeeNum)
              : 0,
          adminProfit: isRequestMode
            ? 0
            : dealModel === 'COMMISSION'
              ? Math.max(0, sellerCommissionNum) + Math.max(0, dealFeeNum)
              : Math.max(0, sellerDealAmountNum) - Math.max(0, offerNum),
          adminEarningType: dealModel,
        };

    setSaving(true);
    try {
      if (isEdit && id) {
        await updateProduct(id, payload);
      } else {
        await createProduct(payload);
      }
      navigate('/admin/products', {
        state: { toast: isEdit ? 'Product updated.' : 'Product added to shop.' },
      });
    } catch (err) {
      const detail =
        err instanceof Error
          ? err.message
          : 'Failed to save product. Please check your connection and try again.';
      setSubmitError(detail);
      setToastTone('danger');
      setToast(
        'Failed to save product. Please check your connection and try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  const previewProduct: Product = {
    id: existing?.id ?? 'preview-product',
    name: name.trim() || 'Sample Product Title',
    imageUrl: imageUrl || DEFAULT_PRODUCT_IMAGE,
    description: description.trim(),
    sourcePlatform: isFixedCatalog ? '' : platform,
    sourceUrl: isFixedCatalog ? '' : sourceUrl.trim() || 'https://www.amazon.in/',
    amazonAsin: isFixedCatalog ? null : normalizeAmazonAsin(amazonAsin),
    available,
    actualPrice: isFixedCatalog
      ? Number.isFinite(mrpNum) && mrpNum > 0
        ? mrpNum
        : 0
      : mrpNum > 0
        ? mrpNum
        : 9999,
    offerPrice: isFixedCatalog
      ? isFixedRequestMode
        ? 0
        : Number.isFinite(offerNum) && offerNum > 0
          ? offerNum
          : 999
      : dealModel === 'COMMISSION'
        ? 0
        : offerNum > 0 && offerNum < (mrpNum > 0 ? mrpNum : 9999)
          ? offerNum
          : mrpNum > 0
            ? 0
            : 6999,
    status: available <= 0 ? 'sold_out' : 'active',
    isVisible,
    dealEndsAt: isFixedCatalog
      ? null
      : dealEndsAt
        ? new Date(dealEndsAt).toISOString()
        : null,
    brandId: isFixedCatalog ? null : brandId || brands[0]?.id || '',
    dealType: isFixedCatalog ? 'rating' : dealType,
    dealCategory: isFixedCatalog ? 'STANDARD' : dealCategory,
    category: category.trim() || 'Electronics',
    reviewInstructions: isFixedCatalog
      ? ''
      : reviewInstructions.trim() || 'Submit verified feedback after delivery.',
    dealModel: isFixedCatalog ? 'COMMISSION' : dealModel,
    sellerCommission:
      !isFixedCatalog && dealModel === 'COMMISSION'
        ? Math.max(0, sellerCommissionNum)
        : 0,
    sellerDealAmount:
      !isFixedCatalog && dealModel === 'MARGIN'
        ? Math.max(0, sellerDealAmountNum)
        : 0,
    dealFee:
      !isFixedCatalog && !isRequestMode && dealModel === 'COMMISSION'
        ? Math.max(0, dealFeeNum)
        : 0,
    adminEarningType: isFixedCatalog ? 'COMMISSION' : dealModel,
    pricingMode,
    catalogType,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  return (
    <AppShell
      variant="admin"
      title={isEdit ? 'Edit Product' : 'Add Product'}
    >
      <div className="flex flex-col gap-6">
        <div>
          <Link
            to="/admin/products"
            className="sv-btn sv-btn--ghost inline-flex items-center gap-2 px-0"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Products</span>
          </Link>
        </div>

        <header className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="sv-h1 text-ink">
              {isEdit ? 'Edit Product' : 'Add Product'}
            </h1>
            <Chip tone={catalogType === 'FIXED' ? 'purple' : 'neutral'}>
              {isEdit ? 'Editing: ' : 'Adding: '}
              {catalogType === 'FIXED' ? 'Fixed Product' : 'Normal Product'}
            </Chip>
          </div>
          <p className="sv-body text-ink-secondary m-0">
            {isFixedCatalog
              ? 'Direct-order ShopVault catalog item. Customers buy straight on the website — no review links, brands, or escrow form.'
              : 'Configure hidden internal brand, deal type, review instructions, and INR offer pricing.'}
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Form */}
          <form
            onSubmit={handleSubmit}
            noValidate
            className="lg:col-span-7 flex flex-col gap-5"
          >
            {/* Image Upload (Compressed & Stored on Supabase Storage) */}
            <div className="flex flex-col gap-2">
              <span className="sv-label text-ink">
                Product image (auto-compressed WebP, max 2MB storage)
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageSelect}
                className="hidden"
                tabIndex={-1}
                aria-hidden="true"
              />
              {imageUrl ? (
                <>
                  <Card className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="sv-admin-thumb sv-admin-thumb--lg">
                        <img src={imageUrl} alt="Product preview" />
                      </div>
                      <span className="sv-label text-ink-secondary truncate">
                        {uploadingImage
                          ? 'Compressing & uploading image...'
                          : 'Image ready in storage'}
                      </span>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={uploadingImage}
                      disabled={uploadingImage}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Replace
                    </Button>
                  </Card>
                  <span className="sv-micro text-ink-tertiary">
                    <span className="hidden sm:inline">
                      or press Ctrl+V to paste a screenshot
                    </span>
                    <span className="sm:hidden">
                      Tap Replace or paste from clipboard
                    </span>
                  </span>
                </>
              ) : (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (!uploadingImage) fileInputRef.current?.click();
                  }}
                  onKeyDown={(e) => {
                    if (
                      !uploadingImage &&
                      (e.key === 'Enter' || e.key === ' ')
                    ) {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleImageDrop}
                  aria-label="Upload product image"
                  className={`sv-dropzone ${dragOver ? 'sv-dropzone--active' : ''} ${
                    imageError ? 'sv-dropzone--error' : ''
                  }`.trim()}
                >
                  <ImagePlus className="w-6 h-6 text-ink-secondary" aria-hidden="true" />
                  <span className="sv-label text-ink">
                    {uploadingImage ? 'Compressing & uploading...' : 'Add image'}
                  </span>
                  <span className="sv-micro text-ink-tertiary text-center">
                    <span className="hidden sm:inline">
                      Click to upload, drag &amp; drop, or press Ctrl+V to paste.
                    </span>
                    <span className="sm:hidden">
                      Tap to upload or paste from clipboard
                    </span>
                  </span>
                  <span className="sv-micro text-ink-tertiary">
                    PNG, JPG or WebP (compressed to WebP before upload)
                  </span>
                </div>
              )}
              {imageError && (
                <span className="sv-label text-danger" role="alert">
                  {imageError}
                </span>
              )}
            </div>

            {/* Name */}
            <Input
              size="lg"
              label="Product name"
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Sony WH-1000XM5 Wireless Headphones"
              error={nameError}
              required
            />

            {/* Internal Brand Select (Hidden on Fixed Products and User Cards) */}
            {!isFixedCatalog && (
              <div className="sv-input-wrap">
                <label htmlFor="sv-product-brand" className="sv-label text-ink">
                  Brand (internal only — hidden from user cards)
                </label>
                <select
                  id="sv-product-brand"
                  value={brandId}
                  onChange={(e) => setBrandId(e.target.value)}
                  className={`sv-select ${brandError ? 'sv-select--error' : ''}`.trim()}
                  required={!isRequestMode}
                >
                  <option value="">Select brand</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                {brandError && (
                  <span className="sv-label text-danger" role="alert">
                    {brandError}
                  </span>
                )}
              </div>
            )}

            {/* Product Category Input + Suggestions */}
            <div className="flex flex-col gap-2">
              <Input
                size="lg"
                label="Category"
                value={category}
                maxLength={60}
                list="sv-product-categories-datalist"
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Electronics, Fashion, Home Decor, Storage & Organizers..."
                required
              />
              <datalist id="sv-product-categories-datalist">
                {dynamicCategories.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
              <div
                role="group"
                aria-label="Category suggestions"
                className="sv-filter-strip"
              >
                {dynamicCategories.map((cat) => {
                  const active =
                    category.trim().toLowerCase() === cat.toLowerCase();
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      aria-pressed={active}
                      className={`sv-category-pill ${
                        active ? 'sv-category-pill--active' : ''
                      }`.trim()}
                    >
                      <span>{cat}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {isFixedCatalog ? (
              <>
                {/* Selling Price & Optional MRP */}
                {!isFixedRequestMode && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Input
                      size="lg"
                      type="number"
                      min={1}
                      label="Selling Price (₹)"
                      leftIcon={<span className="sv-label text-ink-secondary">₹</span>}
                      value={offerPrice}
                      onChange={(e) => setOfferPrice(e.target.value)}
                      placeholder="e.g. 499"
                      error={fixedSellingPriceError}
                      required
                    />
                    <Input
                      size="lg"
                      type="number"
                      min={0}
                      label="MRP / Compare-at Price (₹) (Optional)"
                      leftIcon={<span className="sv-label text-ink-secondary">₹</span>}
                      value={actualPrice}
                      onChange={(e) => setActualPrice(e.target.value)}
                      placeholder="e.g. 799"
                      error={fixedMrpError}
                    />
                  </div>
                )}

                {/* Product Details / Description */}
                <div className="flex flex-col gap-2">
                  <label htmlFor="sv-fixed-description" className="sv-label text-ink">
                    Product Details / Description
                  </label>
                  <textarea
                    id="sv-fixed-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Material, dimensions, highlights, care instructions, or pack contents shown on the catalog product view..."
                    className="sv-textarea"
                  />
                </div>
              </>
            ) : (
              <>
                {/* Source Platform Tiles */}
                <div className="flex flex-col gap-2">
                  <span className="sv-label text-ink">Source platform</span>
                  <div className="grid grid-cols-2 gap-3">
                    {(['amazon', 'flipkart'] as const).map((p) => {
                      const selected = platform === p;
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPlatform(p)}
                          aria-pressed={selected}
                          className={`sv-platform-tile ${
                            selected ? 'sv-platform-tile--selected' : ''
                          }`.trim()}
                        >
                          <span className="sv-h2">
                            {p === 'amazon' ? 'Amazon' : 'Flipkart'}
                          </span>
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

                {/* Deal Type Tiles */}
                <div className="flex flex-col gap-2">
                  <span className="sv-label text-ink">Deal Type</span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {DEAL_TYPES.map((dt) => {
                      const selected = dealType === dt.id;
                      return (
                        <button
                          key={dt.id}
                          type="button"
                          onClick={() => setDealType(dt.id)}
                          aria-pressed={selected}
                          className={`sv-platform-tile ${
                            selected ? 'sv-platform-tile--selected' : ''
                          }`.trim()}
                        >
                          <div className="flex flex-col gap-1 min-w-0">
                            <span className="sv-body font-semibold">{dt.label}</span>
                            <span className="sv-micro text-ink-secondary">
                              {dt.caption}
                            </span>
                          </div>
                          {selected && (
                            <Check
                              className="w-4 h-4 text-accent shrink-0"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Deal Category Pill Selector (Standard / Exchange / Empty Box) */}
                <div className="flex flex-col gap-2">
                  <span className="sv-label text-ink">Deal Category</span>
                  <div
                    role="group"
                    aria-label="Deal category"
                    className="sv-segmented-control"
                  >
                    <span
                      aria-hidden="true"
                      className="sv-segmented-slider"
                      style={{
                        width: 'calc((100% - var(--space-8)) / 3)',
                        transform: `translateX(${
                          DEAL_CATEGORIES.findIndex((c) => c.id === dealCategory) * 100
                        }%)`,
                      }}
                    />
                    {DEAL_CATEGORIES.map((cat) => {
                      const selected = dealCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setDealCategory(cat.id)}
                          aria-pressed={selected}
                          className={`sv-segmented-option ${
                            selected ? 'sv-segmented-option--active' : ''
                          }`.trim()}
                        >
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Review Instructions */}
                <div className="flex flex-col gap-2">
                  <label htmlFor="sv-review-instructions" className="sv-label text-ink">
                    Review Instructions
                  </label>
                  <textarea
                    id="sv-review-instructions"
                    value={reviewInstructions}
                    onChange={(e) => setReviewInstructions(e.target.value)}
                    placeholder="Instructions displayed to shoppers before submitting their review or rating..."
                    aria-invalid={Boolean(instructionsError) || undefined}
                    className={`sv-textarea ${
                      instructionsError ? 'sv-select--error' : ''
                    }`.trim()}
                    required={!isRequestMode}
                  />
                  {instructionsError && (
                    <span className="sv-label text-danger" role="alert">
                      {instructionsError}
                    </span>
                  )}
                </div>

                {/* Source URL */}
                <div className="flex flex-col gap-2">
                  <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                    <div className="flex-1 min-w-0">
                      <Input
                        size="lg"
                        label="Source product & order URL"
                        value={sourceUrl}
                        onChange={(e) => {
                          const next = e.target.value;
                          setSourceUrl(next);
                          setResolveError(null);
                          const direct = extractAmazonAsin(next);
                          if (direct) {
                            setAmazonAsin(direct.asin);
                          } else if (next.trim() !== sourceUrl.trim()) {
                            setAmazonAsin('');
                          }
                        }}
                        onBlur={() => {
                          const trimmed = sourceUrl.trim();
                          if (
                            !trimmed ||
                            platform !== 'amazon' ||
                            extractAmazonAsin(trimmed) ||
                            normalizeAmazonAsin(amazonAsin) ||
                            resolvingLink
                          ) {
                            return;
                          }
                          if (!/amzn\.(?:in|to)|amazon\./i.test(trimmed)) return;
                          setResolvingLink(true);
                          setResolveError(null);
                          void resolveAmazonLink(trimmed)
                            .then((res) => {
                              setAmazonAsin(res.asin);
                              setResolveError(null);
                            })
                            .catch((err) => {
                              setResolveError(
                                err instanceof Error
                                  ? err.message
                                  : 'Could not resolve short link — paste full Amazon /dp/ link or enter ASIN',
                              );
                            })
                            .finally(() => setResolvingLink(false));
                        }}
                        placeholder={
                          platform === 'amazon'
                            ? 'https://www.amazon.in/dp/...'
                            : 'https://www.flipkart.com/...'
                        }
                        error={urlError}
                        required
                      />
                    </div>
                    {platform === 'amazon' && sourceUrl.trim().length > 0 && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="lg"
                        loading={resolvingLink}
                        onClick={() => {
                          const trimmed = sourceUrl.trim();
                          if (!trimmed) return;
                          const direct = extractAmazonAsin(trimmed);
                          if (direct) {
                            setAmazonAsin(direct.asin);
                            setResolveError(null);
                            return;
                          }
                          setResolvingLink(true);
                          setResolveError(null);
                          void resolveAmazonLink(trimmed)
                            .then((res) => {
                              setAmazonAsin(res.asin);
                              setResolveError(null);
                            })
                            .catch((err) => {
                              setResolveError(
                                err instanceof Error
                                  ? err.message
                                  : 'Could not resolve short link — paste full Amazon /dp/ link or enter ASIN',
                              );
                            })
                            .finally(() => setResolvingLink(false));
                        }}
                        className="shrink-0"
                      >
                        Resolve Link
                      </Button>
                    )}
                  </div>

                  {sourceUrl.trim().length > 0 && (() => {
                    const selectedBrandName =
                      brands.find((b) => b.id === brandId)?.name ?? null;
                    const normalizedAsin = normalizeAmazonAsin(amazonAsin);
                    const preview = inspectDealProductOrderUrl({
                      sourceUrl,
                      amazonAsin: normalizedAsin,
                      name,
                      brand: selectedBrandName,
                    });
                    if (!preview.url && !resolvingLink) return null;
                    return (
                      <div
                        className="p-3 rounded-[var(--r-sm)] border border-line bg-surface flex flex-col gap-2 min-w-0"
                        aria-live="polite"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                          <span className="sv-micro font-semibold text-ink-secondary">
                            {resolvingLink
                              ? 'Resolving link...'
                              : preview.asin
                                ? `Detected ASIN: ${preview.asin}`
                                : 'No ASIN — using exact quoted title search'}
                          </span>
                          {!resolvingLink && preview.url && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              aria-label="Copy generated customer order URL"
                              leftIcon={
                                copiedOrderUrl ? (
                                  <Check className="w-4 h-4 text-accent" aria-hidden="true" />
                                ) : (
                                  <Copy className="w-4 h-4" aria-hidden="true" />
                                )
                              }
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(preview.url);
                                  setCopiedOrderUrl(true);
                                  window.setTimeout(() => setCopiedOrderUrl(false), 1800);
                                } catch {
                                  // Ignore clipboard permission errors
                                }
                              }}
                            >
                              {copiedOrderUrl ? 'Copied' : 'Copy'}
                            </Button>
                          )}
                        </div>
                        {resolveError && (
                          <p className="sv-micro text-danger m-0" role="alert">
                            {resolveError}
                          </p>
                        )}
                        {!resolvingLink && preview.url && (
                          <p className="sv-micro text-ink-secondary m-0 break-all">
                            Customer order link will open:{' '}
                            <a
                              href={preview.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-accent font-medium underline"
                            >
                              {preview.url}
                            </a>
                          </p>
                        )}
                        {platform === 'amazon' && (resolveError || !preview.asin) && (
                          <div className="flex flex-col gap-1">
                            <Input
                              size="md"
                              label="Amazon ASIN (optional, 10 chars)"
                              value={amazonAsin}
                              onChange={(e) =>
                                setAmazonAsin(
                                  e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10),
                                )
                              }
                              placeholder="e.g. B09XS7JWHH"
                            />
                            <p className="sv-micro text-ink-secondary m-0">
                              Saves exact https://www.amazon.in/dp/&lt;ASIN&gt; link for customers.
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </>
            )}

            {/* Available Stepper */}
            <div className="flex flex-col gap-2">
              <span className="sv-label text-ink">Available units</span>
              <div className="inline-flex items-center gap-3">
                <button
                  type="button"
                  className="sv-icon-btn"
                  aria-label="Decrease available units"
                  onClick={() => setAvailable((v) => Math.max(0, v - 1))}
                >
                  <Minus className="w-4 h-4" aria-hidden="true" />
                </button>
                <span
                  className="sv-h2 text-ink px-2"
                  aria-live="polite"
                >
                  {available}
                </span>
                <button
                  type="button"
                  className="sv-icon-btn"
                  aria-label="Increase available units"
                  onClick={() => setAvailable((v) => Math.min(9999, v + 1))}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Visibility & Custom Offer Timer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div className="flex flex-col gap-2">
                <span className="sv-label text-ink">
                  Visible to Users/Mediators
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isVisible}
                  onClick={() => setIsVisible((v) => !v)}
                  className="sv-ios-switch-btn"
                >
                  <span
                    className={`sv-ios-switch-track ${
                      isVisible ? 'sv-ios-switch-track--on' : ''
                    }`.trim()}
                    aria-hidden="true"
                  >
                    <span className="sv-ios-switch-thumb" />
                  </span>
                  <span
                    className={`sv-label font-medium ${
                      isVisible ? 'text-success' : 'text-ink-secondary'
                    }`}
                  >
                    {isVisible ? 'Visible in catalog' : 'Hidden from catalog'}
                  </span>
                </button>
              </div>

              {!isFixedCatalog && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="sv-deal-ends-at" className="sv-label text-ink">
                      Offer Ends At
                    </label>
                    {dealEndsAt && (
                      <button
                        type="button"
                        onClick={() => setDealEndsAt('')}
                        className="sv-micro text-accent bg-transparent border-0 cursor-pointer p-0"
                      >
                        Clear timer
                      </button>
                    )}
                  </div>
                  <input
                    id="sv-deal-ends-at"
                    type="datetime-local"
                    value={dealEndsAt}
                    onChange={(e) => setDealEndsAt(e.target.value)}
                    className="sv-select"
                  />
                </div>
              )}
            </div>

            {/* Pricing Mode Toggle */}
            {!isFixedCatalog ? (
              <div className="flex flex-col gap-2">
                <span className="sv-label text-ink">Pricing Mode</span>
                <div
                  role="group"
                  aria-label="Pricing mode"
                  className="sv-segmented-control"
                >
                  <span
                    aria-hidden="true"
                    className="sv-segmented-slider"
                    style={{
                      width: 'calc((100% - var(--space-8)) / 2)',
                      transform: `translateX(${pricingMode === 'REQUEST' ? 100 : 0}%)`,
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setPricingMode('FIXED')}
                    aria-pressed={pricingMode === 'FIXED'}
                    className={`sv-segmented-option ${
                      pricingMode === 'FIXED'
                        ? 'sv-segmented-option--active'
                        : ''
                    }`.trim()}
                  >
                    Fixed Price
                  </button>
                  <button
                    type="button"
                    onClick={() => setPricingMode('REQUEST')}
                    aria-pressed={pricingMode === 'REQUEST'}
                    className={`sv-segmented-option ${
                      pricingMode === 'REQUEST'
                        ? 'sv-segmented-option--active'
                        : ''
                    }`.trim()}
                  >
                    Price on Request
                  </button>
                </div>
                {isRequestMode && (
                  <div className="sv-private-quote-box" role="note">
                    <span className="sv-label font-medium text-ink">
                      Price will be quoted privately per request.
                    </span>
                    <span className="sv-micro text-ink-secondary">
                      Users and Mediators will click &ldquo;Request This&rdquo; and receive a private quote from Admin.
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <span className="sv-label text-ink">
                  Price on Request (Optional)
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isFixedRequestMode}
                  onClick={() =>
                    setPricingMode((prev) =>
                      prev === 'REQUEST' ? 'FIXED' : 'REQUEST',
                    )
                  }
                  className="sv-ios-switch-btn"
                >
                  <span
                    className={`sv-ios-switch-track ${
                      isFixedRequestMode ? 'sv-ios-switch-track--on' : ''
                    }`.trim()}
                    aria-hidden="true"
                  >
                    <span className="sv-ios-switch-thumb" />
                  </span>
                  <span className="sv-label text-ink-secondary">
                    {isFixedRequestMode
                      ? 'Enabled — require Admin private quote before checkout'
                      : 'Off — direct website purchase at Selling Price'}
                  </span>
                </button>
              </div>
            )}

            {!isFixedCatalog && !isRequestMode && (
              <>
                {/* Deal Model (Margin / Commission) */}
                <div className="flex flex-col gap-2">
                  <span className="sv-label text-ink">Deal Model</span>
                  <div
                    role="group"
                    aria-label="Deal model"
                    className="sv-segmented-control"
                  >
                    <span
                      aria-hidden="true"
                      className="sv-segmented-slider"
                      style={{
                        width: 'calc((100% - var(--space-8)) / 2)',
                        transform: `translateX(${dealModel === 'COMMISSION' ? 100 : 0}%)`,
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setDealModel('MARGIN')}
                      aria-pressed={dealModel === 'MARGIN'}
                      className={`sv-segmented-option ${
                        dealModel === 'MARGIN'
                          ? 'sv-segmented-option--active'
                          : ''
                      }`.trim()}
                    >
                      Margin
                    </button>
                    <button
                      type="button"
                      onClick={() => setDealModel('COMMISSION')}
                      aria-pressed={dealModel === 'COMMISSION'}
                      className={`sv-segmented-option ${
                        dealModel === 'COMMISSION'
                          ? 'sv-segmented-option--active'
                          : ''
                      }`.trim()}
                    >
                      Commission
                    </button>
                  </div>
                  <span className="sv-micro text-ink-secondary">
                    {dealModel === 'MARGIN'
                      ? 'Margin: Seller pays Seller Deal Amount; User pays Net Cost (MRP minus User Cashback) and receives User Cashback.'
                      : 'Commission: User receives full refund of Order Amount; seller pays Order Amount plus Seller Commission.'}
                  </span>
                </div>

                {/* Pricing & Seller Settlement */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    size="lg"
                    type="number"
                    label="Actual price (MRP)"
                    leftIcon={<span className="sv-label text-ink-secondary">₹</span>}
                    value={actualPrice}
                    onChange={(e) => setActualPrice(e.target.value)}
                    placeholder="10999"
                    error={mrpError}
                    required
                  />

                  {dealModel === 'MARGIN' ? (
                    <>
                      <Input
                        size="lg"
                        type="number"
                        min={0}
                        label="User Cashback (₹)"
                        leftIcon={<span className="sv-label text-ink-secondary">₹</span>}
                        value={offerPrice}
                        onChange={(e) => setOfferPrice(e.target.value)}
                        placeholder="800"
                        error={offerError}
                        required
                      />
                      <Input
                        size="lg"
                        type="number"
                        min={0}
                        label="Seller Deal Amount (₹)"
                        leftIcon={<span className="sv-label text-ink-secondary">₹</span>}
                        value={sellerDealAmount}
                        onChange={(e) => setSellerDealAmount(e.target.value)}
                        placeholder="900"
                        error={sellerDealAmountError}
                        required
                      />
                    </>
                  ) : (
                    <>
                      <Input
                        size="lg"
                        type="number"
                        min={0}
                        label="Seller Commission (₹)"
                        leftIcon={<span className="sv-label text-ink-secondary">₹</span>}
                        value={sellerCommission}
                        onChange={(e) => setSellerCommission(e.target.value)}
                        placeholder="100"
                        error={sellerCommissionError}
                        required
                      />
                      <Input
                        size="lg"
                        type="number"
                        min={0}
                        label="Deal Fee (₹)"
                        leftIcon={<span className="sv-label text-ink-secondary">₹</span>}
                        value={dealFee}
                        onChange={(e) => setDealFee(e.target.value)}
                        placeholder="e.g., 200"
                        error={dealFeeError}
                      />
                    </>
                  )}
                </div>
              </>
            )}

            {submitError && (
              <span className="sv-label text-danger" role="alert">
                {submitError}
              </span>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={saving}
                disabled={saving || uploadingImage}
              >
                {saving ? 'Saving...' : 'Save Product'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="lg"
                disabled={saving}
                onClick={() => navigate('/admin/products')}
              >
                Cancel
              </Button>
            </div>
          </form>

          {/* Live Shop Card Preview (Brands hidden on User Cards) */}
          <aside
            aria-label="Live shop card preview"
            className="lg:col-span-5 flex flex-col gap-3"
          >
            <span className="sv-micro text-ink-secondary">
              Live shop card preview
            </span>
            <div className="max-w-xs">
              {isFixedCatalog ? (
                isFixedRequestMode ? (
                  <RequestPriceCard product={previewProduct} />
                ) : (
                  <FixedProductCard
                    product={{
                      id: previewProduct.id,
                      name: previewProduct.name,
                      imageUrl: previewProduct.imageUrl,
                      category: previewProduct.category,
                      description: previewProduct.description,
                      actualPrice: previewProduct.actualPrice,
                      offerPrice: previewProduct.offerPrice,
                      available: previewProduct.available,
                      status: previewProduct.status,
                    }}
                  />
                )
              ) : isRequestMode ? (
                <RequestPriceCard product={previewProduct} />
              ) : (
                <ProductCard product={previewProduct} />
              )}
            </div>
          </aside>
        </div>
      </div>

      <Toast
        message={toast}
        tone={toastTone}
        durationMs={toastDurationMs}
        onDismiss={() => setToast(null)}
      />
    </AppShell>
  );
}
