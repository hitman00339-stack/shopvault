import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ReferralI18nProvider, useReferralI18n } from '../i18n';
import '../referral.css';
import { ReferralHeader } from './components/ReferralHeader';
import { StepGrid } from './components/StepGrid';

export function ReferralStepChips() {
  return <StepGrid />;
}

function ReferralShellInner({ children }: { children: ReactNode }) {
  const { lang, t } = useReferralI18n();

  return (
    <div className="rf-shell flex flex-col" lang={lang}>
      <ReferralHeader />

      <main className="rf-container rf-main">{children}</main>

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
