import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Gift, PackageCheck, Truck } from 'lucide-react';
import { Card, EmptyState, Skeleton } from '../../../components/ui';
import {
  fetchPublicCampaign,
  fetchReferralRewardStatus,
  getReferralSessionToken,
} from '../../../lib/referralApi';
import { ReferralPublicShell } from './ReferralSharedChrome';

export function ReferralRewardsPage() {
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
    <ReferralPublicShell>
      <header className="flex flex-col gap-1.5">
        <h1 className="sv-h1 text-ink m-0">Campaign Rewards</h1>
        <p className="sv-label text-ink-secondary m-0">
          {hasToken
            ? `Your current eligible referrals: ${eligibleCount}. All rewards require manual admin approval before dispatch.`
            : 'Complete eligible referrals to unlock campaign rewards. Admin approval is required before dispatch.'}
        </p>
      </header>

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
        <EmptyState
          title="No rewards configured yet"
          description="Rewards will appear here as soon as the administrator configures them for the active campaign."
          action={{ label: 'Back to Campaign', onClick: () => { window.location.href = '/referral'; } }}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {rewards.map((rw) => (
            <Card key={rw.id} className="overflow-hidden flex flex-col">
              {rw.imageUrl ? (
                <img
                  src={rw.imageUrl}
                  alt={rw.title}
                  className="w-full aspect-[4/3] object-cover bg-canvas border-b border-line"
                  loading="lazy"
                />
              ) : (
                <div className="w-full aspect-[4/3] bg-canvas border-b border-line flex items-center justify-center">
                  <Gift className="w-10 h-10 text-ink-tertiary" aria-hidden="true" />
                </div>
              )}
              <div className="p-4 flex flex-col gap-2 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="sv-h2 text-ink m-0">{rw.title}</h2>
                  {rw.unlocked && <span className="sv-chip sv-chip--success shrink-0">Goal Met</span>}
                </div>
                {rw.description && (
                  <p className="sv-label text-ink-secondary m-0 leading-relaxed">{rw.description}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 mt-auto pt-2">
                  <span className="sv-chip sv-chip--info tabular-nums">
                    {rw.requiredEligible} Eligible Required
                  </span>
                  <span className="sv-chip sv-chip--neutral tabular-nums">
                    Stock: {rw.stock}
                  </span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {claims.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="sv-h2 text-ink m-0">Your Reward Claims &amp; Delivery</h2>
          <div className="flex flex-col gap-3">
            {claims.map((c) => (
              <Card key={c.id} className="p-4 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="sv-body font-semibold text-ink">{c.rewardTitle}</span>
                  <span className="sv-chip sv-chip--success">{c.status}</span>
                </div>
                {c.delivery && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sv-micro text-ink-secondary">
                    <span className="inline-flex items-center gap-1">
                      {c.delivery.status === 'DELIVERED' ? (
                        <PackageCheck className="w-4 h-4 text-success" aria-hidden="true" />
                      ) : (
                        <Truck className="w-4 h-4 text-accent" aria-hidden="true" />
                      )}
                      {c.delivery.status}
                    </span>
                    {c.delivery.courierName && <span>Courier: {c.delivery.courierName}</span>}
                    {c.delivery.trackingNumber && <span>Tracking: {c.delivery.trackingNumber}</span>}
                    {c.delivery.trackingUrl && (
                      <a
                        href={c.delivery.trackingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-accent underline"
                      >
                        Track Package
                      </a>
                    )}
                  </div>
                )}
              </Card>
            ))}
          </div>
        </section>
      )}

      {!hasToken && (
        <div className="pt-2">
          <Link
            to="/referral/register"
            className="inline-flex items-center justify-center min-h-12 px-6 rounded-[var(--r-md)] bg-accent text-white sv-body font-semibold no-underline"
          >
            Register to Participate
          </Link>
        </div>
      )}
    </ReferralPublicShell>
  );
}
