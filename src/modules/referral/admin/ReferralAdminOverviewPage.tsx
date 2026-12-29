import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { Card, EmptyState, Skeleton } from '../../../components/ui';
import {
  fetchAdminReferralAuditLogs,
  fetchAdminReferralOverview,
} from '../../../lib/referralApi';
import { ReferralAdminShell } from './ReferralAdminShell';

export function ReferralAdminOverviewPage() {
  const overviewQuery = useQuery({
    queryKey: ['referral', 'admin', 'overview'],
    queryFn: fetchAdminReferralOverview,
  });
  const logsQuery = useQuery({
    queryKey: ['referral', 'admin', 'audit-logs'],
    queryFn: () => fetchAdminReferralAuditLogs(0, 15),
  });

  const data = overviewQuery.data;

  return (
    <ReferralAdminShell
      title="Referral Overview"
      subtitle="Isolated WhatsApp referral campaign metrics, verification status, and audit trail."
    >
      {overviewQuery.isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="p-4"><Skeleton variant="heading" /></Card>
          ))}
        </div>
      ) : !data ? (
        <EmptyState
          title="Could not load referral overview"
          description="Check admin session and API connectivity."
          action={{ label: 'Retry', onClick: () => void overviewQuery.refetch() }}
        />
      ) : (
        <>
          {/* Integration Readiness Status (Honest disclosure) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Card className="p-4 flex items-start gap-3">
              {data.whatsappWebhook.configured ? (
                <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="flex flex-col gap-1 min-w-0">
                <span className="sv-label font-semibold text-ink">WhatsApp Verification Webhook</span>
                <span className="sv-micro text-ink-secondary">{data.whatsappWebhook.label}</span>
              </div>
            </Card>
            <Card className="p-4 flex items-start gap-3">
              <Info className="w-5 h-5 text-info shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex flex-col gap-1 min-w-0">
                <span className="sv-label font-semibold text-ink">OTP Delivery Channels</span>
                <span className="sv-micro text-ink-secondary">
                  Email (Resend): {data.otpProvider.emailResendConfigured ? 'Configured' : 'Missing'} · SMS Gateway:{' '}
                  {data.otpProvider.smsProviderConfigured
                    ? data.otpProvider.configuredSmsProvider
                    : 'Not configured yet (email OTP active)'}
                </span>
              </div>
            </Card>
          </div>

          {/* KPI Cards */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Active Campaigns', value: data.metrics.activeCampaigns, to: '/admin/referrals/campaigns' },
              { label: 'Participants', value: data.metrics.participants, to: '/admin/referrals/participants' },
              { label: 'Contact Verified', value: data.metrics.contactVerified, to: '/admin/referrals/participants' },
              { label: 'Total Referrals', value: data.metrics.referrals, to: '/admin/referrals/fraud' },
              { label: 'Fraud Review Queue', value: data.metrics.fraudReviewQueue, to: '/admin/referrals/fraud' },
              { label: 'Eligible Referrals', value: data.metrics.eligibleReferrals, to: '/admin/referrals/participants' },
              { label: 'Pending Claims', value: data.metrics.pendingRewardClaims, to: '/admin/referrals/rewards' },
              { label: 'Total Campaigns', value: data.metrics.campaigns, to: '/admin/referrals/campaigns' },
            ].map((kpi) => (
              <Link key={kpi.label} to={kpi.to} className="no-underline">
                <Card className="p-4 flex flex-col gap-1 h-full">
                  <span className="sv-micro text-ink-secondary">{kpi.label}</span>
                  <span className="sv-h1 text-ink tabular-nums">{kpi.value}</span>
                </Card>
              </Link>
            ))}
          </section>

          {/* Recent Admin Audit Log */}
          <section className="flex flex-col gap-3">
            <h2 className="sv-h2 text-ink m-0">Recent Admin Audit Log</h2>
            {(logsQuery.data?.items ?? []).length === 0 ? (
              <EmptyState
                title="No referral admin actions logged yet"
                description="Campaign updates, manual contact verifications, fraud reviews, and reward approvals appear here."
              />
            ) : (
              <Card className="p-4 flex flex-col gap-2">
                {(logsQuery.data?.items ?? []).map((log) => (
                  <div
                    key={String(log.id)}
                    className="py-2 border-b border-line last:border-b-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                  >
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="sv-label font-medium text-ink">{String(log.summary ?? '')}</span>
                      <span className="sv-micro text-ink-tertiary">
                        {String(log.action ?? '')} · {String(log.adminEmail ?? 'admin')}
                      </span>
                    </div>
                    <span className="sv-micro text-ink-secondary tabular-nums shrink-0">
                      {log.createdAt ? new Date(String(log.createdAt)).toLocaleString('en-IN') : ''}
                    </span>
                  </div>
                ))}
              </Card>
            )}
          </section>
        </>
      )}
    </ReferralAdminShell>
  );
}
