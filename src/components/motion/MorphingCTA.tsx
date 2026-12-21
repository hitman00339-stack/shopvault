import type { MouseEventHandler, ReactNode, TouchEventHandler } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

export interface MorphingCTAProps {
  stateKey: string;
  label: string;
  loadingLabel?: string;
  icon?: ReactNode;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
  disabled?: boolean;
  loading?: boolean;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  onMouseEnter?: MouseEventHandler<HTMLButtonElement>;
  onTouchStart?: TouchEventHandler<HTMLButtonElement>;
  cursorMode?: 'view' | 'request';
  className?: string;
}

/**
 * Smoothly morphs label, icon, and surface tone across CTA state transitions.
 */
export function MorphingCTA({
  stateKey,
  label,
  loadingLabel = 'Sending...',
  icon,
  variant = 'primary',
  size = 'sm',
  fullWidth = true,
  disabled = false,
  loading = false,
  onClick,
  onMouseEnter,
  onTouchStart,
  cursorMode,
  className = '',
}: MorphingCTAProps) {
  const shouldReduceMotion = useReducedMotion();
  const variantClass = `sv-btn--${variant}`;
  const sizeClass = size === 'md' ? '' : `sv-btn--${size}`;
  const widthClass = fullWidth ? 'sv-btn--full' : '';

  return (
    <motion.button
      type="button"
      layout={!shouldReduceMotion}
      disabled={disabled || loading}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onTouchStart={onTouchStart}
      data-cursor={cursorMode}
      whileHover={shouldReduceMotion || disabled || loading ? undefined : { y: -1 }}
      whileTap={shouldReduceMotion || disabled || loading ? undefined : { scale: 0.96 }}
      transition={
        shouldReduceMotion
          ? { duration: 0.16 }
          : { type: 'spring', stiffness: 460, damping: 24 }
      }
      className={`sv-btn ${variantClass} ${sizeClass} ${widthClass} ${loading ? 'sv-btn--opening' : ''} ${className}`.trim()}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={`${stateKey}:${loading ? 'loading' : 'ready'}`}
          initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          {loading ? (
            <span className="sv-spinner" aria-hidden="true" />
          ) : (
            icon
          )}
          <span>{loading ? loadingLabel : label}</span>
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}
