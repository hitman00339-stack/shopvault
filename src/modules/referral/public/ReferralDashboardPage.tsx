import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  LogOut,
  RefreshCw,
  Users,
} from 'lucide-react';
import { EmptyState, Skeleton } from '../../../components/ui';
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
import { interpolate, useReferralI18n } from '../i18n';
import { ProgressRing } from './components/ProgressRing';
import { ReferralLinkCard } from './components/ReferralLinkCard';
import { ReferralRow } from './components/ReferralRow';
import { ReferralToast } from './components/ReferralToast';
import { RewardCard } from './components/RewardCard';
import { VerifyWhatsappBlock } from './components/VerifyWhatsappBlock';
import { buildFadeUpContainer } from './referralMotion';
import { ReferralPublicShell } from './ReferralSharedChrome';

function ReferralDashboardBody() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { t } = useReferralI18n();
  const reduceMotion = Boolean(useReducedMotion());
  const hasToken = Boolean(getReferralSessionToken());
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');
  const [claimingJoin, setClaimingJoin] = useState(false);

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
      <div className="rf-card p-6">
        <EmptyState
          title={t.dashboard.signInTitle}
          description={t.dashboard.signInDesc}
          secondarySlot={
            <Link
              to="/referral/register"
              onClick={() => {
                if (isUnauthorized) clearReferralSessionToken();
              }}
              className="rf-btn rf-btn--primary rf-btn--lg"
            >
              <span>{t.dashboard.signInCta}</span>
            </Link>
          }
        />
      </div>
    );
  }

  const data = dashQuery.data;

  const handleCopy = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(msg);
    } catch {
      showToast(t.dashboard.copyFailed, 'danger');
    }
  };

  const handleClaimJoin = async () => {
    setClaimingJoin(true);
    try {
      await claimChannelJoin();
      await queryClient.invalidateQueries({ queryKey: ['referral', 'dashboard'] });
      showToast(t.dashboard.joinStepRecorded);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.dashboard.joinStepFailed, 'danger');
    } finally {
      setClaimingJoin(false);
    }
  };

  const handleSendJoinOnWhatsapp = async (codeText: string) => {
    if (!codeText) return;
    try {
      await navigator.clipboard.writeText(codeText);
      showToast(t.dashboard.sentOnWhatsappToast);
    } catch {
      showToast(t.dashboard.sentOnWhatsappToast);
    }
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
      // Ignore logout network error
    }
    clearReferralSessionToken();
    queryClient.removeQueries({ queryKey: ['referral'] });
    navigate('/referral');
  };

  const referralUrl =
    data?.referralCode && typeof window !== 'undefined'
      ? `${window.location.origin}/r/${data.referralCode}`
      : '';
  const shareText = data
    ? `Join ${data.campaign.title} using my referral link: ${referralUrl}`
    : '';

  const handleShare = async (channel: 'native' | 'whatsapp') => {
    if (!referralUrl) return;
    void trackReferralShare().catch(() => {});
    if (channel === 'whatsapp') {
      window.open(
        `https://wa.me/?text=${encodeURIComponent(shareText)}`,
        '_blank',
        'noopener,noreferrer',
      );
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: data?.campaign.title || 'Referral Invite',
          text: shareText,
          url: referralUrl,
        });
      } catch {
        // User cancelled
      }
    } else {
      await handleCopy(shareText, t.dashboard.copiedShareMsg);
    }
  };

  if (dashQuery.isLoading) {
    return (
      <div className="flex flex-col gap-5" aria-busy="true">
        <Skeleton variant="heading" className="w-56" />
        <ProgressRing eligible={0} target={20} loading />
        <div className="rf-card flex flex-col gap-3">
          <Skeleton variant="heading" className="w-48" />
          <Skeleton variant="card" className="h-24" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rf-card p-6">
        <EmptyState
          title={t.dashboard.loadErrorTitle}
          description={t.dashboard.loadErrorDesc}
          action={{ label: t.dashboard.retry, onClick: () => void dashQuery.refetch() }}
        />
      </div>
    );
  }

  const isVerified = Boolean(data.whatsapp.contactVerifiedAt);
  const referralItems = referralsQuery.data?.items ?? [];

  return (
    <>
      <div className="flex flex-col gap-5 sm:gap-6">
        {/* Greeting + Status Header */}
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1.5 min-w-0 flex-1">
            <h1 className="rf-title-h1 truncate">
              {interpolate(t.dashboard.greeting, { name: data.participant.fullName })}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              {isVerified ? (
                <span className="rf-chip rf-chip--accent">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.dashboard.verifiedChip}</span>
                </span>
              ) : (
                <span className="rf-chip rf-chip--warning">
                  <span>{t.dashboard.pendingWaChip}</span>
                </span>
              )}
              <span className="rf-micro text-ink-secondary tabular-nums">
                {interpolate(t.dashboard.phoneLabel, { last4: data.participant.phoneLast4 })}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            className="rf-btn rf-btn--ghost shrink-0"
          >
            <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t.dashboard.signOut}</span>
          </button>
        </header>

        {/* Transient network error banner with Retry (wake-retry aware) */}
        {(dashQuery.isError || referralsQuery.isError) && (
          <div role="alert" className="rf-banner rf-banner--danger">
            <span className="inline-flex items-center gap-2 rf-label">
              <AlertCircle className="w-4 h-4 text-danger shrink-0" aria-hidden="true" />
              <span>{t.dashboard.loadErrorDesc}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                void dashQuery.refetch();
                void referralsQuery.refetch();
              }}
              className="rf-btn rf-btn--secondary"
            >
              <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t.dashboard.retry}</span>
            </button>
          </div>
        )}

        {/* Progress Card */}
        <ProgressRing eligible={data.stats.eligible} target={data.stats.target} />

        {/* Verify on WhatsApp Block — most prominent for unverified users */}
        {!isVerified && (
          <VerifyWhatsappBlock
            whatsapp={data.whatsapp}
            joinClaimedAt={data.participant.joinClaimedAt}
            claimingJoin={claimingJoin}
            onClaimJoin={() => void handleClaimJoin()}
            onCopyCode={(txt) => void handleCopy(txt, t.dashboard.copiedCode)}
            onSendWhatsapp={(txt) => void handleSendJoinOnWhatsapp(txt)}
          />
        )}

        {/* Referral Link Card */}
        <ReferralLinkCard
          referralCode={data.referralCode}
          referralUrl={referralUrl}
          onCopyLink={() => void handleCopy(referralUrl, t.dashboard.copiedLink)}
          onShareWhatsapp={() => void handleShare('whatsapp')}
          onShareNative={() => void handleShare('native')}
        />

        {/* Referrals List */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="rf-title-h2">{t.dashboard.myReferralsTitle}</h2>
            <span className="rf-chip rf-chip--neutral tabular-nums">
              {referralItems.length}
            </span>
          </div>

          {referralsQuery.isLoading ? (
            <div className="flex flex-col gap-2.5" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rf-card flex flex-col gap-2">
                  <Skeleton variant="text" className="w-1/2" />
                  <Skeleton variant="pill" className="w-1/3" />
                </div>
              ))}
            </div>
          ) : referralItems.length === 0 ? (
            <div className="rf-card flex flex-col items-center text-center gap-3 py-8">
              <span className="rf-icon-tile">
                <Users className="w-5 h-5" aria-hidden="true" />
              </span>
              <p className="rf-label text-ink-secondary m-0 max-w-sm">
                No referrals yet — share your link to start earning
              </p>
              {referralUrl && (
                <button
                  type="button"
                  onClick={() => void handleCopy(referralUrl, t.dashboard.copiedLink)}
                  className="rf-btn rf-btn--secondary"
                >
                  <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t.dashboard.copyLink}</span>
                </button>
              )}
            </div>
          ) : (
            <motion.div
              variants={buildFadeUpContainer(reduceMotion)}
              initial="hidden"
              animate="show"
              className="flex flex-col gap-2.5"
            >
              {referralItems.map((row) => (
                <ReferralRow key={row.id} item={row} />
              ))}
            </motion.div>
          )}
        </section>

        {/* Reward Card (locked progress vs 20/20 confetti unlocked) */}
        <RewardCard
          eligible={data.stats.eligible}
          target={data.stats.target}
          remaining={data.stats.remaining}
        />

        {/* Verified status summary shown below once verified */}
        {isVerified && (
          <VerifyWhatsappBlock
            whatsapp={data.whatsapp}
            joinClaimedAt={data.participant.joinClaimedAt}
            claimingJoin={claimingJoin}
            onClaimJoin={() => void handleClaimJoin()}
            onCopyCode={(txt) => void handleCopy(txt, t.dashboard.copiedCode)}
            onSendWhatsapp={(txt) => void handleSendJoinOnWhatsapp(txt)}
          />
        )}
      </div>

      <ReferralToast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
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
