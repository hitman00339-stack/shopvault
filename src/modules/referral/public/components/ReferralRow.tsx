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
  const shortDate = new Date(dateSource).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });

  return (
    <motion.div variants={buildFadeUpItem(reduceMotion)} className="rf-ref-row">
      <span className="rf-label font-semibold text-ink truncate min-w-0 flex-1">
        {item.maskedName}
      </span>
      <span className={`${mapChipClass(item.statusTone)} shrink-0`}>
        {item.statusLabel}
      </span>
      <span className="rf-micro text-ink-tertiary tabular-nums shrink-0">
        {shortDate}
      </span>
    </motion.div>
  );
}
