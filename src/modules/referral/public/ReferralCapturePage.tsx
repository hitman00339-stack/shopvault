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
  const reduceMotion = Boolean(useReducedMotion());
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
    <div className="rf-form-shell py-4">
      <motion.div
        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="rf-card rf-card--hero flex flex-col gap-4 items-center text-center"
      >
        {state === 'loading' && (
          <>
            <span className="rf-spinner text-accent" aria-hidden="true" />
            <h1 className="rf-title-h2">{t.capture.validating}</h1>
            <p className="rf-label text-ink-secondary m-0">
              {t.capture.codeLabel} <strong>{code.toUpperCase()}</strong>
            </p>
          </>
        )}

        {state === 'ok' && (
          <>
            <span className="rf-chip rf-chip--accent">
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t.capture.inviteRecorded}</span>
            </span>
            <span className="rf-icon-tile">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            </span>
            <h1 className="rf-title-h1">
              {interpolate(t.capture.invitedBy, { name: referrerFirstName })}
            </h1>
            <p className="rf-body">
              {interpolate(t.capture.readyDesc, { campaign: campaignTitle })}
            </p>
            <motion.button
              type="button"
              whileTap={reduceMotion ? undefined : { scale: 0.97 }}
              onClick={() => navigate('/referral/register')}
              className="rf-btn rf-btn--primary rf-btn--lg rf-btn--block"
            >
              <span>{t.capture.continueBtn}</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </motion.button>
          </>
        )}

        {state === 'error' && (
          <>
            <span className="rf-icon-tile rf-icon-tile--warning">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </span>
            <h1 className="rf-title-h2">{t.capture.unavailableTitle}</h1>
            <p className="rf-label text-ink-secondary m-0">{errorMsg}</p>
            <Link to="/referral" className="rf-btn rf-btn--secondary">
              {t.capture.viewCampaign}
            </Link>
          </>
        )}
      </motion.div>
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
