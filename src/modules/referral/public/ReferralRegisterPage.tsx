import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  Lock,
  Phone,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { Button, Input, Toast } from '../../../components/ui';
import {
  clearStoredAttribution,
  fetchPublicCampaign,
  getReferralSessionToken,
  getStoredAttribution,
  registerReferralParticipant,
  saveReferralSessionToken,
  sendReferralOtp,
  verifyReferralOtp,
} from '../../../lib/referralApi';
import { ReferralPublicShell } from './ReferralSharedChrome';

export function ReferralRegisterPage() {
  const navigate = useNavigate();
  const shouldReduceMotion = useReducedMotion();
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [step, setStep] = useState<'details' | 'otp' | 'complete'>('details');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [otp, setOtp] = useState('');
  const [verificationId, setVerificationId] = useState('');
  const [otpProof, setOtpProof] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const attribution = getStoredAttribution();

  useQuery({
    queryKey: ['referral', 'public-campaign'],
    queryFn: () => fetchPublicCampaign(),
    staleTime: 60_000,
  });

  useEffect(() => {
    if (getReferralSessionToken()) {
      navigate('/referral/dashboard', { replace: true });
    }
  }, [navigate]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = window.setTimeout(() => setCooldownSec((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldownSec]);

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);
    if (mode === 'register' && fullName.trim().length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) {
      setErrorMsg('Please enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (mode === 'register' && !consentAccepted) {
      setErrorMsg('Please accept the campaign rules and privacy notice.');
      return;
    }

    setBusy(true);
    try {
      const res = await sendReferralOtp({
        phone: phone.trim(),
        purpose: mode === 'login' ? 'LOGIN' : 'REGISTER',
      });
      setCooldownSec(res.cooldownSec || 60);
      setDevOtpHint(res.devOtp ?? null);
      setStep('otp');
      setToastTone('success');
      setToast('SMS OTP sent to your mobile number.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to send SMS OTP right now. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!/^\d{6}$/.test(otp.trim())) {
      setErrorMsg('Enter the 6-digit SMS OTP code.');
      return;
    }

    setBusy(true);
    try {
      const res = await verifyReferralOtp({
        phone: phone.trim(),
        otp: otp.trim(),
        purpose: mode === 'login' ? 'LOGIN' : 'REGISTER',
      });

      if (mode === 'login' && res.sessionToken) {
        saveReferralSessionToken(res.sessionToken);
        navigate('/referral/dashboard', { replace: true });
        return;
      }

      if (res.verificationId && res.otpProof) {
        setVerificationId(res.verificationId);
        setOtpProof(res.otpProof);

        const reg = await registerReferralParticipant({
          fullName: fullName.trim(),
          phone: phone.trim(),
          consentAccepted,
          verificationId: res.verificationId,
          otpProof: res.otpProof,
          attributionToken: attribution.token,
          referralCode: attribution.code,
        });

        saveReferralSessionToken(reg.sessionToken);
        clearStoredAttribution();
        setStep('complete');
        setToastTone('success');
        setToast('Registration complete! Welcome to the referral campaign.');
        window.setTimeout(() => navigate('/referral/dashboard', { replace: true }), 500);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const entranceProps = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 16, scale: 0.985 }, animate: { opacity: 1, y: 0, scale: 1 } };

  return (
    <ReferralPublicShell>
      <div className="rf-stage max-w-lg mx-auto w-full py-2 sm:py-6 flex flex-col gap-5">
        {/* Subtle floating ambient glow orbs & ring */}
        <div className="rf-ambient-bg" aria-hidden="true">
          <div className="rf-orb-1" />
          <div className="rf-orb-2" />
          <div className="rf-ring" />
        </div>

        <motion.header
          {...entranceProps}
          transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
          className="relative z-10 flex flex-col items-center text-center gap-2.5"
        >
          <span className="sv-chip rf-shimmer-badge font-semibold inline-flex items-center gap-1.5 px-3.5 py-1.5">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Mobile OTP verification via SMS</span>
          </span>
          <h1 className="sv-h1 rf-shimmer-text m-0">
            {mode === 'register' ? 'Join Referral Campaign' : 'Participant Sign In'}
          </h1>
          <p className="sv-label text-ink-secondary m-0 max-w-md">
            {mode === 'register'
              ? 'Secure 10-digit mobile OTP. Get your unique referral link in seconds.'
              : 'Sign in with your registered 10-digit mobile number.'}
          </p>
        </motion.header>

        {/* Prominent New Member CTA vs muted Returning Sign In */}
        <div className="relative z-10 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setStep('details');
              setErrorMsg(null);
            }}
            aria-pressed={mode === 'register'}
            className={`min-h-12 px-5 rounded-full inline-flex items-center justify-center gap-2 sv-label font-semibold cursor-pointer ${
              mode === 'register'
                ? 'rf-glow-btn'
                : 'bg-surface text-accent border border-accent'
            }`}
          >
            <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>New Member — Join Campaign</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setStep('details');
              setErrorMsg(null);
            }}
            aria-pressed={mode === 'login'}
            className={`min-h-11 px-4 sv-label font-medium cursor-pointer rf-mode-secondary ${
              mode === 'login' ? 'text-ink border-accent' : ''
            }`}
          >
            Returning Sign In
          </button>
        </div>

        {mode === 'register' && attribution.code && (
          <div
            className="relative z-10 p-3 rounded-[var(--r-md)] border border-line flex items-center justify-center gap-2"
            style={{ backgroundColor: 'var(--success-soft)' }}
          >
            <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
            <span className="sv-label text-ink">
              Referral invite attached: <strong>{attribution.code}</strong>
            </span>
          </div>
        )}

        {/* Luminous Glass Card with Animated Glow Border */}
        <motion.div
          {...entranceProps}
          transition={{ duration: 0.36, delay: shouldReduceMotion ? 0 : 0.05, ease: [0.2, 0.8, 0.2, 1] }}
          className="relative z-10"
        >
          <div className="rf-glow-aura" aria-hidden="true" />
          <div className="rf-glow-card-wrap">
            <div className="rf-glow-card rf-glow-inputs p-5 sm:p-7 flex flex-col gap-4">
              {step === 'complete' ? (
                <div className="py-6 flex flex-col items-center gap-3 text-center">
                  <CheckCircle2 className="w-12 h-12 text-success" aria-hidden="true" />
                  <h2 className="sv-h2 text-ink m-0">Mobile Verified ✓</h2>
                  <p className="sv-label text-ink-secondary m-0">
                    Redirecting to your Referral Dashboard…
                  </p>
                </div>
              ) : step === 'details' ? (
                <form onSubmit={handleSendOtp} className="flex flex-col gap-4">
                  {mode === 'register' && (
                    <Input
                      label="Full Name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your full name"
                      leftIcon={<User className="w-4 h-4" aria-hidden="true" />}
                      required
                    />
                  )}
                  <Input
                    type="tel"
                    inputMode="numeric"
                    label="Mobile Number (10-digit Indian)"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="9876543210"
                    leftIcon={<Phone className="w-4 h-4" aria-hidden="true" />}
                    required
                  />

                  {mode === 'register' && (
                    <label className="flex items-start gap-2.5 cursor-pointer min-h-11 pt-1">
                      <input
                        type="checkbox"
                        checked={consentAccepted}
                        onChange={(e) => setConsentAccepted(e.target.checked)}
                        className="mt-1 w-4 h-4 shrink-0"
                      />
                      <span className="sv-micro text-ink-secondary leading-relaxed">
                        I agree to the{' '}
                        <Link to="/referral/terms" className="text-accent underline">
                          campaign rules and privacy notice
                        </Link>
                        , including anti-fraud review, retention waiting period, and manual reward approval.
                      </span>
                    </label>
                  )}

                  {errorMsg && (
                    <p role="alert" className="sv-label text-danger m-0">
                      {errorMsg}
                    </p>
                  )}

                  <motion.button
                    type="submit"
                    disabled={busy}
                    whileHover={shouldReduceMotion || busy ? undefined : { scale: 1.015 }}
                    whileTap={shouldReduceMotion || busy ? undefined : { scale: 0.98 }}
                    className="rf-glow-btn w-full min-h-13 px-6 rounded-[var(--r-md)] sv-body font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{busy ? 'Sending SMS OTP…' : 'Send Verification Code'}</span>
                    {!busy && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                  </motion.button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="flex flex-col gap-4">
                  <div className="flex items-center justify-center gap-2 text-ink-secondary sv-label">
                    <ShieldCheck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                    <span>Enter the 6-digit code sent via SMS.</span>
                  </div>

                  {devOtpHint && (
                    <div
                      className="p-2.5 rounded-[var(--r-sm)] border border-line sv-micro text-ink"
                      style={{ backgroundColor: 'var(--warning-soft)' }}
                    >
                      Dev-only test code: <strong>{devOtpHint}</strong>
                    </div>
                  )}

                  <Input
                    type="text"
                    inputMode="numeric"
                    label="6-digit SMS OTP"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    leftIcon={<Lock className="w-4 h-4" aria-hidden="true" />}
                    autoFocus
                    required
                  />

                  {errorMsg && (
                    <p role="alert" className="sv-label text-danger m-0">
                      {errorMsg}
                    </p>
                  )}

                  <motion.button
                    type="submit"
                    disabled={busy}
                    whileHover={shouldReduceMotion || busy ? undefined : { scale: 1.015 }}
                    whileTap={shouldReduceMotion || busy ? undefined : { scale: 0.98 }}
                    className="rf-glow-btn w-full min-h-13 px-6 rounded-[var(--r-md)] sv-body font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>
                      {busy
                        ? 'Verifying…'
                        : mode === 'login'
                          ? 'Verify & Sign In'
                          : 'Verify & Complete Registration'}
                    </span>
                  </motion.button>

                  <div className="flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setStep('details');
                        setOtp('');
                        setErrorMsg(null);
                      }}
                      className="min-h-11"
                    >
                      Edit details
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={cooldownSec > 0 || busy}
                      onClick={() => void handleSendOtp()}
                      className="min-h-11"
                    >
                      {cooldownSec > 0 ? `Resend in ${cooldownSec}s` : 'Resend SMS OTP'}
                    </Button>
                  </div>
                  {verificationId && otpProof && (
                    <span className="sv-micro text-success text-center">OTP verified. Finalizing…</span>
                  )}
                </form>
              )}
            </div>
          </div>
        </motion.div>
      </div>

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </ReferralPublicShell>
  );
}
