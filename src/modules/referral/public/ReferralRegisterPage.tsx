import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  Phone,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { Button, Input, Toast } from '../../../components/ui';
import { SERVER_RETRY_EVENT } from '../../../lib/apiClient';
import {
  clearReferralSessionToken,
  clearStoredAttribution,
  fetchPublicCampaign,
  fetchReferralDashboard,
  getReferralSessionToken,
  getStoredAttribution,
  ReferralApiError,
  registerReferralParticipant,
  saveReferralSessionToken,
  sendReferralOtp,
  verifyReferralOtp,
} from '../../../lib/referralApi';
import { interpolate, useReferralI18n } from '../i18n';
import { ReferralPublicShell, ReferralStepChips } from './ReferralSharedChrome';

const OTP_LENGTH = 6;

function ReferralRegisterBody() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t } = useReferralI18n();
  const shouldReduceMotion = useReducedMotion();
  const initialMode = searchParams.get('mode') === 'login' ? 'login' : 'register';
  const [mode, setMode] = useState<'register' | 'login'>(initialMode);
  const [step, setStep] = useState<'details' | 'otp' | 'complete'>('details');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [otpDigits, setOtpDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);

  const [busy, setBusy] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  useEffect(() => {
    const requested = searchParams.get('mode') === 'login' ? 'login' : 'register';
    setMode(requested);
    setStep('details');
    setErrorMsg(null);
  }, [searchParams]);

  useEffect(() => {
    const onRetry = () => setWakingUp(true);
    window.addEventListener(SERVER_RETRY_EVENT, onRetry);
    return () => window.removeEventListener(SERVER_RETRY_EVENT, onRetry);
  }, []);

  const attribution = getStoredAttribution();
  const otpValue = otpDigits.join('');

  useQuery({
    queryKey: ['referral', 'public-campaign'],
    queryFn: () => fetchPublicCampaign(),
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!getReferralSessionToken()) return;
    let cancelled = false;
    void fetchReferralDashboard()
      .then(() => {
        if (!cancelled) {
          navigate('/referral/dashboard', { replace: true });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        // Clear stale/revoked session tokens only on real 401 so users are never stuck in a redirect loop
        if (err instanceof ReferralApiError && err.status === 401) {
          clearReferralSessionToken();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setTimeout(() => setCooldownSec((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldownSec]);

  useEffect(() => {
    if (step === 'otp') {
      const timer = window.setTimeout(() => otpRefs.current[0]?.focus(), 140);
      return () => window.clearTimeout(timer);
    }
  }, [step]);

  const handleOtpBoxChange = (idx: number, raw: string) => {
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[idx] = '';
        return next;
      });
      return;
    }

    if (clean.length > 1) {
      const chars = clean.slice(0, OTP_LENGTH).split('');
      setOtpDigits((prev) => {
        const next = [...prev];
        chars.forEach((ch, offset) => {
          if (idx + offset < OTP_LENGTH) next[idx + offset] = ch;
        });
        return next;
      });
      const focusIdx = Math.min(OTP_LENGTH - 1, idx + chars.length - 1);
      otpRefs.current[focusIdx]?.focus();
      return;
    }

    setOtpDigits((prev) => {
      const next = [...prev];
      next[idx] = clean;
      return next;
    });
    if (idx < OTP_LENGTH - 1) {
      otpRefs.current[idx + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
      otpRefs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      otpRefs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < OTP_LENGTH - 1) {
      otpRefs.current[idx + 1]?.focus();
    }
  };

  const handlePrimarySubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);
    const cleanedPhone = phone.trim();
    const digitsCount = cleanedPhone.replace(/\D/g, '').length;
    if (mode === 'register' && fullName.trim().length < 2) {
      setErrorMsg(t.register.errName);
      return;
    }
    if (digitsCount < 8 || digitsCount > 15) {
      setErrorMsg('Please enter a valid WhatsApp number (10-digit Indian or E.164 like +63...).');
      return;
    }
    if (mode === 'register' && !consentAccepted) {
      setErrorMsg(t.register.errConsent);
      return;
    }

    if (mode === 'register') {
      setBusy(true);
      try {
        const reg = await registerReferralParticipant({
          fullName: fullName.trim(),
          phone: cleanedPhone,
          whatsappNumber: cleanedPhone,
          consentAccepted: true,
          attributionToken: attribution.token,
          referralCode: attribution.code,
        });
        saveReferralSessionToken(reg.sessionToken);
        clearStoredAttribution();
        setStep('complete');
        setToastTone('success');
        setToast('Registered! Opening your dashboard...');
        window.setTimeout(() => navigate('/referral/dashboard', { replace: true }), 450);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Registration could not be completed.');
      } finally {
        setBusy(false);
        setWakingUp(false);
      }
      return;
    }

    // Returning Sign In keeps SMS OTP so another user cannot view a dashboard by guessing a phone number
    await handleSendOtp(e);
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);
    if (mode === 'register' && fullName.trim().length < 2) {
      setErrorMsg(t.register.errName);
      return;
    }
    if (phone.replace(/\D/g, '').length < 8) {
      setErrorMsg(t.register.errMobile);
      return;
    }
    if (mode === 'register' && !consentAccepted) {
      setErrorMsg(t.register.errConsent);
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
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setStep('otp');
      setToastTone('success');
      setToast(t.register.toastOtpSent);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.register.errOtpSend);
    } finally {
      setBusy(false);
      setWakingUp(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!/^\d{6}$/.test(otpValue)) {
      setErrorMsg(t.register.errOtpDigits);
      return;
    }

    setBusy(true);
    try {
      const res = await verifyReferralOtp({
        phone: phone.trim(),
        otp: otpValue,
        purpose: mode === 'login' ? 'LOGIN' : 'REGISTER',
      });

      if (mode === 'login' && res.sessionToken) {
        saveReferralSessionToken(res.sessionToken);
        navigate('/referral/dashboard', { replace: true });
        return;
      }

      if (res.verificationId && res.otpProof) {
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
        setToast(t.register.toastVerified);
        window.setTimeout(() => navigate('/referral/dashboard', { replace: true }), 550);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.register.errVerifyFailed);
    } finally {
      setBusy(false);
      setWakingUp(false);
    }
  };

  const slideMotion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, y: 12, scale: 0.98 },
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: { opacity: 0, y: -10, scale: 0.98 },
      };

  return (
    <div className="rf-stage max-w-lg mx-auto w-full flex flex-col gap-5 pb-6">
      <motion.header
        {...slideMotion}
        transition={{ type: 'spring', stiffness: 280, damping: 24 }}
        className="flex flex-col items-center text-center gap-3 px-1"
      >
        <span className="sv-chip rf-shimmer-badge font-bold inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-center leading-snug max-w-full whitespace-normal">
          {mode === 'register' ? (
            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{mode === 'register' ? t.register.smsBadge : t.register.loginSmsBadge}</span>
        </span>
        <h1 className="sv-h1 rf-shimmer-text m-0">
          {mode === 'register' ? t.register.joinTitle : t.register.welcomeBackTitle}
        </h1>
        <p className="sv-label text-ink-secondary m-0 max-w-sm leading-relaxed">
          {mode === 'register' ? t.register.joinSubtitle : t.register.loginSubtitle}
        </p>
      </motion.header>

      <ReferralStepChips activeStep={1} completedSteps={step === 'complete' ? [1] : []} />

      <div className="flex flex-wrap items-center justify-center gap-2.5">
        <motion.button
          type="button"
          whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
          onClick={() => {
            setMode('register');
            setStep('details');
            setErrorMsg(null);
          }}
          aria-pressed={mode === 'register'}
          className={`min-h-12 px-5 rounded-full inline-flex items-center justify-center gap-2 sv-label font-bold cursor-pointer ${
            mode === 'register'
              ? 'rf-glow-btn'
              : 'bg-surface text-accent border border-accent'
          }`}
        >
          <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t.register.newMemberBtn}</span>
        </motion.button>
        <motion.button
          type="button"
          whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
          onClick={() => {
            setMode('login');
            setStep('details');
            setErrorMsg(null);
          }}
          aria-pressed={mode === 'login'}
          className={`min-h-11 px-4 sv-label font-semibold cursor-pointer rf-mode-secondary ${
            mode === 'login' ? 'text-ink border-accent' : ''
          }`}
        >
          {t.register.returningBtn}
        </motion.button>
      </div>

      {mode === 'register' && attribution.code && (
        <div className="rf-referrer-banner p-3.5 flex items-center justify-center gap-2 text-center">
          <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
          <span className="sv-label text-ink break-words">
            {t.register.inviteAttached} <strong>{attribution.code}</strong>
          </span>
        </div>
      )}

      {wakingUp && busy && (
        <div
          role="status"
          aria-live="polite"
          className="rf-wake-banner p-3 flex items-center justify-center gap-2 sv-label text-center"
        >
          <span className="sv-spinner shrink-0" aria-hidden="true" />
          <span>{t.register.wakingUpBanner}</span>
        </div>
      )}

      <div className="relative">
        <div className="rf-glow-aura" aria-hidden="true" />
        <div className="rf-glow-card-wrap">
          <div className="rf-glow-card rf-glow-inputs p-5 sm:p-7 flex flex-col gap-5">
            <AnimatePresence mode="wait">
              {step === 'complete' ? (
                <motion.div
                  key="step-complete"
                  {...slideMotion}
                  transition={{ duration: 0.25 }}
                  className="py-6 flex flex-col items-center gap-3 text-center"
                >
                  <CheckCircle2 className="w-12 h-12 text-success" aria-hidden="true" />
                  <h2 className="sv-h2 text-ink m-0">{t.register.verifiedTitle}</h2>
                  <p className="sv-label text-ink-secondary m-0">{t.register.openingDashboard}</p>
                </motion.div>
              ) : step === 'details' ? (
                <motion.form
                  key={`step-details-${mode}`}
                  {...slideMotion}
                  transition={{ duration: 0.24 }}
                  onSubmit={handlePrimarySubmit}
                  noValidate
                  className="flex flex-col gap-4"
                >
                  {mode === 'register' && (
                    <div className="flex flex-col gap-1">
                      <Input
                        label={t.register.fullNameLabel}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={t.register.fullNamePlaceholder}
                        autoComplete="name"
                        leftIcon={<User className="w-4 h-4" aria-hidden="true" />}
                        required
                      />
                      <span className="sv-micro text-ink-tertiary">
                        {t.register.fullNameHelper}
                      </span>
                    </div>
                  )}
                  <div className="flex flex-col gap-1">
                    <Input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      label={mode === 'register' ? 'WhatsApp Number (India or +63...)' : t.register.mobileLabel}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={mode === 'register' ? '9876543210 or +639123456789' : t.register.mobilePlaceholder}
                      leftIcon={<Phone className="w-4 h-4" aria-hidden="true" />}
                      required
                    />
                    <span className="sv-micro text-ink-tertiary">
                      {mode === 'register'
                        ? t.register.whatsappHelper
                        : t.register.loginHelper}
                    </span>
                  </div>

                  {mode === 'register' && (
                    <label className="flex items-start gap-3 cursor-pointer min-h-11 pt-1">
                      <input
                        type="checkbox"
                        checked={consentAccepted}
                        onChange={(e) => setConsentAccepted(e.target.checked)}
                        className="mt-0.5 w-5 h-5 shrink-0 accent-accent"
                      />
                      <span className="sv-micro text-ink-secondary leading-relaxed">
                        {t.register.consentPrefix}{' '}
                        <Link to="/referral/terms" className="text-accent underline">
                          {t.register.consentLink}
                        </Link>
                        {t.register.consentSuffix}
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
                    whileTap={shouldReduceMotion || busy ? undefined : { scale: 0.96 }}
                    className="rf-glow-btn w-full min-h-13 px-6 rounded-[var(--r-md)] sv-body font-bold inline-flex items-center justify-center gap-2 cursor-pointer rf-sticky-mobile-cta"
                  >
                    <span>
                      {mode === 'register'
                        ? busy
                          ? 'Registering...'
                          : 'Continue to Dashboard'
                        : busy
                          ? t.register.sendingOtpBtn
                          : t.register.sendOtpBtn}
                    </span>
                    {!busy && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                  </motion.button>
                </motion.form>
              ) : (
                <motion.form
                  key="step-otp"
                  {...slideMotion}
                  transition={{ duration: 0.24 }}
                  onSubmit={handleVerifyOtp}
                  className="flex flex-col gap-5"
                >
                  <div className="flex flex-col items-center text-center gap-1.5">
                    <span className="inline-flex items-center gap-1.5 sv-label font-bold text-ink">
                      <ShieldCheck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      <span>{t.register.otpHeading}</span>
                    </span>
                    <span className="sv-micro text-ink-secondary tabular-nums">
                      {interpolate(t.register.otpSentTo, { phone: phone.trim() })}
                    </span>
                  </div>

                  {devOtpHint && (
                    <div
                      className="p-2.5 rounded-[var(--r-sm)] border border-line sv-micro text-ink text-center"
                      style={{ backgroundColor: 'var(--warning-soft)' }}
                    >
                      {t.register.devCodePrefix} <strong>{devOtpHint}</strong>
                    </div>
                  )}

                  <div className="rf-otp-grid" role="group" aria-label={t.register.otpAriaGroup}>
                    {otpDigits.map((digit, idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          otpRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                        aria-label={interpolate(t.register.otpDigitLabel, { num: idx + 1 })}
                        value={digit}
                        onChange={(e) => handleOtpBoxChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        className={`rf-otp-box ${digit ? 'rf-otp-box--filled' : ''}`.trim()}
                      />
                    ))}
                  </div>

                  {errorMsg && (
                    <p role="alert" className="sv-label text-danger m-0 text-center">
                      {errorMsg}
                    </p>
                  )}

                  <motion.button
                    type="submit"
                    disabled={busy || otpValue.length < 6}
                    whileHover={shouldReduceMotion || busy ? undefined : { scale: 1.015 }}
                    whileTap={shouldReduceMotion || busy ? undefined : { scale: 0.96 }}
                    className="rf-glow-btn w-full min-h-13 px-6 rounded-[var(--r-md)] sv-body font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{busy ? t.register.verifyingBtn : t.register.verifyContinueBtn}</span>
                    {!busy && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                  </motion.button>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setStep('details');
                        setOtpDigits(Array(OTP_LENGTH).fill(''));
                        setErrorMsg(null);
                      }}
                      className="min-h-11"
                    >
                      {t.register.editNumberBtn}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={cooldownSec > 0 || busy}
                      onClick={() => void handleSendOtp()}
                      className="min-h-11"
                    >
                      {cooldownSec > 0
                        ? interpolate(t.register.resendIn, { sec: cooldownSec })
                        : t.register.resendBtn}
                    </Button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </div>
  );
}

export function ReferralRegisterPage() {
  return (
    <ReferralPublicShell>
      <ReferralRegisterBody />
    </ReferralPublicShell>
  );
}
