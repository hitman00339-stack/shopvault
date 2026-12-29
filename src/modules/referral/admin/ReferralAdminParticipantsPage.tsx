import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { BottomSheet, Button, Card, EmptyState, Input, Toast } from '../../../components/ui';
import {
  fetchAdminReferralParticipants,
  manualContactVerifyParticipant,
  suspendAdminParticipant,
} from '../../../lib/referralApi';
import { ReferralAdminShell } from './ReferralAdminShell';

export function ReferralAdminParticipantsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');
  const [verifyTarget, setVerifyTarget] = useState<{ id: string; name: string } | null>(null);
  const [verifyNote, setVerifyNote] = useState('');
  const [busy, setBusy] = useState(false);

  const query = useQuery({
    queryKey: ['referral', 'admin', 'participants', search],
    queryFn: () => fetchAdminReferralParticipants({ q: search.trim() || undefined, limit: 50 }),
  });

  const showToast = (msg: string, tone: 'success' | 'danger' = 'success') => {
    setToastTone(tone);
    setToast(msg);
  };

  const handleManualVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTarget) return;
    setBusy(true);
    try {
      await manualContactVerifyParticipant(verifyTarget.id, verifyNote.trim());
      setVerifyTarget(null);
      setVerifyNote('');
      await queryClient.invalidateQueries({ queryKey: ['referral', 'admin'] });
      showToast('Marked Contact Verified (manual admin review logged).');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Verification failed.', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleSuspend = async (id: string, nextSuspended: boolean) => {
    try {
      await suspendAdminParticipant(id, nextSuspended);
      await queryClient.invalidateQueries({ queryKey: ['referral', 'admin'] });
      showToast(nextSuspended ? 'Participant suspended.' : 'Participant restored.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.', 'danger');
    }
  };

  const items = query.data?.items ?? [];

  return (
    <ReferralAdminShell
      title="Participants"
      subtitle="Search participants, manually mark Contact Verified (when webhook isn't configured), or suspend accounts."
    >
      <div className="max-w-md">
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, last 4 phone, referral code, WA code"
          leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
        />
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="No participants found"
          description="Participants appear here after completing OTP registration."
        />
      ) : (
        <>
          <div className="hidden md:block rf-card-surface overflow-x-auto">
            <table className="sv-table w-full">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Phone</th>
                  <th scope="col">Code / WA Code</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="text-right">Referrals</th>
                  <th scope="col" className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr key={String(p.id)}>
                    <td className="font-medium text-ink">{String(p.fullName)}</td>
                    <td className="text-ink-secondary tabular-nums">{String(p.maskedPhone)}</td>
                    <td className="text-ink-secondary tabular-nums sv-micro">
                      {String(p.referralCode || '—')} / {String(p.whatsappVerifyCode || '—')}
                    </td>
                    <td>
                      <span className={`sv-chip ${p.isSuspended ? 'sv-chip--danger' : p.contactVerifiedAt ? 'sv-chip--success' : 'sv-chip--warning'}`}>
                        {p.isSuspended ? 'Suspended' : p.contactVerifiedAt ? 'Contact Verified' : String(p.status)}
                      </span>
                    </td>
                    <td className="text-right tabular-nums text-ink">{String(p.referralsGivenCount ?? 0)}</td>
                    <td className="text-right">
                      <div className="inline-flex items-center gap-2">
                        {!p.contactVerifiedAt && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => setVerifyTarget({ id: String(p.id), name: String(p.fullName) })}
                          >
                            Mark Contact Verified
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleSuspend(String(p.id), !p.isSuspended)}
                        >
                          {p.isSuspended ? 'Restore' : 'Suspend'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="md:hidden flex flex-col gap-2">
            {items.map((p) => (
              <Card key={String(p.id)} className="p-4 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-label font-semibold text-ink">{String(p.fullName)}</span>
                  <span className={`sv-chip ${p.isSuspended ? 'sv-chip--danger' : p.contactVerifiedAt ? 'sv-chip--success' : 'sv-chip--warning'}`}>
                    {p.isSuspended ? 'Suspended' : p.contactVerifiedAt ? 'Contact Verified' : String(p.status)}
                  </span>
                </div>
                <span className="sv-micro text-ink-secondary tabular-nums">
                  {String(p.maskedPhone)} · Ref: {String(p.referralCode || '—')} · WA: {String(p.whatsappVerifyCode || '—')}
                </span>
                <div className="flex flex-wrap gap-2 pt-1">
                  {!p.contactVerifiedAt && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setVerifyTarget({ id: String(p.id), name: String(p.fullName) })}
                      className="min-h-11"
                    >
                      Mark Contact Verified
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleSuspend(String(p.id), !p.isSuspended)}
                    className="min-h-11 border border-line"
                  >
                    {p.isSuspended ? 'Restore' : 'Suspend'}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      <BottomSheet
        open={Boolean(verifyTarget)}
        onClose={() => setVerifyTarget(null)}
        title="Manual Contact Verification"
        variant="modal"
      >
        {verifyTarget && (
          <form onSubmit={handleManualVerify} className="flex flex-col gap-4">
            <p className="sv-label text-ink-secondary m-0">
              Confirm you received the WhatsApp unique verification code message from{' '}
              <strong>{verifyTarget.name}</strong>. This marks <strong>Contact Verified</strong>{' '}
              (never Channel Membership Verified) and logs your note in the audit trail.
            </p>
            <Input
              label="Mandatory Admin Note"
              value={verifyNote}
              onChange={(e) => setVerifyNote(e.target.value)}
              placeholder="e.g. Verified JOIN QTR-82941 received in WhatsApp inbox"
              required
            />
            <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>
              Confirm Contact Verified
            </Button>
          </form>
        )}
      </BottomSheet>

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </ReferralAdminShell>
  );
}
