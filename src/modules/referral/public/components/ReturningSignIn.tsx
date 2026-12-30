import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Phone, ShieldCheck } from 'lucide-react';
import {
  saveReferralSessionToken,
  sendReferralOtp,
  verifyReferralOtp,
} from '../../../../lib/referralApi';
import { useIsDesktopHover } from '../referralMotion';
import { FormField } from './FormField';

const OTP_LENGTH = 6;

export interface ReturningSignInProps {
  onSuccess: () => void;
  onToast: (msg: string, tone?: 'success' | 'danger') => void;
}

export function ReturningSignIn({ onSuccess, onToast }: ReturningSignInProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const canHover = useIsDesktopHover();
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const otpValue = otpDigits.join('');
  const phoneValid = phone.replace(/\D/g, '').length >= 8;

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = window.setTimeout(() => setCooldownSec((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldownSec]);

  useEffect(() => {
    if (step === 'otp') {
      const t = window.setTimeout(() => otpRefs.current[0]?.focus(), 120);
      return () => window.clearTimeout(t);
    }
  }, [step]);

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);
    if (!phoneValid) {
      setErrorMsg('Enter registered number.');
      return;
    }
    setBusy(true);
    try {
      const res = await sendReferralOtp({ phone: phone.trim(), purpose: 'LOGIN' });
      setCooldownSec(res.cooldownSec || 30);
      setDevOtpHint(res.devOtp ?? null);
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setStep('otp');
      onToast('SMS OTP sent.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleBoxChange = (idx: number, raw: string) => {
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      setOtpDigits((prev) => prev.map((d, i) => (i === idx ? '' : d)));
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
      otpRefs.current[Math.min(OTP_LENGTH - 1, idx + chars.length - 1)]?.focus();
      return;
    }
    setOtpDigits((prev) => prev.map((d, i) => (i === idx ? clean : d)));
    if (idx < OTP_LENGTH - 1) otpRefs.current[idx + 1]?.focus();
  };

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) otpRefs.current[idx - 1]?.focus();
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!/^\d{6}$/.test(otpValue)) {
      setErrorMsg('Enter 6-digit SMS OTP.');
      return;
    }
    setBusy(true);
    try {
      const res = await verifyReferralOtp({
        phone: phone.trim(),
        otp: otpValue,
        purpose: 'LOGIN',
      });
      if (res.sessionToken) {
        saveReferralSessionToken(res.sessionToken);
        onSuccess();
        return;
      }
      setErrorMsg('Account not found.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid OTP.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rf-card flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="rf-title-h2">Returning sign in</h2>
        <span className="rf-chip rf-chip--neutral">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>SMS OTP</span>
        </span>
      </div>

      {step === 'phone' ? (
        <form onSubmit={(e) => void handleSendOtp(e)} noValidate className="flex flex-col gap-3.5">
          <FormField
            id="rf-login-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            label="Mobile number"
            placeholder="9876543210 or +63..."
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            icon={<Phone className="w-4 h-4" />}
            helperEn="Receives 6-digit SMS OTP"
            error={errorMsg}
            required
          />

          <motion.button
            type="submit"
            disabled={busy || !phoneValid}
            whileTap={reduceMotion || busy || !phoneValid ? undefined : { scale: 0.96 }}
            whileHover={reduceMotion || busy || !phoneValid || !canHover ? undefined : { scale: 1.02 }}
            className="rf-btn rf-btn--primary rf-btn--block"
          >
            {busy && <span className="rf-spinner" aria-hidden="true" />}
            <span>{busy ? 'Sending…' : 'Send SMS OTP'}</span>
            {!busy && <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />}
          </motion.button>
        </form>
      ) : (
        <form onSubmit={(e) => void handleVerify(e)} className="flex flex-col gap-4">
          <span className="rf-micro text-ink-secondary tabular-nums">
            Sent to {phone.trim()}
          </span>

          {devOtpHint && (
            <div className="rf-banner rf-banner--warning rf-micro">
              Dev code: <strong>{devOtpHint}</strong>
            </div>
          )}

          <div className="rf-otp-grid" role="group" aria-label="6-digit SMS OTP">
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
                aria-label={`OTP digit ${idx + 1}`}
                value={digit}
                onChange={(e) => handleBoxChange(idx, e.target.value)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                className="rf-otp-box"
              />
            ))}
          </div>

          {errorMsg && (
            <p role="alert" className="rf-field-error">
              {errorMsg}
            </p>
          )}

          <motion.button
            type="submit"
            disabled={busy || otpValue.length < 6}
            whileTap={reduceMotion || busy ? undefined : { scale: 0.96 }}
            className="rf-btn rf-btn--primary rf-btn--block"
          >
            {busy && <span className="rf-spinner" aria-hidden="true" />}
            <span>{busy ? 'Verifying…' : 'Verify'}</span>
          </motion.button>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setStep('phone');
                setOtpDigits(Array(OTP_LENGTH).fill(''));
                setErrorMsg(null);
              }}
              className="rf-btn rf-btn--ghost"
            >
              Change number
            </button>
            <button
              type="button"
              disabled={cooldownSec > 0 || busy}
              onClick={() => void handleSendOtp()}
              className="rf-btn rf-btn--ghost tabular-nums"
            >
              {cooldownSec > 0 ? `Resend ${cooldownSec}s` : 'Resend OTP'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
