import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  MessageCircle,
  Send,
} from 'lucide-react';
import type { ReferralWhatsappInfo } from '../../../../lib/referralApi';
import { useIsDesktopHover } from '../referralMotion';

const OPENED_KEY_PREFIX = 'sv_ref_channel_opened_';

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
  const openedStorageKey = `${OPENED_KEY_PREFIX}${whatsapp.code || 'default'}`;

  const [channelOpened, setChannelOpened] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(openedStorageKey) === '1';
    } catch {
      return false;
    }
  });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [copied]);

  const handleOpenChannel = () => {
    setChannelOpened(true);
    try {
      window.sessionStorage.setItem(openedStorageKey, '1');
    } catch {
      // Ignore storage error
    }
    onClaimJoin();
  };

  const handleCopy = () => {
    if (!joinCode) return;
    setCopied(true);
    onCopyCode(joinCode);
  };

  const handleKeyCopy = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleCopy();
    }
  };

  return (
    <motion.section
      initial={reduceMotion || isVerified ? { opacity: 1 } : { scale: 1, opacity: 1 }}
      animate={
        reduceMotion || isVerified
          ? { opacity: 1 }
          : { scale: [1, 1.018, 1], opacity: 1 }
      }
      transition={reduceMotion ? { duration: 0 } : { duration: 0.65, ease: [0.2, 0.8, 0.2, 1] }}
      className="rf-card rf-card--verify flex flex-col gap-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <motion.span
            initial={reduceMotion ? false : { y: 0 }}
            animate={reduceMotion ? undefined : { y: [0, -3, 0] }}
            transition={{ duration: 0.55, delay: 0.15 }}
            className="inline-flex shrink-0"
          >
            <MessageCircle className="w-5 h-5 text-accent" aria-hidden="true" />
          </motion.span>
          <h2 className="rf-title-h2">Verify on WhatsApp</h2>
        </div>

        <AnimatePresence mode="wait">
          {isVerified ? (
            <motion.span
              key="chip-verified"
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.82 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ type: 'spring', stiffness: 460, damping: 26 }}
              className="rf-chip rf-chip--accent"
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Verified ✓</span>
            </motion.span>
          ) : (
            <motion.span
              key="chip-pending"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="rf-chip rf-chip--warning"
            >
              Pending verification
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      {!isVerified && (
        <>
          {/* Step 1: Join Channel */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`rf-micro font-semibold ${
                  channelOpened ? 'text-accent line-through' : 'text-ink-secondary'
                }`}
              >
                1. Join Channel
              </span>
              {channelOpened && (
                <motion.span
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="rf-chip rf-chip--accent"
                >
                  <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Opened ✓</span>
                </motion.span>
              )}
            </div>

            <motion.a
              href={channelUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleOpenChannel}
              whileTap={reduceMotion ? undefined : { scale: 0.96 }}
              whileHover={reduceMotion || !canHover ? undefined : { y: -1.5, scale: 1.015 }}
              className="rf-btn rf-btn--primary rf-btn--block rf-btn-sheen"
            >
              <MessageCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Join WhatsApp Channel</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </motion.a>
          </div>

          {/* Step 2: Tap-to-copy JOIN Code Box */}
          {joinCode && (
            <div className="flex flex-col gap-2">
              <span className="rf-micro font-semibold text-ink-secondary">
                2. Send JOIN Code
              </span>

              <div className="rf-code-box">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={handleCopy}
                  onKeyDown={handleKeyCopy}
                  aria-label={`Copy ${joinCode}`}
                  className="rf-code-tap-zone"
                >
                  <span className="rf-code-mono" data-testid="rf-join-code">
                    {joinCode}
                  </span>
                  <span className="rf-icon-btn" aria-hidden="true">
                    <AnimatePresence mode="wait">
                      {copied ? (
                        <motion.span
                          key="icon-check"
                          initial={reduceMotion ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ opacity: 0 }}
                          className="text-accent inline-flex"
                        >
                          <Check className="w-4 h-4" />
                        </motion.span>
                      ) : (
                        <motion.span
                          key="icon-copy"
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
                    onClick={handleCopy}
                    className="rf-btn rf-btn--secondary"
                  >
                    {copied ? (
                      <Check className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                    ) : (
                      <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{copied ? 'Copied ✓' : 'Copy Code'}</span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={reduceMotion ? undefined : { scale: 0.96 }}
                    whileHover={reduceMotion || !canHover ? undefined : { y: -1, scale: 1.015 }}
                    onClick={() => onSendWhatsapp(joinCode)}
                    className="rf-btn rf-btn--primary rf-btn-sheen"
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
            </div>
          )}
        </>
      )}
    </motion.section>
  );
}
