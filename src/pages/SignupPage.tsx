import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Lock, Moon, ShieldCheck, Sun, Zap } from 'lucide-react';
import { Button, Input } from '../components/ui';
import { signupUser } from '../lib/api';
import { useTheme } from '../lib/theme';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SIGNUP_ROLES: Array<'mediator' | 'user'> = ['mediator', 'user'];

export function SignupPage() {
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const [role, setRole] = useState<'mediator' | 'user'>('mediator');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | undefined>();

  const nameError =
    submitted && name.trim().length < 2
      ? 'Full name is required (min 2 characters).'
      : undefined;

  const emailError =
    submitted && !EMAIL_REGEX.test(email.trim())
      ? 'Enter a valid email address.'
      : undefined;

  const passwordError =
    submitted && password.length < 6
      ? 'Password must be at least 6 characters.'
      : undefined;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setApiError(undefined);
    if (
      name.trim().length < 2 ||
      !EMAIL_REGEX.test(email.trim()) ||
      password.length < 6
    ) {
      return;
    }

    setSubmitting(true);
    try {
      const session = await signupUser({ name, email, password, role });
      navigate(session.role === 'mediator' ? '/mediator/queue' : '/user');
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Unable to create account.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const roleIndex = SIGNUP_ROLES.indexOf(role);

  return (
    <div className="sv-auth-split">
      {/* Left Brand Panel (Desktop >= 1024px) */}
      <aside className="sv-auth-brand-panel" aria-label="ShapVault highlights">
        <div className="sv-auth-brand-glow" aria-hidden="true" />

        <Link
          to="/"
          className="relative z-10 inline-flex items-center gap-3 no-underline text-inherit self-start"
        >
          <span className="sv-avatar sv-avatar--md" aria-hidden="true">
            SV
          </span>
          <span className="sv-h2">ShapVault</span>
        </Link>

        <div className="relative z-10 flex flex-col gap-4 max-w-lg my-auto py-12">
          <span className="sv-micro opacity-85">EXCLUSIVE ACCESS</span>
          <h1 className="sv-display">
            Join the quiet place for loud deals.
          </h1>
          <p className="sv-body opacity-90 m-0">
            Unlock verified member pricing on Amazon and Flipkart drops, or apply to verify claims as a ShapVault Mediator.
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
              <span className="sv-label font-semibold">Verified Marketplace</span>
              <span className="sv-micro opacity-80">
                Curated electronics, audio, and gear drops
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
            >
              <span className="sv-avatar sv-avatar--sm" aria-hidden="true">
                SV
              </span>
              <span className="sv-h2 text-ink truncate">ShapVault</span>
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
            <header className="flex flex-col gap-2">
              <h2 className="sv-h1 text-ink">Create account</h2>
              <p className="sv-label text-ink-secondary m-0">
                Sign up as a Mediator for Admin verification or join as a Member.
              </p>
            </header>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="sv-micro text-ink-secondary">Account type</span>
                <span className="sv-micro text-accent">
                  {role === 'mediator'
                    ? 'Requires Admin approval'
                    : 'Instant shop access'}
                </span>
              </div>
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
                      {r === 'mediator' ? 'Mediator' : 'Member'}
                    </button>
                  );
                })}
              </div>
            </div>

            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              <Input
                size="lg"
                label="Full Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Aarav Sharma"
                error={nameError}
                required
              />

              <Input
                size="lg"
                type="email"
                label="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="aarav@example.com"
                error={emailError}
                required
              />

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
                className="sv-btn-lift mt-1"
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                {submitting
                  ? 'Creating account...'
                  : role === 'mediator'
                    ? 'Submit Mediator Application'
                    : 'Create Member Account'}
              </Button>
            </form>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-line">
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
