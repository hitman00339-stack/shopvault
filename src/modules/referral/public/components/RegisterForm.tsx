import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Check, CheckCircle2, Phone, User } from 'lucide-react';
import { SERVER_RETRY_EVENT } from '../../../../lib/apiClient';
import {
  clearStoredAttribution,
  getStoredAttribution,
  registerReferralParticipant,
  saveReferralSessionToken,
} from '../../../../lib/referralApi';
import { useIsDesktopHover } from '../referralMotion';
import { FormField } from './FormField';

export interface RegisterFormProps {
  idPrefix?: string;
  onSuccess: () => void;
  autoFocusName?: boolean;
}

export function RegisterForm({
  idPrefix = 'rf-reg',
  onSuccess,
  autoFocusName = false,
}: RegisterFormProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const canHover = useIsDesktopHover();
  const attribution = getStoredAttribution();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [touched, setTouched] = useState({ name: false, phone: false });
  const [busy, setBusy] = useState(false);
  const [waking, setWaking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onRetry = () => setWaking(true);
    window.addEventListener(SERVER_RETRY_EVENT, onRetry);
    return () => window.removeEventListener(SERVER_RETRY_EVENT, onRetry);
  }, []);

  const nameValid = fullName.trim().length >= 2;
  const digitsLen = phone.replace(/\D/g, '').length;
  const phoneValid = digitsLen >= 8 && digitsLen <= 15;
  const valid = nameValid && phoneValid && consent;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setTouched({ name: true, phone: true });
    if (!nameValid || !phoneValid) return;
    if (!consent) {
      setErrorMsg('Please agree to rules.');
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
      onSuccess();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not register.');
    } finally {
      setBusy(false);
      setWaking(false);
    }
  };

  return (
    <section className="rf-card flex flex-col gap-4" id="rf-register-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="rf-title-h2">Get your link</h2>
        {attribution.code && (
          <span className="rf-chip rf-chip--accent">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Referred by {attribution.code}</span>
          </span>
        )}
      </div>

      {waking && busy && (
        <div role="status" aria-live="polite" className="rf-banner rf-banner--warning">
          <span className="rf-spinner" aria-hidden="true" />
          <span className="rf-micro">Server waking up — retrying…</span>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="flex flex-col gap-3.5">
        <FormField
          id={`${idPrefix}-name`}
          label="Full name"
          placeholder="Your full name"
          autoComplete="name"
          autoFocus={autoFocusName}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          onBlur={() => setTouched((prev) => ({ ...prev, name: true }))}
          icon={<User className="w-4 h-4" />}
          helperEn="As on WhatsApp"
          helperHi="अपना पूरा नाम"
          error={touched.name && !nameValid ? 'Enter your full name.' : null}
          required
        />

        <FormField
          id={`${idPrefix}-phone`}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          label="WhatsApp number"
          placeholder="9876543210 or +63..."
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          onBlur={() => setTouched((prev) => ({ ...prev, phone: true }))}
          icon={<Phone className="w-4 h-4" />}
          helperEn="10-digit or +63..."
          helperHi="OTP नहीं चाहिए"
          error={touched.phone && !phoneValid ? 'Enter valid number.' : null}
          required
        />

        <label className="rf-checkbox-row">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="rf-checkbox-input"
          />
          <span className="rf-checkbox-box" aria-hidden="true">
            {consent && <Check className="w-3.5 h-3.5" />}
          </span>
          <span className="rf-micro text-ink-secondary">
            I agree to{' '}
            <Link to="/referral/terms" className="text-accent underline">
              rules
            </Link>
          </span>
        </label>

        {errorMsg && (
          <p role="alert" className="rf-field-error">
            {errorMsg}
          </p>
        )}

        <motion.button
          type="submit"
          disabled={busy || !valid}
          whileTap={reduceMotion || busy || !valid ? undefined : { scale: 0.96 }}
          whileHover={reduceMotion || busy || !valid || !canHover ? undefined : { scale: 1.02 }}
          className="rf-btn rf-btn--primary rf-btn--block"
        >
          {busy && <span className="rf-spinner" aria-hidden="true" />}
          <span>{busy ? 'Creating…' : 'Continue'}</span>
          {!busy && <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />}
        </motion.button>
      </form>
    </section>
  );
}
