import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { AlertTriangle, ArrowRight, CheckCircle2, Sparkles } from 'lucide-react';
import { saveAttribution, trackReferralVisit } from '../../../lib/referralApi';
import { interpolate, useReferralI18n } from '../i18n';
import { ReferralPublicShell } from './ReferralSharedChrome';

function ReferralCaptureBody() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const { t } = useReferralI18n();
  const shouldReduceMotion = useReducedMotion();
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [referrerFirstName, setReferrerFirstName] = useState('');
  const [campaignTitle, setCampaignTitle] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const clean = code.trim();
    if (!clean) {
      setState('error');
      setErrorMsg(t.capture.missingCode);
      return;
    }

    let cancelled = false;
    void trackReferralVisit(clean)
      .then((res) => {
        if (cancelled) return;
        saveAttribution(res.attributionToken, res.code);
        setReferrerFirstName(res.referrerFirstName);
        setCampaignTitle(res.campaign.title);
        setState('ok');
      })
      .catch((err) => {
        if (cancelled) return;
        setState('error');
        setErrorMsg(err instanceof Error ? err.message : t.capture.invalidCode);
      });

    return () => {
      cancelled = true;
    };
  }, [code, t.capture.invalidCode, t.capture.missingCode]);

  return (
    <div className="rf-stage max-w-lg mx-auto w-full py-6">
      <div className="relative">
        <div className="rf-glow-aura" aria-hidden="true" />
        <div className="rf-glow-card-wrap">
          <div className="rf-glow-card p-6 sm:p-8 flex flex-col gap-4 items-center text-center">
            {state === 'loading' && (
              <>
                <span className="sv-spinner" aria-hidden="true" />
                <h1 className="sv-h2 text-ink m-0">{t.capture.validating}</h1>
                <p className="sv-label text-ink-secondary m-0">
                  {t.capture.codeLabel} <strong>{code.toUpperCase()}</strong>
                </p>
              </>
            )}

            {state === 'ok' && (
              <>
                <span className="sv-chip rf-shimmer-badge inline-flex items-center gap-1.5 font-bold px-3.5 py-1">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.capture.inviteRecorded}</span>
                </span>
                <span className="rf-sticker w-14 h-14">
                  <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
                </span>
                <h1 className="sv-h1 rf-shimmer-text m-0">
                  {interpolate(t.capture.invitedBy, { name: referrerFirstName })}
                </h1>
                <p className="sv-body text-ink-secondary m-0 leading-relaxed">
                  {interpolate(t.capture.readyDesc, { campaign: campaignTitle })}
                </p>
                <motion.button
                  type="button"
                  whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
                  onClick={() => navigate('/referral/register')}
                  className="rf-glow-btn w-full min-h-13 px-6 rounded-[var(--r-md)] sv-body font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>{t.capture.continueBtn}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </motion.button>
              </>
            )}

            {state === 'error' && (
              <>
                <AlertTriangle className="w-12 h-12 text-warning" aria-hidden="true" />
                <h1 className="sv-h2 text-ink m-0">{t.capture.unavailableTitle}</h1>
                <p className="sv-label text-ink-secondary m-0">{errorMsg}</p>
                <Link
                  to="/referral"
                  className="inline-flex items-center justify-center min-h-12 px-5 rounded-[var(--r-md)] border border-line bg-surface text-ink sv-label font-semibold no-underline"
                >
                  {t.capture.viewCampaign}
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ReferralCapturePage() {
  return (
    <ReferralPublicShell>
      <ReferralCaptureBody />
    </ReferralPublicShell>
  );
}
