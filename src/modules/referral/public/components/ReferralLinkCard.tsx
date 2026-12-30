import { motion, useReducedMotion } from 'framer-motion';
import { Copy, MessageCircle, Share2 } from 'lucide-react';
import { interpolate, useReferralI18n } from '../../i18n';
import { useIsDesktopHover } from '../referralMotion';

export interface ReferralLinkCardProps {
  referralCode: string | null;
  referralUrl: string;
  onCopyLink: () => void;
  onShareWhatsapp: () => void;
  onShareNative: () => void;
}

export function ReferralLinkCard({
  referralCode,
  referralUrl,
  onCopyLink,
  onShareWhatsapp,
  onShareNative,
}: ReferralLinkCardProps) {
  const { t } = useReferralI18n();
  const reduceMotion = Boolean(useReducedMotion());
  const canHover = useIsDesktopHover();

  return (
    <section className="rf-card flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="rf-title-h2">{t.dashboard.linkTitle}</h2>
        {referralCode && (
          <span className="rf-chip rf-chip--neutral tabular-nums">
            {interpolate(t.dashboard.codeLabel, { code: referralCode })}
          </span>
        )}
      </div>

      <div className="rf-url-box" title={referralUrl || undefined}>
        {referralUrl || t.dashboard.generatingLink}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <motion.button
          type="button"
          whileTap={reduceMotion ? undefined : { scale: 0.97 }}
          whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
          onClick={onShareWhatsapp}
          disabled={!referralUrl}
          className="rf-btn rf-btn--primary rf-btn--block"
        >
          <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t.dashboard.shareWhatsapp}</span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={reduceMotion ? undefined : { scale: 0.97 }}
          whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
          onClick={onCopyLink}
          disabled={!referralUrl}
          className="rf-btn rf-btn--secondary rf-btn--block"
        >
          <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t.dashboard.copyLink}</span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={reduceMotion ? undefined : { scale: 0.97 }}
          whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
          onClick={onShareNative}
          disabled={!referralUrl}
          className="rf-btn rf-btn--ghost rf-btn--block"
        >
          <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t.dashboard.nativeShare}</span>
        </motion.button>
      </div>
    </section>
  );
}
