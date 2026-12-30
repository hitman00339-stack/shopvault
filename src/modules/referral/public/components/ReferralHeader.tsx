import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Logo } from '../../../../components/ui';
import { getReferralSessionToken } from '../../../../lib/referralApi';
import { useReferralI18n } from '../../i18n';
import { useIsDesktopHover } from '../referralMotion';

const SCROLL_DELTA_THRESHOLD = 10;
const HIDE_AFTER_Y = 40;
const ALWAYS_SHOW_Y = 10;

export function ReferralHeader() {
  const { lang, setLang, t } = useReferralI18n();
  const location = useLocation();
  const reduceMotion = Boolean(useReducedMotion());
  const canHover = useIsDesktopHover();
  const hasSession = Boolean(getReferralSessionToken());

  const headerRef = useRef<HTMLElement | null>(null);
  const lastScrollYRef = useRef(0);
  const [hidden, setHidden] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const onDashboard = location.pathname.startsWith('/referral/dashboard');
  const onRegister = location.pathname.startsWith('/referral/register');
  const hideHeaderCta = onDashboard || onRegister;
  const ctaTo = hasSession ? '/referral/dashboard' : '/referral/register';
  const ctaLabel = hasSession ? t.chrome.navDashboard : t.chrome.joinNow;

  // Keep --rf-header-h synced to actual rendered height on the scoped .rf-shell container
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const shell = el.closest<HTMLElement>('.rf-shell');
    const syncHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (shell && h > 0) {
        shell.style.setProperty('--rf-header-h', `${h}px`);
      }
    };
    syncHeight();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', syncHeight);
      return () => window.removeEventListener('resize', syncHeight);
    }
    const ro = new ResizeObserver(syncHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [lang, hideHeaderCta, location.pathname]);

  // Reset header visibility whenever navigating between referral routes
  useEffect(() => {
    setHidden(false);
    const y = Math.max(0, window.scrollY || 0);
    lastScrollYRef.current = y;
    setScrolled(y > ALWAYS_SHOW_Y);
  }, [location.pathname]);

  // Auto-hide on scroll down, show on scroll up (passive + rAF throttled)
  useEffect(() => {
    let ticking = false;
    lastScrollYRef.current = Math.max(0, window.scrollY || 0);

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        ticking = false;
        const currentY = Math.max(0, window.scrollY || 0);
        setScrolled(currentY > ALWAYS_SHOW_Y);

        if (currentY <= ALWAYS_SHOW_Y) {
          setHidden(false);
          lastScrollYRef.current = currentY;
          return;
        }

        const delta = currentY - lastScrollYRef.current;
        if (Math.abs(delta) < SCROLL_DELTA_THRESHOLD) return;

        if (delta > 0 && currentY > HIDE_AFTER_Y) {
          setHidden(true);
        } else if (delta < 0) {
          setHidden(false);
        }
        lastScrollYRef.current = currentY;
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const navItems = [
    { to: '/referral', label: t.chrome.navCampaign, end: true },
    { to: '/referral/rewards', label: t.chrome.navRewards, end: false },
    { to: '/referral/dashboard', label: t.chrome.navDashboard, end: false },
    { to: '/referral/terms', label: t.chrome.navRules, end: false },
  ];

  const isNavActive = (to: string, end: boolean) =>
    end ? location.pathname === to : location.pathname.startsWith(to);

  return (
    <header
      ref={headerRef}
      aria-hidden={hidden || undefined}
      className={`rf-topbar ${scrolled ? 'rf-topbar--scrolled' : ''} ${
        hidden ? 'rf-topbar--hidden' : ''
      }`.trim()}
    >
      <div className="rf-container">
        <div className="rf-topbar-row">
          <Link
            to="/referral"
            className="rf-brand"
            aria-label="ShopVault Referral Home"
            tabIndex={hidden ? -1 : undefined}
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
              tabIndex={hidden ? -1 : undefined}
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
                    tabIndex={hidden ? -1 : undefined}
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
                <Link
                  to={ctaTo}
                  className="rf-header-join"
                  tabIndex={hidden ? -1 : undefined}
                >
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
                  tabIndex={hidden ? -1 : undefined}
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
