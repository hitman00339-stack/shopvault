import { useEffect, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export interface TiltCardProps {
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  cursorMode?: 'view' | 'request';
}

/**
 * Subtle desktop-only (pointer: fine) 3D perspective card tilt with clean specular sheen.
 * Renders a static container on touch screens and when prefers-reduced-motion is enabled.
 */
export function TiltCard({
  children,
  className = '',
  disabled = false,
  cursorMode,
}: TiltCardProps) {
  const shouldReduceMotion = useReducedMotion();
  const [finePointer, setFinePointer] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, sx: 50, sy: 50, active: false });

  useEffect(() => {
    if (typeof window === 'undefined' || shouldReduceMotion || disabled) {
      setFinePointer(false);
      return;
    }
    const mq = window.matchMedia('(pointer: fine)');
    const sync = () => setFinePointer(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [shouldReduceMotion, disabled]);

  if (!finePointer || shouldReduceMotion || disabled) {
    return (
      <div className={className} data-cursor={cursorMode}>
        {children}
      </div>
    );
  }

  return (
    <motion.div
      data-cursor={cursorMode}
      className={`sv-tilt-card ${className}`.trim()}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const px = (e.clientX - rect.left) / Math.max(rect.width, 1);
        const py = (e.clientY - rect.top) / Math.max(rect.height, 1);
        const ry = (px - 0.5) * 6;
        const rx = (0.5 - py) * 5;
        setTilt({
          rx: Number(rx.toFixed(2)),
          ry: Number(ry.toFixed(2)),
          sx: Math.round(px * 100),
          sy: Math.round(py * 100),
          active: true,
        });
      }}
      onMouseLeave={() =>
        setTilt({ rx: 0, ry: 0, sx: 50, sy: 50, active: false })
      }
      animate={{
        rotateX: tilt.rx,
        rotateY: tilt.ry,
        y: tilt.active ? -2 : 0,
      }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
    >
      {children}
      {tilt.active && (
        <span
          aria-hidden="true"
          className="sv-tilt-sheen"
          style={
            {
              '--sv-sheen-x': `${tilt.sx}%`,
              '--sv-sheen-y': `${tilt.sy}%`,
            } as React.CSSProperties
          }
        />
      )}
    </motion.div>
  );
}
