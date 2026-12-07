import { useEffect, useState, type FormEvent } from 'react';
import {
  Link,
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
  ShieldCheck,
  Sun,
  Zap,
} from 'lucide-react';
import { Button, Input, Logo, OtpInput } from '../components/ui';
import { getHomeRouteForRole, useAuth } from '../context/AuthContext';
import {
  loginWithPassword,
  sendOtp,
  verifyOtp,
} from '../lib/api';
import {
  ApiHttpError,
  SERVER_WAKEUP_MESSAGE,
  ServerWakeUpError,
} from '../lib/apiClient';
import { useTheme } from '../lib/theme';

const OTP_METHODS: Array<'email' | 'voice'> = ['email', 'voice'];
const LOGIN_MODES: Array<'otp' | 'password'> = ['otp', 'password'];

interface LoginLocationState {
  prefillEmail?: string;
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { setUser } = useAuth();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();

  const prefillState = location.state as LoginLocationState | null;
  const initialEmail =
    prefillState?.prefillEmail ?? searchParams.get('email') ?? '';

  const [loginMode, setLoginMode] = useState<'otp' | 'password'>(() =>
    searchParams.get('mode') === 'password' ? 'password' : 'otp',
  );
  const [method, setMethod] = useState<'email' | 'voice'>('email');
  const [otpSent, setOtpSent] = useState(false);

