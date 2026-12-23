import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export interface AnimatedNumberProps {
  value: number;
  format?: 'integer' | 'inr' | 'inr-decimals';
  prefix?: string;
  suffix?: string;
  durationMs?: number;
  className?: string;
}

function formatDisplay(
  value: number,
  format: AnimatedNumberProps['format'],
): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (format === 'inr') {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(Math.round(safe));
  }
  if (format === 'inr-decimals') {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  }
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
  }).format(Math.round(safe));
}

/**
 * Lightweight count-up numeric display using requestAnimationFrame cubic ease-out.
 * Renders the target value immediately when prefers-reduced-motion is enabled.
 */
export function AnimatedNumber({
  value,
  format = 'integer',
  prefix = '',
  suffix = '',
  durationMs = 420,
  className = '',
}: AnimatedNumberProps) {
  const shouldReduceMotion = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? Math.max(0, value) : 0;
  const [display, setDisplay] = useState(shouldReduceMotion ? safeTarget : 0);

  useEffect(() => {
    if (shouldReduceMotion || durationMs <= 0) {
      setDisplay(safeTarget);
      return;
    }

    let rafId = 0;
    const startVal = 0;
    const clampedDuration = Math.min(durationMs, 380);
    const startAt = performance.now();

    const tick = (now: number) => {
      const progress = Math.min((now - startAt) / clampedDuration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(startVal + (safeTarget - startVal) * eased);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [safeTarget, durationMs, shouldReduceMotion]);

  return (
    <motion.span
      key={safeTarget}
      initial={shouldReduceMotion ? false : { opacity: 0.6 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      className={`tabular-nums ${className}`.trim()}
    >
      {prefix}
      {formatDisplay(display, format)}
      {suffix}
    </motion.span>
  );
}

export interface MiniSparklineProps {
  points: number[];
  className?: string;
  strokeOpacity?: number;
}

/**
 * Compact decorative SVG trend sparkline driven purely by inherited text color tokens.
 */
export function MiniSparkline({
  points,
  className = '',
  strokeOpacity = 0.85,
}: MiniSparklineProps) {
  const shouldReduceMotion = useReducedMotion();
  const safePoints = points.length >= 2 ? points : [1, 2, 1.8, 3, 2.8, 4];
  const max = Math.max(...safePoints, 1);
  const min = Math.min(...safePoints, 0);
  const span = Math.max(max - min, 1);
  const w = 72;
  const h = 24;
  const coords = safePoints.map((val, idx) => {
    const x = (idx / Math.max(safePoints.length - 1, 1)) * w;
    const y = h - 3 - ((val - min) / span) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const d = `M ${coords.join(' L ')}`;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      fill="none"
      aria-hidden="true"
      className={`sv-sparkline ${className}`.trim()}
    >
      <motion.path
        d={d}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity={strokeOpacity}
        initial={shouldReduceMotion ? false : { pathLength: 0, opacity: 0.3 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.36, ease: 'easeOut' }}
      />
    </svg>
  );
}
