import { motion, useReducedMotion } from 'framer-motion';
import { Gift, MessageCircle, UserPlus } from 'lucide-react';
import { buildFadeUpContainer, buildFadeUpItem } from '../referralMotion';

const COMPACT_STEPS = [
  { num: 1, label: 'Name & number', Icon: UserPlus },
  { num: 2, label: 'Join + send code', Icon: MessageCircle },
  { num: 3, label: 'Share & win', Icon: Gift },
];

export function StepGrid() {
  const reduceMotion = Boolean(useReducedMotion());

  return (
    <motion.ol
      aria-label="3 quick steps"
      className="rf-step-grid"
      variants={buildFadeUpContainer(reduceMotion, 0.06)}
      initial="hidden"
      animate="show"
    >
      {COMPACT_STEPS.map(({ num, label, Icon }) => (
        <motion.li
          key={num}
          variants={buildFadeUpItem(reduceMotion)}
          className="rf-step-tile"
        >
          <span className="rf-step-num" aria-hidden="true">
            <Icon className="w-3.5 h-3.5" />
          </span>
          <span className="rf-step-label">
            {num}) {label}
          </span>
        </motion.li>
      ))}
    </motion.ol>
  );
}
