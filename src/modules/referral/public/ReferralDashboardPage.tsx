import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Gift,
  LogOut,
  MessageCircle,
  Share2,
  ShieldCheck,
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
import { ReferralPublicShell } from './ReferralSharedChrome';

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

export function ReferralDashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const hasToken = Boolean(getReferralSessionToken());
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');
  const [claimingJoin, setClaimingJoin] = useState(false);

  const dashQuery = useQuery({
    queryKey: ['referral', 'dashboard'],
    queryFn: fetchReferralDashboard,
    enabled: hasToken,
    retry: (count, err) => !(err instanceof ReferralApiError && err.status === 401) && count < 1,
  });

  const referralsQuery = useQuery({
    queryKey: ['referral', 'my-referrals'],
    queryFn: () => fetchMyReferrals(0, 50),
    enabled: hasToken && Boolean(dashQuery.data),
  });

  const showToast = (msg: string, tone: 'success' | 'danger' = 'success') => {
    setToastTone(tone);
    setToast(msg);
  };

  if (!hasToken || (dashQuery.error instanceof ReferralApiError && dashQuery.error.status === 401)) {
    return (
      <ReferralPublicShell>
        <EmptyState
          title="Sign in to view your referral dashboard"
          description="Register or sign in with your mobile number to get your personal referral link and track your progress."
          action={{ label: 'Participate / Sign In', onClick: () => navigate('/referral/register') }}
        />
      </ReferralPublicShell>
    );
  }

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied.`);
    } catch {
      showToast(`Could not copy ${label.toLowerCase()}.`, 'danger');
    }
  };

  const handleClaimJoin = async () => {
    setClaimingJoin(true);
    try {
      await claimChannelJoin();
      await queryClient.invalidateQueries({ queryKey: ['referral', 'dashboard'] });
      showToast('Channel join step recorded. Now send your unique verification code on WhatsApp.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update join step.', 'danger');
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

  const data = dashQuery.data;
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
      await handleCopy(shareText, 'Share message');
    }
  };

  const pct = data
    ? Math.min(100, Math.round((data.stats.eligible / Math.max(1, data.stats.target)) * 100))
    : 0;

  return (
    <ReferralPublicShell>
      {dashQuery.isLoading ? (
        <div className="flex flex-col gap-4" aria-busy="true">
          <Skeleton variant="heading" className="w-64" />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <Card key={i} className="p-4"><Skeleton variant="heading" /></Card>
            ))}
          </div>
        </div>
      ) : !data ? (
        <EmptyState
          title="Could not load dashboard"
          description="Please refresh or try again shortly."
          action={{ label: 'Retry', onClick: () => void dashQuery.refetch() }}
        />
      ) : (
        <div className="flex flex-col gap-6 sv-page-enter">
          <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h1 className="sv-h1 text-ink m-0">Hi, {data.participant.fullName}</h1>
              <p className="sv-label text-ink-secondary m-0">
                {data.campaign.title} · Phone ••••••{data.participant.phoneLast4}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              leftIcon={<LogOut className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleLogout()}
              className="self-start sm:self-auto min-h-11"
            >
              Sign out
            </Button>
          </header>

          {/* Progress Banner */}
          <Card className="p-5 sm:p-6 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="sv-h2 text-ink tabular-nums">
                {data.stats.eligible} / {data.stats.target} ELIGIBLE REFERRALS —{' '}
                {data.stats.remaining > 0 ? `${data.stats.remaining} MORE TO GO` : 'TARGET REACHED'}
              </span>
              <span className="sv-chip sv-chip--success tabular-nums">{pct}%</span>
            </div>
            <div className="rf-progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="rf-progress-fill" style={{ width: `${pct}%` }} />
            </div>
            <p className="sv-micro text-ink-secondary m-0">
              Rejected, duplicate, and unverified referrals do not count toward your target.
              Retention waiting period: {data.campaign.retentionDays} days.
            </p>
          </Card>

          {/* Share Link Card */}
          <Card className="p-5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="sv-h2 text-ink m-0">Your Personal Referral Link</h2>
              {data.referralCode && (
                <span className="sv-chip sv-chip--info font-semibold tabular-nums">
                  Code: {data.referralCode}
                </span>
              )}
            </div>
            <div className="p-3 rounded-[var(--r-sm)] border border-line bg-canvas break-all sv-label text-ink">
              {referralUrl || 'Generating link…'}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="primary"
                leftIcon={<MessageCircle className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleShare('whatsapp')}
                className="min-h-11"
              >
                Share on WhatsApp
              </Button>
              <Button
                type="button"
                variant="secondary"
                leftIcon={<Share2 className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleShare('native')}
                className="min-h-11"
              >
                Native Share
              </Button>
              <Button
                type="button"
                variant="ghost"
                leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleCopy(referralUrl, 'Referral link')}
                className="min-h-11 border border-line"
              >
                Copy Link
              </Button>
            </div>
          </Card>

          {/* WhatsApp Channel Join + Unique Verification Code (Honest: Contact Verified only) */}
          <Card className="p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
                <h2 className="sv-h2 text-ink m-0">WhatsApp Verification Step</h2>
              </div>
              {data.whatsapp.contactVerifiedAt ? (
                <span className="sv-chip sv-chip--success">Contact Verified</span>
              ) : data.participant.joinClaimedAt ? (
                <span className="sv-chip sv-chip--warning">Join Claimed — Code Pending</span>
              ) : (
                <span className="sv-chip sv-chip--neutral">Action Required</span>
              )}
            </div>

            <p className="sv-label text-ink-secondary m-0 leading-relaxed">
              This verifies that your unique code message was received from your registered WhatsApp
              number (<strong>Contact Verified</strong>). WhatsApp Channels do not provide a public
              API for automated membership checks.
            </p>

            {data.whatsapp.whatsappChannelUrl && (
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={data.whatsapp.whatsappChannelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => void handleClaimJoin()}
                  className="inline-flex items-center gap-2 min-h-11 px-4 rounded-[var(--r-md)] border border-line bg-surface text-ink sv-label font-semibold no-underline"
                >
                  <span>1. Join WhatsApp Channel</span>
                  <ExternalLink className="w-3.5 h-3.5 text-ink-tertiary" aria-hidden="true" />
                </a>
                {!data.participant.joinClaimedAt && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    loading={claimingJoin}
                    onClick={() => void handleClaimJoin()}
                    className="min-h-11 border border-line"
                  >
                    I clicked Join
                  </Button>
                )}
              </div>
            )}

            {data.whatsapp.code && !data.whatsapp.contactVerifiedAt && (
              <div className="rf-code-box flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="sv-micro text-ink-secondary font-semibold uppercase">
                    2. Your Unique Verification Code
                  </span>
                  {data.whatsapp.expiresAt && (
                    <span className="sv-micro text-ink-tertiary tabular-nums">
                      Expires {new Date(data.whatsapp.expiresAt).toLocaleDateString('en-IN')}
                    </span>
                  )}
                </div>
                <div className="sv-h1 text-ink font-bold tabular-nums tracking-wider">
                  {data.whatsapp.prefilledMessage || `JOIN ${data.whatsapp.code}`}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {data.whatsapp.clickToChatUrl ? (
                    <a
                      href={data.whatsapp.clickToChatUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 min-h-11 px-5 rounded-[var(--r-md)] bg-accent text-white sv-label font-semibold no-underline"
                    >
                      <MessageCircle className="w-4 h-4" aria-hidden="true" />
                      <span>Send Verification Code on WhatsApp</span>
                    </a>
                  ) : (
                    <span className="sv-micro text-warning">
                      Admin has not configured the WhatsApp verification business number yet. Copy
                      this code for manual review.
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                    onClick={() =>
                      void handleCopy(
                        data.whatsapp.prefilledMessage || `JOIN ${data.whatsapp.code}`,
                        'Verification message',
                      )
                    }
                    className="min-h-11"
                  >
                    Copy Code
                  </Button>
                </div>
                {!data.whatsapp.webhookConfigured && (
                  <p className="sv-micro text-ink-tertiary m-0">
                    Automatic webhook processing is not configured yet — once you send the code, an
                    administrator can review and mark Contact Verified.
                  </p>
                )}
              </div>
            )}

            {data.whatsapp.contactVerifiedAt && (
              <div
                className="p-3 rounded-[var(--r-sm)] border border-line flex items-center gap-2"
                style={{ backgroundColor: 'var(--success-soft)' }}
              >
                <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                <span className="sv-label text-ink tabular-nums">
                  Contact Verified on {new Date(data.whatsapp.contactVerifiedAt).toLocaleString('en-IN')}
                </span>
              </div>
            )}
          </Card>

          {/* Stats Grid */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Link Visits', value: data.stats.visits },
              { label: 'Registrations', value: data.stats.registrations },
              { label: 'OTP Verified', value: data.stats.otpVerified },
              { label: 'Contact Verified', value: data.stats.contactVerified },
              { label: 'Join Claims', value: data.stats.joinClaims },
              { label: 'Pending Review', value: data.stats.pending },
              { label: 'Eligible', value: data.stats.eligible },
              { label: 'Rejected', value: data.stats.rejected },
            ].map((stat) => (
              <Card key={stat.label} className="p-4 flex flex-col gap-1">
                <span className="sv-micro text-ink-secondary">{stat.label}</span>
                <span className="sv-h1 text-ink tabular-nums">{stat.value}</span>
              </Card>
            ))}
          </section>

          {/* My Referrals (masked identity only) */}
          <section className="flex flex-col gap-3">
            <h2 className="sv-h2 text-ink m-0">My Referrals</h2>
            {(referralsQuery.data?.items ?? []).length === 0 ? (
              <EmptyState
                title="No referrals recorded yet"
                description="Share your personal link above to invite friends."
              />
            ) : (
              <>
                <div className="hidden md:block rf-card-surface overflow-hidden">
                  <table className="sv-table w-full">
                    <thead>
                      <tr>
                        <th scope="col">Participant</th>
                        <th scope="col">Phone</th>
                        <th scope="col">Status</th>
                        <th scope="col">Note</th>
                        <th scope="col" className="text-right">Date</th>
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
                <div className="md:hidden flex flex-col gap-2">
                  {(referralsQuery.data?.items ?? []).map((row) => (
                    <Card key={row.id} className="p-4 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="sv-label font-semibold text-ink">{row.maskedName}</span>
                        <span className={statusChipClass(row.statusTone)}>{row.statusLabel}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 sv-micro text-ink-secondary tabular-nums">
                        <span>{row.maskedPhone}</span>
                        <span>{new Date(row.createdAt).toLocaleDateString('en-IN')}</span>
                      </div>
                      {row.reason && (
                        <span className="sv-micro text-danger">{row.reason}</span>
                      )}
                    </Card>
                  ))}
                </div>
              </>
            )}
          </section>

          {/* Rewards preview */}
          <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Gift className="w-6 h-6 text-accent shrink-0" aria-hidden="true" />
              <div>
                <h2 className="sv-h2 text-ink m-0">Reward Status</h2>
                <p className="sv-label text-ink-secondary m-0">
                  Manual admin approval is required before any reward is dispatched.
                </p>
              </div>
            </div>
            <Link
              to="/referral/rewards"
              className="inline-flex items-center justify-center min-h-11 px-4 rounded-[var(--r-md)] border border-line bg-surface text-ink sv-label font-semibold no-underline shrink-0"
            >
              View Rewards
            </Link>
          </Card>
        </div>
      )}

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </ReferralPublicShell>
  );
}
