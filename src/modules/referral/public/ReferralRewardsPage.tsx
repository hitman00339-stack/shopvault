import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Gift, PackageCheck, Sparkles, Truck } from 'lucide-react';
import { EmptyState, Skeleton } from '../../../components/ui';
import {
  fetchPublicCampaign,
  fetchReferralRewardStatus,
  getReferralSessionToken,
} from '../../../lib/referralApi';
import { interpolate, useReferralI18n } from '../i18n';
import { buildFadeUpContainer, buildFadeUpItem } from './referralMotion';
import { ReferralPublicShell } from './ReferralSharedChrome';

function ReferralRewardsBody() {
  const navigate = useNavigate();
  const { t } = useReferralI18n();
  const reduceMotion = Boolean(useReducedMotion());
  const hasToken = Boolean(getReferralSessionToken());

  const publicQuery = useQuery({
    queryKey: ['referral', 'public-campaign'],
    queryFn: () => fetchPublicCampaign(),
  });

  const statusQuery = useQuery({
    queryKey: ['referral', 'reward-status'],
    queryFn: fetchReferralRewardStatus,
    enabled: hasToken,
  });

  const rewards = hasToken
    ? statusQuery.data?.rewards ?? publicQuery.data?.campaign?.rewards ?? []
    : publicQuery.data?.campaign?.rewards ?? [];
  const claims = statusQuery.data?.claims ?? [];
  const eligibleCount = statusQuery.data?.eligibleCount ?? 0;

  return (
    <>
      <header className="flex flex-col gap-2">
        <span className="rf-chip rf-chip--accent self-start">
          <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t.rewards.badge}</span>
        </span>
        <h1 className="rf-title-h1">{t.rewards.title}</h1>
        <p className="rf-body max-w-2xl">
          {hasToken
            ? interpolate(t.rewards.subtitleSignedIn, { count: eligibleCount })
            : t.rewards.subtitleSignedOut}
        </p>
      </header>

      {publicQuery.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rf-card flex flex-col gap-3">
              <Skeleton variant="card" />
              <Skeleton variant="heading" />
            </div>
          ))}
        </div>
      ) : rewards.length === 0 ? (
        <div className="rf-card p-6">
          <EmptyState
            title={t.rewards.emptyTitle}
            description={t.rewards.emptyDesc}
            action={{
              label: t.rewards.backToCampaign,
              onClick: () => navigate('/referral'),
            }}
          />
        </div>
      ) : (
        <motion.div
          variants={buildFadeUpContainer(reduceMotion)}
          initial="hidden"
          animate="show"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {rewards.map((rw) => (
            <motion.article
              key={rw.id}
              variants={buildFadeUpItem(reduceMotion)}
              className="rf-card p-0 overflow-hidden flex flex-col"
            >
              {rw.imageUrl ? (
                <img
                  src={rw.imageUrl}
                  alt={rw.title}
                  className="w-full aspect-[4/3] object-cover bg-canvas border-b border-line"
                  loading="lazy"
                />
              ) : (
                <div className="w-full aspect-[4/3] bg-canvas border-b border-line flex items-center justify-center">
                  <span className="rf-icon-tile rf-icon-tile--warning">
                    <Gift className="w-6 h-6" aria-hidden="true" />
                  </span>
                </div>
              )}
              <div className="p-4 flex flex-col gap-2 flex-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="rf-title-h2 min-w-0">{rw.title}</h2>
                  {rw.unlocked && (
                    <span className="rf-chip rf-chip--accent shrink-0">
                      {t.rewards.goalMet}
                    </span>
                  )}
                </div>
                {rw.description && (
                  <p className="rf-label text-ink-secondary m-0">{rw.description}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 mt-auto pt-2">
                  <span className="rf-chip rf-chip--accent tabular-nums">
                    {interpolate(t.rewards.eligibleRequired, { count: rw.requiredEligible })}
                  </span>
                  <span className="rf-chip rf-chip--neutral tabular-nums">
                    {interpolate(t.rewards.stockLabel, { stock: rw.stock })}
                  </span>
                </div>
              </div>
            </motion.article>
          ))}
        </motion.div>
      )}

      {claims.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="rf-title-h2">{t.rewards.claimsTitle}</h2>
          <div className="flex flex-col gap-3">
            {claims.map((c) => (
              <div key={c.id} className="rf-card flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rf-body text-ink font-semibold">{c.rewardTitle}</span>
                  <span className="rf-chip rf-chip--accent">{c.status}</span>
                </div>
                {c.delivery && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rf-micro text-ink-secondary">
                    <span className="inline-flex items-center gap-1">
                      {c.delivery.status === 'DELIVERED' ? (
                        <PackageCheck className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                      ) : (
                        <Truck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      )}
                      {c.delivery.status}
                    </span>
                    {c.delivery.courierName && (
                      <span>
                        {interpolate(t.rewards.courierLabel, { name: c.delivery.courierName })}
                      </span>
                    )}
                    {c.delivery.trackingNumber && (
                      <span className="tabular-nums">
                        {interpolate(t.rewards.trackingLabel, { num: c.delivery.trackingNumber })}
                      </span>
                    )}
                    {c.delivery.trackingUrl && (
                      <a
                        href={c.delivery.trackingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-accent underline min-h-11 inline-flex items-center"
                      >
                        {t.rewards.trackPackage}
                      </a>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {!hasToken && (
        <div className="pt-1">
          <Link
            to="/referral/register"
            className="rf-btn rf-btn--primary rf-btn--lg rf-btn--block sm:w-auto"
          >
            <span>{t.rewards.participateNow}</span>
            <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      )}
    </>
  );
}

export function ReferralRewardsPage() {
  return (
    <ReferralPublicShell>
      <ReferralRewardsBody />
    </ReferralPublicShell>
  );
}
