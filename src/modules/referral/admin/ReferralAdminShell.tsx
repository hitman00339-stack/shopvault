import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { AppShell } from '../../../components/layout/AppShell';
import '../referral.css';

const ADMIN_TABS = [
  { to: '/admin/referrals', label: 'Overview', end: true },
  { to: '/admin/referrals/campaigns', label: 'Campaigns', end: false },
  { to: '/admin/referrals/participants', label: 'Participants', end: false },
  { to: '/admin/referrals/fraud', label: 'Fraud Centre', end: false },
  { to: '/admin/referrals/rewards', label: 'Rewards & Dispatch', end: false },
];

export function ReferralAdminShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <AppShell variant="admin" title={title}>
      <div className="flex flex-col gap-5 pb-10">
        <header className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="sv-h1 text-ink m-0">{title}</h1>
            {subtitle && (
              <p className="sv-label text-ink-secondary m-0">{subtitle}</p>
            )}
          </div>
          <nav aria-label="Referral admin sections" className="rf-nav-strip">
            {ADMIN_TABS.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `sv-chip shrink-0 min-h-11 px-4 no-underline font-medium whitespace-nowrap ${
                    isActive ? 'sv-chip--success' : 'sv-chip--neutral'
                  }`
                }
              >
                {tab.label}
              </NavLink>
            ))}
          </nav>
        </header>
        {children}
      </div>
    </AppShell>
  );
}
