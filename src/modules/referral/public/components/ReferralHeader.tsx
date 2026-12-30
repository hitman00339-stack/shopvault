import { motion, useReducedMotion } from 'framer-motion';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Logo } from '../../../../components/ui';
import { getReferralSessionToken } from '../../../../lib/referralApi';
import { useReferralI18n } from '../../i18n';
import { useIsDesktopHover } from '../referralMotion';

export function ReferralHeader() {
  const { lang, setLang, t } = useReferralI18n();
  const location = useLocation();
  const reduceMotion = Boolean(useReducedMotion());
  const canHover = useIsDesktopHover();
  const hasSession = Boolean(getReferralSessionToken());

  const onDashboard = location.pathname.startsWith('/referral/dashboard');
  const onRegister = location.pathname.startsWith('/referral/register');
  const hideHeaderCta = onDashboard || onRegister;
  const ctaTo = hasSession ? '/referral/dashboard' : '/referral/register';
  const ctaLabel = hasSession ? t.chrome.navDashboard : t.chrome.joinNow;

  const navItems = [
    { to: '/referral', label: t.chrome.navCampaign, end: true },
    { to: '/referral/rewards', label: t.chrome.navRewards, end: false },
    { to: '/referral/dashboard', label: t.chrome.navDashboard, end: false },
    { to: '/referral/terms', label: t.chrome.navRules, end: false },
  ];

  const isNavActive = (to: string, end: boolean) =>
    end ? location.pathname === to : location.pathname.startsWith(to);

  return (
    <header className="rf-topbar">
      <div className="rf-container">
        <div className="rf-topbar-row">
          <Link
            to="/referral"
            className="rf-brand"
            aria-label="ShopVault Referral Home"
          >
            <Logo size="sm" />
            <span className="rf-brand-text">{t.chrome.brandLabel}</span>
          </Link>

          <div className="rf-header-actions">
            <motion.button
              type="button"
              whileTap={reduceMotion ? undefined : { scale: 0.96 }}
              onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
              aria-label={t.chrome.langSwitchLabel}
              className="rf-lang-pill"
            >
              {lang === 'en' ? 'हिं' : 'EN'}
            </motion.button>

            <div
              className="rf-lang-toggle-desktop"
              role="group"
              aria-label={t.chrome.langSwitchLabel}
            >
              {(['en', 'hi'] as const).map((code) => {
                const active = lang === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLang(code)}
                    aria-pressed={active}
                    className={`rf-lang-btn ${active ? 'rf-lang-btn--active' : ''}`.trim()}
                  >
                    {active && (
                      <motion.span
                        layoutId="rf-lang-indicator"
                        transition={
                          reduceMotion
                            ? { duration: 0 }
                            : { type: 'spring', stiffness: 460, damping: 34 }
                        }
                        className="rf-lang-indicator"
                      />
                    )}
                    <span>{code === 'en' ? t.chrome.langEnglish : t.chrome.langHindi}</span>
                  </button>
                );
              })}
            </div>

            {!hideHeaderCta && (
              <motion.span
                whileTap={reduceMotion ? undefined : { scale: 0.96 }}
                whileHover={reduceMotion || !canHover ? undefined : { y: -1, scale: 1.02 }}
                className="inline-flex shrink-0"
              >
                <Link to={ctaTo} className="rf-header-join">
                  {ctaLabel}
                </Link>
              </motion.span>
            )}
          </div>
        </div>

        <div className="rf-nav-wrap">
          <nav aria-label="Referral navigation" className="rf-nav-strip">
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
                        reduceMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 420, damping: 34 }
                      }
                      className="rf-nav-pill-bg"
                    />
                  )}
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>
      </div>
    </header>
  );
}
