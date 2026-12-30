import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Link, useLocation } from 'react-router-dom';
import { ReferralI18nProvider, useReferralI18n } from '../i18n';
import '../referral.css';
import { ReferralHeader } from './components/ReferralHeader';
import { StepGrid } from './components/StepGrid';

export function ReferralStepChips() {
  return <StepGrid />;
}

function ReferralShellInner({ children }: { children: ReactNode }) {
  const { lang, t } = useReferralI18n();
  const location = useLocation();
  const reduceMotion = Boolean(useReducedMotion());

  return (
    <div className="rf-shell flex flex-col" lang={lang}>
      <div className="rf-ambient-mesh" aria-hidden="true">
        <div className="rf-ambient-orb-a" />
        <div className="rf-ambient-orb-b" />
      </div>

      <ReferralHeader />
      <div className="rf-header-spacer" aria-hidden="true" />

      <motion.main
        key={location.pathname}
        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
        className="rf-container rf-main"
      >
        {children}
      </motion.main>

      <footer className="rf-footer mt-auto">
        <div className="rf-container flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/referral/terms"
            className="rf-label text-accent no-underline min-h-11 inline-flex items-center font-semibold"
          >
            {t.chrome.termsPrivacy}
          </Link>
          <Link
            to="/"
            className="rf-label text-ink-secondary no-underline min-h-11 inline-flex items-center"
          >
            {t.chrome.shopvaultHome}
          </Link>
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
