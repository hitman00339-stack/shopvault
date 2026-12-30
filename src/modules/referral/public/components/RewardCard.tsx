import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Gift, Lock, Sparkles } from 'lucide-react';
import { interpolate, useReferralI18n } from '../../i18n';

export interface RewardCardProps {
  eligible: number;
  target: number;
  remaining: number;
}

export function RewardCard({ eligible, target, remaining }: RewardCardProps) {
  const { t } = useReferralI18n();
  const reduceMotion = Boolean(useReducedMotion());
  const safeTarget = Math.max(1, target);
  const pct = Math.min(100, Math.round((Math.min(eligible, safeTarget) / safeTarget) * 100));
  const unlocked = remaining <= 0 && eligible >= safeTarget;

  return (
    <motion.section
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
      className={`rf-card flex flex-col gap-4 ${unlocked ? 'rf-card--celebrate' : ''}`.trim()}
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

      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className={`rf-icon-tile ${unlocked ? '' : 'rf-icon-tile--warning'}`}>
            {unlocked ? (
              <Gift className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Lock className="w-5 h-5" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <h2 className="rf-title-h2">
              {unlocked ? t.dashboard.rewardUnlockedTitle : t.dashboard.rewardStatusTitle}
            </h2>
            <p className="rf-label text-ink-secondary m-0 mt-0.5">
              {unlocked
                ? t.dashboard.rewardUnlockedDesc
                : interpolate(t.dashboard.rewardLockedLine, { count: remaining })}
            </p>
          </div>
        </div>
        {unlocked && (
          <span className="rf-chip rf-chip--accent shrink-0">
            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t.dashboard.targetReached}</span>
          </span>
        )}
      </div>

      {!unlocked && (
        <div className="flex flex-col gap-1.5">
          <div
            className="rf-progress-track"
            role="progressbar"
            aria-label={t.dashboard.rewardStatusTitle}
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="rf-progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <span className="rf-micro text-ink-secondary tabular-nums">
            {eligible}/{safeTarget} ({pct}%)
          </span>
        </div>
      )}

      <Link
        to="/referral/rewards"
        className={`rf-btn rf-btn--block sm:self-start sm:w-auto ${
          unlocked ? 'rf-btn--primary' : 'rf-btn--secondary'
        }`}
      >
        <span>{t.dashboard.viewRewards}</span>
        <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
      </Link>
    </motion.section>
  );
}
