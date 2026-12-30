import { useEffect, useState, type FormEvent } from 'react';
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Clock,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { Button, Input, Logo, OtpInput } from '../components/ui';
import {
  resolveSafePostLoginRedirect,
  useAuth,
} from '../context/AuthContext';
import { loginWithPassword, sendOtp, verifyOtp } from '../lib/api';
import {
  SERVER_RETRY_EVENT,
  SERVER_WAKEUP_MESSAGE,
  ServerWakeUpError,
  type ServerRetryStatus,
} from '../lib/apiClient';
import { useTheme } from '../lib/theme';

interface LoginLocationState {
  prefillEmail?: string;
}

const OTP_CHANNELS: Array<{ id: 'email' | 'voice'; label: string }> = [
  { id: 'email', label: 'Email OTP' },
  { id: 'voice', label: 'Voice Call' },
];

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { user, isLoading, setUser } = useAuth();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();

  const redirectParam = searchParams.get('redirect');
  const prefillState = location.state as LoginLocationState | null;
  const initialEmail =
    prefillState?.prefillEmail ?? searchParams.get('email') ?? '';

  const [authMethod, setAuthMethod] = useState<'password' | 'otp'>('password');
  const [otpChannel, setOtpChannel] = useState<'email' | 'voice'>('email');
  const [otpStage, setOtpStage] = useState<'request' | 'verify'>('request');

  const [email, setEmail] = useState(initialEmail);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryStatus, setRetryStatus] = useState<ServerRetryStatus | null>(null);
  const [wakeUpNotice, setWakeUpNotice] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    const onRetry = (ev: Event) => {
      const detail = (ev as CustomEvent<ServerRetryStatus>).detail;
      if (!detail || !detail.active) {
        setRetryStatus(null);
        return;
      }
      setRetryStatus(detail);
    };
    window.addEventListener(SERVER_RETRY_EVENT, onRetry);
    return () => window.removeEventListener(SERVER_RETRY_EVENT, onRetry);
  }, []);

  useEffect(() => {
    if (authMethod !== 'otp' || otpStage !== 'verify' || resendSeconds <= 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      setResendSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [authMethod, otpStage, resendSeconds]);

  const applyCaughtError = (err: unknown, fallback: string) => {
    if (
      err instanceof ServerWakeUpError ||
      (err instanceof Error && err.message === SERVER_WAKEUP_MESSAGE)
    ) {
      setError(undefined);
      setWakeUpNotice(err.message);
      return;
    }
    setWakeUpNotice(undefined);
    setError(err instanceof Error ? err.message : fallback);
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setWakeUpNotice(undefined);
      setError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setWakeUpNotice(undefined);
      setError('Enter your password.');
      return;
    }
    setError(undefined);
    setWakeUpNotice(undefined);
    setSubmitting(true);
    try {
      const session = await loginWithPassword({ email: trimmed, password });
      setRetryStatus(null);
      setWakeUpNotice(undefined);
      setUser(session);
      navigate(resolveSafePostLoginRedirect(redirectParam, session.role), {
        replace: true,
      });
    } catch (err) {
      applyCaughtError(err, 'Invalid email or password.');
    } finally {
      setRetryStatus(null);
      setSubmitting(false);
    }
  };

  const handleSendOtp = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setWakeUpNotice(undefined);
      setError('Enter a valid email address.');
      return;
    }

    const cleanPhone = phone.replace(/\D/g, '');
    if (otpChannel === 'voice' && cleanPhone.length < 10) {
      setWakeUpNotice(undefined);
      setError('Enter a valid 10-digit phone number for Voice Call OTP.');
      return;
    }

    setError(undefined);
    setWakeUpNotice(undefined);
    setSubmitting(true);
    try {
      await sendOtp({
        email: trimmed,
        phone: otpChannel === 'voice' ? cleanPhone : undefined,
        method: otpChannel,
        type: 'login',
      });
      setOtp('');
      setOtpStage('verify');
      setResendSeconds(30);
    } catch (err) {
      applyCaughtError(err, 'Unable to send OTP code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (otp.trim().length !== 6) {
      setError('Enter the 6-digit OTP code.');
      return;
    }
    setError(undefined);
    setWakeUpNotice(undefined);
    setSubmitting(true);
    try {
      const session = await verifyOtp({ email: trimmed, otp });
      setUser(session);
      navigate(resolveSafePostLoginRedirect(redirectParam, session.role), {
        replace: true,
      });
    } catch (err) {
      applyCaughtError(err, 'Invalid or expired OTP code.');
    } finally {
      setSubmitting(false);
    }
  };

  const channelIndex = OTP_CHANNELS.findIndex((c) => c.id === otpChannel);

  const shellCardMotion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 } };

  const stepMotion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -8 },
      };

  const alertMotion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, y: -6 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -6 },
      };

  if (!isLoading && user) {
    return (
      <Navigate
        to={resolveSafePostLoginRedirect(redirectParam, user.role)}
        replace
      />
    );
  }

  return (
    <div className="sv-auth-split">
      {/* Left Deep-Green Brand Panel */}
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
          <span className="sv-micro opacity-85">VERIFIED DEALS</span>
          <h1 className="sv-display">
            The quiet place for loud deals.
          </h1>
          <p className="sv-body opacity-90 m-0">
            Claim curated offers, track your 10-day review window, and settle payouts cleanly.
          </p>
        </div>

        <div className="relative z-10 sv-auth-trust-list max-w-lg">
          <div className="sv-auth-trust-item">
            <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Escrow Protected</span>
              <span className="sv-micro opacity-80">
                Every claim backed by verified proof and settlement tracking
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <Clock className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Live 10-Day Timeline</span>
              <span className="sv-micro opacity-80">
                Clear review windows and transparent payout milestones
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Verified Ecosystem</span>
              <span className="sv-micro opacity-80">
                Trusted by active shoppers, mediators, and partner brands
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Floating Glass Card Panel */}
      <div className="sv-auth-form-panel">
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

        <main className="flex-1 flex items-center justify-center px-4 py-6 sm:px-8">
          <motion.div
            {...shellCardMotion}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
            className="w-full max-w-md sv-auth-card flex flex-col gap-5 overflow-hidden"
          >
            <header className="flex flex-col gap-1">
              <h2 className="sv-h1 font-bold text-ink">
                {authMethod === 'otp' ? 'Sign in with OTP' : 'Sign in'}
              </h2>
              <p className="sv-label text-ink-secondary m-0">
                {authMethod === 'otp'
                  ? 'Verify using a 6-digit code sent to your account.'
                  : 'Enter your email and password to continue.'}
              </p>
            </header>

            <AnimatePresence mode="wait">
              {submitting && retryStatus?.active ? (
                <motion.div
                  key="retrying"
                  {...alertMotion}
                  transition={{ duration: 0.2 }}
                  className="sv-banner-warning flex items-center gap-2.5"
                  role="status"
                  aria-live="polite"
                >
                  <RefreshCw
                    className={`w-4 h-4 shrink-0 ${
                      !shouldReduceMotion ? 'animate-spin' : ''
                    }`.trim()}
                    aria-hidden="true"
                  />
                  <span className="sv-label font-medium">
                    Server is starting, auto-retrying… ({retryStatus.attempt}/{retryStatus.maxAttempts})
                  </span>
                </motion.div>
              ) : wakeUpNotice ? (
                <motion.div
                  key="wakeup"
                  {...alertMotion}
                  transition={{ duration: 0.2 }}
                  className="sv-banner-warning flex flex-col gap-2"
                  role="status"
                  aria-live="polite"
                >
                  <div className="flex items-start gap-2.5">
                    <Clock className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="sv-label font-medium">{wakeUpNotice}</span>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={submitting}
                    onClick={() => {
                      const fakeEvent = { preventDefault() {} } as FormEvent;
                      if (authMethod === 'password') {
                        void handlePasswordSubmit(fakeEvent);
                      } else if (otpStage === 'request') {
                        void handleSendOtp();
                      } else {
                        void handleVerifyOtp(fakeEvent);
                      }
                    }}
                  >
                    Retry now
                  </Button>
                </motion.div>
              ) : null}
            </AnimatePresence>

            <AnimatePresence mode="wait">
              {authMethod === 'password' ? (
                <motion.form
                  key="login-password-form"
                  {...stepMotion}
                  transition={{ duration: 0.2 }}
                  onSubmit={handlePasswordSubmit}
                  noValidate
                  className="flex flex-col gap-4"
                >
                  <Input
                    size="lg"
                    type="email"
                    label="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    autoComplete="email"
                    required
                  />

                  <div className="flex flex-col gap-1">
                    <Input
                      id="sv-login-password"
                      size="lg"
                      type={showPassword ? 'text' : 'password'}
                      label="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      autoComplete="current-password"
                      rightElement={
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="sv-input-clear"
                          aria-label={
                            showPassword ? 'Hide password' : 'Show password'
                          }
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      }
                      required
                    />
                    <div className="flex justify-end">
                      <Link
                        to="/forgot-password"
                        state={{ prefillEmail: email.trim() }}
                        className="sv-auth-link font-medium text-accent"
                      >
                        Forgot password?
                      </Link>
                    </div>
                  </div>

                  {error && (
                    <span className="sv-label text-danger" role="alert">
                      {error}
                    </span>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    fullWidth
                    loading={submitting}
                    className="sv-btn-lift"
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                  >
                    {submitting ? 'Signing in...' : 'Sign In'}
                  </Button>

                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMethod('otp');
                        setOtpStage('request');
                        setError(undefined);
                        setWakeUpNotice(undefined);
                      }}
                      className="sv-auth-link font-medium text-ink-secondary"
                    >
                      Sign in with OTP instead
                    </button>
                  </div>
                </motion.form>
              ) : otpStage === 'request' ? (
                <motion.form
                  key="login-otp-request"
                  {...stepMotion}
                  transition={{ duration: 0.2 }}
                  onSubmit={handleSendOtp}
                  noValidate
                  className="flex flex-col gap-4"
                >
                  <Input
                    size="lg"
                    type="email"
                    label="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    autoComplete="email"
                    required
                  />

                  <div className="flex flex-col gap-1.5">
                    <span className="sv-micro text-ink-secondary">
                      Verification Method
                    </span>
                    <div
                      role="group"
                      aria-label="OTP delivery method"
                      className="sv-segmented-control"
                    >
                      <span
                        aria-hidden="true"
                        className="sv-segmented-slider"
                        style={{
                          width: 'calc((100% - var(--space-8)) / 2)',
                          transform: `translateX(${channelIndex * 100}%)`,
                        }}
                      />
                      {OTP_CHANNELS.map((ch) => {
                        const selected = otpChannel === ch.id;
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => {
                              setOtpChannel(ch.id);
                              setError(undefined);
                            }}
                            aria-pressed={selected}
                            className={`sv-segmented-option ${
                              selected ? 'sv-segmented-option--active' : ''
                            }`.trim()}
                          >
                            {ch.id === 'email' ? (
                              <Mail
                                className="w-3.5 h-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            ) : (
                              <PhoneCall
                                className="w-3.5 h-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span>{ch.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {otpChannel === 'voice' && (
                    <Input
                      size="lg"
                      type="tel"
                      label="Mobile number"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="10-digit mobile number"
                      required
                    />
                  )}

                  {error && (
                    <span className="sv-label text-danger" role="alert">
                      {error}
                    </span>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    fullWidth
                    loading={submitting}
                    className="sv-btn-lift mt-1"
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                  >
                    {submitting
                      ? otpChannel === 'voice'
                        ? 'Dispatching call...'
                        : 'Sending OTP...'
                      : otpChannel === 'voice'
                        ? 'Send Voice Call OTP'
                        : 'Send Email OTP'}
                  </Button>

                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMethod('password');
                        setOtpStage('request');
                        setError(undefined);
                        setWakeUpNotice(undefined);
                      }}
                      className="sv-auth-link font-medium text-ink-secondary"
                    >
                      Sign in with password instead
                    </button>
                  </div>
                </motion.form>
              ) : (
                <motion.form
                  key="login-otp-verify"
                  {...stepMotion}
                  transition={{ duration: 0.2 }}
                  onSubmit={handleVerifyOtp}
                  noValidate
                  className="flex flex-col gap-4"
                >
                  <OtpInput
                    label={
                      otpChannel === 'voice'
                        ? `6-digit code called to ${phone.trim()}`
                        : `6-digit code sent to ${email.trim()}`
                    }
                    value={otp}
                    onChange={setOtp}
                    error={error}
                    disabled={submitting}
                  />

                  <div className="flex items-center justify-between gap-2">
                    {resendSeconds > 0 ? (
                      <span className="sv-label text-ink-secondary">
                        Resend in {resendSeconds}s
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleSendOtp()}
                        className="sv-auth-link font-semibold text-accent"
                      >
                        Resend OTP
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setError(undefined);
                        setOtpStage('request');
                      }}
                      className="sv-auth-link text-ink-secondary"
                    >
                      Change channel
                    </button>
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
                    {submitting ? 'Verifying...' : 'Verify & Sign In'}
                  </Button>

                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMethod('password');
                        setOtpStage('request');
                        setError(undefined);
                        setWakeUpNotice(undefined);
                      }}
                      className="sv-auth-link font-medium text-ink-secondary"
                    >
                      Sign in with password instead
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>

            <footer className="flex flex-col gap-2 pt-3 border-t border-line">
              <div className="flex items-center justify-between gap-2">
                <span className="sv-label text-ink-secondary">New to ShopVault?</span>
                <Link
                  to="/signup"
                  className="sv-auth-link font-semibold text-accent"
                >
                  Create account
                </Link>
              </div>
              <div className="flex justify-center">
                <Link
                  to="/signup?role=mediator"
                  className="sv-auth-link text-ink-secondary"
                >
                  Become a Mediator
                </Link>
              </div>
            </footer>
          </motion.div>
        </main>
      </div>
    </div>
  );
}
