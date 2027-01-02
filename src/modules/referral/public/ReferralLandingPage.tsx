import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  ChevronDown,
  Gift,
  HelpCircle,
  MessageCircle,
  Share2,
  UserPlus,
} from 'lucide-react';
import { EmptyState, Skeleton } from '../../../components/ui';
import {
  fetchPublicCampaign,
  getReferralSessionToken,
} from '../../../lib/referralApi';
import { ErrorBanner } from './components/ErrorBanner';
import { HeroSection, type HeroShowcaseReward } from './components/HeroSection';
import { RegisterForm } from './components/RegisterForm';
import { StepGrid } from './components/StepGrid';
import { buildFadeUpContainer, buildFadeUpItem } from './referralMotion';
import { ReferralPublicShell } from './ReferralSharedChrome';

interface ShowcaseEntry extends HeroShowcaseReward {
  kind: 'reward' | 'product';
}

function isValidHttpOrRelativeUrl(url: string | null | undefined): boolean {
  const trimmed = String(url ?? '').trim();
  return /^https?:\/\/\S+$/i.test(trimmed) || /^\/\S+/.test(trimmed);
}

function RewardThumbnail({
  src,
  alt,
  className,
  fallbackClassName,
}: {
  src: string | null | undefined;
  alt: string;
  className: string;
  fallbackClassName?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const valid = isValidHttpOrRelativeUrl(src) && !failed;
  if (!valid) {
    return (
      <div className={fallbackClassName ?? 'rf-showcase-fallback'}>
        <span className="rf-showcase-monogram" aria-hidden="true">
          <Gift className="w-5 h-5" />
        </span>
      </div>
    );
  }
  return (
    <img
      src={String(src).trim()}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function ReferralLandingBody() {
  const navigate = useNavigate();
  const reduceMotion = Boolean(useReducedMotion());
  const hasSession = Boolean(getReferralSessionToken());
  const [helpOpen, setHelpOpen] = useState(true);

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
  const targetReferrals = campaign?.targetReferrals ?? 20;

  const rewardEntries: ShowcaseEntry[] = (campaign?.rewards ?? []).map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    imageUrl: r.imageUrl,
    requiredEligible: r.requiredEligible,
    kind: 'reward',
  }));
  const productEntries: ShowcaseEntry[] = (campaign?.products ?? []).map((p) => ({
    id: p.id,
    title: p.title,
    description: p.description,
    imageUrl: p.imageUrl,
    requiredEligible: null,
    kind: 'product',
  }));

  const allEntries: ShowcaseEntry[] = [...rewardEntries, ...productEntries];
  const featuredReward =
    rewardEntries.find((r) => isValidHttpOrRelativeUrl(r.imageUrl)) ??
    productEntries.find((p) => isValidHttpOrRelativeUrl(p.imageUrl)) ??
    rewardEntries[0] ??
    productEntries[0] ??
    null;
  const moreEntries = featuredReward
    ? allEntries.filter((entry) => entry.id !== featuredReward.id)
    : [];

  const howToSteps = [
    {
      num: 1,
      tone: 'emerald' as const,
      Icon: UserPlus,
      hi: 'नाम और WhatsApp नंबर डालें (कोई OTP नहीं)',
      en: 'Enter your name & WhatsApp number (No OTP).',
    },
    {
      num: 2,
      tone: 'emerald' as const,
      Icon: MessageCircle,
      hi: 'WhatsApp Channel जॉइन करें और JOIN कोड उसी नंबर से भेजें (तुरंत Verified ✅)',
      en: 'Join channel & send JOIN code.',
    },
    {
      num: 3,
      tone: 'emerald' as const,
      Icon: Share2,
      hi: 'अपना Referral Link दोस्तों को भेजें',
      en: 'Share your referral link with friends.',
    },
    {
      num: 4,
      tone: 'gold' as const,
      Icon: Gift,
      hi: `${targetReferrals} दोस्त वेरिफाई होते ही इनाम अनलॉक! 🎉`,
      en: `Unlock reward when ${targetReferrals} friends verify.`,
    },
  ];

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
        featuredReward={featuredReward}
        targetReferrals={targetReferrals}
      />

      {moreEntries.length > 0 && (
        <section className="rf-more-strip-wrap" aria-label="More rewards">
          <div className="flex items-center justify-between gap-2">
            <span className="rf-micro text-ink-secondary uppercase font-semibold tracking-wider">
              More Rewards
            </span>
            <Link to="/referral/rewards" className="rf-micro text-accent font-semibold no-underline">
              See all →
            </Link>
          </div>
          <div className="rf-more-strip">
            {moreEntries.map((entry) => (
              <Link key={`${entry.kind}-${entry.id}`} to="/referral/rewards" className="rf-more-pill">
                <span className="rf-more-thumb">
                  <RewardThumbnail
                    src={entry.imageUrl}
                    alt={entry.title}
                    className="w-full h-full object-cover"
                    fallbackClassName="w-full h-full flex items-center justify-center"
                  />
                </span>
                <span className="flex flex-col min-w-0">
                  <span className="rf-label text-ink font-semibold truncate">
                    {entry.title}
                  </span>
                  <span className="rf-micro text-ink-tertiary tabular-nums">
                    {entry.kind === 'reward'
                      ? `${entry.requiredEligible ?? targetReferrals} Friends`
                      : 'Showcase'}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <StepGrid />

      {/* Dedicated Rewards You Can Win Section */}
      <section className="rf-rewards-section" aria-label="Rewards you can win">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="rf-title-h2">Rewards You Can Win 🎁</h2>
          {allEntries.length > 0 && (
            <Link
              to="/referral/rewards"
              className="rf-btn rf-btn--ghost min-h-11 px-3"
            >
              <span>View all</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </Link>
          )}
        </div>

        {allEntries.length === 0 ? (
          <div className="rf-card p-6">
            <EmptyState
              title="Rewards will be announced soon"
              description="Join now to start collecting verified referrals while rewards are finalized."
            />
          </div>
        ) : (
          <motion.div
            variants={buildFadeUpContainer(reduceMotion, 0.05)}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.15 }}
            className="rf-rewards-grid"
          >
            {allEntries.map((entry) => {
              const goalCount = entry.requiredEligible ?? targetReferrals;
              return (
                <motion.article
                  key={`${entry.kind}-${entry.id}`}
                  variants={buildFadeUpItem(reduceMotion)}
                  className="rf-reward-tile"
                >
                  <div className="rf-reward-tile-media">
                    <RewardThumbnail
                      src={entry.imageUrl}
                      alt={entry.title}
                      className="rf-reward-tile-img"
                    />
                  </div>
                  <div className="rf-reward-tile-body">
                    <h3 className="rf-showcase-title">{entry.title}</h3>
                    {entry.description && (
                      <p className="rf-label text-ink-secondary m-0">
                        {entry.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 mt-auto pt-1">
                      <span className="rf-chip rf-chip--accent tabular-nums">
                        {entry.kind === 'reward'
                          ? `Invite ${goalCount} friends`
                          : 'Showcase Prize'}
                      </span>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </motion.div>
        )}
      </section>

      {!hasSession && (
        <div className="rf-form-shell">
          <RegisterForm
            idPrefix="rf-home"
            onSuccess={() => navigate('/referral/dashboard', { replace: true })}
          />
        </div>
      )}

      {/* Expanded 4-Step Bilingual (Hindi + English) How it works? Guide */}
      <section className="rf-card p-0 overflow-hidden">
        <button
          type="button"
          aria-expanded={helpOpen}
          onClick={() => setHelpOpen((prev) => !prev)}
          className="w-full min-h-12 px-4 flex items-center justify-between gap-2 bg-transparent border-0 text-ink cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 rf-label font-semibold">
            <HelpCircle className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <span>How it works? / कैसे काम करता है?</span>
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
              transition={{ duration: 0.22 }}
              className="overflow-hidden border-t border-line"
            >
              <div className="p-4 flex flex-col gap-4">
                <ol className="rf-howto-grid">
                  {howToSteps.map(({ num, tone, Icon, hi, en }) => (
                    <li key={num} className="rf-howto-step">
                      <span
                        className={`rf-howto-badge ${
                          tone === 'gold'
                            ? 'rf-howto-badge--gold'
                            : 'rf-howto-badge--emerald'
                        }`}
                        aria-hidden="true"
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="flex flex-col gap-1 min-w-0 text-left">
                        <span className="rf-micro text-ink-tertiary font-semibold uppercase tabular-nums">
                          Step {num}
                        </span>
                        <span className="rf-label text-ink font-semibold rf-hi-text">
                          {hi}
                        </span>
                        <span className="rf-micro text-ink-secondary">
                          {en}
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>

                <div className="flex flex-wrap items-center gap-2">
                  <Link to="/referral/terms" className="rf-btn rf-btn--secondary min-h-11">
                    <span>Rules &amp; FAQ</span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </Link>
                  <Link to="/referral/rewards" className="rf-btn rf-btn--ghost min-h-11">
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
