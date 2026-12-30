import { motion, useReducedMotion } from 'framer-motion';
import { Skeleton } from '../../../../components/ui';
import { useAnimatedCount } from '../referralMotion';

const RING_SIZE = 112;
const RING_STROKE = 10;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface ProgressRingProps {
  eligible: number;
  target: number;
  loading?: boolean;
}

export function ProgressRing({ eligible, target, loading = false }: ProgressRingProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const safeTarget = Math.max(1, target);
  const clamped = Math.min(safeTarget, Math.max(0, eligible));
  const pct = Math.min(100, Math.round((clamped / safeTarget) * 100));
  const remaining = Math.max(0, safeTarget - eligible);
  const animatedCount = useAnimatedCount(eligible, reduceMotion);
  const animatedRemaining = useAnimatedCount(remaining, reduceMotion);
  const targetOffset = RING_CIRCUMFERENCE * (1 - pct / 100);

  // Build 4 milestone segments scaled to target (e.g. 5, 10, 15, 20)
  const milestones = [0.25, 0.5, 0.75, 1].map((frac, idx) => {
    const startVal = idx * 0.25 * safeTarget;
    const endVal = frac * safeTarget;
    const segFill = Math.max(0, Math.min(100, ((clamped - startVal) / Math.max(0.01, endVal - startVal)) * 100));
    return { label: Math.round(endVal), pct: segFill, reached: clamped >= Math.round(endVal) };
  });

  if (loading) {
    return (
      <section className="rf-card flex flex-col gap-3" aria-busy="true">
        <div className="flex items-center gap-4">
          <Skeleton variant="card" className="w-28 h-28 rounded-full shrink-0" />
          <div className="flex-1 flex flex-col gap-2">
            <Skeleton variant="heading" className="w-32" />
            <Skeleton variant="text" className="w-44" />
          </div>
        </div>
        <div className="rf-milestones">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} variant="pill" className="h-2" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="rf-card flex flex-col gap-3.5">
      <div className="flex items-center gap-4 sm:gap-6">
        <motion.div
          key={`ring-${eligible}`}
          initial={reduceMotion ? false : { scale: 0.96 }}
          animate={reduceMotion ? { scale: 1 } : { scale: [1, 1.045, 1] }}
          transition={{ duration: 0.42, ease: [0.2, 0.8, 0.2, 1] }}
          className="rf-ring-wrap"
        >
          <svg
            width={RING_SIZE}
            height={RING_SIZE}
            viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            className="-rotate-90"
            role="img"
            aria-label={`${eligible} of ${safeTarget} verified referrals`}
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
              initial={
                reduceMotion
                  ? { strokeDashoffset: targetOffset }
                  : { strokeDashoffset: RING_CIRCUMFERENCE }
              }
              animate={{ strokeDashoffset: targetOffset }}
              transition={
                reduceMotion
                  ? { duration: 0.15 }
                  : { duration: 0.65, ease: [0.2, 0.8, 0.2, 1] }
              }
              className="rf-ring-fill"
            />
          </svg>
          <div className="rf-ring-center">
            <span className="rf-title-h2 font-bold tabular-nums leading-none">
              {animatedCount} / {safeTarget}
            </span>
          </div>
        </motion.div>

        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="rf-title-h2 tabular-nums">
              {animatedCount} verified
            </h2>
            <span className={`rf-chip tabular-nums ${remaining === 0 ? 'rf-chip--accent' : 'rf-chip--neutral'}`}>
              {pct}%
            </span>
          </div>
          <p className="rf-label text-ink-secondary m-0 tabular-nums">
            {remaining > 0
              ? `${animatedRemaining} more to unlock reward`
              : 'Goal reached 🎉'}
          </p>
        </div>
      </div>

      {/* Progressive milestone ticks (e.g. 5, 10, 15, 20) */}
      <div className="rf-milestones" aria-label="Referral milestones">
        {milestones.map((m) => (
          <div key={m.label} className="rf-milestone-col">
            <div className="rf-milestone-track">
              <motion.div
                className="rf-milestone-fill"
                initial={reduceMotion ? { width: `${m.pct}%` } : { width: '0%' }}
                animate={{ width: `${m.pct}%` }}
                transition={
                  reduceMotion
                    ? { duration: 0.15 }
                    : { duration: 0.55, ease: [0.2, 0.8, 0.2, 1] }
                }
              />
            </div>
            <span
              className={`rf-milestone-num ${m.reached ? 'rf-milestone-num--reached' : ''}`.trim()}
            >
              {m.label}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
