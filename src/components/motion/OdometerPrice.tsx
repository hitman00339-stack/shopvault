import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { formatINR } from '../../lib/utils';

export interface OdometerPriceProps {
  amount: number;
  prefix?: string;
  className?: string;
}

/**
 * Rolling numeric counter that animates INR reveal transitions smoothly within 360ms.
 */
export function OdometerPrice({
  amount,
  prefix = '',
  className = '',
}: OdometerPriceProps) {
  const shouldReduceMotion = useReducedMotion();
  const safeTarget = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const [displayValue, setDisplayValue] = useState(
    shouldReduceMotion ? safeTarget : 0,
  );

  useEffect(() => {
    if (shouldReduceMotion) {
      setDisplayValue(safeTarget);
      return;
    }

    let frameId = 0;
    const startVal = 0;
    const duration = 340;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(startVal + (safeTarget - startVal) * eased));
      if (progress < 1) {
        frameId = window.requestAnimationFrame(tick);
      }
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [safeTarget, shouldReduceMotion]);

  return (
    <motion.span
      key={safeTarget}
      initial={shouldReduceMotion ? false : { opacity: 0.5, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: 'easeOut' }}
      className={`tabular-nums ${className}`.trim()}
    >
      {prefix}
      {formatINR(displayValue)}
    </motion.span>
  );
}
