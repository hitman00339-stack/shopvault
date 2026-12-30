import { motion, useReducedMotion } from 'framer-motion';
import type { ReferralMyReferralItem } from '../../../../lib/referralApi';
import { buildFadeUpItem } from '../referralMotion';

function mapChipClass(tone: ReferralMyReferralItem['statusTone']): string {
  switch (tone) {
    case 'success':
      return 'rf-chip rf-chip--accent';
    case 'warning':
      return 'rf-chip rf-chip--warning';
    case 'danger':
      return 'rf-chip rf-chip--danger';
    default:
      return 'rf-chip rf-chip--neutral';
  }
}

export function ReferralRow({ item }: { item: ReferralMyReferralItem }) {
  const reduceMotion = Boolean(useReducedMotion());
  const dateSource = item.contactVerifiedAt || item.eligibleAt || item.createdAt;
  const formattedDate = new Date(dateSource).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <motion.div
      variants={buildFadeUpItem(reduceMotion)}
      className="rf-card flex flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-3 min-w-0">
        <span className="rf-label font-semibold text-ink truncate min-w-0">
          {item.maskedName}
        </span>
        <span className={`${mapChipClass(item.statusTone)} shrink-0`}>
          {item.statusLabel}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rf-micro text-ink-secondary tabular-nums">
        <span>{item.maskedPhone}</span>
        <span>{formattedDate}</span>
      </div>

      {item.reason && (
        <p className="rf-micro text-danger m-0 break-words">{item.reason}</p>
      )}
    </motion.div>
  );
}
