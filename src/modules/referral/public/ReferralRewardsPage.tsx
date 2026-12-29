import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Gift, PackageCheck, Sparkles, Truck } from 'lucide-react';
import { Card, EmptyState, Skeleton } from '../../../components/ui';
import {
  fetchPublicCampaign,
  fetchReferralRewardStatus,
  getReferralSessionToken,
} from '../../../lib/referralApi';
import { interpolate, useReferralI18n } from '../i18n';
import { ReferralPublicShell } from './ReferralSharedChrome';

function ReferralRewardsBody() {
  const navigate = useNavigate();
  const { t } = useReferralI18n();
  const shouldReduceMotion = useReducedMotion();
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

  const enterAnim = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 } };

  return (
    <>
      <motion.header
        {...enterAnim}
        transition={{ type: 'spring', stiffness: 280, damping: 24 }}
        className="flex flex-col gap-2"
      >
        <span className="sv-chip rf-shimmer-badge self-start font-bold inline-flex items-center gap-1.5 px-3 py-1">
          <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t.rewards.badge}</span>
        </span>
        <h1 className="sv-h1 rf-shimmer-text m-0">{t.rewards.title}</h1>
        <p className="sv-label text-ink-secondary m-0 max-w-2xl leading-relaxed">
          {hasToken
            ? interpolate(t.rewards.subtitleSignedIn, { count: eligibleCount })
            : t.rewards.subtitleSignedOut}
        </p>
      </motion.header>

      {publicQuery.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="p-4 flex flex-col gap-3">
              <Skeleton variant="card" />
              <Skeleton variant="heading" />
            </Card>
          ))}
        </div>
      ) : rewards.length === 0 ? (
        <div className="rf-glass-card p-6">
          <EmptyState
            title={t.rewards.emptyTitle}
            description={t.rewards.emptyDesc}
            action={{ label: t.rewards.backToCampaign, onClick: () => navigate('/referral') }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {rewards.map((rw, idx) => (
            <motion.div
              key={rw.id}
              initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: shouldReduceMotion ? 0 : idx * 0.05, type: 'spring', stiffness: 300, damping: 24 }}
              className="rf-glass-card rf-card-glow-hover overflow-hidden flex flex-col min-w-0"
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
                  <span className="rf-sticker rf-sticker--amber w-14 h-14">
                    <Gift className="w-7 h-7" aria-hidden="true" />
                  </span>
                </div>
              )}
              <div className="p-4 flex flex-col gap-2 flex-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="sv-h2 text-ink m-0 min-w-0 break-words">{rw.title}</h2>
                  {rw.unlocked && (
                    <span className="sv-chip rf-shimmer-badge shrink-0 font-bold">
                      {t.rewards.goalMet}
                    </span>
                  )}
                </div>
                {rw.description && (
                  <p className="sv-label text-ink-secondary m-0 leading-relaxed">{rw.description}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 mt-auto pt-2">
                  <span className="sv-chip sv-chip--info tabular-nums font-semibold">
                    {interpolate(t.rewards.eligibleRequired, { count: rw.requiredEligible })}
                  </span>
                  <span className="sv-chip sv-chip--neutral tabular-nums">
                    {interpolate(t.rewards.stockLabel, { stock: rw.stock })}
                  </span>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {claims.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="sv-h2 text-ink m-0">{t.rewards.claimsTitle}</h2>
          <div className="flex flex-col gap-3">
            {claims.map((c) => (
              <div key={c.id} className="rf-glass-card p-4 sm:p-5 flex flex-col gap-2.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="sv-body font-semibold text-ink break-words">{c.rewardTitle}</span>
                  <span className="sv-chip rf-shimmer-badge font-bold">{c.status}</span>
                </div>
                {c.delivery && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 sv-micro text-ink-secondary">
                    <span className="inline-flex items-center gap-1">
                      {c.delivery.status === 'DELIVERED' ? (
                        <PackageCheck className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                      ) : (
                        <Truck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      )}
                      {c.delivery.status}
                    </span>
                    {c.delivery.courierName && (
                      <span>{interpolate(t.rewards.courierLabel, { name: c.delivery.courierName })}</span>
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
        <div className="pt-2">
          <Link
            to="/referral/register"
            className="rf-glow-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-12 px-6 rounded-[var(--r-md)] sv-body font-bold no-underline"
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
