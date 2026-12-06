import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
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
import {
  loginUser,
  sendOtp,
  verifyOtp,
  type AuthRole,
} from '../lib/api';
import { SERVER_WAKEUP_MESSAGE, ServerWakeUpError } from '../lib/apiClient';
import { useTheme } from '../lib/theme';

const PORTAL_ROLES: Array<'user' | 'mediator'> = ['user', 'mediator'];
const OTP_METHODS: Array<'email' | 'voice'> = ['email', 'voice'];

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { theme, toggle } = useTheme();
  const isPasswordFallback = searchParams.get('mode') === 'password';

  const [role, setRole] = useState<'user' | 'mediator'>('user');
  const [method, setMethod] = useState<'email' | 'voice'>('email');
  const [otpSent, setOtpSent] = useState(false);

  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusNote, setStatusNote] = useState<string | undefined>();
  const [wakeUpNotice, setWakeUpNotice] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  const redirectForRole = (r: AuthRole) => {
    if (r === 'admin') navigate('/admin/dashboard');
    else if (r === 'mediator') navigate('/mediator/queue');
    else navigate('/user');
  };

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

  const handleSendLoginOtp = async (e: FormEvent) => {
    e.preventDefault();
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
      const res = await sendOtp({
        email: trimmed,
        phone: method === 'voice' ? phone.trim() : phone.trim() || undefined,
        method,
        type: 'login',
      });
      setStatusNote(res.message);
      setOtp('');
      setOtpSent(true);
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
      redirectForRole(session.role);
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
      const session = await loginUser({ email: trimmed, password });
      redirectForRole(session.role);
    } catch (err) {
      applyCaughtError(err, 'Sign in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const roleIndex = Math.max(PORTAL_ROLES.indexOf(role), 0);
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
          <div className="w-full max-w-md sv-auth-card flex flex-col gap-6 sv-page-enter">
            <header className="flex flex-col gap-2">
              <h2 className="sv-display font-bold text-ink">
                {otpSent ? 'Verify code' : 'Sign in'}
              </h2>
              <p className="sv-body text-ink-secondary m-0">
                {otpSent
                  ? (statusNote ?? 'Enter the 6-digit code sent to you.')
                  : 'Access your ShopVault workspace with instant OTP verification.'}
              </p>
            </header>

            {wakeUpNotice && (
              <div className="sv-banner-warning" role="status" aria-live="polite">
                <Clock className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="sv-label font-medium">{wakeUpNotice}</span>
              </div>
            )}

            {!isPasswordFallback ? (
              !otpSent ? (
                <>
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
                          width: 'calc((100% - var(--space-8)) / 2)',
                          transform: `translateX(${roleIndex * 100}%)`,
                        }}
                      />
                      {PORTAL_ROLES.map((r) => {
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
                            {r === 'user' ? 'Member' : 'Mediator'}
                          </button>
                        );
                      })}
                    </div>
                  </div>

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
                      className="sv-btn-lift mt-2"
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                    >
                      {submitting ? 'Sending OTP...' : 'Send Login OTP'}
                    </Button>
                  </form>
                </>
              ) : (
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
                        setOtpSent(false);
                        setOtp('');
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
                  placeholder="name@example.com"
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
                  className="sv-btn-lift mt-2"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  {submitting ? 'Signing in...' : 'Sign In'}
                </Button>
              </form>
            )}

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
