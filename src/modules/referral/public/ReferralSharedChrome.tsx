import type { ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, Sparkles } from 'lucide-react';
import { Logo } from '../../../components/ui';
import { ReferralI18nProvider, useReferralI18n } from '../i18n';
import '../referral.css';

export function ReferralStepChips({
  activeStep = 1,
  completedSteps = [],
}: {
  activeStep?: number;
  completedSteps?: number[];
}) {
  const { t } = useReferralI18n();
  const journeySteps = [
    { num: 1, label: t.chrome.step1 },
    { num: 2, label: t.chrome.step2 },
    { num: 3, label: t.chrome.step3 },
    { num: 4, label: t.chrome.step4 },
  ];

  return (
    <ol
      aria-label={t.chrome.stepsAriaLabel}
      className="rf-steps-row list-none p-0 m-0"
    >
      {journeySteps.map((step) => {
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
            <span className="rf-step-num" aria-hidden="true">
              {isDone ? (
                <Check className="w-3 h-3 shrink-0" />
              ) : (
                <span className="tabular-nums">{step.num}</span>
              )}
            </span>
            <span className="rf-step-label">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function ReferralSparkleBurst({ triggerKey }: { triggerKey: number }) {
  const shouldReduceMotion = useReducedMotion();
  if (!triggerKey || shouldReduceMotion) return null;
  return (
    <span key={triggerKey} aria-hidden="true">
      <span className="rf-burst-dot rf-burst-dot--a" />
      <span className="rf-burst-dot rf-burst-dot--b" />
      <span className="rf-burst-dot rf-burst-dot--c" />
      <span className="rf-burst-dot rf-burst-dot--d" />
      <span className="rf-burst-dot rf-burst-dot--e" />
      <span className="rf-burst-dot rf-burst-dot--f" />
    </span>
  );
}

function ReferralShellInner({ children }: { children: ReactNode }) {
  const { lang, setLang, t } = useReferralI18n();
  const location = useLocation();
  const shouldReduceMotion = useReducedMotion();

  const navItems = [
    { to: '/referral', label: t.chrome.navCampaign, end: true },
    { to: '/referral/rewards', label: t.chrome.navRewards, end: false },
    { to: '/referral/dashboard', label: t.chrome.navDashboard, end: false },
    { to: '/referral/terms', label: t.chrome.navRules, end: false },
  ];

  const isNavActive = (to: string, end: boolean) =>
    end ? location.pathname === to : location.pathname.startsWith(to);

  return (
    <div className="rf-shell flex flex-col" lang={lang}>
      {/* Lightweight GPU-friendly FamPay atmospheric backdrop */}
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
        <div className="rf-container py-2.5 lg:py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 lg:gap-4">
          <div className="flex items-center justify-between gap-2 min-w-0 lg:shrink-0">
            <Link
              to="/referral"
              className="inline-flex items-center gap-2 text-ink no-underline min-h-11 min-w-0 shrink-0"
              aria-label="ShopVault Referral Home"
            >
              <span className="hidden sm:inline-flex rf-sticker w-9 h-9 rounded-[var(--r-md)]">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <Logo size="sm" />
                <span className="sv-label font-bold text-ink whitespace-nowrap">
                  {t.chrome.brandLabel}
                </span>
              </span>
            </Link>

            <div className="flex items-center gap-1.5 shrink-0 lg:hidden">
              <button
                type="button"
                onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
                aria-label={t.chrome.langSwitchLabel}
                className="sm:hidden rf-lang-chip-mobile"
              >
                {lang === 'en' ? t.chrome.langHindi : t.chrome.langEnglish}
              </button>

              <div
                className="hidden sm:inline-flex rf-lang-toggle"
                role="group"
                aria-label={t.chrome.langSwitchLabel}
              >
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  aria-pressed={lang === 'en'}
                  className={`rf-lang-btn ${lang === 'en' ? 'rf-lang-btn--active' : ''}`.trim()}
                >
                  {t.chrome.langEnglish}
                </button>
                <button
                  type="button"
                  onClick={() => setLang('hi')}
                  aria-pressed={lang === 'hi'}
                  className={`rf-lang-btn ${lang === 'hi' ? 'rf-lang-btn--active' : ''}`.trim()}
                >
                  {t.chrome.langHindi}
                </button>
              </div>

              <Link
                to="/referral/register"
                className="rf-glow-btn rf-header-cta inline-flex items-center justify-center px-3.5 sm:px-4 rounded-full sv-label font-bold no-underline whitespace-nowrap shrink-0"
              >
                {t.chrome.joinNow}
              </Link>
            </div>
          </div>

          <nav aria-label="Referral navigation" className="rf-nav-strip lg:justify-center">
            {navItems.map((item) => {
              const active = isNavActive(item.to, item.end);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={`rf-nav-pill ${active ? 'rf-nav-pill--active' : ''}`.trim()}
                >
                  {active && (
                    <motion.span
                      layoutId="rf-active-nav-pill"
                      transition={
                        shouldReduceMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 420, damping: 32 }
                      }
                      className="rf-nav-pill-bg"
                    />
                  )}
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          <div className="hidden lg:flex items-center gap-2 shrink-0">
            <div
              className="inline-flex rf-lang-toggle"
              role="group"
              aria-label={t.chrome.langSwitchLabel}
            >
              <button
                type="button"
                onClick={() => setLang('en')}
                aria-pressed={lang === 'en'}
                className={`rf-lang-btn ${lang === 'en' ? 'rf-lang-btn--active' : ''}`.trim()}
              >
                {t.chrome.langEnglish}
              </button>
              <button
                type="button"
                onClick={() => setLang('hi')}
                aria-pressed={lang === 'hi'}
                className={`rf-lang-btn ${lang === 'hi' ? 'rf-lang-btn--active' : ''}`.trim()}
              >
                {t.chrome.langHindi}
              </button>
            </div>

            <Link
              to="/referral/register"
              className="rf-glow-btn rf-header-cta inline-flex items-center justify-center px-5 rounded-full sv-label font-semibold no-underline whitespace-nowrap shrink-0"
            >
              {t.chrome.participateNow}
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 rf-container py-5 sm:py-10 flex flex-col gap-6 sm:gap-8">
        {children}
      </main>

      <footer className="rf-footer mt-auto">
        <div className="rf-container pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="sv-micro text-ink-secondary m-0 leading-relaxed max-w-2xl">
            {t.chrome.footerDisclosure}
          </p>
          <div className="flex items-center gap-4 shrink-0">
            <Link
              to="/referral/terms"
              className="sv-label text-accent no-underline min-h-11 inline-flex items-center font-semibold"
            >
              {t.chrome.termsPrivacy}
            </Link>
            <Link
              to="/"
              className="sv-label text-ink-secondary no-underline min-h-11 inline-flex items-center"
            >
              {t.chrome.shopvaultHome}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function ReferralPublicShell({ children }: { children: ReactNode }) {
  return (
    <ReferralI18nProvider>
      <ReferralShellInner>{children}</ReferralShellInner>
    </ReferralI18nProvider>
  );
}
