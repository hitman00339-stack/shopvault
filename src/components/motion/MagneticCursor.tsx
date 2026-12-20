import { useEffect, useState } from 'react';
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from 'framer-motion';

type CursorMode = 'default' | 'view' | 'request';

/**
 * Desktop-only (pointer: fine) magnetic dot + ring cursor.
 * Morphs into a "View" or "Request" pill over elements marked with
 * `data-cursor="view"` or `data-cursor="request"`.
 * Disabled automatically on touch screens and under prefers-reduced-motion.
 */
export function MagneticCursor() {
  const shouldReduceMotion = useReducedMotion();
  const [enabled, setEnabled] = useState(false);
  const [visible, setVisible] = useState(false);
  const [mode, setMode] = useState<CursorMode>('default');

  const rawX = useMotionValue(-100);
  const rawY = useMotionValue(-100);
  const springX = useSpring(rawX, { stiffness: 420, damping: 32, mass: 0.45 });
  const springY = useSpring(rawY, { stiffness: 420, damping: 32, mass: 0.45 });

  useEffect(() => {
    if (typeof window === 'undefined' || shouldReduceMotion) {
      setEnabled(false);
      return;
    }
    const mq = window.matchMedia('(pointer: fine)');
    const sync = () => setEnabled(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [shouldReduceMotion]);

  useEffect(() => {
    if (!enabled) return;

    const handleMove = (e: MouseEvent) => {
      rawX.set(e.clientX);
      rawY.set(e.clientY);
      setVisible(true);
      const target = e.target as HTMLElement | null;
      const marked = target?.closest?.('[data-cursor]') as HTMLElement | null;
      const attr = marked?.getAttribute('data-cursor');
      if (attr === 'request') {
        setMode('request');
      } else if (attr === 'view') {
        setMode('view');
      } else {
        setMode('default');
      }
    };

    const handleLeave = () => setVisible(false);

    window.addEventListener('mousemove', handleMove, { passive: true });
    document.addEventListener('mouseleave', handleLeave);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseleave', handleLeave);
    };
  }, [enabled, rawX, rawY]);

  if (!enabled || !visible) return null;

  const isPill = mode !== 'default';

  return (
    <motion.div
      aria-hidden="true"
      className={`sv-magnetic-cursor ${
        isPill ? 'sv-magnetic-cursor--pill' : ''
      } ${mode === 'request' ? 'sv-magnetic-cursor--request' : ''}`.trim()}
      style={{ x: springX, y: springY }}
      animate={{
        scale: isPill ? 1 : 0.9,
        opacity: visible ? 1 : 0,
      }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
    >
      {isPill ? (
        <span className="sv-magnetic-cursor-label">
          {mode === 'request' ? 'Request' : 'View'}
        </span>
      ) : (
        <span className="sv-magnetic-cursor-dot" />
      )}
    </motion.div>
  );
}
