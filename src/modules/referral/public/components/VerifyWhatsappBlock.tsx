import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageCircle,
  ShieldCheck,
} from 'lucide-react';
import type { ReferralWhatsappInfo } from '../../../../lib/referralApi';
import { interpolate, useReferralI18n } from '../../i18n';
import { useIsDesktopHover } from '../referralMotion';

export interface VerifyWhatsappBlockProps {
  whatsapp: ReferralWhatsappInfo;
  joinClaimedAt: string | null;
  claimingJoin: boolean;
  onClaimJoin: () => void;
  onCopyCode: (text: string) => void;
  onSendWhatsapp: (text: string) => void;
}

export function VerifyWhatsappBlock({
  whatsapp,
  joinClaimedAt,
  claimingJoin,
  onClaimJoin,
  onCopyCode,
  onSendWhatsapp,
}: VerifyWhatsappBlockProps) {
  const { t, lang } = useReferralI18n();
  const reduceMotion = Boolean(useReducedMotion());
  const canHover = useIsDesktopHover();
  const isVerified = Boolean(whatsapp.contactVerifiedAt);
  const joinMessageText = whatsapp.code
    ? whatsapp.prefilledMessage || `JOIN ${whatsapp.code}`
    : '';
  const channelUrl =
    whatsapp.whatsappChannelUrl ||
    'https://whatsapp.com/channel/0029VbEPSKyLo4hYaYtDBG31';

  const statusChip = isVerified ? (
    <span className="rf-chip rf-chip--accent">
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{t.dashboard.statusContactVerified}</span>
    </span>
  ) : joinClaimedAt ? (
    <span className="rf-chip rf-chip--warning">{t.dashboard.statusJoinPending}</span>
  ) : (
    <span className="rf-chip rf-chip--warning">{t.dashboard.statusActionRequired}</span>
  );

  return (
    <motion.section
      initial={reduceMotion || isVerified ? { opacity: 1 } : { opacity: 1, scale: 1 }}
      animate={
        reduceMotion || isVerified
          ? { opacity: 1 }
          : { scale: [1, 1.02, 1], opacity: 1 }
      }
      transition={reduceMotion ? { duration: 0 } : { duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}
      className="rf-card rf-card--accent flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <span className="rf-icon-tile">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </span>
          <h2 className="rf-title-h2">{t.dashboard.verifyTwoStepsTitle}</h2>
        </div>
        {statusChip}
      </div>

      {isVerified ? (
        <div className="rf-banner rf-banner--success">
          <span className="inline-flex items-center gap-2 rf-label font-medium">
            <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              {interpolate(t.dashboard.contactVerifiedOn, {
                date: new Date(whatsapp.contactVerifiedAt!).toLocaleString('en-IN'),
              })}
            </span>
          </span>
        </div>
      ) : (
        <>
          {/* Step A: Join WhatsApp Channel */}
          <div className="flex flex-col gap-2">
            <span className="rf-micro text-ink-secondary uppercase">
              {t.dashboard.stepALabel}
            </span>
            <motion.a
              href={channelUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClaimJoin}
              whileTap={reduceMotion ? undefined : { scale: 0.97 }}
              whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
              className="rf-btn rf-btn--primary rf-btn--lg rf-btn--block"
            >
              <MessageCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{t.dashboard.joinChannelCta}</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </motion.a>
            {!joinClaimedAt && (
              <button
                type="button"
                disabled={claimingJoin}
                onClick={onClaimJoin}
                className="rf-btn rf-btn--ghost self-start"
              >
                {claimingJoin && <span className="rf-spinner" aria-hidden="true" />}
                <span>{t.dashboard.iClickedJoin}</span>
              </button>
            )}
          </div>

          {/* Step B: JOIN Code Box + Copy / Send */}
          {joinMessageText && (
            <div className="rf-code-box">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rf-micro text-ink-secondary uppercase">
                  {t.dashboard.stepBLabel}
                </span>
                {whatsapp.expiresAt && (
                  <span className="rf-micro text-ink-tertiary tabular-nums">
                    {interpolate(t.dashboard.expiresPrefix, {
                      date: new Date(whatsapp.expiresAt).toLocaleDateString('en-IN'),
                    })}
                  </span>
                )}
              </div>

              <div className="rf-code-mono" data-testid="rf-join-code">
                {joinMessageText}
              </div>

              <div className="rf-verify-btn-grid">
                <motion.button
                  type="button"
                  whileTap={reduceMotion ? undefined : { scale: 0.97 }}
                  whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
                  onClick={() => onCopyCode(joinMessageText)}
                  className="rf-btn rf-btn--secondary"
                >
                  <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t.dashboard.copyCode}</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={reduceMotion ? undefined : { scale: 0.97 }}
                  whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
                  onClick={() => onSendWhatsapp(joinMessageText)}
                  className="rf-btn rf-btn--primary"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t.dashboard.sendOnWhatsapp}</span>
                </motion.button>
              </div>

              <p className="rf-micro text-ink-secondary m-0">
                {t.dashboard.sameNumberHelper}
                {lang === 'en' && (
                  <>
                    <br />
                    <span className="rf-hi-text text-ink-tertiary">
                      इसी पंजीकृत WhatsApp नंबर से यह पूरा कोड भेजें।
                    </span>
                  </>
                )}
              </p>

              {!whatsapp.webhookConfigured && (
                <p className="rf-micro text-ink-tertiary m-0">
                  {t.dashboard.webhookManualNote}
                </p>
              )}
            </div>
          )}

          <p className="rf-micro text-ink-tertiary m-0">{t.dashboard.waDisclosure}</p>
        </>
      )}
    </motion.section>
  );
}
