import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Moon, Sun } from 'lucide-react';
import { Button, Card, Chip, Input } from '../components/ui';
import type { MediatorProfile } from '../data/mediator';
import { fetchMediators, loginUser, type AuthRole } from '../lib/api';
import { useTheme } from '../lib/theme';

export function LoginPage() {
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const [role, setRole] = useState<AuthRole>('mediator');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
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

  const handleSubmit = async (e: FormEvent) => {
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
            <h1 className="sv-h1 text-ink">Sign in</h1>
            <p className="sv-label text-ink-secondary m-0">
              Access your ShapVault shopper, mediator, or admin workspace.
            </p>
          </header>

          <div className="flex flex-col gap-2">
            <span className="sv-micro text-ink-secondary">Portal role</span>
            <div className="grid grid-cols-3 gap-2">
              {(['user', 'mediator', 'admin'] as const).map((r) => (
                <Button
                  key={r}
                  variant={role === r ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setRole(r)}
                >
                  {r === 'user' ? 'Member' : r === 'mediator' ? 'Mediator' : 'Admin'}
                </Button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <Input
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
              rightIcon={<ArrowRight className="w-4 h-4" />}
            >
              {submitting ? 'Signing in...' : 'Continue'}
            </Button>
          </form>

          <div className="flex flex-col gap-2 pt-3 border-t border-line">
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

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
            <span className="sv-label text-ink-secondary">New mediator?</span>
            <Link
              to="/signup"
              className="sv-tap-link sv-label font-medium text-accent no-underline"
            >
              Sign up as Mediator →
            </Link>
          </div>
        </Card>
      </main>
    </div>
  );
}
