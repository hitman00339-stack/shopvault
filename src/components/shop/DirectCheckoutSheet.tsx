import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Minus, Plus, ShieldCheck } from 'lucide-react';
import { BottomSheet, Button, Chip, Input } from '../ui';
import type { DirectOrder, PriceRequest } from '../../data/products';
import type { FixedProductCardItem } from './FixedProductCard';
import { createDirectOrder, loadSession } from '../../lib/api';
import { formatINR } from '../../lib/utils';

export interface DirectCheckoutSheetProps {
  open: boolean;
  product: FixedProductCardItem | null;
  priceRequest?: PriceRequest | null;
  onClose: () => void;
  onOrderPlaced?: (order: DirectOrder) => void;
}

/**
 * Direct Website Checkout Sheet for Fixed Catalog products.
 * Collects Customer Name, Phone/WhatsApp, Delivery Address, Quantity, and Note.
 * Zero Amazon Order ID, zero screenshot upload, zero review/10-day escrow flow.
 */
export function DirectCheckoutSheet({
  open,
  product,
  priceRequest,
  onClose,
  onOrderPlaced,
}: DirectCheckoutSheetProps) {
  const session = loadSession();
  const [customerName, setCustomerName] = useState(session?.name ?? '');
  const [phone, setPhone] = useState(
    session?.phone ? session.phone.replace(/\D/g, '').slice(-10) : '',
  );
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const [isDesktop, setIsDesktop] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [placedOrder, setPlacedOrder] = useState<DirectOrder | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    setSubmitted(false);
    setErrorMsg(null);
    setPlacedOrder(null);
    setQuantity(1);
    setNote('');
    if (session?.name && !customerName) setCustomerName(session.name);
    if (session?.phone && !phone) {
      setPhone(session.phone.replace(/\D/g, '').slice(-10));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, product?.id]);

  if (!product) {
    return (
      <BottomSheet
        open={open}
        onClose={onClose}
        title="Direct Order Checkout"
        variant={isDesktop ? 'modal' : 'sheet'}
      >
        <div />
      </BottomSheet>
    );
  }

  const maxStock = Math.max(1, product.available);
  const effectiveQuote =
    priceRequest?.status === 'QUOTED' && priceRequest.productId === product.id
      ? priceRequest
      : null;
  const unitPrice = effectiveQuote
    ? Math.max(0, Number(effectiveQuote.quotedOfferPrice ?? 0) || 0)
    : Math.max(0, Number(product.offerPrice ?? 0) || 0);
  const totalAmount = Math.round(unitPrice * quantity * 100) / 100;

  const nameError =
    submitted && customerName.trim().length < 2
      ? 'Customer full name is required.'
      : undefined;
  const phoneError =
    submitted && !/^\d{10}$/.test(phone.trim())
      ? 'Enter a valid 10-digit phone or WhatsApp number.'
      : undefined;
  const addressError =
    submitted && deliveryAddress.trim().length < 5
      ? 'Enter a complete delivery address.'
      : undefined;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitted(true);
    setErrorMsg(null);

    if (
      customerName.trim().length < 2 ||
      !/^\d{10}$/.test(phone.trim()) ||
      deliveryAddress.trim().length < 5
    ) {
      return;
    }

    setSubmitting(true);
    try {
      const created = await createDirectOrder({
        productId: product.id,
        customerName: customerName.trim(),
        phone: phone.trim(),
        deliveryAddress: deliveryAddress.trim(),
        quantity,
        note: note.trim() || undefined,
        ...(effectiveQuote ? { priceRequestId: effectiveQuote.id } : {}),
      });
      setPlacedOrder(created);
      onOrderPlaced?.(created);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not place your order. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={placedOrder ? 'Order Confirmed' : 'Direct Order Checkout'}
      variant={isDesktop ? 'modal' : 'sheet'}
    >
      {placedOrder ? (
        <div className="flex flex-col items-center text-left gap-4 py-2">
          <div className="w-full p-4 rounded-[var(--r-md)] bg-accent-soft border border-line flex items-start gap-3">
            <CheckCircle2
              className="w-6 h-6 text-accent shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="flex flex-col gap-1 min-w-0">
              <span className="sv-h2 font-semibold text-ink">
                Order #{placedOrder.orderNumber} Confirmed
              </span>
              <span className="sv-body text-ink-secondary">
                We have received your direct order and will contact you shortly for dispatch updates.
              </span>
            </div>
          </div>

          <div className="w-full p-4 rounded-[var(--r-md)] bg-canvas border border-line flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="sv-label text-ink-secondary">Product</span>
              <span className="sv-label font-semibold text-ink truncate max-w-60">
                {placedOrder.productName}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="sv-label text-ink-secondary">Quantity</span>
              <span className="sv-label font-semibold text-ink tabular-nums">
                {placedOrder.quantity}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="sv-label text-ink-secondary">Total</span>
              <span className="sv-h2 font-bold text-accent tabular-nums">
                {formatINR(placedOrder.totalAmount)}
              </span>
            </div>
            <div className="flex flex-col gap-0.5 pt-2 border-t border-line">
              <span className="sv-micro text-ink-secondary">Delivery To</span>
              <span className="sv-label text-ink">
                {placedOrder.customerName} · {placedOrder.phone}
              </span>
              <span className="sv-micro text-ink-secondary">
                {placedOrder.deliveryAddress}
              </span>
            </div>
          </div>

          <Button type="button" variant="primary" size="lg" fullWidth onClick={onClose}>
            Done
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3 p-3 rounded-[var(--r-md)] bg-canvas border border-line">
            <div className="flex items-center gap-3 min-w-0">
              <div className="sv-checkout-thumb shrink-0">
                <img src={product.imageUrl} alt={product.name} />
              </div>
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="sv-label font-semibold text-ink truncate">
                  {product.name}
                </span>
                <span className="sv-h2 font-bold text-accent tabular-nums">
                  {formatINR(unitPrice)}
                </span>
              </div>
            </div>
            <Chip tone="success" className="shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Direct Store</span>
            </Chip>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              type="text"
              size="lg"
              label="Customer Full Name *"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Enter full name"
              error={nameError}
              required
            />
            <Input
              type="tel"
              size="lg"
              label="Phone / WhatsApp Number *"
              value={phone}
              onChange={(e) =>
                setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
              }
              placeholder="10-digit mobile number"
              maxLength={10}
              error={phoneError}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="sv-direct-address" className="sv-label text-ink">
              Delivery Address *
            </label>
            <textarea
              id="sv-direct-address"
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              placeholder="House/Flat No., Street, Landmark, City, State & PIN Code"
              aria-invalid={Boolean(addressError) || undefined}
              className={`sv-textarea ${
                addressError ? 'sv-select--error' : ''
              }`.trim()}
              required
            />
            {addressError && (
              <span className="sv-label text-danger" role="alert">
                {addressError}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-[var(--r-md)] bg-canvas border border-line">
            <div className="flex flex-col gap-0.5">
              <span className="sv-label font-medium text-ink">Quantity</span>
              <span className="sv-micro text-ink-secondary">
                Max {maxStock} in stock
              </span>
            </div>
            <div className="inline-flex items-center gap-3">
              <button
                type="button"
                className="sv-icon-btn"
                aria-label="Decrease quantity"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              >
                <Minus className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="sv-h2 text-ink tabular-nums px-2" aria-live="polite">
                {quantity}
              </span>
              <button
                type="button"
                className="sv-icon-btn"
                aria-label="Increase quantity"
                onClick={() => setQuantity((q) => Math.min(maxStock, q + 1))}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <Input
            type="text"
            size="md"
            label="Order Note (Optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Delivery timing or instructions"
          />

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
            <span className="sv-label text-ink-secondary">
              Order Total ({quantity} × {formatINR(unitPrice)})
            </span>
            <span className="sv-h1 font-bold text-accent tabular-nums">
              {formatINR(totalAmount)}
            </span>
          </div>

          {errorMsg && (
            <p role="alert" className="sv-label text-danger m-0">
              {errorMsg}
            </p>
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={submitting}
            disabled={submitting}
          >
            {submitting ? 'Placing Order...' : 'Place Order'}
          </Button>
        </form>
      )}
    </BottomSheet>
  );
}
