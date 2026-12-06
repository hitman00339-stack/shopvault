import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Moon, Sun } from 'lucide-react';
import { Button, Card, Input } from '../components/ui';
import { signupUser } from '../lib/api';
import { useTheme } from '../lib/theme';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

  return (
    <div className="min-h-dvh bg-canvas text-ink flex flex-col">
      <header className="sv-glass sticky top-0 z-20 border-b border-line">
        <div className="max-w-7xl mx-auto px-6 md:px-12 py-4 flex items-center justify-between gap-4">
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

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <Card className="w-full max-w-md flex flex-col gap-6">
          <header className="flex flex-col gap-1">
            <h1 className="sv-h1 text-ink">Create account</h1>
            <p className="sv-label text-ink-secondary m-0">
              Sign up as a Mediator for Admin verification or join as a Member.
            </p>
          </header>

          <div className="flex flex-col gap-2">
            <span className="sv-label text-ink">Account type</span>
            <div className="grid grid-cols-2 gap-3">
              {(['mediator', 'user'] as const).map((r) => {
                const selected = role === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRole(r)}
                    aria-pressed={selected}
                    className={`sv-platform-tile ${
                      selected ? 'sv-platform-tile--selected' : ''
                    }`.trim()}
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="sv-body font-semibold">
                        {r === 'mediator' ? 'Mediator' : 'Member'}
                      </span>
                      <span className="sv-micro text-ink-secondary">
                        {r === 'mediator'
                          ? 'Requires Admin approval'
                          : 'Instant shop access'}
                      </span>
                    </div>
                    {selected && (
                      <Check
                        className="w-4 h-4 text-accent shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <Input
              label="Full Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Aarav Sharma"
              error={nameError}
              required
            />

            <Input
              type="email"
              label="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="aarav@example.com"
              error={emailError}
              required
            />

            <Input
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
              rightIcon={<ArrowRight className="w-4 h-4" />}
            >
              {submitting
                ? 'Creating account...'
                : role === 'mediator'
                  ? 'Submit Mediator Application'
                  : 'Create Member Account'}
            </Button>
          </form>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
            <span className="sv-label text-ink-secondary">Already registered?</span>
            <Link
              to="/login"
              className="sv-tap-link sv-label font-medium text-accent no-underline"
            >
              Sign in →
            </Link>
          </div>
        </Card>
      </main>
    </div>
  );
}
