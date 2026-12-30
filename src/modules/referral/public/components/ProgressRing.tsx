import { motion, useReducedMotion } from 'framer-motion';
import { Skeleton } from '../../../../components/ui';
import { useReferralI18n } from '../../i18n';
import { useAnimatedCount } from '../referralMotion';

const RING_SIZE = 132;
const RING_STROKE = 11;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface ProgressRingProps {
  eligible: number;
  target: number;
  loading?: boolean;
}

export function ProgressRing({ eligible, target, loading = false }: ProgressRingProps) {
  const { t, lang } = useReferralI18n();
  const reduceMotion = Boolean(useReducedMotion());
  const safeTarget = Math.max(1, target);
  const clamped = Math.min(safeTarget, Math.max(0, eligible));
  const pct = Math.min(100, Math.round((clamped / safeTarget) * 100));
  const remaining = Math.max(0, safeTarget - eligible);
  const animatedCount = useAnimatedCount(eligible, reduceMotion);
  const targetOffset = RING_CIRCUMFERENCE * (1 - pct / 100);

  if (loading) {
    return (
      <section className="rf-card flex flex-col sm:flex-row items-center gap-5" aria-busy="true">
        <Skeleton variant="card" className="w-32 h-32 rounded-full shrink-0" />
        <div className="flex-1 w-full flex flex-col gap-3">
          <Skeleton variant="heading" className="w-48" />
          <Skeleton variant="text" />
        </div>
      </section>
    );
  }

  return (
    <section className="rf-card rf-card--accent flex flex-col sm:flex-row items-center gap-5 sm:gap-6">
      <div className="rf-ring-wrap">
        <svg
          width={RING_SIZE}
          height={RING_SIZE}
          viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
          className="-rotate-90"
          role="img"
          aria-label={`${eligible} of ${safeTarget} eligible referrals`}
        >
          <circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            fill="none"
            strokeWidth={RING_STROKE}
            className="rf-ring-track"
          />
          <motion.circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            fill="none"
            strokeWidth={RING_STROKE}
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            initial={reduceMotion ? { strokeDashoffset: targetOffset } : { strokeDashoffset: RING_CIRCUMFERENCE }}
            animate={{ strokeDashoffset: targetOffset }}
            transition={reduceMotion ? { duration: 0.15 } : { duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}
            className="rf-ring-fill"
          />
        </svg>
        <div className="rf-ring-center">
          <span className="rf-title-h1 tabular-nums leading-none">
            {animatedCount}/{safeTarget}
          </span>
          <span className="rf-micro text-ink-secondary tabular-nums mt-1">
            {pct}%
          </span>
        </div>
      </div>

      <div className="flex-1 w-full min-w-0 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="rf-title-h2">{t.dashboard.eligibleLabel}</h2>
          <span className={`rf-chip tabular-nums ${remaining === 0 ? 'rf-chip--accent' : 'rf-chip--neutral'}`}>
            {remaining > 0 ? `${remaining} left` : t.dashboard.targetReached}
          </span>
        </div>

        <div
          className="rf-progress-track"
          role="progressbar"
          aria-label={t.dashboard.progressAria}
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="rf-progress-fill" style={{ width: `${pct}%` }} />
        </div>

        <p className="rf-label text-ink-secondary m-0">
          {t.dashboard.instantVerifyCaption}
          {lang === 'en' && (
            <>
              <br />
              <span className="rf-hi-text rf-micro text-ink-tertiary">
                हर सत्यापित दोस्त तुरंत गिना जाता है।
              </span>
            </>
          )}
        </p>
      </div>
    </section>
  );
}
