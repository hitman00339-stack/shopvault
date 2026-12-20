import { motion, useReducedMotion } from 'framer-motion';

export interface SplitTextRevealProps {
  text: string;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span';
  className?: string;
  delay?: number;
}

/**
 * Masked word-by-word reveal for headlines and section titles.
 * Falls back cleanly to a plain opacity transition under prefers-reduced-motion.
 */
export function SplitTextReveal({
  text,
  as = 'h2',
  className = '',
  delay = 0,
}: SplitTextRevealProps) {
  const shouldReduceMotion = useReducedMotion();
  const Tag = as;

  if (shouldReduceMotion) {
    return <Tag className={className}>{text}</Tag>;
  }

  const words = text.split(/\s+/).filter(Boolean);

  return (
    <Tag className={className}>
      {words.map((word, idx) => (
        <span
          key={`${word}-${idx}`}
          className="sv-split-word-mask"
        >
          <motion.span
            className="inline-block"
            initial={{ y: '105%', opacity: 0 }}
            whileInView={{ y: '0%', opacity: 1 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{
              duration: 0.3,
              delay: delay + Math.min(idx * 0.032, 0.28),
              ease: [0.2, 0.8, 0.2, 1],
            }}
          >
            {word}
          </motion.span>
          {idx < words.length - 1 ? '\u00A0' : null}
        </span>
      ))}
    </Tag>
  );
}
