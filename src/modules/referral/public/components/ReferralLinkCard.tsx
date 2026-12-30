import { motion, useReducedMotion } from 'framer-motion';
import { Copy, Link2, MessageCircle } from 'lucide-react';
import { useIsDesktopHover } from '../referralMotion';

export interface ReferralLinkCardProps {
  referralUrl: string;
  onCopyLink: () => void;
  onShareWhatsapp: () => void;
}

export function ReferralLinkCard({
  referralUrl,
  onCopyLink,
  onShareWhatsapp,
}: ReferralLinkCardProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const canHover = useIsDesktopHover();

  return (
    <section className="rf-card flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Link2 className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
        <h2 className="rf-title-h2">Your referral link</h2>
      </div>

      <div className="rf-url-row">
        <span className="rf-url-text" title={referralUrl || undefined}>
          {referralUrl || 'Generating link…'}
        </span>
        <button
          type="button"
          onClick={onCopyLink}
          disabled={!referralUrl}
          aria-label="Copy referral link"
          className="rf-icon-btn"
        >
          <Copy className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="rf-verify-btn-grid">
        <motion.button
          type="button"
          whileTap={reduceMotion ? undefined : { scale: 0.97 }}
          whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
          onClick={onCopyLink}
          disabled={!referralUrl}
          className="rf-btn rf-btn--secondary"
        >
          <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Copy Link</span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={reduceMotion ? undefined : { scale: 0.97 }}
          whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
          onClick={onShareWhatsapp}
          disabled={!referralUrl}
          className="rf-btn rf-btn--primary"
        >
          <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Share on WhatsApp</span>
        </motion.button>
      </div>
    </section>
  );
}
