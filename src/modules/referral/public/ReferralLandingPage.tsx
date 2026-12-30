import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ChevronDown, HelpCircle } from 'lucide-react';
import { Skeleton } from '../../../components/ui';
import {
  fetchPublicCampaign,
  getReferralSessionToken,
} from '../../../lib/referralApi';
import { ErrorBanner } from './components/ErrorBanner';
import { HeroSection } from './components/HeroSection';
import { RegisterForm } from './components/RegisterForm';
import { StepGrid } from './components/StepGrid';
import { ReferralPublicShell } from './ReferralSharedChrome';

function ReferralLandingBody() {
  const navigate = useNavigate();
  const reduceMotion = Boolean(useReducedMotion());
  const hasSession = Boolean(getReferralSessionToken());
  const [helpOpen, setHelpOpen] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['referral', 'public-campaign'],
    queryFn: () => fetchPublicCampaign(),
    staleTime: 60_000,
  });

  const scrollToRegister = () => {
    const el = document.getElementById('rf-register-card');
    if (el) {
      el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      const input = el.querySelector('input');
      if (input) window.setTimeout(() => input.focus(), 250);
    } else {
      navigate('/referral/register');
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton variant="card" className="h-56" />
        <div className="rf-step-grid">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rf-step-tile">
              <Skeleton variant="pill" className="w-8" />
              <Skeleton variant="text" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const campaign = data?.campaign ?? null;

  return (
    <>
      {isError && (
        <ErrorBanner
          message="Could not load campaign."
          onRetry={() => void refetch()}
        />
      )}

      <HeroSection
        hasSession={hasSession}
        onStartNow={scrollToRegister}
        onReturning={() => navigate('/referral/register?mode=login')}
        onGoDashboard={() => navigate('/referral/dashboard')}
      />

      <StepGrid />

      {!hasSession && (
        <div className="rf-form-shell">
          <RegisterForm
            idPrefix="rf-home"
            onSuccess={() => navigate('/referral/dashboard', { replace: true })}
          />
        </div>
      )}

      {/* Compact collapsible ? Help trigger (no text walls on main screen) */}
      <section className="rf-card p-0 overflow-hidden">
        <button
          type="button"
          aria-expanded={helpOpen}
          onClick={() => setHelpOpen((prev) => !prev)}
          className="w-full min-h-12 px-4 flex items-center justify-between gap-2 bg-transparent border-0 text-ink cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 rf-label font-semibold">
            <HelpCircle className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <span>How it works?</span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-ink-secondary shrink-0 transition-transform ${
              helpOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        <AnimatePresence initial={false}>
          {helpOpen && (
            <motion.div
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden border-t border-line"
            >
              <div className="p-4 flex flex-col gap-3">
                <ul className="m-0 pl-4 flex flex-col gap-1.5 rf-label text-ink-secondary">
                  <li>No OTP to register — enter name &amp; WhatsApp number.</li>
                  <li>Join Channel &amp; send your unique JOIN code.</li>
                  <li>
                    Each verified friend counts instantly toward {campaign?.targetReferrals ?? 20}.
                  </li>
                </ul>
                <div className="flex flex-wrap items-center gap-2">
                  <Link to="/referral/terms" className="rf-btn rf-btn--secondary">
                    <span>Rules &amp; FAQ</span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </Link>
                  <Link to="/referral/rewards" className="rf-btn rf-btn--ghost">
                    <span>View Rewards</span>
                  </Link>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </>
  );
}

export function ReferralLandingPage() {
  return (
    <ReferralPublicShell>
      <ReferralLandingBody />
    </ReferralPublicShell>
  );
}
