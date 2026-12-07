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
  KeyRound,
  Lock,
  Mail,
  Moon,
  PhoneCall,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { Button, Input, Logo, OtpInput } from '../components/ui';
import { getHomeRouteForRole, useAuth } from '../context/AuthContext';
import { loginWithPassword, sendOtp, verifyOtp } from '../lib/api';
import {
  SERVER_WAKEUP_MESSAGE,
  ServerWakeUpError,
} from '../lib/apiClient';
import { useTheme } from '../lib/theme';

interface LoginLocationState {
  prefillEmail?: string;
}

const REMEMBER_EMAIL_KEY = 'sv_remember_email';

const LOGIN_ROLES: Array<{ id: 'member' | 'mediator'; label: string }> = [
  { id: 'member', label: 'Member' },
  { id: 'mediator', label: 'Mediator' },
];

const AUTH_METHODS: Array<{ id: 'password' | 'otp'; label: string }> = [
  { id: 'password', label: 'Password' },
  { id: 'otp', label: 'OTP' },
];

const OTP_CHANNELS: Array<{ id: 'email' | 'voice'; label: string }> = [
  { id: 'email', label: 'Email OTP' },
  { id: 'voice', label: 'Voice Call' },
];

function readRememberedEmail(): string {
  try {
    return window.localStorage.getItem(REMEMBER_EMAIL_KEY) ?? '';
  } catch {
    return '';
  }
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { setUser } = useAuth();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();

  const prefillState = location.state as LoginLocationState | null;
  const rememberedEmail = readRememberedEmail();
  const initialEmail =
    prefillState?.prefillEmail ?? searchParams.get('email') ?? rememberedEmail;

  const [roleView, setRoleView] = useState<'member' | 'mediator'>(() =>
    searchParams.get('role')?.toLowerCase() === 'mediator'
      ? 'mediator'
      : 'member',
  );
  const [authMethod, setAuthMethod] = useState<'password' | 'otp'>('password');
  const [otpChannel, setOtpChannel] = useState<'email' | 'voice'>('email');
  const [otpStage, setOtpStage] = useState<'request' | 'verify'>('request');

  const [email, setEmail] = useState(initialEmail);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);
  const [rememberMe, setRememberMe] = useState(() => Boolean(rememberedEmail));
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [wakeUpNotice, setWakeUpNotice] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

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

  const persistRememberedEmail = (trimmedEmail: string) => {
    try {
      if (rememberMe) {
        window.localStorage.setItem(REMEMBER_EMAIL_KEY, trimmedEmail);
      } else {
        window.localStorage.removeItem(REMEMBER_EMAIL_KEY);
      }
    } catch {
      // Ignore storage errors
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
      persistRememberedEmail(trimmed);
      setUser(session);
      navigate(getHomeRouteForRole(session.role), { replace: true });
    } catch (err) {
      applyCaughtError(err, 'Invalid email or password.');
    } finally {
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
      persistRememberedEmail(trimmed);
      setUser(session);
      navigate(getHomeRouteForRole(session.role), { replace: true });
    } catch (err) {
      applyCaughtError(err, 'Invalid or expired OTP code.');
    } finally {
      setSubmitting(false);
    }
  };

  const roleIndex = LOGIN_ROLES.findIndex((r) => r.id === roleView);
  const methodIndex = AUTH_METHODS.findIndex((m) => m.id === authMethod);
  const channelIndex = OTP_CHANNELS.findIndex((c) => c.id === otpChannel);

  const cardMotion = shouldReduceMotion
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

  return (
    <div className="sv-auth-split">
      {/* Left Deep Green Brand Panel */}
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
            Join the quiet place for loud deals.
          </h1>
          <p className="sv-body opacity-90 m-0">
            Claim Amazon and Flipkart offers, track your 10-day window, and settle payouts cleanly.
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
            <KeyRound className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Flexible Sign-In</span>
              <span className="sv-micro opacity-80">
                Password login, Email OTP, or instant Hindi Voice Call OTP
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Mediator Ready</span>
              <span className="sv-micro opacity-80">
                Dedicated portal access for verified partners
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Floating Card Form Panel */}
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
          <div className="w-full max-w-md sv-auth-card flex flex-col gap-5 overflow-hidden">
            <header className="flex flex-col gap-1">
              <h2 className="sv-h1 font-bold text-ink">Sign in</h2>
              <p className="sv-label text-ink-secondary m-0">
                {roleView === 'mediator'
                  ? 'Access your Mediator queue and commissions.'
                  : 'Access your ShopVault deals and payouts.'}
              </p>
            </header>

            {/* 1. Role Pill Segmented Control: Member | Mediator */}
            <div
              role="group"
              aria-label="Account portal type"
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
              {LOGIN_ROLES.map((item) => {
                const selected = roleView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setRoleView(item.id);
                      setError(undefined);
                    }}
                    aria-pressed={selected}
                    className={`sv-segmented-option ${
                      selected ? 'sv-segmented-option--active' : ''
                    }`.trim()}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {/* 2. Auth Method Pill Segmented Control: Password | OTP */}
            <div
              role="group"
              aria-label="Login method"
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
              {AUTH_METHODS.map((item) => {
                const selected = authMethod === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setAuthMethod(item.id);
                      setOtpStage('request');
                      setError(undefined);
                      setWakeUpNotice(undefined);
                    }}
                    aria-pressed={selected}
                    className={`sv-segmented-option ${
                      selected ? 'sv-segmented-option--active' : ''
                    }`.trim()}
                  >
                    {item.label}
                  </button>
                );
              })}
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
              {authMethod === 'password' ? (
                <motion.form
                  key="login-password-form"
                  {...cardMotion}
                  transition={{ duration: 0.22 }}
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

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="sv-login-password"
                        className="sv-label text-ink"
                      >
                        Password
                      </label>
                      <Link
                        to="/forgot-password"
                        state={{ prefillEmail: email.trim() }}
                        className="sv-label font-semibold text-accent no-underline"
                      >
                        Forgot Password?
                      </Link>
                    </div>
                    <Input
                      id="sv-login-password"
                      size="lg"
                      type={showPassword ? 'text' : 'password'}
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
                  </div>

                  <label className="sv-checkbox-row">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setRememberMe(checked);
                        if (!checked) {
                          try {
                            window.localStorage.removeItem(REMEMBER_EMAIL_KEY);
                          } catch {
                            // Ignore storage errors
                          }
                        } else if (email.trim()) {
                          try {
                            window.localStorage.setItem(
                              REMEMBER_EMAIL_KEY,
                              email.trim(),
                            );
                          } catch {
                            // Ignore storage errors
                          }
                        }
                      }}
                      className="sv-checkbox-input"
                    />
                    <span className="sv-label text-ink">Remember Me</span>
                  </label>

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
                    {submitting ? 'Signing in...' : 'Sign In'}
                  </Button>
                </motion.form>
              ) : otpStage === 'request' ? (
                <motion.form
                  key="login-otp-request"
                  {...cardMotion}
                  transition={{ duration: 0.22 }}
                  onSubmit={handleSendOtp}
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

                  {/* 3. Small OTP Delivery Channel Toggle: Email OTP | Voice Call */}
                  <div className="flex flex-col gap-1.5">
                    <span className="sv-micro text-ink-secondary">
                      OTP Delivery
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
                              <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <PhoneCall className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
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
                      label="Phone Number"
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
                </motion.form>
              ) : (
                <motion.form
                  key="login-otp-verify"
                  {...cardMotion}
                  transition={{ duration: 0.22 }}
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
                        className="sv-label font-semibold text-accent bg-transparent border-0 p-0 cursor-pointer"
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
                      className="sv-label text-ink-secondary bg-transparent border-0 p-0 cursor-pointer"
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
                </motion.form>
              )}
            </AnimatePresence>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-line">
              <span className="sv-label text-ink-secondary">New to ShopVault?</span>
              <Link
                to={
                  roleView === 'mediator'
                    ? '/signup?role=mediator'
                    : '/signup'
                }
                className="sv-tap-link sv-label font-semibold text-accent no-underline"
              >
                Create Account →
              </Link>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