  const [email, setEmail] = useState(initialEmail);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [wakeUpNotice, setWakeUpNotice] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    if (!otpSent || resendSeconds <= 0) return;
    const timer = window.setTimeout(() => {
      setResendSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [otpSent, resendSeconds]);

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

  const handleSendLoginOtp = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = email.trim();
    const cleanPhoneDigits = phone.replace(/\D/g, '');
    if (!trimmed || !trimmed.includes('@')) {
      setWakeUpNotice(undefined);
      setError('Enter a valid email address.');
      return;
    }
    if (method === 'voice' && cleanPhoneDigits.length < 10) {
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
        phone: method === 'voice' ? phone.trim() : phone.trim() || undefined,
        method,
        type: 'login',
      });
      setOtp('');
      setOtpSent(true);
      setResendSeconds(30);
    } catch (err) {
      applyCaughtError(err, 'Failed to send login OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyLoginOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (otp.trim().length !== 6) {
      setWakeUpNotice(undefined);
      setError('Enter the 6-digit verification code.');
      return;
    }
    setError(undefined);
    setWakeUpNotice(undefined);
    setSubmitting(true);
    try {
      const session = await verifyOtp({ email: email.trim(), otp: otp.trim() });
      setUser(session);
      navigate(getHomeRouteForRole(session.role), { replace: true });
    } catch (err) {
      applyCaughtError(err, 'Invalid or expired OTP.');
    } finally {
      setSubmitting(false);
    }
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
      setUser(session);
      navigate(getHomeRouteForRole(session.role), { replace: true });
    } catch (err) {
      if (
        err instanceof ServerWakeUpError ||
        (err instanceof Error && err.message === SERVER_WAKEUP_MESSAGE)
      ) {
        setError(undefined);
        setWakeUpNotice(err.message);
      } else if (err instanceof ApiHttpError && err.status === 401) {
        setWakeUpNotice(undefined);
        setError('Invalid email or password.');
      } else {
        applyCaughtError(err, 'Invalid email or password.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const switchLoginMode = (nextMode: 'otp' | 'password') => {
    setLoginMode(nextMode);
    setError(undefined);
    setWakeUpNotice(undefined);
    if (nextMode === 'otp') {
      setOtpSent(false);
      setOtp('');
    }
  };

  const loginModeIndex = LOGIN_MODES.indexOf(loginMode);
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

  const step2Motion = shouldReduceMotion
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
          <span className="sv-micro opacity-85">VERIFIED DEALS MARKETPLACE</span>
          <h1 className="sv-display">
            Welcome back to the quiet place for loud deals.
          </h1>
          <p className="sv-body opacity-90 m-0">
            Claim curated Amazon and Flipkart offers, track your 15-day verification window, and settle payouts cleanly.
          </p>
        </div>

        <div className="relative z-10 sv-auth-trust-list max-w-lg">
          <div className="sv-auth-trust-item">
            <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Escrow Protected</span>
              <span className="sv-micro opacity-80">
                Every claim backed by verified review &amp; settlement check
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <Zap className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Dual-Channel OTP</span>
              <span className="sv-micro opacity-80">
                Sign in securely via Email or AI Voice Call OTP
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Verified Brands</span>
              <span className="sv-micro opacity-80">
                Direct Amazon and Flipkart drops curated daily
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
            {/* Dual Mode Pill Toggle */}
            <div
              role="group"
              aria-label="Sign in mode"
              className="sv-segmented-control"
            >
              <span
                aria-hidden="true"
                className="sv-segmented-slider"
                style={{
                  width: 'calc((100% - var(--space-8)) / 2)',
                  transform: `translateX(${loginModeIndex * 100}%)`,
                }}
              />
              <button
                type="button"
                onClick={() => switchLoginMode('otp')}
                aria-pressed={loginMode === 'otp'}
                className={`sv-segmented-option ${
                  loginMode === 'otp' ? 'sv-segmented-option--active' : ''
                }`.trim()}
              >
                <span>OTP Login</span>
              </button>
              <button
                type="button"
                onClick={() => switchLoginMode('password')}
                aria-pressed={loginMode === 'password'}
                className={`sv-segmented-option ${
                  loginMode === 'password' ? 'sv-segmented-option--active' : ''
                }`.trim()}
              >
                <span>Password Login</span>
              </button>
            </div>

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
            </AnimatePresence>

            <AnimatePresence mode="wait">
              {loginMode === 'otp' ? (
                !otpSent ? (
                  <motion.div
                    key="login-step-details"
                    {...step1Motion}
                    transition={{ duration: 0.3 }}
                    className="flex flex-col gap-6"
                  >
                    <header className="flex flex-col gap-2">
                      <h2 className="sv-display font-bold text-ink">Sign in</h2>
                      <p className="sv-body text-ink-secondary m-0">
                        Access your ShopVault workspace with instant OTP verification.
                      </p>
                    </header>

                    <form
                      onSubmit={handleSendLoginOtp}
                      noValidate
                      className="flex flex-col gap-4"
                    >
                      <Input
                        size="lg"
                        type="email"
                        label="Email address"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com"
                        required
                      />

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

                      {method === 'voice' && (
                        <Input
                          size="lg"
                          type="tel"
                          label="Phone Number *"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="10-digit mobile number"
                          required
                        />
                      )}

                      <AnimatePresence mode="wait">
                        {error && (
                          <motion.span
                            key={error}
                            {...alertMotion}
                            transition={{ duration: 0.2 }}
                            className="sv-label text-danger"
                            role="alert"
                          >
                            {error}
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
                        {submitting ? 'Sending OTP...' : 'Send Login OTP'}
                      </Button>
                    </form>
                  </motion.div>
                ) : (
                  <motion.div
                    key="login-step-otp"
                    {...step2Motion}
                    transition={{ duration: 0.3 }}
                    className="flex flex-col gap-6"
                  >
                    <header className="flex flex-col gap-2">
                      <span className="sv-micro text-accent">
                        {method === 'voice'
                          ? 'VOICE VERIFICATION'
                          : 'EMAIL VERIFICATION'}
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
                      onSubmit={handleVerifyLoginOtp}
                      noValidate
                      className="flex flex-col gap-5"
                    >
                      <OtpInput
                        label="6-digit OTP code"
                        value={otp}
                        onChange={setOtp}
                        error={error}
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
                            onClick={() => handleSendLoginOtp()}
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
                            setOtpSent(false);
                            setOtp('');
                            setResendSeconds(0);
                            setError(undefined);
                          }}
                        >
                          ← Change details
                        </Button>
                      </div>
                    </form>
                  </motion.div>
                )
              ) : (
                <motion.div
                  key="login-step-password"
                  {...step1Motion}
                  transition={{ duration: 0.3 }}
                  className="flex flex-col gap-6"
                >
                  <header className="flex flex-col gap-2">
                    <h2 className="sv-display font-bold text-ink">Sign in</h2>
                    <p className="sv-body text-ink-secondary m-0">
                      Sign in with your account credentials.
                    </p>
                  </header>

                  <form
                    onSubmit={handlePasswordSubmit}
                    noValidate
                    className="flex flex-col gap-4"
                  >
                    <Input
                      size="lg"
                      type="email"
                      label="Email address"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      required
                    />

                    <Input
                      size="lg"
                      type={showPassword ? 'text' : 'password'}
                      label="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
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

                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => switchLoginMode('otp')}
                        className="sv-label font-medium text-accent bg-transparent border-0 p-0 cursor-pointer"
                      >
                        Forgot Password?
                      </button>
                    </div>

                    <AnimatePresence mode="wait">
                      {error && (
                        <motion.span
                          key={error}
                          {...alertMotion}
                          transition={{ duration: 0.2 }}
                          className="sv-label text-danger"
                          role="alert"
                        >
                          {error}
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
                      {submitting ? 'Signing in...' : 'Sign In'}
                    </Button>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex items-center justify-between gap-2 pt-4 border-t border-line">
              <span className="sv-label text-ink-secondary">New to ShopVault?</span>
              <Link
                to="/signup"
                className="sv-tap-link sv-label font-semibold text-accent no-underline"
              >
                Register Now →
              </Link>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
