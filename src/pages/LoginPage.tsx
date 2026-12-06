import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Lock,
  Mail,
  Moon,
  PhoneCall,
  ShieldCheck,
  Sun,
  Zap,
} from 'lucide-react';
import { Button, Chip, Input, Logo } from '../components/ui';
import type { MediatorProfile } from '../data/mediator';
import {
  fetchMediators,
  loginUser,
  sendOtp,
  verifyOtp,
  type AuthRole,
} from '../lib/api';
import { useTheme } from '../lib/theme';

const ROLES: AuthRole[] = ['user', 'mediator', 'admin'];
const OTP_METHODS: Array<'email' | 'voice'> = ['email', 'voice'];

export function LoginPage() {
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const [role, setRole] = useState<AuthRole>('mediator');
  const [authMode, setAuthMode] = useState<'otp' | 'password'>('otp');
  const [method, setMethod] = useState<'email' | 'voice'>('email');
  const [otpSent, setOtpSent] = useState(false);

  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusNote, setStatusNote] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [mediators, setMediators] = useState<MediatorProfile[]>([]);

  useEffect(() => {
    let active = true;
    fetchMediators()
      .then((list) => {
        if (active) setMediators(list);
      })
      .catch(() => {
        // Ignore if backend is offline during initial render
      });
    return () => {
      active = false;
    };
  }, []);

  const redirectForRole = (r: AuthRole) => {
    if (r === 'admin') navigate('/admin/dashboard');
    else if (r === 'mediator') navigate('/mediator/queue');
    else navigate('/user');
  };

  const handleSendLoginOtp = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    setError(undefined);
    setSubmitting(true);
    try {
      const res = await sendOtp({
        email: trimmed,
        phone: phone.trim() || undefined,
        method,
        type: 'login',
      });
      setStatusNote(res.message);
      setOtpSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send login OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyLoginOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (otp.trim().length !== 6) {
      setError('Enter the 6-digit verification code.');
      return;
    }
    setError(undefined);
    setSubmitting(true);
    try {
      const session = await verifyOtp({ email: email.trim(), otp: otp.trim() });
      redirectForRole(session.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }
    setError(undefined);
    setSubmitting(true);
    try {
      const session = await loginUser({ email: trimmed, password });
      redirectForRole(session.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const quickSignIn = async (presetEmail: string, presetPassword: string) => {
    setError(undefined);
    setSubmitting(true);
    try {
      const session = await loginUser({
        email: presetEmail,
        password: presetPassword,
      });
      redirectForRole(session.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quick sign in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const pendingSample = mediators.find((m) => m.status === 'pending');
  const roleIndex = Math.max(ROLES.indexOf(role), 0);
  const methodIndex = OTP_METHODS.indexOf(method);

  return (
    <div className="sv-auth-split">
      {/* Left Brand Panel (Desktop >= 1024px) */}
      <aside className="sv-auth-brand-panel" aria-label="ShopVault highlights">
        <div className="sv-auth-brand-glow" aria-hidden="true" />

        <Link
          to="/"
          className="relative z-10 inline-flex items-center gap-3 no-underline text-inherit self-start"
          aria-label="ShopVault home"
        >
          <Logo size="lg" />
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
                Every claim backed by verified review &amp; admin check
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <Zap className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Dual-Channel OTP</span>
              <span className="sv-micro opacity-80">
                Sign in securely with Email or AI Voice Call OTP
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

        <main className="flex-1 flex items-center justify-center px-6 py-8 sm:px-12">
          <div className="w-full max-w-md flex flex-col gap-6 sv-page-enter">
            <header className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h2 className="sv-h1 text-ink">Sign in</h2>
                <p className="sv-label text-ink-secondary m-0">
                  Access your ShopVault shopper, mediator, or admin workspace.
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setError(undefined);
                  setOtpSent(false);
                  setAuthMode((m) => (m === 'otp' ? 'password' : 'otp'));
                }}
              >
                {authMode === 'otp' ? 'Use Password' : 'Use OTP'}
              </Button>
            </header>

            <div className="flex flex-col gap-2">
              <span className="sv-micro text-ink-secondary">Portal role</span>
              <div
                role="group"
                aria-label="Portal role"
                className="sv-segmented-control"
              >
                <span
                  aria-hidden="true"
                  className="sv-segmented-slider"
                  style={{
                    width: 'calc((100% - var(--space-8)) / 3)',
                    transform: `translateX(${roleIndex * 100}%)`,
                  }}
                />
                {ROLES.map((r) => {
                  const active = role === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRole(r)}
                      aria-pressed={active}
                      className={`sv-segmented-option ${
                        active ? 'sv-segmented-option--active' : ''
                      }`.trim()}
                    >
                      {r === 'user'
                        ? 'Member'
                        : r === 'mediator'
                          ? 'Mediator'
                          : 'Admin'}
                    </button>
                  );
                })}
              </div>
            </div>

            {authMode === 'otp' ? (
              !otpSent ? (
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
                    placeholder={
                      role === 'mediator'
                        ? 'elena.vance@shapvault.local'
                        : role === 'admin'
                          ? 'admin@shapvault.in'
                          : 'shivansh@shapvault.in'
                    }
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
                      label="Phone Number (if not saved on account)"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="10-digit mobile number"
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
                    disabled={submitting}
                    className="sv-btn-lift mt-1"
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                  >
                    {submitting ? 'Sending OTP...' : 'Send Login OTP'}
                  </Button>
                </form>
              ) : (
                <form
                  onSubmit={handleVerifyLoginOtp}
                  noValidate
                  className="flex flex-col gap-4"
                >
                  {statusNote && (
                    <p className="sv-label text-accent m-0">{statusNote}</p>
                  )}

                  <Input
                    size="lg"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    label="6-digit OTP Code"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    error={error}
                    required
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
                    {submitting ? 'Verifying...' : 'Verify & Sign In'}
                  </Button>

                  <div className="flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setOtpSent(false);
                        setError(undefined);
                      }}
                    >
                      ← Change email
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={submitting}
                      onClick={handleSendLoginOtp}
                    >
                      Resend OTP
                    </Button>
                  </div>
                </form>
              )
            ) : (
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
                  placeholder={
                    role === 'mediator'
                      ? 'elena.vance@shapvault.local'
                      : role === 'admin'
                        ? 'admin@shapvault.in'
                        : 'shivansh@shapvault.in'
                  }
                  required
                />

                <Input
                  size="lg"
                  type="password"
                  label="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  error={error}
                  required
                />

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  disabled={submitting}
                  className="sv-btn-lift mt-1"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  {submitting ? 'Signing in...' : 'Continue'}
                </Button>
              </form>
            )}

            <div className="flex flex-col gap-2 pt-4 border-t border-line">
              <span className="sv-micro text-ink-secondary">Quick demo access</span>
              <div className="flex flex-wrap gap-2">
                <Chip
                  interactive
                  onClick={() =>
                    quickSignIn('elena.vance@shapvault.local', 'shapvault123')
                  }
                >
                  Elena Vance (Approved Mediator)
                </Chip>
                {pendingSample && (
                  <Chip
                    interactive
                    onClick={() => quickSignIn(pendingSample.email, 'shapvault123')}
                  >
                    {pendingSample.name} (Pending)
                  </Chip>
                )}
                <Chip
                  interactive
                  onClick={() => quickSignIn('shivansh@shapvault.in', 'shapvault123')}
                >
                  SHIVANSH (Member)
                </Chip>
                <Chip
                  interactive
                  onClick={() => quickSignIn('admin@shapvault.in', 'shapvault123')}
                >
                  Admin Desk
                </Chip>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-line">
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
