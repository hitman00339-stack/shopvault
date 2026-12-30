import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, Copy, Link2, MessageCircle } from 'lucide-react';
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
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [copied]);

  const triggerCopy = () => {
    if (!referralUrl) return;
    setCopied(true);
    onCopyLink();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      triggerCopy();
    }
  };

  return (
    <section className="rf-card flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Link2 className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
        <h2 className="rf-title-h2">Your referral link</h2>
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={triggerCopy}
        onKeyDown={handleKeyDown}
        aria-label="Copy referral link"
        className="rf-url-row"
      >
        <span className="rf-url-text" title={referralUrl || undefined}>
          {referralUrl || 'Generating link…'}
        </span>
        <span className="rf-icon-btn" aria-hidden="true">
          <AnimatePresence mode="wait">
            {copied ? (
              <motion.span
                key="link-check"
                initial={reduceMotion ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ opacity: 0 }}
                className="text-accent inline-flex"
              >
                <Check className="w-4 h-4" />
              </motion.span>
            ) : (
              <motion.span
                key="link-copy"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="inline-flex"
              >
                <Copy className="w-4 h-4" />
              </motion.span>
            )}
          </AnimatePresence>
        </span>
      </div>

      <div className="rf-verify-btn-grid">
        <motion.button
          type="button"
          whileTap={reduceMotion ? undefined : { scale: 0.96 }}
          whileHover={reduceMotion || !canHover ? undefined : { y: -1, scale: 1.015 }}
          onClick={triggerCopy}
          disabled={!referralUrl}
          className="rf-btn rf-btn--secondary"
        >
          {copied ? (
            <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
          ) : (
            <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{copied ? 'Copied ✓' : 'Copy Link'}</span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={reduceMotion ? undefined : { scale: 0.96 }}
          whileHover={reduceMotion || !canHover ? undefined : { y: -1.5, scale: 1.015 }}
          onClick={onShareWhatsapp}
          disabled={!referralUrl}
          className="rf-btn rf-btn--primary rf-btn-sheen"
        >
          <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Share on WhatsApp</span>
        </motion.button>
      </div>
    </section>
  );
}
