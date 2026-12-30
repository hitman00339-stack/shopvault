import { Link, NavLink, useLocation } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Logo } from '../../../../components/ui';
import { useReferralI18n } from '../../i18n';

export function ReferralHeader() {
  const { lang, setLang, t } = useReferralI18n();
  const location = useLocation();
  const reduceMotion = useReducedMotion();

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
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
              aria-label={t.chrome.langSwitchLabel}
              className="rf-lang-pill"
            >
              {lang === 'en' ? 'हिं' : 'EN'}
            </button>

            <div
              className="rf-lang-toggle-desktop"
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

            <Link to="/referral/register" className="rf-header-join">
              {t.chrome.joinNow}
            </Link>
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
