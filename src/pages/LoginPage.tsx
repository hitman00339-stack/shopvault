import { useState, type FormEvent } from 'react';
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
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { Button, Input, Logo } from '../components/ui';
import { getHomeRouteForRole, useAuth } from '../context/AuthContext';
import { loginWithPassword } from '../lib/api';
import {
  SERVER_WAKEUP_MESSAGE,
  ServerWakeUpError,
} from '../lib/apiClient';
import { useTheme } from '../lib/theme';

interface LoginLocationState {
  prefillEmail?: string;
}

const REMEMBER_EMAIL_KEY = 'sv_remember_email';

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

  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(() => Boolean(rememberedEmail));
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [wakeUpNotice, setWakeUpNotice] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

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
      try {
        if (rememberMe) {
          window.localStorage.setItem(REMEMBER_EMAIL_KEY, trimmed);
        } else {
          window.localStorage.removeItem(REMEMBER_EMAIL_KEY);
        }
      } catch {
        // Ignore storage errors
      }
      setUser(session);
      navigate(getHomeRouteForRole(session.role), { replace: true });
    } catch (err) {
      applyCaughtError(err, 'Invalid email or password.');
    } finally {
      setSubmitting(false);
    }
  };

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
            Claim curated Amazon and Flipkart offers, track your 10-day verification window, and settle payouts cleanly.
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
              <span className="sv-label font-semibold">Instant Access</span>
              <span className="sv-micro opacity-80">
                Sign in with your email &amp; password or reset via OTP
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

            <motion.div
              key="login-password-card"
              {...cardMotion}
              transition={{ duration: 0.28 }}
              className="flex flex-col gap-6"
            >
              <header className="flex flex-col gap-2">
                <h2 className="sv-display font-bold text-ink">Sign in</h2>
                <p className="sv-body text-ink-secondary m-0">
                  Access your ShopVault account with your email and password.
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

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="sv-login-password" className="sv-label text-ink">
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
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="sv-checkbox-input"
                  />
                  <span className="sv-label text-ink">Remember Me</span>
                </label>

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
