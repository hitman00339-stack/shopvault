import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Logo } from '../../../components/ui';
import '../referral.css';

const PUBLIC_NAV = [
  { to: '/referral', label: 'Campaign', end: true },
  { to: '/referral/rewards', label: 'Rewards', end: false },
  { to: '/referral/dashboard', label: 'Dashboard', end: false },
  { to: '/referral/terms', label: 'Rules & Privacy', end: false },
];

export function ReferralPublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="rf-shell flex flex-col">
      <header className="rf-topbar">
        <div className="rf-container py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center justify-between gap-3">
            <Link
              to="/referral"
              className="inline-flex items-center gap-2 text-ink no-underline min-h-11"
              aria-label="ShopVault Referral Home"
            >
              <Logo size="sm" />
              <span className="sv-label font-semibold text-ink whitespace-nowrap">
                Referrals
              </span>
            </Link>
            <Link
              to="/referral/register"
              className="sm:hidden inline-flex items-center justify-center min-h-11 px-4 rounded-[var(--r-md)] bg-accent text-white sv-label font-semibold no-underline whitespace-nowrap"
            >
              Join
            </Link>
          </div>

          <nav aria-label="Referral navigation" className="rf-nav-strip">
            {PUBLIC_NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `sv-chip shrink-0 min-h-11 px-4 no-underline font-medium whitespace-nowrap ${
                    isActive ? 'sv-chip--success' : 'sv-chip--neutral'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            <Link
              to="/referral/register"
              className="hidden sm:inline-flex items-center justify-center min-h-11 px-4 rounded-[var(--r-md)] bg-accent text-white sv-label font-semibold no-underline whitespace-nowrap shrink-0"
            >
              Participate
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1 rf-container py-6 sm:py-10 flex flex-col gap-8">
        {children}
      </main>

      <footer className="border-t border-line bg-surface mt-auto">
        <div className="rf-container py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="sv-micro text-ink-secondary m-0 leading-relaxed max-w-2xl">
            Disclosure: WhatsApp Channels do not provide a public API to verify individual channel
            membership. Contact verification confirms a unique WhatsApp code message sent from your
            registered number; eligibility requires passing the retention period and manual admin review.
          </p>
          <div className="flex items-center gap-4 shrink-0">
            <Link to="/referral/terms" className="sv-label text-accent no-underline min-h-11 inline-flex items-center">
              Terms &amp; Privacy
            </Link>
            <Link to="/" className="sv-label text-ink-secondary no-underline min-h-11 inline-flex items-center">
              ShopVault Home
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
