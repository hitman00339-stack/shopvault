import { useState, type FormEvent } from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Eye,
  EyeOff,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  Zap,
} from 'lucide-react';
import { Button, Input, Logo, Toast } from '../components/ui';
import { getHomeRouteForRole, useAuth } from '../context/AuthContext';
import { signupUser } from '../lib/api';
import { SERVER_WAKEUP_MESSAGE, ServerWakeUpError } from '../lib/apiClient';
import { useTheme } from '../lib/theme';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SIGNUP_ROLES: Array<{ id: 'USER' | 'MEDIATOR'; label: string }> = [
  { id: 'USER', label: 'Member' },
  { id: 'MEDIATOR', label: 'Mediator' },
];

interface SignupLocationState {
  role?: 'USER' | 'MEDIATOR';
}

export function SignupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { setUser } = useAuth();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();

  const stateRole = (location.state as SignupLocationState | null)?.role;
  const paramRole = searchParams.get('role')?.toUpperCase();
  const initialRole: 'USER' | 'MEDIATOR' =
    stateRole === 'MEDIATOR' || paramRole === 'MEDIATOR' ? 'MEDIATOR' : 'USER';

  const [role, setRole] = useState<'USER' | 'MEDIATOR'>(initialRole);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [wakeUpNotice, setWakeUpNotice] = useState<string | undefined>();
  const [accountExistsBanner, setAccountExistsBanner] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | undefined>();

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
    submitted && cleanPhoneDigits.length < 10
      ? 'Enter a valid 10-digit phone number.'
      : undefined;

  const passwordError =
    submitted && password.length < 6
      ? 'Password must be at least 6 characters.'
      : undefined;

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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setApiError(undefined);
    setWakeUpNotice(undefined);
    setAccountExistsBanner(false);

    if (
      name.trim().length < 2 ||
      !EMAIL_REGEX.test(email.trim()) ||
      cleanPhoneDigits.length < 10 ||
      password.length < 6
    ) {
      return;
    }

    setSubmitting(true);
    try {
      const session = await signupUser({
        name: name.trim(),
        email: email.trim(),
        phone: cleanPhoneDigits,
        password,
        role,
      });
      setUser(session);
      navigate(getHomeRouteForRole(session.role), { replace: true });
    } catch (err) {
      applyCaughtError(err, 'Failed to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  const roleIndex = SIGNUP_ROLES.findIndex((r) => r.id === role);

  const cardMotion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 } };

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
          <span className="sv-micro opacity-85">EXCLUSIVE ACCESS</span>
          <h1 className="sv-display">
            Join the quiet place for loud deals.
          </h1>
          <p className="sv-body opacity-90 m-0">
            Create your ShopVault account to claim deals as a Member or verify claims as a Mediator.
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
              <span className="sv-label font-semibold">10-Day Settlements</span>
              <span className="sv-micro opacity-80">
                Clean payouts tracked directly in your dashboard
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Partner Program</span>
              <span className="sv-micro opacity-80">
                Mediators earn per-order commissions after Admin approval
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
                        This email is already registered.
                      </span>
                      <span className="sv-label text-ink-secondary">
                        Sign in to {email.trim()} to continue.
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
                </motion.div>
              )}
            </AnimatePresence>

            <motion.div
              {...cardMotion}
              transition={{ duration: 0.25 }}
              className="flex flex-col gap-4"
            >
              <header className="flex flex-col gap-1">
                <h2 className="sv-h1 font-bold text-ink">Create account</h2>
                <p className="sv-label text-ink-secondary m-0">
                  Choose your role and complete your details.
                </p>
              </header>

              {/* Role Pill Segmented Control: Member | Mediator */}
              <div className="flex flex-col gap-1.5">
                <div
                  role="group"
                  aria-label="Account role"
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
                  {SIGNUP_ROLES.map((item) => {
                    const selected = role === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setRole(item.id)}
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
                {role === 'MEDIATOR' && (
                  <span className="sv-micro text-ink-secondary">
                    Mediator accounts start as Pending until approved by an Admin.
                  </span>
                )}
              </div>

              <form
                onSubmit={handleSubmit}
                noValidate
                className="flex flex-col gap-3.5"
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
                  label="Phone Number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  error={phoneError}
                  required
                />

                <Input
                  size="lg"
                  type={showPassword ? 'text' : 'password'}
                  label="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  error={passwordError}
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
                  className="sv-btn-lift mt-1"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  {submitting ? 'Creating Account...' : 'Create Account'}
                </Button>
              </form>
            </motion.div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-line">
              <span className="sv-label text-ink-secondary">
                Already have an account?
              </span>
              <Link
                to={role === 'MEDIATOR' ? '/login?role=mediator' : '/login'}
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
