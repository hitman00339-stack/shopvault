import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  Mail,
  Moon,
  PhoneCall,
  ShieldCheck,
  Sun,
  Zap,
} from 'lucide-react';
import { Button, Input, Logo, OtpInput } from '../components/ui';
import { sendOtp, setAccountPassword, verifyOtp } from '../lib/api';
import { SERVER_WAKEUP_MESSAGE, ServerWakeUpError } from '../lib/apiClient';
import { useTheme } from '../lib/theme';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SIGNUP_ROLES: Array<'mediator' | 'user'> = ['user', 'mediator'];
const OTP_METHODS: Array<'email' | 'voice'> = ['email', 'voice'];

type SignupStep = 'details' | 'otp' | 'password';

export function SignupPage() {
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const [step, setStep] = useState<SignupStep>('details');
  const [role, setRole] = useState<'mediator' | 'user'>('user');
  const [method, setMethod] = useState<'email' | 'voice'>('email');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');

  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusNote, setStatusNote] = useState<string | undefined>();
  const [wakeUpNotice, setWakeUpNotice] = useState<string | undefined>();
  const [apiError, setApiError] = useState<string | undefined>();

  const applyCaughtError = (err: unknown, fallback: string) => {
    if (
      err instanceof ServerWakeUpError ||
      (err instanceof Error && err.message === SERVER_WAKEUP_MESSAGE)
    ) {
      setApiError(undefined);
      setWakeUpNotice(err.message);
      return;
    }
    setWakeUpNotice(undefined);
    setApiError(err instanceof Error ? err.message : fallback);
  };

  const cleanPhoneDigits = phone.replace(/\D/g, '');

  const nameError =
    submitted && name.trim().length < 2
      ? 'Full name is required (min 2 characters).'
      : undefined;

  const emailError =
    submitted && !EMAIL_REGEX.test(email.trim())
      ? 'Enter a valid email address.'
      : undefined;

  const phoneError =
    submitted &&
    ((method === 'voice' && cleanPhoneDigits.length < 10) ||
      (phone.trim().length > 0 && cleanPhoneDigits.length < 10))
      ? 'Enter a valid 10-digit phone number.'
      : undefined;

  const otpError =
    submitted && otp.trim().length !== 6
      ? 'Enter the 6-digit verification code.'
      : undefined;

  const passwordError =
    submitted && password.length < 6
      ? 'Password must be at least 6 characters.'
      : undefined;

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setApiError(undefined);
    setWakeUpNotice(undefined);

    if (
      name.trim().length < 2 ||
      !EMAIL_REGEX.test(email.trim()) ||
      (method === 'voice' && cleanPhoneDigits.length < 10)
    ) {
      return;
    }

    setSubmitting(true);
    try {
      const res = await sendOtp({
        name,
        email,
        phone,
        role,
        method,
        type: 'signup',
      });
      setStatusNote(res.message);
      setOtp('');
      setSubmitted(false);
      setStep('otp');
    } catch (err) {
      applyCaughtError(err, 'Unable to send OTP code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setApiError(undefined);
    setWakeUpNotice(undefined);
    if (otp.trim().length !== 6) return;

    setSubmitting(true);
    try {
      await verifyOtp({ email, otp });
      setSubmitted(false);
      setStep('password');
    } catch (err) {
      applyCaughtError(err, 'Invalid or expired OTP code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setApiError(undefined);
    setWakeUpNotice(undefined);
    if (password.length < 6) return;

    setSubmitting(true);
    try {
      const session = await setAccountPassword({ email, password });
      navigate(session.role === 'mediator' ? '/mediator/queue' : '/user');
    } catch (err) {
      applyCaughtError(err, 'Failed to save password.');
    } finally {
      setSubmitting(false);
    }
  };

  const roleIndex = SIGNUP_ROLES.indexOf(role);
  const methodIndex = OTP_METHODS.indexOf(method);

  return (
    <div className="sv-auth-split">
      {/* Left Brand Panel (Desktop >= 1024px) */}
      <aside className="sv-auth-brand-panel" aria-label="ShopVault highlights">
        <div className="sv-auth-brand-glow" aria-hidden="true" />
        <div className="sv-auth-brand-glow-secondary" aria-hidden="true" />

        <Link
          to="/"
          className="relative z-10 inline-flex items-center no-underline text-inherit self-start"
          aria-label="ShopVault home"
        >
          <span className="sv-auth-logo-glass">
            <Logo size="xl" />
          </span>
        </Link>

        <div className="relative z-10 flex flex-col gap-4 max-w-lg my-auto py-12">
          <span className="sv-micro opacity-85">EXCLUSIVE ACCESS</span>
          <h1 className="sv-display">
            Join the quiet place for loud deals.
          </h1>
          <p className="sv-body opacity-90 m-0">
            Unlock verified member pricing on curated drops, or verify claims cleanly as a ShopVault Mediator.
          </p>
        </div>

        <div className="relative z-10 sv-auth-trust-list max-w-lg">
          <div className="sv-auth-trust-item">
            <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Escrow Protected</span>
              <span className="sv-micro opacity-80">
                Every order proof verified before settlement
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <Zap className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Instant Payouts</span>
              <span className="sv-micro opacity-80">
                Fast verification within the 20-hour window
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Dual-Channel OTP</span>
              <span className="sv-micro opacity-80">
                Verify via Email or automated AI Voice Call
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Form Panel */}
      <div className="sv-auth-form-panel">
        {/* Mobile Header (hidden on desktop) */}
        <header className="lg:hidden sv-glass sticky top-0 z-20 border-b border-line">
          <div className="px-6 py-3 flex items-center justify-between gap-4">
            <Link
              to="/"
              className="sv-tap-link gap-3 min-w-0 no-underline text-ink"
              aria-label="ShopVault home"
            >
              <Logo size="sm" />
            </Link>
            <button
              type="button"
              onClick={toggle}
              className="sv-icon-btn"
              aria-label={
                theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
              }
            >
              {theme === 'dark' ? (
                <Sun className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Moon className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        {/* Desktop Theme Toggle */}
        <div className="hidden lg:flex justify-end px-8 pt-6">
          <button
            type="button"
            onClick={toggle}
            className="sv-icon-btn"
            aria-label={
              theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
            }
          >
            {theme === 'dark' ? (
              <Sun className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Moon className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        </div>

        <main className="flex-1 flex items-center justify-center px-4 py-8 sm:px-8">
          <div className="w-full max-w-md sv-auth-card flex flex-col gap-6 sv-page-enter">
            <header className="flex flex-col gap-2">
              <span className="sv-micro text-accent">
                {step === 'details'
                  ? 'STEP 1 OF 3 · DETAILS'
                  : step === 'otp'
                    ? 'STEP 2 OF 3 · VERIFICATION'
                    : 'STEP 3 OF 3 · SECURITY'}
              </span>
              <h2 className="sv-display font-bold text-ink">
                {step === 'details'
                  ? 'Create account'
                  : step === 'otp'
                    ? 'Verify code'
                    : 'Set password'}
              </h2>
              <p className="sv-body text-ink-secondary m-0">
                {step === 'details'
                  ? 'Get started with instant OTP verification.'
                  : step === 'otp'
                    ? (statusNote ?? 'Enter the 6-digit code we just sent you.')
                    : 'Create a password to finish setting up your account.'}
              </p>
            </header>

            {wakeUpNotice && (
              <div className="sv-banner-warning" role="status" aria-live="polite">
                <Clock className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="sv-label font-medium">{wakeUpNotice}</span>
              </div>
            )}

            {step === 'details' && (
              <>
                <div className="flex flex-col gap-2">
                  <span className="sv-micro text-ink-secondary">Account type</span>
                  <div
                    role="group"
                    aria-label="Account type"
                    className="sv-segmented-control"
                  >
                    <span
                      aria-hidden="true"
                      className="sv-segmented-slider"
                      style={{
                        width: 'calc((100% - var(--space-8)) / 2)',
                        transform: `translateX(${roleIndex * 100}%)`,
                      }}
                    />
                    {SIGNUP_ROLES.map((r) => {
                      const selected = role === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setRole(r)}
                          aria-pressed={selected}
                          className={`sv-segmented-option ${
                            selected ? 'sv-segmented-option--active' : ''
                          }`.trim()}
                        >
                          {r === 'user' ? 'Member' : 'Mediator'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <span className="sv-micro text-ink-secondary">
                    Verification method
                  </span>
                  <div
                    role="group"
                    aria-label="OTP verification method"
                    className="sv-segmented-control"
                  >
                    <span
                      aria-hidden="true"
                      className="sv-segmented-slider"
                      style={{
                        width: 'calc((100% - var(--space-8)) / 2)',
                        transform: `translateX(${methodIndex * 100}%)`,
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setMethod('email')}
                      aria-pressed={method === 'email'}
                      className={`sv-segmented-option ${
                        method === 'email' ? 'sv-segmented-option--active' : ''
                      }`.trim()}
                    >
                      <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Email</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMethod('voice')}
                      aria-pressed={method === 'voice'}
                      className={`sv-segmented-option ${
                        method === 'voice' ? 'sv-segmented-option--active' : ''
                      }`.trim()}
                    >
                      <PhoneCall className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Voice Call</span>
                    </button>
                  </div>
                </div>

                <form
                  onSubmit={handleSendOtp}
                  noValidate
                  className="flex flex-col gap-4"
                >
                  <Input
                    size="lg"
                    label="Full Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your full name"
                    error={nameError}
                    required
                  />

                  <Input
                    size="lg"
                    type="email"
                    label="Email address"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    error={emailError}
                    required
                  />

                  <Input
                    size="lg"
                    type="tel"
                    label={
                      method === 'voice'
                        ? 'Phone Number *'
                        : 'Phone Number'
                    }
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    error={phoneError ?? apiError}
                    required={method === 'voice'}
                  />

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    fullWidth
                    disabled={submitting}
                    className="sv-btn-lift mt-2"
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                  >
                    {submitting ? 'Sending OTP...' : 'Send OTP'}
                  </Button>
                </form>
              </>
            )}

            {step === 'otp' && (
              <form
                onSubmit={handleVerifyOtp}
                noValidate
                className="flex flex-col gap-5"
              >
                <OtpInput
                  label="6-digit OTP code"
                  value={otp}
                  onChange={setOtp}
                  error={otpError ?? apiError}
                  disabled={submitting}
                />

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  disabled={submitting}
                  className="sv-btn-lift"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  {submitting ? 'Verifying...' : 'Verify'}
                </Button>

                <div className="flex items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSubmitted(false);
                      setApiError(undefined);
                      setStep('details');
                    }}
                  >
                    ← Edit details
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={submitting}
                    onClick={handleSendOtp}
                  >
                    Resend OTP
                  </Button>
                </div>
              </form>
            )}

            {step === 'password' && (
              <form
                onSubmit={handleSetPassword}
                noValidate
                className="flex flex-col gap-4"
              >
                <div className="flex items-center gap-2 p-3 rounded-md bg-accent-soft text-ink">
                  <CheckCircle2
                    className="w-5 h-5 text-accent shrink-0"
                    aria-hidden="true"
                  />
                  <span className="sv-label font-medium">
                    Verified {email}
                  </span>
                </div>

                <Input
                  size="lg"
                  type="password"
                  label="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  error={passwordError ?? apiError}
                  required
                />

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  disabled={submitting}
                  className="sv-btn-lift mt-2"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  {submitting
                    ? 'Completing registration...'
                    : 'Set Password & Continue'}
                </Button>
              </form>
            )}

            <div className="flex items-center justify-between gap-2 pt-4 border-t border-line">
              <span className="sv-label text-ink-secondary">Already registered?</span>
              <Link
                to="/login"
                className="sv-tap-link sv-label font-semibold text-accent no-underline"
              >
                Sign in →
              </Link>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
