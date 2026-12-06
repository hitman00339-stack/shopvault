import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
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
import { Button, Input, Logo, OtpInput, Toast } from '../components/ui';
import { getHomeRouteForRole, useAuth } from '../context/AuthContext';
import { sendOtp, setAccountPassword, verifyOtp } from '../lib/api';
import { SERVER_WAKEUP_MESSAGE, ServerWakeUpError } from '../lib/apiClient';
import { useTheme } from '../lib/theme';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SIGNUP_ROLES: Array<'mediator' | 'user'> = ['user', 'mediator'];
const OTP_METHODS: Array<'email' | 'voice'> = ['email', 'voice'];

type SignupStep = 'details' | 'otp' | 'password';

export function SignupPage() {
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();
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
  const [resendSeconds, setResendSeconds] = useState(0);
  const [wakeUpNotice, setWakeUpNotice] = useState<string | undefined>();
  const [accountExistsBanner, setAccountExistsBanner] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | undefined>();

  useEffect(() => {
    if (step !== 'otp' || resendSeconds <= 0) return;
    const timer = window.setTimeout(() => {
      setResendSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [step, resendSeconds]);

  const applyCaughtError = (err: unknown, fallback: string) => {
    const message = err instanceof Error ? err.message : fallback;
    if (
      err instanceof ServerWakeUpError ||
      message === SERVER_WAKEUP_MESSAGE
    ) {
      setApiError(undefined);
      setAccountExistsBanner(false);
      setWakeUpNotice(message);
      return;
    }
    if (message.toLowerCase().includes('already exists')) {
      setApiError(undefined);
      setWakeUpNotice(undefined);
      setAccountExistsBanner(true);
      setToastMessage('This email is already registered on ShopVault.');
      return;
    }
    setWakeUpNotice(undefined);
    setAccountExistsBanner(false);
    setApiError(message);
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

  const handleSendOtp = async (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitted(true);
    setApiError(undefined);
    setWakeUpNotice(undefined);
    setAccountExistsBanner(false);

    if (
      name.trim().length < 2 ||
      !EMAIL_REGEX.test(email.trim()) ||
      (method === 'voice' && cleanPhoneDigits.length < 10)
    ) {
      return;
    }

    setSubmitting(true);
    try {
      await sendOtp({
        name,
        email,
        phone,
        role,
        method,
        type: 'signup',
      });
      setOtp('');
      setSubmitted(false);
      setStep('otp');
      setResendSeconds(30);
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
      setUser(session);
      navigate(getHomeRouteForRole(session.role), { replace: true });
    } catch (err) {
      applyCaughtError(err, 'Failed to save password.');
    } finally {
      setSubmitting(false);
    }
  };

  const roleIndex = SIGNUP_ROLES.indexOf(role);
  const methodIndex = OTP_METHODS.indexOf(method);
  const otpDestination =
    method === 'voice' ? phone.trim() || email.trim() : email.trim();

  const step1Motion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, x: -20 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: -20 },
      };

  const stepForwardMotion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, x: 20 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: -20 },
      };

  const alertMotion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, y: -6 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -6 },
      };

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
          <div className="w-full max-w-md sv-auth-card flex flex-col gap-6 overflow-hidden">
            <AnimatePresence mode="wait">
              {wakeUpNotice && (
                <motion.div
                  key="wakeup"
                  {...alertMotion}
                  transition={{ duration: 0.2 }}
                  className="sv-banner-warning"
                  role="status"
                  aria-live="polite"
                >
                  <Clock className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="sv-label font-medium">{wakeUpNotice}</span>
                </motion.div>
              )}

              {accountExistsBanner && (
                <motion.div
                  key="exists"
                  {...alertMotion}
                  transition={{ duration: 0.2 }}
                  className="sv-banner-account-exists"
                  role="alert"
                >
                  <div className="flex items-start gap-3">
                    <AlertTriangle
                      className="w-5 h-5 shrink-0 text-danger mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="flex flex-col gap-1">
                      <span className="sv-label font-semibold text-danger">
                        Welcome back! This email is already registered.
                      </span>
                      <span className="sv-label text-ink-secondary">
                        Sign in to {email.trim()} to continue where you left off.
                      </span>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="danger"
                    size="md"
                    fullWidth
                    onClick={() =>
                      navigate('/login', {
                        state: { prefillEmail: email.trim() },
                      })
                    }
                  >
                    Sign in to Continue
                  </Button>
                  <span className="sv-micro text-ink-secondary">
                    If you want to become a Mediator, please log in as a Member first and apply from your Profile.
                  </span>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
              {step === 'details' && (
                <motion.div
                  key="signup-step-details"
                  {...step1Motion}
                  transition={{ duration: 0.3 }}
                  className="flex flex-col gap-6"
                >
                  <header className="flex flex-col gap-2">
                    <span className="sv-micro text-accent">
                      STEP 1 OF 3 · DETAILS
                    </span>
                    <h2 className="sv-display font-bold text-ink">
                      Create account
                    </h2>
                    <p className="sv-body text-ink-secondary m-0">
                      Get started with instant OTP verification.
                    </p>
                  </header>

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
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (accountExistsBanner) setAccountExistsBanner(false);
                      }}
                      placeholder="name@example.com"
                      error={emailError}
                      required
                    />

                    <Input
                      size="lg"
                      type="tel"
                      label={
                        method === 'voice' ? 'Phone Number *' : 'Phone Number'
                      }
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="10-digit mobile number"
                      error={phoneError}
                      required={method === 'voice'}
                    />

                    <AnimatePresence mode="wait">
                      {apiError && (
                        <motion.span
                          key={apiError}
                          {...alertMotion}
                          transition={{ duration: 0.2 }}
                          className="sv-label text-danger"
                          role="alert"
                        >
                          {apiError}
                        </motion.span>
                      )}
                    </AnimatePresence>

                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      fullWidth
                      loading={submitting}
                      className="sv-btn-lift mt-2"
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                    >
                      {submitting ? 'Sending OTP...' : 'Send OTP'}
                    </Button>
                  </form>
                </motion.div>
              )}

              {step === 'otp' && (
                <motion.div
                  key="signup-step-otp"
                  {...stepForwardMotion}
                  transition={{ duration: 0.3 }}
                  className="flex flex-col gap-6"
                >
                  <header className="flex flex-col gap-2">
                    <span className="sv-micro text-accent">
                      STEP 2 OF 3 · VERIFICATION
                    </span>
                    <h2 className="sv-display font-bold text-ink">
                      {method === 'voice'
                        ? 'Incoming Call...'
                        : 'Check your Email'}
                    </h2>
                    <p className="sv-body text-ink-secondary m-0">
                      We sent a 6-digit code to {otpDestination}.
                    </p>
                  </header>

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

                    <div className="flex items-center justify-between gap-2">
                      {resendSeconds > 0 ? (
                        <span className="sv-label text-ink-secondary">
                          Didn&apos;t receive it? Resend in {resendSeconds}s
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleSendOtp()}
                          className="sv-label font-semibold text-accent bg-transparent border-0 p-0 cursor-pointer"
                        >
                          Didn&apos;t receive it? Resend OTP
                        </button>
                      )}
                    </div>

                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      fullWidth
                      loading={submitting}
                      className="sv-btn-lift"
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                    >
                      {submitting ? 'Verifying...' : 'Verify'}
                    </Button>

                    <div className="flex items-center justify-start">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSubmitted(false);
                          setApiError(undefined);
                          setResendSeconds(0);
                          setStep('details');
                        }}
                      >
                        ← Edit details
                      </Button>
                    </div>
                  </form>
                </motion.div>
              )}

              {step === 'password' && (
                <motion.div
                  key="signup-step-password"
                  {...stepForwardMotion}
                  transition={{ duration: 0.3 }}
                  className="flex flex-col gap-6"
                >
                  <header className="flex flex-col gap-2">
                    <span className="sv-micro text-accent">
                      STEP 3 OF 3 · SECURITY
                    </span>
                    <h2 className="sv-display font-bold text-ink">
                      Set password
                    </h2>
                    <p className="sv-body text-ink-secondary m-0">
                      Create a password to finish setting up your account.
                    </p>
                  </header>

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
                      loading={submitting}
                      className="sv-btn-lift mt-2"
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                    >
                      {submitting
                        ? 'Completing registration...'
                        : 'Set Password & Continue'}
                    </Button>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>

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

      <Toast message={toastMessage} onDismiss={() => setToastMessage(null)} />
    </div>
  );
}
