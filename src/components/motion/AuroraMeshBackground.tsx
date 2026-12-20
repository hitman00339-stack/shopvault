import { useEffect, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export interface AuroraMeshBackgroundProps {
  className?: string;
  children?: ReactNode;
}

/**
 * Subtle token-tinted canvas backdrop built around CSS color tokens (`--accent`, `--info`).
 * Completely static under prefers-reduced-motion and non-interactive on touch devices.
 */
export function AuroraMeshBackground({
  className = '',
  children,
}: AuroraMeshBackgroundProps) {
  const shouldReduceMotion = useReducedMotion();
  const [pointerShift, setPointerShift] = useState({ x: 0, y: 0 });
  const [finePointer, setFinePointer] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || shouldReduceMotion) {
      setFinePointer(false);
      return;
    }
    const mq = window.matchMedia('(pointer: fine)');
    const sync = () => setFinePointer(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [shouldReduceMotion]);

  return (
    <div
      className={`sv-aurora-host ${className}`.trim()}
      onMouseMove={
        finePointer && !shouldReduceMotion
          ? (e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const nx = (e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
              const ny = (e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
              setPointerShift({
                x: Math.round(nx * 14),
                y: Math.round(ny * 10),
              });
            }
          : undefined
      }
      onMouseLeave={
        finePointer ? () => setPointerShift({ x: 0, y: 0 }) : undefined
      }
    >
      <motion.div
        aria-hidden="true"
        className="sv-mesh-bg"
        animate={
          shouldReduceMotion || !finePointer
            ? undefined
            : { x: pointerShift.x, y: pointerShift.y }
        }
        transition={{ type: 'spring', stiffness: 140, damping: 24, mass: 0.9 }}
      />
      {children}
    </div>
  );
}
