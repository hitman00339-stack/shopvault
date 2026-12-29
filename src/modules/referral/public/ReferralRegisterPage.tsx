import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Info, Lock, Mail, Phone, ShieldCheck, User } from 'lucide-react';
import { Button, Card, Input, Toast } from '../../../components/ui';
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
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [step, setStep] = useState<'details' | 'otp' | 'complete'>('details');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [otp, setOtp] = useState('');
  const [verificationId, setVerificationId] = useState('');
  const [otpProof, setOtpProof] = useState('');
  const [otpChannel, setOtpChannel] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const attribution = getStoredAttribution();

  const { data: campaignData } = useQuery({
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

  const smsConfigured = campaignData?.otpProvider.smsProviderConfigured ?? false;
  const emailConfigured = campaignData?.otpProvider.emailResendConfigured ?? false;

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);
    if (mode === 'register' && fullName.trim().length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (phone.replace(/\D/g, '').length < 10) {
      setErrorMsg('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (mode === 'register' && !smsConfigured && !email.trim()) {
      setErrorMsg(
        'SMS OTP is not configured yet on this server. Please enter your email address to receive your verification code via Resend.',
      );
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
        email: email.trim() || undefined,
        purpose: mode === 'login' ? 'LOGIN' : 'REGISTER',
      });
      setOtpChannel(res.channel);
      setCooldownSec(res.cooldownSec || 60);
      setDevOtpHint(res.devOtp ?? null);
      setStep('otp');
      setToastTone('success');
      setToast(
        res.channel === 'EMAIL_RESEND'
          ? 'Verification code sent to your email.'
          : 'Verification code sent.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!/^\d{6}$/.test(otp.trim())) {
      setErrorMsg('Enter the 6-digit verification code.');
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
          email: email.trim() || undefined,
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

  return (
    <ReferralPublicShell>
      <div className="max-w-lg mx-auto w-full flex flex-col gap-5 sv-page-enter">
        <header className="flex flex-col gap-1.5">
          <h1 className="sv-h1 text-ink m-0">
            {mode === 'register' ? 'Join Referral Campaign' : 'Participant Sign In'}
          </h1>
          <p className="sv-label text-ink-secondary m-0">
            {mode === 'register'
              ? 'Verify your identity to get your unique referral link and WhatsApp verification code.'
              : 'Sign in with your registered mobile number to view your progress.'}
          </p>
        </header>

        {/* Provider transparency notice */}
        <div
          className="p-3 rounded-[var(--r-md)] border border-line flex items-start gap-2.5"
          style={{ backgroundColor: 'var(--info-soft)' }}
        >
          <Info className="w-4 h-4 text-info shrink-0 mt-0.5" aria-hidden="true" />
          <p className="sv-micro text-ink-secondary m-0 leading-relaxed">
            {smsConfigured
              ? 'SMS OTP and email verification are available.'
              : emailConfigured
                ? 'SMS OTP gateway is not configured yet on Render. Verification codes are currently delivered securely to your email via Resend.'
                : 'OTP delivery provider is not configured on this server yet. Contact the administrator.'}
          </p>
        </div>

        {mode === 'register' && attribution.code && (
          <div
            className="p-3 rounded-[var(--r-md)] border border-line flex items-center gap-2"
            style={{ backgroundColor: 'var(--success-soft)' }}
          >
            <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
            <span className="sv-label text-ink">
              Referral invite attached: <strong>{attribution.code}</strong>
            </span>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setStep('details');
              setErrorMsg(null);
            }}
            className={`sv-chip min-h-11 px-4 cursor-pointer font-medium ${
              mode === 'register' ? 'sv-chip--success' : 'sv-chip--neutral'
            }`}
          >
            New Participant
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setStep('details');
              setErrorMsg(null);
            }}
            className={`sv-chip min-h-11 px-4 cursor-pointer font-medium ${
              mode === 'login' ? 'sv-chip--success' : 'sv-chip--neutral'
            }`}
          >
            Returning Sign In
          </button>
        </div>

        <Card className="p-5 sm:p-6 flex flex-col gap-4">
          {step === 'complete' ? (
            <div className="py-6 flex flex-col items-center gap-3 text-center">
              <CheckCircle2 className="w-12 h-12 text-success" aria-hidden="true" />
              <h2 className="sv-h2 text-ink m-0">Registration Verified</h2>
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
                inputMode="tel"
                label="Mobile Number (WhatsApp preferred)"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit Indian mobile"
                leftIcon={<Phone className="w-4 h-4" aria-hidden="true" />}
                required
              />
              <Input
                type="email"
                label={
                  !smsConfigured && mode === 'register'
                    ? 'Email Address (required for OTP via Resend)'
                    : 'Email Address (optional)'
                }
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                leftIcon={<Mail className="w-4 h-4" aria-hidden="true" />}
                required={!smsConfigured && mode === 'register'}
              />

              {mode === 'register' && (
                <label className="flex items-start gap-2.5 cursor-pointer">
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

              <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>
                Send Verification Code
              </Button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="flex flex-col gap-4">
              <div className="flex items-center gap-2 text-ink-secondary sv-label">
                <ShieldCheck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                <span>
                  Code sent via <strong>{otpChannel || 'OTP'}</strong>.
                </span>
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
                label="6-digit Verification Code"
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

              <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>
                {mode === 'login' ? 'Verify & Sign In' : 'Verify & Complete Registration'}
              </Button>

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
                >
                  Edit details
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={cooldownSec > 0 || busy}
                  onClick={() => void handleSendOtp()}
                >
                  {cooldownSec > 0 ? `Resend in ${cooldownSec}s` : 'Resend OTP'}
                </Button>
              </div>
              {verificationId && otpProof && (
                <span className="sv-micro text-success">OTP verified. Finalizing…</span>
              )}
            </form>
          )}
        </Card>
      </div>

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </ReferralPublicShell>
  );
}
