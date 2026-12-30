import { useEffect, useState } from 'react';
import type { Variants } from 'framer-motion';

export function buildFadeUpContainer(
  reduceMotion: boolean,
  staggerSec = 0.06,
): Variants {
  return {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: reduceMotion
        ? { duration: 0.15 }
        : { staggerChildren: staggerSec, delayChildren: 0.02 },
    },
  };
}

export function buildFadeUpItem(reduceMotion: boolean): Variants {
  return reduceMotion
    ? {
        hidden: { opacity: 0 },
        show: { opacity: 1, transition: { duration: 0.18 } },
      }
    : {
        hidden: { opacity: 0, y: 12 },
        show: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.28, ease: [0.2, 0.8, 0.2, 1] },
        },
      };
}

export function useAnimatedCount(target: number, disabled: boolean): number {
  const [display, setDisplay] = useState(disabled ? target : 0);

  useEffect(() => {
    if (disabled) {
      setDisplay(target);
      return;
    }
    const start = performance.now();
    const duration = 600;
    let raf = 0;
    const step = (now: number) => {
      const elapsed = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      setDisplay(Math.round(eased * target));
      if (elapsed < 1) {
        raf = window.requestAnimationFrame(step);
      }
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [target, disabled]);

  return display;
}

export function useIsDesktopHover(): boolean {
  const [canHover, setCanHover] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const sync = () => setCanHover(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  return canHover;
}
