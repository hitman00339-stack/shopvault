import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  MessageCircle,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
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
import { FormField } from './components/FormField';
import { ReferralToast } from './components/ReferralToast';
import { Stepper } from './components/Stepper';
import { useIsDesktopHover } from './referralMotion';
import { ReferralPublicShell } from './ReferralSharedChrome';

const OTP_LENGTH = 6;

function ReferralRegisterBody() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t, lang } = useReferralI18n();
  const reduceMotion = Boolean(useReducedMotion());
  const canHover = useIsDesktopHover();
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
  const [touched, setTouched] = useState<{ name: boolean; phone: boolean }>({
    name: false,
    phone: false,
  });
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
  const phoneDigitsLen = phone.replace(/\D/g, '').length;
  const nameValid = fullName.trim().length >= 2;
  const phoneValid = phoneDigitsLen >= 8 && phoneDigitsLen <= 15;
  const formValid =
    mode === 'register' ? nameValid && phoneValid && consentAccepted : phoneValid;

  const inlineNameErr =
    mode === 'register' && touched.name && !nameValid ? t.register.errName : null;
  const inlinePhoneErr =
    touched.phone && !phoneValid ? t.register.errMobile : null;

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
    const timer = window.setTimeout(
      () => setCooldownSec((c) => Math.max(0, c - 1)),
      1000,
    );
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

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);
    setTouched((prev) => ({ ...prev, phone: true }));
    if (!phoneValid) {
      setErrorMsg(t.register.errMobile);
      return;
    }
    setBusy(true);
    try {
      const res = await sendReferralOtp({
        phone: phone.trim(),
        purpose: mode === 'login' ? 'LOGIN' : 'REGISTER',
      });
      setCooldownSec(res.cooldownSec || 30);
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

  const handlePrimarySubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);
    setTouched({ name: true, phone: true });

    if (mode === 'register') {
      if (!nameValid) {
        setErrorMsg(t.register.errName);
        return;
      }
      if (!phoneValid) {
        setErrorMsg(t.register.errMobile);
        return;
      }
      if (!consentAccepted) {
        setErrorMsg(t.register.errConsent);
        return;
      }
      setBusy(true);
      try {
        const reg = await registerReferralParticipant({
          fullName: fullName.trim(),
          phone: phone.trim(),
          whatsappNumber: phone.trim(),
          consentAccepted: true,
          attributionToken: attribution.token,
          referralCode: attribution.code,
        });
        saveReferralSessionToken(reg.sessionToken);
        clearStoredAttribution();
        setStep('complete');
        setToastTone('success');
        setToast(t.register.openingDashboard);
        window.setTimeout(() => navigate('/referral/dashboard', { replace: true }), 350);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Registration could not be completed.',
        );
      } finally {
        setBusy(false);
        setWakingUp(false);
      }
      return;
    }

    await handleSendOtp(e);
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
        window.setTimeout(() => navigate('/referral/dashboard', { replace: true }), 450);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.register.errVerifyFailed);
    } finally {
      setBusy(false);
      setWakingUp(false);
    }
  };

  const panelMotion = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, y: 12 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -8 },
      };

  return (
    <div className="rf-form-shell flex flex-col gap-5">
      <header className="flex flex-col items-center text-center gap-2.5">
        <span className={`rf-chip ${mode === 'register' ? 'rf-chip--accent' : 'rf-chip--neutral'}`}>
          {mode === 'register' ? (
            <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{mode === 'register' ? t.landing.trustChipNoOtp : t.register.loginSmsBadge}</span>
        </span>
        <h1 className="rf-title-h1">
          {mode === 'register' ? t.register.joinTitle : t.register.welcomeBackTitle}
        </h1>
        <p className="rf-body">
          {mode === 'register' ? t.register.joinSubtitle : t.register.loginSubtitle}
        </p>
      </header>

      {/* Segmented Toggle: New Member | Returning */}
      <div className="rf-segmented" role="tablist" aria-label="Account mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          onClick={() => {
            setMode('register');
            setStep('details');
            setErrorMsg(null);
          }}
          className={`rf-segmented-btn ${mode === 'register' ? 'rf-segmented-btn--active' : ''}`.trim()}
        >
          {mode === 'register' && (
            <motion.span
              layoutId="rf-mode-pill"
              transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 32 }}
              className="rf-segmented-pill"
            />
          )}
          <span>New Member</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          onClick={() => {
            setMode('login');
            setStep('details');
            setErrorMsg(null);
          }}
          className={`rf-segmented-btn ${mode === 'login' ? 'rf-segmented-btn--active' : ''}`.trim()}
        >
          {mode === 'login' && (
            <motion.span
              layoutId="rf-mode-pill"
              transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 32 }}
              className="rf-segmented-pill"
            />
          )}
          <span>Returning</span>
        </button>
      </div>

      {mode === 'register' && attribution.code && (
        <div className="rf-banner rf-banner--success justify-center">
          <span className="inline-flex items-center gap-2 rf-label">
            <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
            <span>
              Referred by <strong>{attribution.code}</strong>
            </span>
          </span>
        </div>
      )}

      {wakingUp && busy && (
        <div role="status" aria-live="polite" className="rf-banner rf-banner--warning justify-center">
          <span className="rf-spinner" aria-hidden="true" />
          <span className="rf-label">{t.register.wakingUpBanner}</span>
        </div>
      )}

      <div className="rf-card">
        <AnimatePresence mode="wait">
          {step === 'complete' ? (
            <motion.div
              key="rf-complete"
              {...panelMotion}
              transition={{ duration: 0.22 }}
              className="py-6 flex flex-col items-center text-center gap-3"
            >
              <CheckCircle2 className="w-12 h-12 text-success" aria-hidden="true" />
              <h2 className="rf-title-h2">{t.register.verifiedTitle}</h2>
              <p className="rf-label text-ink-secondary m-0">
                {t.register.openingDashboard}
              </p>
            </motion.div>
          ) : step === 'details' ? (
            <motion.form
              key={`rf-details-${mode}`}
              {...panelMotion}
              transition={{ duration: 0.22 }}
              onSubmit={(e) => void handlePrimarySubmit(e)}
              noValidate
              className="flex flex-col gap-4"
            >
              {mode === 'register' && (
                <FormField
                  id="rf-full-name"
                  label={t.register.fullNameLabel}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  onBlur={() => setTouched((prev) => ({ ...prev, name: true }))}
                  placeholder={t.register.fullNamePlaceholder}
                  autoComplete="name"
                  icon={<User className="w-4 h-4" />}
                  helperEn="Write the name you use on WhatsApp"
                  helperHi={lang === 'en' ? 'अपना पूरा नाम लिखें' : undefined}
                  error={inlineNameErr}
                  required
                />
              )}

              <FormField
                id="rf-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                label={mode === 'register' ? 'WhatsApp Number' : t.register.mobileLabel}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, phone: true }))}
                placeholder="10-digit India or +63..."
                icon={<Phone className="w-4 h-4" />}
                helperEn={
                  mode === 'register'
                    ? 'We verify via WhatsApp — no OTP needed'
                    : 'We send a 6-digit SMS OTP to sign you in'
                }
                helperHi={
                  mode === 'register' && lang === 'en' ? 'OTP की ज़रूरत नहीं' : undefined
                }
                error={inlinePhoneErr}
                required
              />

              {mode === 'register' && (
                <label className="rf-checkbox-row">
                  <input
                    type="checkbox"
                    checked={consentAccepted}
                    onChange={(e) => setConsentAccepted(e.target.checked)}
                    className="rf-checkbox-input"
                  />
                  <span className="rf-checkbox-box" aria-hidden="true">
                    {consentAccepted && <Check className="w-3.5 h-3.5" />}
                  </span>
                  <span className="rf-micro text-ink-secondary leading-relaxed">
                    I agree to campaign rules and privacy notice —{' '}
                    <Link to="/referral/terms" className="text-accent underline">
                      {t.register.consentLink}
                    </Link>
                  </span>
                </label>
              )}

              {errorMsg && (
                <p role="alert" className="rf-field-error">
                  {errorMsg}
                </p>
              )}

              <motion.button
                type="submit"
                disabled={busy || !formValid}
                whileTap={reduceMotion || busy || !formValid ? undefined : { scale: 0.97 }}
                whileHover={reduceMotion || busy || !formValid || !canHover ? undefined : { scale: 1.02 }}
                className="rf-btn rf-btn--primary rf-btn--lg rf-btn--block"
              >
                {busy && <span className="rf-spinner" aria-hidden="true" />}
                <span>
                  {mode === 'register'
                    ? busy
                      ? 'Creating...'
                      : 'Continue to Dashboard'
                    : busy
                      ? t.register.sendingOtpBtn
                      : 'Send SMS OTP'}
                </span>
                {!busy && <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />}
              </motion.button>
            </motion.form>
          ) : (
            <motion.form
              key="rf-otp"
              {...panelMotion}
              transition={{ duration: 0.22 }}
              onSubmit={(e) => void handleVerifyOtp(e)}
              className="flex flex-col gap-4"
            >
              <div className="flex flex-col items-center text-center gap-1">
                <span className="rf-label font-semibold text-ink inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  <span>{t.register.otpHeading}</span>
                </span>
                <span className="rf-micro text-ink-secondary tabular-nums">
                  {interpolate(t.register.otpSentTo, { phone: phone.trim() })}
                </span>
              </div>

              {devOtpHint && (
                <div className="rf-banner rf-banner--warning justify-center rf-micro">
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
                <p role="alert" className="rf-field-error text-center">
                  {errorMsg}
                </p>
              )}

              <motion.button
                type="submit"
                disabled={busy || otpValue.length < 6}
                whileTap={reduceMotion || busy ? undefined : { scale: 0.97 }}
                className="rf-btn rf-btn--primary rf-btn--lg rf-btn--block"
              >
                {busy && <span className="rf-spinner" aria-hidden="true" />}
                <span>{busy ? t.register.verifyingBtn : 'Verify'}</span>
                {!busy && <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />}
              </motion.button>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStep('details');
                    setOtpDigits(Array(OTP_LENGTH).fill(''));
                    setErrorMsg(null);
                  }}
                  className="rf-btn rf-btn--ghost"
                >
                  {t.register.editNumberBtn}
                </button>
                <button
                  type="button"
                  disabled={cooldownSec > 0 || busy}
                  onClick={() => void handleSendOtp()}
                  className="rf-btn rf-btn--ghost"
                >
                  {cooldownSec > 0
                    ? interpolate(t.register.resendIn, { sec: cooldownSec })
                    : t.register.resendBtn}
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </div>

      {mode === 'register' && (
        <Stepper activeStep={1} completedSteps={step === 'complete' ? [1] : []} />
      )}

      <ReferralToast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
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
