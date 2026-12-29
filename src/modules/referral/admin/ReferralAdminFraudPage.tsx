import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BottomSheet, Button, Card, EmptyState, Input, Toast } from '../../../components/ui';
import { fetchAdminReferralFraud, submitAdminFraudReview } from '../../../lib/referralApi';
import { ReferralAdminShell } from './ReferralAdminShell';

export function ReferralAdminFraudPage() {
  const queryClient = useQueryClient();
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');
  const [reviewTarget, setReviewTarget] = useState<{ id: string; decision: string; label: string } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const query = useQuery({
    queryKey: ['referral', 'admin', 'fraud'],
    queryFn: () => fetchAdminReferralFraud(),
  });

  const showToast = (msg: string, tone: 'success' | 'danger' = 'success') => {
    setToastTone(tone);
    setToast(msg);
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setBusy(true);
    try {
      await submitAdminFraudReview({
        referralId: reviewTarget.id,
        decision: reviewTarget.decision,
        note: note.trim(),
      });
      setReviewTarget(null);
      setNote('');
      await queryClient.invalidateQueries({ queryKey: ['referral', 'admin'] });
      showToast('Review decision logged.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Review update failed.', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const items = query.data?.items ?? [];

  return (
    <ReferralAdminShell
      title="Fraud & Review Centre"
      subtitle="Multi-signal review queue. Shared Wi-Fi / hostel devices are review flags only — every decision requires a logged note."
    >
      {items.length === 0 ? (
        <EmptyState
          title="Fraud review queue is clear"
          description="Flagged referrals and records scoring 20+ appear here for human review."
        />
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((r) => {
            const flags = (r.fraudFlags as Array<{ id: string; signalCode: string; weight: number; summary: string }>) ?? [];
            const referrer = r.referrer as { fullName?: string; phoneLast4?: string } | undefined;
            const referred = r.referred as { fullName?: string; phoneLast4?: string } | undefined;
            return (
              <Card key={String(r.id)} className="p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <span className="sv-body font-semibold text-ink">
                      {referred?.fullName || 'Referred'} (••••{referred?.phoneLast4 || '----'}) invited by{' '}
                      {referrer?.fullName || 'Referrer'}
                    </span>
                    <span className="sv-micro text-ink-secondary">
                      State: {String(r.state)} · Category: {String(r.fraudCategory)}
                    </span>
                  </div>
                  <span
                    className={`sv-chip tabular-nums font-bold ${
                      Number(r.fraudScore) >= 80
                        ? 'sv-chip--danger'
                        : Number(r.fraudScore) >= 50
                          ? 'sv-chip--warning'
                          : 'sv-chip--info'
                    }`}
                  >
                    Score: {String(r.fraudScore)}
                  </span>
                </div>

                {flags.length > 0 && (
                  <div className="flex flex-col gap-1 p-3 rounded-[var(--r-sm)] bg-canvas border border-line">
                    {flags.map((f) => (
                      <span key={f.id} className="sv-micro text-ink-secondary">
                        <strong>{f.signalCode}</strong> (+{f.weight}): {f.summary}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {[
                    { decision: 'APPROVE', label: 'Pass Fraud', variant: 'secondary' as const },
                    { decision: 'CONTACT_VERIFY_MANUAL', label: 'Contact Verified', variant: 'secondary' as const },
                    { decision: 'RETENTION_VERIFY_MANUAL', label: 'Retention Done', variant: 'secondary' as const },
                    { decision: 'MARK_ELIGIBLE', label: 'Mark Eligible', variant: 'primary' as const },
                    { decision: 'REJECT', label: 'Reject', variant: 'danger' as const },
                  ].map((act) => (
                    <Button
                      key={act.decision}
                      type="button"
                      variant={act.variant}
                      size="sm"
                      onClick={() => setReviewTarget({ id: String(r.id), decision: act.decision, label: act.label })}
                      className="min-h-11"
                    >
                      {act.label}
                    </Button>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <BottomSheet
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title={reviewTarget?.label || 'Fraud Review Decision'}
        variant="modal"
      >
        {reviewTarget && (
          <form onSubmit={handleSubmitReview} className="flex flex-col gap-4">
            <Input
              label="Mandatory Audit Note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Explain why you made this decision"
              required
            />
            <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>
              Confirm {reviewTarget.label}
            </Button>
          </form>
        )}
      </BottomSheet>

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </ReferralAdminShell>
  );
}
