import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, Sparkles } from 'lucide-react';
import { saveAttribution, trackReferralVisit } from '../../../lib/referralApi';
import { ReferralPublicShell } from './ReferralSharedChrome';

export function ReferralCapturePage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [referrerFirstName, setReferrerFirstName] = useState('');
  const [campaignTitle, setCampaignTitle] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const clean = code.trim();
    if (!clean) {
      setState('error');
      setErrorMsg('Referral code is missing.');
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
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'This referral link is invalid or inactive.',
        );
      });

    return () => {
      cancelled = true;
    };
  }, [code]);

  return (
    <ReferralPublicShell>
      <div className="rf-stage max-w-lg mx-auto w-full py-6">
        <div className="relative">
          <div className="rf-glow-aura" aria-hidden="true" />
          <div className="rf-glow-card-wrap">
            <div className="rf-glow-card p-6 sm:p-8 flex flex-col gap-4 items-center text-center">
              {state === 'loading' && (
                <>
                  <span className="sv-spinner" aria-hidden="true" />
                  <h1 className="sv-h2 text-ink m-0">Validating referral invite…</h1>
                  <p className="sv-label text-ink-secondary m-0">
                    Code: <strong>{code.toUpperCase()}</strong>
                  </p>
                </>
              )}

              {state === 'ok' && (
                <>
                  <span className="sv-chip rf-shimmer-badge inline-flex items-center gap-1.5 font-semibold px-3.5 py-1">
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Invite Recorded</span>
                  </span>
                  <CheckCircle2 className="w-12 h-12 text-success" aria-hidden="true" />
                  <h1 className="sv-h1 rf-shimmer-text m-0">
                    Invited by {referrerFirstName}
                  </h1>
                  <p className="sv-body text-ink-secondary m-0 leading-relaxed">
                    Your invite for <strong>{campaignTitle}</strong> is ready. Verify your
                    10-digit mobile number via SMS OTP to activate your personal referral link.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('/referral/register')}
                    className="rf-glow-btn w-full min-h-13 px-6 rounded-[var(--r-md)] sv-body font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Continue to Registration</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </>
              )}

              {state === 'error' && (
                <>
                  <AlertTriangle className="w-12 h-12 text-warning" aria-hidden="true" />
                  <h1 className="sv-h2 text-ink m-0">Invite link unavailable</h1>
                  <p className="sv-label text-ink-secondary m-0">{errorMsg}</p>
                  <Link
                    to="/referral"
                    className="inline-flex items-center justify-center min-h-12 px-5 rounded-[var(--r-md)] border border-line bg-surface text-ink sv-label font-semibold no-underline"
                  >
                    View active campaign
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </ReferralPublicShell>
  );
}
