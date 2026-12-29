import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { BottomSheet, Button, Card, EmptyState, Input, Toast } from '../../../components/ui';
import {
  addAdminCampaignProduct,
  addAdminCampaignReward,
  deleteReferralCampaign,
  fetchAdminReferralCampaigns,
  ReferralApiError,
  saveAdminReferralCampaign,
} from '../../../lib/referralApi';
import { ReferralAdminShell } from './ReferralAdminShell';

export function ReferralAdminCampaignsPage() {
  const queryClient = useQueryClient();
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('INVITE 20 GENUINE PEOPLE AND WIN A PRODUCT!');
  const [slug, setSlug] = useState('invite-20-win');
  const [heroHeadline, setHeroHeadline] = useState('INVITE 20. WIN REWARDS.');
  const [heroSubtitle, setHeroSubtitle] = useState(
    'Invite 20 genuine friends, complete WhatsApp code verification, and qualify after the retention period.',
  );
  const [status, setStatus] = useState('ACTIVE');
  const [targetReferrals, setTargetReferrals] = useState('20');
  const [retentionDays, setRetentionDays] = useState('7');
  const [maxWinners, setMaxWinners] = useState('');
  const [whatsappChannelUrl, setWhatsappChannelUrl] = useState('');
  const [whatsappVerifyNumber, setWhatsappVerifyNumber] = useState('');
  const [supportContact, setSupportContact] = useState('');
  const [description, setDescription] = useState('');
  const [rulesText, setRulesText] = useState('');

  // Quick add product/reward for selected campaign
  const [itemCampaignId, setItemCampaignId] = useState('');
  const [itemTitle, setItemTitle] = useState('');
  const [itemImageUrl, setItemImageUrl] = useState('');
  const [itemStock, setItemStock] = useState('10');
  const [itemReqEligible, setItemReqEligible] = useState('20');

  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteConflictMsg, setDeleteConflictMsg] = useState<string | null>(null);
  const [confirmForceDelete, setConfirmForceDelete] = useState(false);

  const query = useQuery({
    queryKey: ['referral', 'admin', 'campaigns'],
    queryFn: fetchAdminReferralCampaigns,
  });

  const showToast = (msg: string, tone: 'success' | 'danger' = 'success') => {
    setToastTone(tone);
    setToast(msg);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveAdminReferralCampaign({
        ...(editingId ? { id: editingId } : {}),
        title,
        slug,
        heroHeadline,
        heroSubtitle,
        status,
        targetReferrals: Number(targetReferrals) || 20,
        retentionDays: Number(retentionDays) || 7,
        maxWinners: maxWinners.trim() ? Number(maxWinners) : null,
        whatsappChannelUrl,
        whatsappVerifyNumber,
        supportContact,
        description,
        rulesText,
      });
      setEditingId(null);
      await queryClient.invalidateQueries({ queryKey: ['referral'] });
      showToast('Campaign saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save campaign.', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const loadIntoForm = (c: Record<string, unknown>) => {
    setEditingId(String(c.id ?? ''));
    setTitle(String(c.title ?? ''));
    setSlug(String(c.slug ?? ''));
    setHeroHeadline(String(c.heroHeadline ?? ''));
    setHeroSubtitle(String(c.heroSubtitle ?? ''));
    setStatus(String(c.status ?? 'ACTIVE'));
    setTargetReferrals(String(c.targetReferrals ?? 20));
    setRetentionDays(String(c.retentionDays ?? 7));
    setMaxWinners(c.maxWinners ? String(c.maxWinners) : '');
    setWhatsappChannelUrl(String(c.whatsappChannelUrl ?? ''));
    setWhatsappVerifyNumber(String(c.whatsappVerifyNumber ?? ''));
    setSupportContact(String(c.supportContact ?? ''));
    setDescription(String(c.description ?? ''));
    setRulesText(String(c.rulesText ?? ''));
    setItemCampaignId(String(c.id ?? ''));
  };

  const openDeleteModal = (c: Record<string, unknown>) => {
    setDeleteTarget(c);
    setDeleteConflictMsg(null);
    setConfirmForceDelete(false);
  };

  const closeDeleteModal = () => {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteConflictMsg(null);
    setConfirmForceDelete(false);
  };

  const handleConfirmDelete = async (force: boolean) => {
    if (!deleteTarget) return;
    const id = String(deleteTarget.id ?? '');
    if (!id) return;
    setDeleting(true);
    try {
      const res = await deleteReferralCampaign(id, { force });
      if (editingId === id) setEditingId(null);
      if (itemCampaignId === id) setItemCampaignId('');
      await queryClient.invalidateQueries({ queryKey: ['referral'] });
      setDeleteTarget(null);
      setDeleteConflictMsg(null);
      setConfirmForceDelete(false);
      showToast(res.message || 'Campaign deleted.');
    } catch (err) {
      if (err instanceof ReferralApiError && err.status === 409) {
        setDeleteConflictMsg(err.message);
        setConfirmForceDelete(true);
      } else {
        showToast(
          err instanceof Error ? err.message : 'Failed to delete campaign.',
          'danger',
        );
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleAddProductAndReward = async (kind: 'product' | 'reward') => {
    if (!itemCampaignId || !itemTitle.trim()) {
      showToast('Select a campaign and enter a title.', 'danger');
      return;
    }
    try {
      if (kind === 'product') {
        await addAdminCampaignProduct(itemCampaignId, {
          title: itemTitle.trim(),
          imageUrl: itemImageUrl.trim() || undefined,
          stock: Number(itemStock) || 0,
        });
      } else {
        await addAdminCampaignReward(itemCampaignId, {
          title: itemTitle.trim(),
          imageUrl: itemImageUrl.trim() || undefined,
          stock: Number(itemStock) || 0,
          requiredEligible: Number(itemReqEligible) || 20,
        });
      }
      setItemTitle('');
      setItemImageUrl('');
      await queryClient.invalidateQueries({ queryKey: ['referral'] });
      showToast(`${kind === 'product' ? 'Showcase product' : 'Reward'} added.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save item.', 'danger');
    }
  };

  const campaigns = query.data?.campaigns ?? [];

  return (
    <ReferralAdminShell
      title="Campaign Management"
      subtitle="Create, edit, pause, or close campaigns, WhatsApp channel URLs, verify number, targets, and rewards."
    >
      <Card className="p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="sv-h2 text-ink m-0">
            {editingId ? 'Edit Campaign' : 'Create Campaign'}
          </h2>
          {editingId && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditingId(null)}>
              New Campaign
            </Button>
          )}
        </div>
        <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input label="Campaign Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <Input label="Slug (unique)" value={slug} onChange={(e) => setSlug(e.target.value)} required />
          <Input label="Hero Headline" value={heroHeadline} onChange={(e) => setHeroHeadline(e.target.value)} />
          <Input label="Hero Subtitle" value={heroSubtitle} onChange={(e) => setHeroSubtitle(e.target.value)} />
          <Input type="number" label="Target Referrals" value={targetReferrals} onChange={(e) => setTargetReferrals(e.target.value)} />
          <Input type="number" label="Retention Days" value={retentionDays} onChange={(e) => setRetentionDays(e.target.value)} />
          <Input type="number" label="Max Winners (optional)" value={maxWinners} onChange={(e) => setMaxWinners(e.target.value)} />
          <div className="flex flex-col gap-1">
            <label className="sv-label text-ink-secondary font-medium">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="min-h-11 px-3 rounded-[var(--r-sm)] border border-line bg-surface text-ink sv-body"
            >
              <option value="DRAFT">DRAFT</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="PAUSED">PAUSED</option>
              <option value="CLOSED">CLOSED</option>
            </select>
          </div>
          <Input label="WhatsApp Channel URL" value={whatsappChannelUrl} onChange={(e) => setWhatsappChannelUrl(e.target.value)} placeholder="https://whatsapp.com/channel/..." />
          <Input label="WhatsApp Verify Business Number" value={whatsappVerifyNumber} onChange={(e) => setWhatsappVerifyNumber(e.target.value)} placeholder="9198XXXXXXXX" />
          <Input label="Support Contact" value={supportContact} onChange={(e) => setSupportContact(e.target.value)} placeholder="email or WhatsApp" />
          <Input label="Campaign Description" value={description} onChange={(e) => setDescription(e.target.value)} />
          <div className="md:col-span-2">
            <Input label="Rules & Eligibility Text" value={rulesText} onChange={(e) => setRulesText(e.target.value)} />
          </div>
          <div className="md:col-span-2 pt-1">
            <Button type="submit" variant="primary" loading={saving} className="min-h-11">
              {editingId ? 'Update Campaign' : 'Create Campaign'}
            </Button>
          </div>
        </form>
      </Card>

      {campaigns.length > 0 && (
        <Card className="p-5 flex flex-col gap-3">
          <h2 className="sv-h2 text-ink m-0">Add Reward / Showcase Product</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <select
              value={itemCampaignId || String(campaigns[0].id ?? '')}
              onChange={(e) => setItemCampaignId(e.target.value)}
              className="min-h-11 px-3 rounded-[var(--r-sm)] border border-line bg-surface text-ink sv-body"
            >
              {campaigns.map((c) => (
                <option key={String(c.id)} value={String(c.id)}>
                  {String(c.title)}
                </option>
              ))}
            </select>
            <Input placeholder="Product / Reward title" value={itemTitle} onChange={(e) => setItemTitle(e.target.value)} />
            <Input placeholder="Image URL (optional)" value={itemImageUrl} onChange={(e) => setItemImageUrl(e.target.value)} />
            <div className="flex gap-2">
              <Input type="number" placeholder="Stock" value={itemStock} onChange={(e) => setItemStock(e.target.value)} />
              <Input type="number" placeholder="Req" value={itemReqEligible} onChange={(e) => setItemReqEligible(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (!itemCampaignId && campaigns[0]) setItemCampaignId(String(campaigns[0].id));
                void handleAddProductAndReward('product');
              }}
            >
              Add Showcase Product
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                if (!itemCampaignId && campaigns[0]) setItemCampaignId(String(campaigns[0].id));
                void handleAddProductAndReward('reward');
              }}
            >
              Add Eligible Reward
            </Button>
          </div>
        </Card>
      )}

      {campaigns.length === 0 ? (
        <EmptyState
          title="No referral campaigns created yet"
          description="Use the form above to launch your first WhatsApp referral campaign."
        />
      ) : (
        <div className="flex flex-col gap-3">
          {campaigns.map((c) => (
            <Card key={String(c.id)} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-col gap-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="sv-body font-semibold text-ink">{String(c.title)}</span>
                  <span className={`sv-chip ${c.status === 'ACTIVE' ? 'sv-chip--success' : 'sv-chip--neutral'}`}>
                    {String(c.status)}
                  </span>
                </div>
                <span className="sv-micro text-ink-secondary tabular-nums">
                  Slug: {String(c.slug)} · Target: {String(c.targetReferrals)} · Retention: {String(c.retentionDays)}d ·
                  Participants: {String((c._count as { participants?: number })?.participants ?? 0)} ·
                  Referrals: {String((c._count as { records?: number })?.records ?? 0)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => loadIntoForm(c)}
                  className="min-h-11"
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  leftIcon={<Trash2 className="w-4 h-4 text-danger" aria-hidden="true" />}
                  aria-label={`Delete campaign ${String(c.title)}`}
                  onClick={() => openDeleteModal(c)}
                  className="min-h-11 border border-line text-danger"
                >
                  Delete
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <BottomSheet
        open={Boolean(deleteTarget)}
        onClose={closeDeleteModal}
        title="Delete Referral Campaign"
      >
        {deleteTarget && (() => {
          const counts = (deleteTarget._count as {
            participants?: number;
            records?: number;
            rewardClaims?: number;
          }) ?? {};
          const participantsCount = counts.participants ?? 0;
          const recordsCount = counts.records ?? 0;
          const claimsCount = counts.rewardClaims ?? 0;
          const hasData = participantsCount > 0 || recordsCount > 0 || claimsCount > 0;

          return (
            <div className="flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-danger shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="sv-body font-semibold text-ink break-words">
                    {String(deleteTarget.title)}
                  </span>
                  <span className="sv-micro text-ink-secondary break-all">
                    Slug: {String(deleteTarget.slug)}
                  </span>
                  <span className="sv-micro text-ink-secondary tabular-nums">
                    Participants: {participantsCount} · Referrals: {recordsCount} · Reward Claims: {claimsCount}
                  </span>
                </div>
              </div>

              {hasData && (
                <div
                  className="p-3 rounded-[var(--r-md)] border border-line sv-label text-ink"
                  style={{ backgroundColor: 'var(--warning-soft)' }}
                >
                  This campaign contains live referral data. Prefer editing its status to{' '}
                  <strong>PAUSED</strong> or <strong>CLOSED</strong> to keep history safe.
                </div>
              )}

              {deleteConflictMsg && (
                <div
                  role="alert"
                  className="p-3 rounded-[var(--r-md)] border border-line sv-label text-danger"
                  style={{ backgroundColor: 'var(--danger-soft)' }}
                >
                  {deleteConflictMsg}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  fullWidth
                  disabled={deleting}
                  onClick={closeDeleteModal}
                  className="min-h-11"
                >
                  Cancel
                </Button>
                {confirmForceDelete ? (
                  <Button
                    type="button"
                    variant="danger"
                    fullWidth
                    loading={deleting}
                    onClick={() => void handleConfirmDelete(true)}
                    className="min-h-11"
                  >
                    Force Delete Everything
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="danger"
                    fullWidth
                    loading={deleting}
                    onClick={() => void handleConfirmDelete(false)}
                    className="min-h-11"
                  >
                    Delete Campaign
                  </Button>
                )}
              </div>
            </div>
          );
        })()}
      </BottomSheet>

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </ReferralAdminShell>
  );
}
