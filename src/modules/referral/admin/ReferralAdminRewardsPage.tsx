import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BottomSheet, Button, Card, EmptyState, Input, Toast } from '../../../components/ui';
import {
  approveAdminReferralReward,
  dispatchAdminReferralReward,
  fetchAdminReferralRewards,
} from '../../../lib/referralApi';
import { ReferralAdminShell } from './ReferralAdminShell';

export function ReferralAdminRewardsPage() {
  const queryClient = useQueryClient();
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');
  const [dispatchTarget, setDispatchTarget] = useState<{ claimId: string; status: 'DISPATCHED' | 'DELIVERED' } | null>(null);
  const [courierName, setCourierName] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [trackingUrl, setTrackingUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const [manualCampaignId, setManualCampaignId] = useState('');
  const [manualRewardId, setManualRewardId] = useState('');
  const [manualParticipantId, setManualParticipantId] = useState('');

  const query = useQuery({
    queryKey: ['referral', 'admin', 'rewards'],
    queryFn: fetchAdminReferralRewards,
  });

  const showToast = (msg: string, tone: 'success' | 'danger' = 'success') => {
    setToastTone(tone);
    setToast(msg);
  };

  const handleManualApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await approveAdminReferralReward({
        campaignId: manualCampaignId.trim(),
        rewardId: manualRewardId.trim(),
        participantId: manualParticipantId.trim(),
        decision: 'APPROVE',
      });
      await queryClient.invalidateQueries({ queryKey: ['referral', 'admin'] });
      showToast('Reward claim approved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Approval failed.', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleDispatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchTarget) return;
    setBusy(true);
    try {
      await dispatchAdminReferralReward({
        claimId: dispatchTarget.claimId,
        status: dispatchTarget.status,
        courierName: courierName.trim() || undefined,
        trackingNumber: trackingNumber.trim() || undefined,
        trackingUrl: trackingUrl.trim() || undefined,
      });
      setDispatchTarget(null);
      setCourierName('');
      setTrackingNumber('');
      setTrackingUrl('');
      await queryClient.invalidateQueries({ queryKey: ['referral', 'admin'] });
      showToast(`Reward marked ${dispatchTarget.status}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Dispatch update failed.', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const rewards = query.data?.rewards ?? [];
  const claims = query.data?.claims ?? [];

  return (
    <ReferralAdminShell
      title="Rewards & Dispatch"
      subtitle="Manual admin approval is strictly required before dispatching any reward."
    >
      <Card className="p-5 flex flex-col gap-3">
        <h2 className="sv-h2 text-ink m-0">Approve Reward Claim (Manual Gate)</h2>
        <form onSubmit={handleManualApprove} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <Input label="Campaign ID" value={manualCampaignId} onChange={(e) => setManualCampaignId(e.target.value)} required />
          <Input label="Reward ID" value={manualRewardId} onChange={(e) => setManualRewardId(e.target.value)} required />
          <Input label="Participant ID" value={manualParticipantId} onChange={(e) => setManualParticipantId(e.target.value)} required />
          <Button type="submit" variant="primary" loading={busy} className="min-h-11">
            Approve Claim
          </Button>
        </form>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="sv-h2 text-ink m-0">Configured Rewards ({rewards.length})</h2>
        {rewards.length === 0 ? (
          <EmptyState
            title="No rewards configured yet"
            description="Add rewards from the Campaigns tab."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {rewards.map((rw) => (
              <Card key={String(rw.id)} className="p-4 flex flex-col gap-1">
                <span className="sv-body font-semibold text-ink">{String(rw.title)}</span>
                <span className="sv-micro text-ink-secondary tabular-nums">
                  Required: {String(rw.requiredEligible)} eligible · Stock: {String(rw.stock)}
                </span>
                <span className="sv-micro text-ink-tertiary break-all">
                  Reward ID: {String(rw.id)}
                </span>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="sv-h2 text-ink m-0">Reward Claims ({claims.length})</h2>
        {claims.length === 0 ? (
          <EmptyState
            title="No reward claims yet"
            description="Approved reward claims appear here ready for courier dispatch and tracking."
          />
        ) : (
          <div className="flex flex-col gap-3">
            {claims.map((c) => {
              const part = c.participant as { fullName?: string; phoneLast4?: string } | undefined;
              const rw = c.reward as { title?: string } | undefined;
              const delivery = c.delivery as { courierName?: string; trackingNumber?: string; status?: string } | null;
              return (
                <Card key={String(c.id)} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="sv-body font-semibold text-ink">{rw?.title || 'Reward'}</span>
                      <span className="sv-chip sv-chip--success">{String(c.status)}</span>
                    </div>
                    <span className="sv-micro text-ink-secondary">
                      {part?.fullName || 'Participant'} (••••{part?.phoneLast4 || '----'}) · Eligible snapshot:{' '}
                      {String(c.eligibleCountSnap)}
                    </span>
                    {delivery?.trackingNumber && (
                      <span className="sv-micro text-ink-tertiary">
                        {delivery.courierName || 'Courier'} · {delivery.trackingNumber} ({delivery.status})
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setDispatchTarget({ claimId: String(c.id), status: 'DISPATCHED' })}
                      className="min-h-11"
                    >
                      Mark Dispatched
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => setDispatchTarget({ claimId: String(c.id), status: 'DELIVERED' })}
                      className="min-h-11"
                    >
                      Mark Delivered
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <BottomSheet
        open={Boolean(dispatchTarget)}
        onClose={() => setDispatchTarget(null)}
        title={`Update Delivery (${dispatchTarget?.status || ''})`}
        variant="modal"
      >
        {dispatchTarget && (
          <form onSubmit={handleDispatchSubmit} className="flex flex-col gap-3">
            <Input label="Courier Name" value={courierName} onChange={(e) => setCourierName(e.target.value)} />
            <Input label="Tracking Number" value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} />
            <Input label="Tracking URL (optional)" value={trackingUrl} onChange={(e) => setTrackingUrl(e.target.value)} />
            <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>
              Save {dispatchTarget.status}
            </Button>
          </form>
        )}
      </BottomSheet>

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </ReferralAdminShell>
  );
}
