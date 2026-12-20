import { Check, Copy, ShoppingBag } from 'lucide-react';
import { useState } from 'react';
import { BottomSheet, Button, Chip } from '../ui';
import type { FixedProductCardItem } from './FixedProductCard';
import { formatINR } from '../../lib/utils';

export interface FixedProductDetailModalProps<
  T extends FixedProductCardItem = FixedProductCardItem,
> {
  open: boolean;
  product: T | null;
  onClose: () => void;
  onBuyNow: (product: T) => void;
}

/**
 * Product Detail modal for Fixed Catalog direct-order products.
 * Displays large image, name, category, selling price + MRP, stock, description/details,
 * share link copy, and direct Buy Now trigger. Zero review/URL/brand/commission data.
 */
export function FixedProductDetailModal<T extends FixedProductCardItem>({
  open,
  product,
  onClose,
  onBuyNow,
}: FixedProductDetailModalProps<T>) {
  const [copied, setCopied] = useState(false);

  if (!product) {
    return (
      <BottomSheet open={open} onClose={onClose} title="Product Details" variant="modal">
        <div />
      </BottomSheet>
    );
  }

  const isOutOfStock =
    (product.status ?? '').toLowerCase() === 'sold_out' ||
    product.available <= 0;
  const sellingPrice = Math.max(0, Number(product.offerPrice ?? 0) || 0);
  const mrpPrice = Math.max(0, Number(product.actualPrice ?? 0) || 0);
  const showMrp = mrpPrice > sellingPrice;

  const handleCopyLink = async () => {
    try {
      const origin =
        typeof window !== 'undefined' ? window.location.origin : '';
      const url = `${origin}/fixed-product/${product.id}`;
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={product.name}
      variant="modal"
    >
      <div className="flex flex-col gap-5">
        <div className="rounded-[var(--r-md)] overflow-hidden border border-line bg-canvas aspect-square max-h-80 mx-auto w-full">
          <img
            src={product.imageUrl}
            alt={product.name}
            className="w-full h-full object-cover"
          />
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {product.category && <Chip tone="neutral">{product.category}</Chip>}
            <Chip tone={isOutOfStock ? 'danger' : 'success'}>
              {isOutOfStock
                ? 'Out of Stock'
                : `In Stock · ${product.available} available`}
            </Chip>
          </div>

          <h2 className="sv-h2 text-ink m-0">{product.name}</h2>

          <div className="flex flex-wrap items-baseline gap-2.5">
            <span className="sv-h1 font-bold text-accent tabular-nums">
              {formatINR(sellingPrice)}
            </span>
            {showMrp && (
              <span className="sv-body text-ink-tertiary line-through tabular-nums">
                {formatINR(mrpPrice)}
              </span>
            )}
          </div>
        </div>

        <div className="p-3 rounded-[var(--r-md)] bg-canvas border border-line flex flex-col gap-1.5">
          <span className="sv-micro text-ink-secondary">Product Details</span>
          <p className="sv-body text-ink m-0 whitespace-pre-line">
            {product.description?.trim()
              ? product.description.trim()
              : 'Available for direct order on ShopVault with fast confirmation and dispatch.'}
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
          <Button
            type="button"
            variant="secondary"
            size="md"
            leftIcon={
              copied ? (
                <Check className="w-4 h-4 text-success" aria-hidden="true" />
              ) : (
                <Copy className="w-4 h-4" aria-hidden="true" />
              )
            }
            onClick={() => void handleCopyLink()}
          >
            {copied ? 'Link Copied' : 'Share Product Link'}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            fullWidth
            disabled={isOutOfStock}
            leftIcon={<ShoppingBag className="w-4 h-4" aria-hidden="true" />}
            onClick={() => {
              onClose();
              onBuyNow(product);
            }}
          >
            {isOutOfStock ? 'Out of Stock' : 'Buy Now'}
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
