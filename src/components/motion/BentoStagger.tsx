import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export interface BentoStaggerProps {
  children: ReactNode;
  className?: string;
}

export function BentoStagger({ children, className = '' }: BentoStaggerProps) {
  const shouldReduceMotion = useReducedMotion();

  return (
    <motion.div
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.15 }}
      variants={
        shouldReduceMotion
          ? {
              hidden: { opacity: 0 },
              visible: { opacity: 1, transition: { duration: 0.2 } },
            }
          : {
              hidden: { opacity: 0 },
              visible: {
                opacity: 1,
                transition: {
                  staggerChildren: 0.045,
                  delayChildren: 0.02,
                },
              },
            }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}

export interface BentoTileProps {
  children: ReactNode;
  className?: string;
}

export function BentoTile({ children, className = '' }: BentoTileProps) {
  const shouldReduceMotion = useReducedMotion();

  return (
    <motion.div
      variants={
        shouldReduceMotion
          ? {
              hidden: { opacity: 0 },
              visible: { opacity: 1, transition: { duration: 0.2 } },
            }
          : {
              hidden: { opacity: 0, y: 12, scale: 0.97 },
              visible: {
                opacity: 1,
                y: 0,
                scale: 1,
                transition: {
                  type: 'spring',
                  stiffness: 400,
                  damping: 26,
                  mass: 0.78,
                },
              },
            }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}
