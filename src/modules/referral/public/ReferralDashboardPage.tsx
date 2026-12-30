import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, Copy, LogOut, Users } from 'lucide-react';
import { Skeleton } from '../../../components/ui';
import {
  claimChannelJoin,
  clearReferralSessionToken,
  fetchMyReferrals,
  fetchReferralDashboard,
  getReferralSessionToken,
  logoutReferralSession,
  ReferralApiError,
  trackReferralShare,
} from '../../../lib/referralApi';
import { ErrorBanner } from './components/ErrorBanner';
import { ProgressRing } from './components/ProgressRing';
import { ReferralLinkCard } from './components/ReferralLinkCard';
import { ReferralRow } from './components/ReferralRow';
import { RewardCard } from './components/RewardCard';
import { Toast } from './components/Toast';
import { VerifyWhatsappBlock } from './components/VerifyWhatsappBlock';
import { buildFadeUpContainer } from './referralMotion';
import { ReferralPublicShell } from './ReferralSharedChrome';

function ReferralDashboardBody() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const reduceMotion = Boolean(useReducedMotion());
  const hasToken = Boolean(getReferralSessionToken());
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const dashQuery = useQuery({
    queryKey: ['referral', 'dashboard'],
    queryFn: fetchReferralDashboard,
    enabled: hasToken,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
    retry: (count, err) =>
      !(err instanceof ReferralApiError && err.status === 401) && count < 1,
  });

  const referralsQuery = useQuery({
    queryKey: ['referral', 'my-referrals'],
    queryFn: () => fetchMyReferrals(0, 50),
    enabled: hasToken && Boolean(dashQuery.data),
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });

  const isUnauthorized =
    dashQuery.error instanceof ReferralApiError && dashQuery.error.status === 401;

  useEffect(() => {
    if (!isUnauthorized) return;
    clearReferralSessionToken();
    queryClient.removeQueries({ queryKey: ['referral', 'dashboard'] });
    queryClient.removeQueries({ queryKey: ['referral', 'my-referrals'] });
  }, [isUnauthorized, queryClient]);

  const showToast = (msg: string, tone: 'success' | 'danger' = 'success') => {
    setToastTone(tone);
    setToast(msg);
  };

  if (!hasToken || isUnauthorized) {
    return (
      <div className="rf-card flex flex-col items-center text-center gap-4 py-8">
        <h1 className="rf-title-h2">Sign in to view dashboard</h1>
        <Link
          to="/referral/register"
          onClick={() => {
            if (isUnauthorized) clearReferralSessionToken();
          }}
          className="rf-btn rf-btn--primary rf-btn--block sm:w-auto"
        >
          <span>Start / Sign in</span>
        </Link>
      </div>
    );
  }

  const handleCopy = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(msg);
    } catch {
      showToast('Copy failed', 'danger');
    }
  };

  const handleClaimJoin = async () => {
    try {
      await claimChannelJoin();
      await queryClient.invalidateQueries({ queryKey: ['referral', 'dashboard'] });
      showToast('Channel opened');
    } catch {
      // Keep non-blocking when channel opens in a new tab
    }
  };

  const handleSendWhatsapp = async (codeText: string) => {
    try {
      await navigator.clipboard.writeText(codeText);
    } catch {
      // Continue opening WhatsApp
    }
    showToast('Copied — send on WhatsApp');
    window.open(
      `https://wa.me/?text=${encodeURIComponent(codeText)}`,
      '_blank',
      'noopener,noreferrer',
    );
  };

  const handleLogout = async () => {
    try {
      await logoutReferralSession();
    } catch {
      // Ignore logout network errors
    }
    clearReferralSessionToken();
    queryClient.removeQueries({ queryKey: ['referral'] });
    navigate('/referral');
  };

  const data = dashQuery.data;
  const referralUrl =
    data?.referralCode && typeof window !== 'undefined'
      ? `${window.location.origin}/r/${data.referralCode}`
      : '';

  const handleShareWhatsapp = () => {
    if (!referralUrl || !data) return;
    void trackReferralShare().catch(() => {});
    const shareText = `Join ${data.campaign.title}: ${referralUrl}`;
    showToast('Opening WhatsApp');
    window.open(
      `https://wa.me/?text=${encodeURIComponent(shareText)}`,
      '_blank',
      'noopener,noreferrer',
    );
  };

  if (dashQuery.isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton variant="heading" className="w-40" />
        <ProgressRing eligible={0} target={20} loading />
        <Skeleton variant="card" className="h-44" />
      </div>
    );
  }

  if (!data) {
    return (
      <ErrorBanner
        message="Could not load dashboard."
        onRetry={() => void dashQuery.refetch()}
      />
    );
  }

  const isVerified = Boolean(data.whatsapp.contactVerifiedAt);
  const referralItems = referralsQuery.data?.items ?? [];

  return (
    <>
      <div className="flex flex-col gap-4 sm:gap-5">
        {/* 1) Header Row */}
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <h1 className="rf-title-h1 truncate min-w-0">
              Hi, {data.participant.fullName}
            </h1>
            {isVerified ? (
              <span className="rf-chip rf-chip--accent shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Verified ✅</span>
              </span>
            ) : (
              <span className="rf-chip rf-chip--warning shrink-0">Pending</span>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            className="rf-btn rf-btn--ghost shrink-0"
          >
            <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </header>

        {(dashQuery.isError || referralsQuery.isError) && (
          <ErrorBanner
            onRetry={() => {
              void dashQuery.refetch();
              void referralsQuery.refetch();
            }}
          />
        )}

        {/* 2) Progress Card */}
        <ProgressRing eligible={data.stats.eligible} target={data.stats.target} />

        {/* 3) Dominant Primary Card: Verify on WhatsApp */}
        <VerifyWhatsappBlock
          whatsapp={data.whatsapp}
          onClaimJoin={() => void handleClaimJoin()}
          onCopyCode={(txt) => void handleCopy(txt, 'Code copied')}
          onSendWhatsapp={(txt) => void handleSendWhatsapp(txt)}
        />

        {/* 4) Referral Link Card */}
        <ReferralLinkCard
          referralUrl={referralUrl}
          onCopyLink={() => void handleCopy(referralUrl, 'Link copied')}
          onShareWhatsapp={handleShareWhatsapp}
        />

        {/* 5) Referrals List */}
        <section className="flex flex-col gap-2.5">
          <h2 className="rf-title-h2 tabular-nums">
            Your referrals ({referralItems.length})
          </h2>

          {referralsQuery.isLoading ? (
            <div className="flex flex-col gap-2" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rf-ref-row">
                  <Skeleton variant="text" className="w-1/2" />
                </div>
              ))}
            </div>
          ) : referralItems.length === 0 ? (
            <div className="rf-card flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 rf-label text-ink-secondary min-w-0">
                <Users className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                <span>Share your link to start earning</span>
              </span>
              <button
                type="button"
                disabled={!referralUrl}
                onClick={() => void handleCopy(referralUrl, 'Link copied')}
                className="rf-btn rf-btn--secondary shrink-0"
              >
                <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Copy Link</span>
              </button>
            </div>
          ) : (
            <motion.div
              variants={buildFadeUpContainer(reduceMotion, 0.04)}
              initial="hidden"
              animate="show"
              className="flex flex-col gap-2"
            >
              {referralItems.map((row) => (
                <ReferralRow key={row.id} item={row} />
              ))}
            </motion.div>
          )}
        </section>

        {/* 6) Reward Card */}
        <RewardCard
          eligible={data.stats.eligible}
          target={data.stats.target}
          remaining={data.stats.remaining}
        />
      </div>

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </>
  );
}

export function ReferralDashboardPage() {
  return (
    <ReferralPublicShell>
      <ReferralDashboardBody />
    </ReferralPublicShell>
  );
}
