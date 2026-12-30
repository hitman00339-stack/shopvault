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
  const animatedCount = useAnimatedCount(eligible, reduceMotion);
  const targetOffset = RING_CIRCUMFERENCE * (1 - pct / 100);

  if (loading) {
    return (
      <section className="rf-card flex items-center gap-4" aria-busy="true">
        <Skeleton variant="card" className="w-28 h-28 rounded-full shrink-0" />
        <div className="flex-1 flex flex-col gap-2">
          <Skeleton variant="heading" className="w-28" />
          <Skeleton variant="text" className="w-40" />
        </div>
      </section>
    );
  }

  return (
    <section className="rf-card flex items-center gap-4 sm:gap-6">
      <div className="rf-ring-wrap">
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
                : { duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }
            }
            className="rf-ring-fill"
          />
        </svg>
        <div className="rf-ring-center">
          <span className="rf-title-h2 font-bold tabular-nums leading-none">
            {animatedCount} / {safeTarget}
          </span>
        </div>
      </div>

      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="rf-title-h1 tabular-nums">
            {animatedCount} / {safeTarget}
          </span>
          <span className="rf-chip rf-chip--accent tabular-nums">{pct}%</span>
        </div>
        <p className="rf-label text-ink-secondary m-0">
          Verified friends count instantly.
        </p>
      </div>
    </section>
  );
}
