import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  MessageCircle,
  Send,
} from 'lucide-react';
import type { ReferralWhatsappInfo } from '../../../../lib/referralApi';
import { useIsDesktopHover } from '../referralMotion';

export interface VerifyWhatsappBlockProps {
  whatsapp: ReferralWhatsappInfo;
  onClaimJoin: () => void;
  onCopyCode: (text: string) => void;
  onSendWhatsapp: (text: string) => void;
}

export function VerifyWhatsappBlock({
  whatsapp,
  onClaimJoin,
  onCopyCode,
  onSendWhatsapp,
}: VerifyWhatsappBlockProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const canHover = useIsDesktopHover();
  const isVerified = Boolean(whatsapp.contactVerifiedAt);
  const joinCode = whatsapp.code
    ? whatsapp.prefilledMessage || `JOIN ${whatsapp.code}`
    : '';
  const channelUrl =
    whatsapp.whatsappChannelUrl ||
    'https://whatsapp.com/channel/0029VbEPSKyLo4hYaYtDBG31';

  return (
    <motion.section
      initial={reduceMotion || isVerified ? { opacity: 1 } : { scale: 1, opacity: 1 }}
      animate={
        reduceMotion || isVerified
          ? { opacity: 1 }
          : { scale: [1, 1.02, 1], opacity: 1 }
      }
      transition={reduceMotion ? { duration: 0 } : { duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}
      className="rf-card rf-card--verify flex flex-col gap-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MessageCircle className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
          <h2 className="rf-title-h2">Verify on WhatsApp</h2>
          {!isVerified && <span className="rf-chip rf-chip--neutral">2 steps</span>}
        </div>
        {isVerified ? (
          <span className="rf-chip rf-chip--accent">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Verified ✅</span>
          </span>
        ) : (
          <span className="rf-chip rf-chip--warning">Pending verification</span>
        )}
      </div>

      {!isVerified && (
        <>
          {/* Step 1: Join Channel */}
          <motion.a
            href={channelUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClaimJoin}
            whileTap={reduceMotion ? undefined : { scale: 0.97 }}
            whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
            className="rf-btn rf-btn--primary rf-btn--block"
          >
            <MessageCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>Join WhatsApp Channel</span>
            <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </motion.a>

          {/* Step 2: JOIN Code Box */}
          {joinCode && (
            <div className="rf-code-box">
              <div className="rf-code-row">
                <span className="rf-code-mono" data-testid="rf-join-code">
                  {joinCode}
                </span>
                <button
                  type="button"
                  onClick={() => onCopyCode(joinCode)}
                  aria-label="Copy JOIN code"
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
                  onClick={() => onCopyCode(joinCode)}
                  className="rf-btn rf-btn--secondary"
                >
                  <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Copy Code</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={reduceMotion ? undefined : { scale: 0.97 }}
                  whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
                  onClick={() => onSendWhatsapp(joinCode)}
                  className="rf-btn rf-btn--primary"
                >
                  <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Send on WhatsApp</span>
                </motion.button>
              </div>

              <p className="rf-micro text-ink-secondary m-0">
                Send from the same number.{' '}
                <span className="rf-hi-text text-ink-tertiary">उसी नंबर से भेजें।</span>
              </p>
            </div>
          )}
        </>
      )}
    </motion.section>
  );
}
