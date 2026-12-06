import { Link } from 'react-router-dom';
import { ArrowRight, Moon, Sun } from 'lucide-react';
import { Button } from '../components/ui';
import { useTheme } from '../lib/theme';

export function LandingPage() {
  const { theme, toggle } = useTheme();

  return (
    <div className="min-h-dvh bg-canvas text-ink flex flex-col relative overflow-x-clip">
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
          <div className="flex items-center gap-2">
            <Link to="/login" className="sv-btn sv-btn--ghost">
              Sign in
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
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center relative px-6 md:px-12 py-16">
        <div className="sv-hero-ambient" aria-hidden="true" />

        <section className="relative z-10 w-full max-w-3xl flex flex-col items-start gap-6 py-8 md:py-16">
          <div className="sv-wordmark-enter flex flex-col gap-3">
            <h1 className="sv-display text-ink">ShapVault</h1>
            <p className="sv-h2 text-ink-secondary m-0">
              The quiet place for loud deals.
            </p>
          </div>

          <p className="sv-body text-ink-secondary m-0 max-w-xl">
            A calmer way to find, claim, and settle deals — with mediators when it matters.
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-4 w-full sm:w-auto">
            <Link to="/user" className="no-underline w-full sm:w-auto">
              <Button
                variant="primary"
                size="lg"
                fullWidth
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                Open User Portal
              </Button>
            </Link>
            <Link to="/mediator/queue" className="no-underline w-full sm:w-auto">
              <Button variant="secondary" size="lg" fullWidth>
                Open Mediator Portal
              </Button>
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
