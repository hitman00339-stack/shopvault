import { useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Sparkles, X } from 'lucide-react';

export interface ParallaxLayerProps {
  children: ReactNode;
  offsetY?: number;
  className?: string;
}

export function ParallaxLayer({
  children,
  offsetY = 8,
  className = '',
}: ParallaxLayerProps) {
  const shouldReduceMotion = useReducedMotion();

  if (shouldReduceMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: offsetY }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export interface HotspotPinProps {
  label: string;
  badgeText?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export function HotspotPin({
  label,
  badgeText = 'Price on Request',
  actionLabel = 'Request This',
  onAction,
  className = '',
}: HotspotPinProps) {
  const shouldReduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);

  return (
    <div className={`sv-hotspot-wrap ${className}`.trim()}>
      <motion.button
        type="button"
        aria-expanded={open}
        aria-label={open ? `Hide quick details for ${label}` : `Inspect ${label}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        whileHover={shouldReduceMotion ? undefined : { scale: 1.08 }}
        whileTap={shouldReduceMotion ? undefined : { scale: 0.92 }}
        transition={
          shouldReduceMotion
            ? { duration: 0.14 }
            : { type: 'spring', stiffness: 460, damping: 22 }
        }
        className={`sv-hotspot-dot ${open ? 'sv-hotspot-dot--active' : ''}`.trim()}
      >
        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
      </motion.button>

      {open && (
        <motion.div
          initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={
            shouldReduceMotion
              ? { duration: 0.16 }
              : { type: 'spring', stiffness: 420, damping: 24 }
          }
          onClick={(e) => e.stopPropagation()}
          className="sv-hotspot-popover sv-glass"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="sv-label font-semibold text-ink line-clamp-2">
              {label}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close pin popover"
              className="sv-hotspot-close"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <span className="sv-micro text-accent">{badgeText}</span>
          {onAction && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onAction();
              }}
              className="sv-btn sv-btn--primary sv-btn--sm sv-btn--full"
            >
              {actionLabel}
            </button>
          )}
        </motion.div>
      )}
    </div>
  );
}

export interface HorizontalLookbookItem {
  id: string;
  title: string;
  imageUrl: string;
  category?: string;
  badgeText?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export interface HorizontalLookbookProps {
  title?: string;
  items: HorizontalLookbookItem[];
  className?: string;
}

/**
 * Responsive horizontal snap lookbook rail with floating ParallaxLayer cards and HotspotPin popovers.
 */
export function HorizontalLookbook({
  title = 'Featured Private Drops',
  items,
  className = '',
}: HorizontalLookbookProps) {
  if (items.length === 0) return null;

  return (
    <section
      aria-label={title}
      className={`flex flex-col gap-3 ${className}`.trim()}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="sv-micro text-ink-secondary">{title}</span>
      </div>

      <div className="sv-lookbook-rail">
        {items.map((item, idx) => (
          <ParallaxLayer
            key={item.id}
            offsetY={idx % 2 === 0 ? 10 : 16}
            className="sv-lookbook-slide"
          >
            <div
              className="sv-lookbook-card"
              onClick={() => item.onAction?.()}
              data-cursor="request"
            >
              <img
                src={item.imageUrl}
                alt={item.title}
                loading="lazy"
                decoding="async"
                className="sv-lookbook-img"
              />
              <div className="sv-lookbook-pin-slot">
                <HotspotPin
                  label={item.title}
                  badgeText={item.badgeText ?? 'Price on Request'}
                  actionLabel={item.actionLabel ?? 'Request This'}
                  onAction={item.onAction}
                />
              </div>
              <div className="sv-lookbook-caption sv-glass">
                {item.category && (
                  <span className="sv-micro text-ink-secondary">
                    {item.category}
                  </span>
                )}
                <span className="sv-label font-semibold text-ink line-clamp-1">
                  {item.title}
                </span>
              </div>
            </div>
          </ParallaxLayer>
        ))}
      </div>
    </section>
  );
}
