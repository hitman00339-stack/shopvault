import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Gift, Lock, Sparkles } from 'lucide-react';
import { useAnimatedCount } from '../referralMotion';

export interface RewardCardProps {
  eligible: number;
  target: number;
  remaining: number;
}

export function RewardCard({ eligible, target, remaining }: RewardCardProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const safeTarget = Math.max(1, target);
  const pct = Math.min(100, Math.round((Math.min(eligible, safeTarget) / safeTarget) * 100));
  const unlocked = remaining <= 0 && eligible >= safeTarget;
  const remainingAnimated = useAnimatedCount(Math.max(0, remaining), reduceMotion);

  return (
    <motion.section
      initial={reduceMotion ? { opacity: 0 } : unlocked ? { opacity: 0, scale: 0.96 } : { opacity: 0, y: 10 }}
      animate={reduceMotion ? { opacity: 1 } : unlocked ? { opacity: 1, scale: [0.97, 1.015, 1] } : { opacity: 1, y: 0 }}
      transition={{ duration: unlocked ? 0.55 : 0.28, ease: [0.2, 0.8, 0.2, 1] }}
      className={`rf-card flex flex-col gap-3 ${unlocked ? 'rf-card--celebrate' : ''}`.trim()}
    >
      {unlocked && !reduceMotion && (
        <div className="rf-confetti-layer" aria-hidden="true">
          <span className="rf-confetti-piece rf-confetti-piece--1" />
          <span className="rf-confetti-piece rf-confetti-piece--2" />
          <span className="rf-confetti-piece rf-confetti-piece--3" />
          <span className="rf-confetti-piece rf-confetti-piece--4" />
          <span className="rf-confetti-piece rf-confetti-piece--5" />
          <span className="rf-confetti-piece rf-confetti-piece--6" />
          <span className="rf-confetti-piece rf-confetti-piece--7" />
          <span className="rf-confetti-piece rf-confetti-piece--8" />
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className={`rf-icon-tile ${unlocked ? '' : 'rf-icon-tile--warning'}`}>
            {unlocked ? (
              <Gift className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Lock className="w-5 h-5" aria-hidden="true" />
            )}
          </span>
          <h2 className="rf-title-h2 truncate tabular-nums">
            {unlocked ? 'Reward unlocked!' : `${remainingAnimated} more to unlock`}
          </h2>
        </div>
        {unlocked && (
          <span className="rf-chip rf-chip--accent shrink-0 tabular-nums">
            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{safeTarget}/{safeTarget}</span>
          </span>
        )}
      </div>

      {!unlocked && (
        <div
          className="rf-progress-track"
          role="progressbar"
          aria-label="Reward progress"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <motion.div
            className="rf-progress-fill"
            initial={reduceMotion ? { width: `${pct}%` } : { width: '0%' }}
            animate={{ width: `${pct}%` }}
            transition={reduceMotion ? { duration: 0.15 } : { duration: 0.65, ease: [0.2, 0.8, 0.2, 1] }}
          />
        </div>
      )}

      <Link
        to="/referral/rewards"
        className={`rf-btn rf-btn--block sm:self-start sm:w-auto ${
          unlocked ? 'rf-btn--primary rf-btn-sheen' : 'rf-btn--secondary'
        }`}
      >
        <span>View Rewards</span>
        <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
      </Link>
    </motion.section>
  );
}
