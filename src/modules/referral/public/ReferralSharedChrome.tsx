import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Check } from 'lucide-react';
import { Logo } from '../../../components/ui';
import '../referral.css';

const PUBLIC_NAV = [
  { to: '/referral', label: 'Campaign', end: true },
  { to: '/referral/rewards', label: 'Rewards', end: false },
  { to: '/referral/dashboard', label: 'Dashboard', end: false },
  { to: '/referral/terms', label: 'Rules', end: false },
];

const JOURNEY_STEPS = [
  { num: 1, label: 'Verify Mobile' },
  { num: 2, label: 'Join Channel' },
  { num: 3, label: 'Send JOIN Code' },
  { num: 4, label: 'Earn Reward' },
];

export function ReferralStepChips({
  activeStep = 1,
  completedSteps = [],
}: {
  activeStep?: number;
  completedSteps?: number[];
}) {
  return (
    <ol
      aria-label="Referral journey steps"
      className="rf-steps-row list-none p-0 m-0"
    >
      {JOURNEY_STEPS.map((step) => {
        const isDone = completedSteps.includes(step.num);
        const isActive = !isDone && activeStep === step.num;
        return (
          <li
            key={step.num}
            className={`rf-step-chip ${
              isDone
                ? 'rf-step-chip--done'
                : isActive
                  ? 'rf-step-chip--active'
                  : ''
            }`.trim()}
          >
            {isDone ? (
              <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <span className="tabular-nums">{step.num}.</span>
            )}
            <span>{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function ReferralPublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="rf-shell flex flex-col">
      {/* Lightweight GPU-friendly atmospheric background */}
      <div className="rf-ambient-global" aria-hidden="true">
        <div className="rf-orb-1" />
        <div className="rf-orb-2" />
        <div className="rf-ring" />
        <span className="rf-particle rf-particle--1" />
        <span className="rf-particle rf-particle--2" />
        <span className="rf-particle rf-particle--3" />
        <span className="rf-particle rf-particle--4" />
        <span className="rf-particle rf-particle--5" />
      </div>

      <header className="rf-topbar">
        <div className="rf-container py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <Link
              to="/referral"
              className="inline-flex items-center gap-2 text-ink no-underline min-h-11 shrink-0"
              aria-label="ShopVault Referral Home"
            >
              <Logo size="sm" />
              <span className="sv-label font-semibold text-ink whitespace-nowrap">
                Referrals
              </span>
            </Link>
            <Link
              to="/referral/register"
              className="sm:hidden rf-glow-btn inline-flex items-center justify-center px-4 rounded-full sv-label font-semibold no-underline whitespace-nowrap shrink-0"
            >
              Join Now
            </Link>
          </div>

          <nav aria-label="Referral navigation" className="rf-nav-strip">
            {PUBLIC_NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `sv-chip shrink-0 min-h-11 px-3.5 no-underline font-medium whitespace-nowrap ${
                    isActive ? 'sv-chip--success' : 'sv-chip--neutral'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            <Link
              to="/referral/register"
              className="hidden sm:inline-flex rf-glow-btn items-center justify-center px-5 rounded-full sv-label font-semibold no-underline whitespace-nowrap shrink-0"
            >
              Participate Now
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1 rf-container py-5 sm:py-10 flex flex-col gap-6 sm:gap-8">
        {children}
      </main>

      <footer className="rf-footer mt-auto">
        <div className="rf-container pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="sv-micro text-ink-secondary m-0 leading-relaxed max-w-2xl">
            Disclosure: Verification uses SMS OTP only. WhatsApp Channels do not provide a public
            API for automated membership checks — Contact Verified confirms your unique code
            message from your registered WhatsApp number; rewards require retention review and
            manual admin approval.
          </p>
          <div className="flex items-center gap-4 shrink-0">
            <Link
              to="/referral/terms"
              className="sv-label text-accent no-underline min-h-11 inline-flex items-center"
            >
              Terms &amp; Privacy
            </Link>
            <Link
              to="/"
              className="sv-label text-ink-secondary no-underline min-h-11 inline-flex items-center"
            >
              ShopVault Home
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
