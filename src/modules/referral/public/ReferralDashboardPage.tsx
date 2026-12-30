import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Gift,
  LogOut,
  MessageCircle,
  Share2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Button, Card, EmptyState, Skeleton, Toast } from '../../../components/ui';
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
import {
  ReferralPublicShell,
  ReferralSparkleBurst,
  ReferralStepChips,
} from './ReferralSharedChrome';

const RING_SIZE = 120;
const RING_STROKE = 10;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function statusChipClass(tone: string): string {
  switch (tone) {
    case 'success':
      return 'sv-chip sv-chip--success';
    case 'info':
      return 'sv-chip sv-chip--blue';
    case 'warning':
      return 'sv-chip sv-chip--warning';
    case 'danger':
      return 'sv-chip sv-chip--danger';
    default:
      return 'sv-chip sv-chip--neutral';
  }
}

function useAnimatedCount(target: number, disabled: boolean): number {
  const [display, setDisplay] = useState(disabled ? target : 0);
  useEffect(() => {
    if (disabled) {
      setDisplay(target);
      return;
    }
    const start = performance.now();
    const duration = 650;
    let raf = 0;
    const step = (now: number) => {
      const elapsed = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      setDisplay(Math.round(eased * target));
      if (elapsed < 1) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [target, disabled]);
  return display;
}

function ReferralDashboardBody() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { t } = useReferralI18n();
  const shouldReduceMotion = useReducedMotion();
  const hasToken = Boolean(getReferralSessionToken());
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');
  const [claimingJoin, setClaimingJoin] = useState(false);
  const [copyLinkBurst, setCopyLinkBurst] = useState(0);
  const [copyCodeBurst, setCopyCodeBurst] = useState(0);

  const dashQuery = useQuery({
    queryKey: ['referral', 'dashboard'],
    queryFn: fetchReferralDashboard,
    enabled: hasToken,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
    retry: (count, err) => !(err instanceof ReferralApiError && err.status === 401) && count < 1,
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

  const data = dashQuery.data;
  const eligibleTarget = data?.stats.eligible ?? 0;
  const animatedEligible = useAnimatedCount(eligibleTarget, Boolean(shouldReduceMotion));

  const showToast = (msg: string, tone: 'success' | 'danger' = 'success') => {
    setToastTone(tone);
    setToast(msg);
  };

  if (!hasToken || isUnauthorized) {
    return (
      <div className="rf-glass-card p-6 sm:p-10">
        <EmptyState
          title={t.dashboard.signInTitle}
          description={t.dashboard.signInDesc}
          secondarySlot={
            <Link
              to="/referral/register"
              onClick={() => {
                if (isUnauthorized) clearReferralSessionToken();
              }}
              className="rf-glow-btn inline-flex items-center justify-center gap-2 min-h-12 px-6 rounded-[var(--r-md)] sv-body font-bold no-underline"
            >
              <span>{t.dashboard.signInCta}</span>
            </Link>
          }
        />
      </div>
    );
  }

  const handleCopy = async (text: string, msg: string, kind?: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'link') setCopyLinkBurst((k) => k + 1);
      if (kind === 'code') setCopyCodeBurst((k) => k + 1);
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

  const handleLogout = async () => {
    try {
      await logoutReferralSession();
    } catch {
      // Ignore network errors on logout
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
        await navigator.share({ title: data?.campaign.title || 'Referral Invite', text: shareText, url: referralUrl });
      } catch {
        // User cancelled share
      }
    } else {
      await handleCopy(shareText, t.dashboard.copiedShareMsg, 'link');
    }
  };

  const pct = data
    ? Math.min(100, Math.round((data.stats.eligible / Math.max(1, data.stats.target)) * 100))
    : 0;
  const ringOffset = RING_CIRCUMFERENCE * (1 - pct / 100);

  const completedSteps: number[] = data
    ? [
        1,
        ...(data.participant.joinClaimedAt ? [2] : []),
        ...(data.whatsapp.contactVerifiedAt ? [3] : []),
        ...(data.stats.eligible >= data.stats.target ? [4] : []),
      ]
    : [];
  const activeStep = [1, 2, 3, 4].find((s) => !completedSteps.includes(s)) ?? 4;

  const isVerified = Boolean(data?.whatsapp.contactVerifiedAt);
  const joinMessageText = data?.whatsapp.code
    ? data.whatsapp.prefilledMessage || `JOIN ${data.whatsapp.code}`
    : '';
  const handleSendJoinOnWhatsapp = async () => {
    if (!joinMessageText) return;
    try {
      await navigator.clipboard.writeText(joinMessageText);
      setCopyCodeBurst((k) => k + 1);
      showToast('JOIN code copied — send it in WhatsApp!');
    } catch {
      // Opening WhatsApp still pre-fills the message
    }
    window.open(
      `https://wa.me/?text=${encodeURIComponent(joinMessageText)}`,
      '_blank',
      'noopener,noreferrer',
    );
  };

  const whatsappVerificationCard = data ? (
    <section className="rf-glass-card p-5 flex flex-col gap-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="rf-sticker w-10 h-10">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </span>
          <h2 className="sv-h2 text-ink m-0">{t.dashboard.waTitle}</h2>
        </div>
        {data.whatsapp.contactVerifiedAt ? (
          <span className="sv-chip rf-shimmer-badge font-bold">{t.dashboard.statusContactVerified}</span>
        ) : data.participant.joinClaimedAt ? (
          <span className="sv-chip sv-chip--warning font-semibold">{t.dashboard.statusJoinPending}</span>
        ) : (
          <span className="sv-chip sv-chip--neutral font-semibold">{t.dashboard.statusActionRequired}</span>
        )}
      </div>

      <p className="sv-label text-ink-secondary m-0 leading-relaxed">
        {t.dashboard.waDisclosure}
      </p>

      <div className="flex flex-wrap items-center gap-2.5">
        <a
          href={
            data.whatsapp.whatsappChannelUrl ||
            'https://whatsapp.com/channel/0029VbEPSKyLo4hYaYtDBG31'
          }
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => void handleClaimJoin()}
          className="rf-glow-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-12 px-5 rounded-[var(--r-md)] sv-label font-bold no-underline"
        >
          <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Join WhatsApp Channel</span>
          <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        </a>
        {!data.participant.joinClaimedAt && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={claimingJoin}
            onClick={() => void handleClaimJoin()}
            className="min-h-11 border border-line w-full sm:w-auto"
          >
            {t.dashboard.iClickedJoin}
          </Button>
        )}
      </div>

      {data.whatsapp.code && !data.whatsapp.contactVerifiedAt && (
        <div className="rf-code-box flex flex-col gap-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="sv-micro text-ink-secondary font-bold uppercase">
              {t.dashboard.uniqueCodeLabel}
            </span>
            {data.whatsapp.expiresAt && (
              <span className="sv-micro text-ink-tertiary tabular-nums">
                {interpolate(t.dashboard.expiresPrefix, {
                  date: new Date(data.whatsapp.expiresAt).toLocaleDateString('en-IN'),
                })}
              </span>
            )}
          </div>
          <div className="sv-h1 text-ink font-bold tabular-nums tracking-wider break-words">
            {joinMessageText}
          </div>
          <ol className="m-0 pl-5 flex flex-col gap-1 sv-label text-ink-secondary leading-relaxed">
            <li>Join our WhatsApp Channel using the button above.</li>
            <li>
              Tap <strong className="text-ink">Send on WhatsApp</strong> or copy{' '}
              <strong className="text-ink">{joinMessageText}</strong> and send it from this WhatsApp number.
            </li>
            <li>
              Verification completes automatically once received.
            </li>
          </ol>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rf-burst-host w-full sm:w-auto">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleCopy(joinMessageText, t.dashboard.copiedCode, 'code')}
                className="min-h-12 w-full sm:w-auto"
              >
                {t.dashboard.copyCode}
              </Button>
              <ReferralSparkleBurst triggerKey={copyCodeBurst} />
            </span>
            <motion.button
              type="button"
              whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
              onClick={() => void handleSendJoinOnWhatsapp()}
              className="rf-glow-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-12 px-5 rounded-[var(--r-md)] sv-label font-bold cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Send on WhatsApp</span>
            </motion.button>
          </div>
          {!data.whatsapp.webhookConfigured && (
            <p className="sv-micro text-ink-tertiary m-0 leading-relaxed">
              {t.dashboard.webhookManualNote}
            </p>
          )}
        </div>
      )}

      {data.whatsapp.contactVerifiedAt && (
        <div
          className="p-3.5 rounded-[var(--r-md)] border border-line flex items-center gap-2.5"
          style={{ backgroundColor: 'var(--success-soft)' }}
        >
          <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
          <span className="sv-label text-ink tabular-nums">
            {interpolate(t.dashboard.contactVerifiedOn, {
              date: new Date(data.whatsapp.contactVerifiedAt).toLocaleString('en-IN'),
            })}
          </span>
        </div>
      )}
    </section>
  ) : null;

  const enterAnim = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 } };

  if (dashQuery.isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton variant="heading" className="w-64" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="p-4"><Skeleton variant="heading" /></Card>
          ))}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rf-glass-card p-6 sm:p-10">
        <EmptyState
          title={t.dashboard.loadErrorTitle}
          description={t.dashboard.loadErrorDesc}
          action={{ label: t.dashboard.retry, onClick: () => void dashQuery.refetch() }}
        />
      </div>
    );
  }

  return (
    <>
      <motion.div
        {...enterAnim}
        transition={{ type: 'spring', stiffness: 280, damping: 24 }}
        className="flex flex-col gap-6"
      >
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-1 min-w-0">
            <span className="sv-chip rf-shimmer-badge self-start font-bold inline-flex items-center gap-1.5 px-3 py-1">
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t.dashboard.badge}</span>
            </span>
            <h1 className="sv-h1 rf-shimmer-text m-0 break-words">
              {interpolate(t.dashboard.greeting, { name: data.participant.fullName })}
            </h1>
            <p className="sv-label text-ink-secondary m-0 tabular-nums">
              {data.campaign.title} · {interpolate(t.dashboard.phoneLabel, { last4: data.participant.phoneLast4 })}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<LogOut className="w-4 h-4" aria-hidden="true" />}
            onClick={() => void handleLogout()}
            className="self-start sm:self-auto min-h-11 border border-line"
          >
            {t.dashboard.signOut}
          </Button>
        </header>

        <ReferralStepChips activeStep={activeStep} completedSteps={completedSteps} />

        {/* First prominent block for unverified users: Join Channel + JOIN code + Copy + Send on WhatsApp */}
        {!isVerified && whatsappVerificationCard}

        {/* Animated Progress Ring + Count-Up Banner */}
        <section className="rf-stage relative">
          <div className="rf-glow-aura" aria-hidden="true" />
          <div className="rf-glow-card-wrap">
            <div className="rf-glow-card p-5 sm:p-7 flex flex-col sm:flex-row items-center gap-5 sm:gap-7">
              <div className="relative shrink-0" style={{ width: RING_SIZE, height: RING_SIZE }}>
                <svg
                  width={RING_SIZE}
                  height={RING_SIZE}
                  viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
                  className="-rotate-90"
                  aria-hidden="true"
                >
                  <circle
                    cx={RING_SIZE / 2}
                    cy={RING_SIZE / 2}
                    r={RING_RADIUS}
                    fill="none"
                    strokeWidth={RING_STROKE}
                    className="rf-ring-track"
                  />
                  <circle
                    cx={RING_SIZE / 2}
                    cy={RING_SIZE / 2}
                    r={RING_RADIUS}
                    fill="none"
                    strokeWidth={RING_STROKE}
                    strokeLinecap="round"
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={ringOffset}
                    className="rf-ring-fill"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="sv-h2 text-ink font-bold tabular-nums leading-none">
                    {pct}%
                  </span>
                  <span className="sv-micro text-ink-secondary tabular-nums mt-0.5 font-bold">
                    {animatedEligible}/{data.stats.target}
                  </span>
                </div>
              </div>

              <div className="flex-1 w-full min-w-0 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="sv-h2 text-ink m-0 tabular-nums">
                    {interpolate(t.dashboard.eligibleHeading, {
                      eligible: animatedEligible,
                      target: data.stats.target,
                    })}
                  </h2>
                  <span className="sv-chip rf-shimmer-badge tabular-nums font-bold">
                    {data.stats.remaining > 0
                      ? interpolate(t.dashboard.moreToGo, { count: data.stats.remaining })
                      : t.dashboard.targetReached}
                  </span>
                </div>
                <div
                  className="rf-progress-track"
                  role="progressbar"
                  aria-label={t.dashboard.progressAria}
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="rf-progress-fill" style={{ width: `${pct}%` }} />
                </div>
                <p className="sv-micro text-ink-secondary m-0 leading-relaxed">
                  {t.dashboard.progressNote}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Referral Link Card with Sparkle Burst on Copy */}
        <section className="rf-glass-card p-5 flex flex-col gap-3.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="sv-h2 text-ink m-0">{t.dashboard.linkTitle}</h2>
            {data.referralCode && (
              <span className="sv-chip sv-chip--info font-bold tabular-nums">
                {interpolate(t.dashboard.codeLabel, { code: data.referralCode })}
              </span>
            )}
          </div>
          <div className="p-3.5 rounded-[var(--r-md)] border border-line bg-canvas break-all sv-label text-ink min-w-0">
            {referralUrl || t.dashboard.generatingLink}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <motion.button
              type="button"
              whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
              onClick={() => void handleShare('whatsapp')}
              className="rf-glow-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-12 px-5 rounded-[var(--r-md)] sv-label font-bold cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t.dashboard.shareWhatsapp}</span>
            </motion.button>
            <Button
              type="button"
              variant="secondary"
              leftIcon={<Share2 className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleShare('native')}
              className="min-h-12 flex-1 sm:flex-initial"
            >
              {t.dashboard.nativeShare}
            </Button>
            <span className="rf-burst-host flex-1 sm:flex-initial">
              <Button
                type="button"
                variant="ghost"
                leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleCopy(referralUrl, t.dashboard.copiedLink, 'link')}
                className="min-h-12 border border-line w-full"
              >
                {t.dashboard.copyLink}
              </Button>
              <ReferralSparkleBurst triggerKey={copyLinkBurst} />
            </span>
          </div>
        </section>

        {/* Verified status card shown after link card once Contact Verified */}
        {isVerified && whatsappVerificationCard}

        {/* Stats Grid */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: t.dashboard.statVisits, value: data.stats.visits },
            { label: t.dashboard.statRegistrations, value: data.stats.registrations },
            { label: t.dashboard.statOtpVerified, value: data.stats.otpVerified },
            { label: t.dashboard.statContactVerified, value: data.stats.contactVerified },
            { label: t.dashboard.statJoinClaims, value: data.stats.joinClaims },
            { label: t.dashboard.statPending, value: data.stats.pending },
            { label: t.dashboard.statEligible, value: data.stats.eligible },
            { label: t.dashboard.statRejected, value: data.stats.rejected },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rf-glass-card rf-card-glow-hover p-4 flex flex-col gap-1 min-w-0"
            >
              <span className="sv-micro text-ink-secondary">{stat.label}</span>
              <span className="sv-h1 text-ink tabular-nums">{stat.value}</span>
            </div>
          ))}
        </section>

        {/* My Referrals */}
        <section className="flex flex-col gap-3">
          <h2 className="sv-h2 text-ink m-0">{t.dashboard.myReferralsTitle}</h2>
          {referralsQuery.isError ? (
            <div className="rf-glass-card p-6">
              <EmptyState
                title={t.dashboard.loadErrorTitle}
                description={t.dashboard.loadErrorDesc}
                action={{ label: t.dashboard.retry, onClick: () => void referralsQuery.refetch() }}
              />
            </div>
          ) : (referralsQuery.data?.items ?? []).length === 0 ? (
            <div className="rf-glass-card p-6">
              <EmptyState
                title={t.dashboard.noReferralsTitle}
                description={t.dashboard.noReferralsDesc}
              />
            </div>
          ) : (
            <>
              <div className="hidden md:block rf-glass-card overflow-hidden">
                <table className="sv-table w-full">
                  <thead>
                    <tr>
                      <th scope="col">{t.dashboard.colParticipant}</th>
                      <th scope="col">{t.dashboard.colPhone}</th>
                      <th scope="col">{t.dashboard.colStatus}</th>
                      <th scope="col">{t.dashboard.colNote}</th>
                      <th scope="col" className="text-right">{t.dashboard.colDate}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(referralsQuery.data?.items ?? []).map((row) => (
                      <tr key={row.id}>
                        <td className="font-medium text-ink">{row.maskedName}</td>
                        <td className="text-ink-secondary tabular-nums">{row.maskedPhone}</td>
                        <td>
                          <span className={statusChipClass(row.statusTone)}>{row.statusLabel}</span>
                        </td>
                        <td className="text-ink-secondary sv-micro">{row.reason || '—'}</td>
                        <td className="text-right text-ink-secondary tabular-nums">
                          {new Date(row.createdAt).toLocaleDateString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="md:hidden flex flex-col gap-2.5">
                {(referralsQuery.data?.items ?? []).map((row) => (
                  <div key={row.id} className="rf-glass-card p-4 flex flex-col gap-2 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="sv-label font-semibold text-ink break-words">{row.maskedName}</span>
                      <span className={statusChipClass(row.statusTone)}>{row.statusLabel}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 sv-micro text-ink-secondary tabular-nums">
                      <span>{row.maskedPhone}</span>
                      <span>{new Date(row.createdAt).toLocaleDateString('en-IN')}</span>
                    </div>
                    {row.reason && (
                      <span className="sv-micro text-danger break-words">{row.reason}</span>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Rewards preview */}
        <section className="rf-glass-card rf-card-glow-hover p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="rf-sticker rf-sticker--amber">
              <Gift className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="sv-h2 text-ink m-0">{t.dashboard.rewardStatusTitle}</h2>
              <p className="sv-label text-ink-secondary m-0 leading-relaxed">
                {t.dashboard.rewardStatusDesc}
              </p>
            </div>
          </div>
          <Link
            to="/referral/rewards"
            className="w-full sm:w-auto inline-flex items-center justify-center min-h-12 px-5 rounded-[var(--r-md)] border border-line bg-surface text-ink sv-label font-semibold no-underline shrink-0 rf-card-glow-hover"
          >
            {t.dashboard.viewRewards}
          </Link>
        </section>
      </motion.div>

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
