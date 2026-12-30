import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Gift,
  MessageCircle,
  Sparkles,
  Users,
} from 'lucide-react';
import { EmptyState, Skeleton } from '../../../components/ui';
import {
  fetchPublicCampaign,
  getReferralSessionToken,
} from '../../../lib/referralApi';
import { interpolate, useReferralI18n } from '../i18n';
import { Stepper } from './components/Stepper';
import { buildFadeUpContainer, buildFadeUpItem, useIsDesktopHover } from './referralMotion';
import { ReferralPublicShell } from './ReferralSharedChrome';

function ReferralLandingBody() {
  const navigate = useNavigate();
  const { t } = useReferralI18n();
  const reduceMotion = Boolean(useReducedMotion());
  const canHover = useIsDesktopHover();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const hasSession = Boolean(getReferralSessionToken());

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['referral', 'public-campaign'],
    queryFn: () => fetchPublicCampaign(),
    staleTime: 60_000,
  });

  const campaign = data?.campaign ?? null;
  const itemVariant = buildFadeUpItem(reduceMotion);
  const containerVariant = buildFadeUpContainer(reduceMotion);

  if (isLoading) {
    return (
      <div className="flex flex-col gap-5" aria-busy="true">
        <div className="rf-card rf-card--hero flex flex-col gap-4">
          <Skeleton variant="pill" className="w-48" />
          <Skeleton variant="heading" className="w-3/4" />
          <Skeleton variant="text" className="w-2/3" />
          <Skeleton variant="card" className="h-12" />
        </div>
        <div className="rf-stepper-grid">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rf-step-card">
              <Skeleton variant="pill" className="w-8" />
              <Skeleton variant="text" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="rf-card p-6">
        <EmptyState
          title={t.landing.loadErrorTitle}
          description={t.landing.loadErrorDesc}
          action={{ label: t.landing.retry, onClick: () => void refetch() }}
        />
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="rf-card p-6">
        <EmptyState
          title={t.landing.emptyTitle}
          description={t.landing.emptyDesc}
          action={{
            label: t.landing.goDashboard,
            onClick: () => navigate('/referral/dashboard'),
          }}
        />
      </div>
    );
  }

  return (
    <>
      {/* Clean Hero Card */}
      <motion.section
        variants={containerVariant}
        initial="hidden"
        animate="show"
        className="rf-card rf-card--hero flex flex-col gap-5"
      >
        <motion.div variants={itemVariant} className="flex flex-wrap items-center gap-2">
          <span className="rf-chip rf-chip--accent">
            <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t.landing.trustChipNoOtp}</span>
          </span>
        </motion.div>

        <motion.div variants={itemVariant} className="flex flex-col gap-2.5">
          <h1 className="rf-title-display">{t.landing.heroTitle}</h1>
          <p className="rf-body max-w-2xl">
            {interpolate(t.landing.heroSubtitleOneLine, {
              count: campaign.targetReferrals,
            })}
          </p>
        </motion.div>

        <motion.div
          variants={itemVariant}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1"
        >
          {hasSession ? (
            <motion.button
              type="button"
              whileTap={reduceMotion ? undefined : { scale: 0.97 }}
              whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
              onClick={() => navigate('/referral/dashboard')}
              className="rf-btn rf-btn--primary rf-btn--lg rf-btn--block sm:w-auto"
            >
              <span>{t.chrome.navDashboard}</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </motion.button>
          ) : (
            <>
              <motion.button
                type="button"
                whileTap={reduceMotion ? undefined : { scale: 0.97 }}
                whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
                onClick={() => navigate('/referral/register')}
                className="rf-btn rf-btn--primary rf-btn--lg rf-btn--block sm:w-auto"
              >
                <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t.landing.newMemberBtn}</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </motion.button>

              <motion.button
                type="button"
                whileTap={reduceMotion ? undefined : { scale: 0.97 }}
                whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
                onClick={() => navigate('/referral/register?mode=login')}
                className="rf-btn rf-btn--ghost rf-btn--lg rf-btn--block sm:w-auto"
              >
                <span>{t.landing.returningBtn}</span>
              </motion.button>
            </>
          )}
        </motion.div>

        <motion.div
          variants={itemVariant}
          className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-3 border-t border-line"
        >
          <span className="rf-label text-ink-secondary inline-flex items-center gap-1.5 tabular-nums">
            <Users className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            {interpolate(t.landing.reqReferrals, { count: campaign.targetReferrals })}
          </span>
          <span className="rf-label text-ink-secondary inline-flex items-center gap-1.5">
            <Gift className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            {t.landing.retentionReview}
          </span>
        </motion.div>
      </motion.section>

      {/* Clean 2x2 mobile / 4-across desktop Stepper */}
      <section className="flex flex-col gap-3">
        <h2 className="rf-title-h2">{t.landing.howItWorks}</h2>
        <Stepper activeStep={1} />
      </section>

      {/* Reward Showcase */}
      {campaign.products.length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="rf-title-h1">{t.landing.rewardShowcase}</h2>
            <Link
              to="/referral/rewards"
              className="rf-label text-accent font-semibold no-underline min-h-11 inline-flex items-center gap-1"
            >
              <span>{t.landing.viewAllRewards}</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {campaign.products.map((prod) => (
              <article key={prod.id} className="rf-card p-0 overflow-hidden flex flex-col">
                {prod.imageUrl ? (
                  <img
                    src={prod.imageUrl}
                    alt={prod.title}
                    className="w-full aspect-[4/3] object-cover bg-canvas border-b border-line"
                    loading="lazy"
                  />
                ) : (
                  <div className="w-full aspect-[4/3] bg-canvas border-b border-line flex items-center justify-center">
                    <Gift className="w-10 h-10 text-ink-tertiary" aria-hidden="true" />
                  </div>
                )}
                <div className="p-4 flex flex-col gap-2 flex-1">
                  <h3 className="rf-title-h2">{prod.title}</h3>
                  {prod.description && (
                    <p className="rf-label text-ink-secondary m-0">{prod.description}</p>
                  )}
                  <span className="rf-chip rf-chip--accent self-start mt-auto tabular-nums">
                    {interpolate(t.landing.stockLabel, { stock: prod.stock })}
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Campaign Description */}
      {campaign.description && (
        <section className="rf-card flex flex-col gap-2">
          <h2 className="rf-title-h2">
            {t.landing.aboutPrefix} {campaign.title}
          </h2>
          <p className="rf-body whitespace-pre-line">{campaign.description}</p>
        </section>
      )}

      {/* FAQ */}
      {campaign.faq.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="rf-title-h1">{t.landing.faqTitle}</h2>
          <div className="rf-card py-1">
            {campaign.faq.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={idx} className="rf-faq-item">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full py-3.5 min-h-12 flex items-center justify-between gap-3 text-left bg-transparent border-0 cursor-pointer text-ink"
                  >
                    <span className="rf-body text-ink font-semibold min-w-0">
                      {faq.question}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />
                    )}
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <p className="rf-label text-ink-secondary pb-4 m-0">{faq.answer}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Bottom CTA */}
      <section className="rf-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1 min-w-0">
          <h2 className="rf-title-h2">{t.landing.readyTitle}</h2>
          <p className="rf-label text-ink-secondary m-0">
            {t.landing.readyDesc}
            {campaign.supportContact ? ` ${t.landing.supportPrefix} ${campaign.supportContact}` : ''}
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          <Link to="/referral/terms" className="rf-btn rf-btn--secondary">
            {t.landing.readRules}
          </Link>
          <Link
            to={hasSession ? '/referral/dashboard' : '/referral/register'}
            className="rf-btn rf-btn--primary"
          >
            <span>{hasSession ? t.chrome.navDashboard : t.landing.newMemberBtn}</span>
          </Link>
        </div>
      </section>

      {/* Mobile Sticky Bottom CTA */}
      <div className="sm:hidden rf-sticky-spacer" aria-hidden="true" />
      <div className="sm:hidden rf-sticky-bar">
        <Link
          to={hasSession ? '/referral/dashboard' : '/referral/register'}
          className="rf-btn rf-btn--primary rf-btn--lg rf-btn--block"
        >
          <span>{hasSession ? t.chrome.navDashboard : t.landing.newMemberBtn}</span>
          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
        </Link>
      </div>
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
