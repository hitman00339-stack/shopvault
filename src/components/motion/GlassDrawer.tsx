import { useEffect, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';

export interface GlassDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  progressPercent?: number;
  children: ReactNode;
}

/**
 * Slide-over glassmorphic drawer for private Price Requests & Quotes.
 * Traps Escape key dismissal, includes an optional progress bar, and animates staggered entries.
 */
export function GlassDrawer({
  open,
  onClose,
  title,
  subtitle,
  progressPercent = 0,
  children,
}: GlassDrawerProps) {
  const shouldReduceMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const safePercent = Math.min(100, Math.max(0, Math.round(progressPercent)));

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="sv-glass-drawer-backdrop"
        >
          <motion.aside
            ref={panelRef}
            initial={shouldReduceMotion ? { opacity: 0 } : { x: '100%' }}
            animate={shouldReduceMotion ? { opacity: 1 } : { x: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { x: '100%' }}
            transition={{
              duration: 0.28,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="sv-glass-drawer sv-glass"
          >
            <header className="sv-glass-drawer-header">
              <div className="flex flex-col gap-0.5 min-w-0">
                <h2 className="sv-h2 text-ink truncate">{title}</h2>
                {subtitle && (
                  <span className="sv-micro text-ink-secondary truncate">
                    {subtitle}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="sv-icon-btn shrink-0"
                aria-label="Close quotes drawer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </header>

            <div className="sv-glass-drawer-progress" aria-hidden="true">
              <motion.div
                className="sv-glass-drawer-progress-fill"
                initial={{ width: '0%' }}
                animate={{ width: `${safePercent}%` }}
                transition={{ duration: 0.3, ease: 'easeOut' }}
              />
            </div>

            <div className="sv-glass-drawer-body">{children}</div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
