import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Save, Send, ShieldAlert, ShieldCheck } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  Button,
  Card,
  Chip,
  ConfirmSheet,
  EmptyState,
  Input,
  Toast,
} from '../../components/ui';
import {
  INITIAL_MEDIATOR_PERMISSIONS,
  type RolePermission,
} from '../../data/admin';
import {
  fetchFixedCatalogSettings,
  updateFixedCatalogSettings,
} from '../../lib/api';
import {
  DEFAULT_TELEGRAM_CHANNEL_URL,
  loadCachedTelegramUrl,
  sanitizeExternalUrl,
} from '../../lib/constants';
import { queryKeys } from '../../lib/queryClient';

type DestructiveKind = 'delete-role' | 'revoke-access';

export function SettingsPage() {
  const [roleView, setRoleView] = useState<'Admin' | 'Mediator'>('Admin');
  const [permissions, setPermissions] = useState<RolePermission[]>(
    () => INITIAL_MEDIATOR_PERMISSIONS,
  );
  const [destructiveAction, setDestructiveAction] =
    useState<DestructiveKind | null>(null);
  const [auditNote, setAuditNote] = useState<string | null>(null);
  const [telegramDraft, setTelegramDraft] = useState<string>(() =>
    loadCachedTelegramUrl(),
  );
  const [telegramError, setTelegramError] = useState<string | null>(null);
  const [savingTelegram, setSavingTelegram] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const { data: catalogSettings } = useQuery({
    queryKey: queryKeys.fixedCatalogSettings,
    queryFn: fetchFixedCatalogSettings,
    staleTime: 10 * 60 * 1000,
  });

  useEffect(() => {
    if (catalogSettings?.telegramChannelUrl) {
      setTelegramDraft(catalogSettings.telegramChannelUrl);
    }
  }, [catalogSettings?.telegramChannelUrl]);

  const activeTelegramUrl =
    sanitizeExternalUrl(catalogSettings?.telegramChannelUrl) ??
    loadCachedTelegramUrl() ??
    DEFAULT_TELEGRAM_CHANNEL_URL;

  const handleSaveTelegram = async () => {
    if (savingTelegram) return;
    const candidate = telegramDraft.trim() || DEFAULT_TELEGRAM_CHANNEL_URL;
    if (!sanitizeExternalUrl(candidate)) {
      setTelegramError('Enter a valid URL starting with https:// or http://.');
      return;
    }
    setTelegramError(null);
    setSavingTelegram(true);
    try {
      const saved = await updateFixedCatalogSettings({
        telegramChannelUrl: candidate,
      });
      setTelegramDraft(saved.telegramChannelUrl);
      setToastTone('success');
      setToast('Telegram channel URL updated.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to save Telegram URL.';
      setTelegramError(msg);
      setToastTone('danger');
      setToast(msg);
    } finally {
      setSavingTelegram(false);
    }
  };

  const togglePermission = (id: string) => {
    setPermissions((prev) =>
      prev.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p)),
    );
  };

  return (
    <AppShell variant="admin" title="Settings & Roles">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h1 className="sv-h1 text-ink">Settings &amp; Roles</h1>
            <p className="sv-body text-ink-secondary m-0">
              Role-gated governance rules and two-step protected administrative controls.
            </p>
          </div>

          <div
            role="group"
            aria-label="Preview role access"
            className="sv-mobile-action-row md:w-auto shrink-0"
          >
            <Button
              variant={roleView === 'Admin' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setRoleView('Admin')}
            >
              Admin view
            </Button>
            <Button
              variant={roleView === 'Mediator' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setRoleView('Mediator')}
            >
              Mediator view
            </Button>
          </div>
        </header>

        {roleView !== 'Admin' ? (
          <EmptyState
            title="Admin role required"
            description="Mediator accounts cannot inspect or modify platform-wide role policies or access controls."
            action={{
              label: 'Switch to Admin view',
              onClick: () => setRoleView('Admin'),
            }}
          />
        ) : (
          <div className="flex flex-col gap-6">
            {auditNote && (
              <Card className="flex items-center justify-between gap-3">
                <span className="sv-label text-ink">{auditNote}</span>
                <Chip tone="danger">Recorded</Chip>
              </Card>
            )}

            <Card className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Send className="w-5 h-5 text-info" aria-hidden="true" />
                  <h2 className="sv-h2 text-ink">Telegram Channel Link</h2>
                </div>
                <Chip tone="info">Global Catalog CTA</Chip>
              </div>
              <p className="sv-body text-ink-secondary m-0">
                Displayed on Fixed Catalog pages and embedded as a clickable CTA on every exported PDF cover, header, and footer.
              </p>
              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1 min-w-0">
                  <Input
                    label="Telegram Channel URL"
                    value={telegramDraft}
                    onChange={(e) => {
                      setTelegramDraft(e.target.value);
                      if (telegramError) setTelegramError(null);
                    }}
                    placeholder="https://t.me/shopvault"
                    type="url"
                    error={telegramError ?? undefined}
                  />
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="primary"
                    loading={savingTelegram}
                    leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleSaveTelegram()}
                  >
                    Save Link
                  </Button>
                  <a
                    href={activeTelegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sv-btn sv-btn--secondary no-underline inline-flex items-center gap-1.5"
                  >
                    <span>Open</span>
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  </a>
                </div>
              </div>
            </Card>

            <Card className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-accent" aria-hidden="true" />
                  <h2 className="sv-h2 text-ink">Mediator permissions</h2>
                </div>
                <Chip tone="success">Role-gated: Admin</Chip>
              </div>

              <div className="flex flex-col divide-y divide-line">
                {permissions.map((perm) => (
                  <div
                    key={perm.id}
                    className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4"
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="sv-body font-medium text-ink">
                        {perm.label}
                      </span>
                      <span className="sv-label text-ink-secondary">
                        {perm.description}
                      </span>
                    </div>
                    <Button
                      role="switch"
                      aria-checked={perm.enabled}
                      variant={perm.enabled ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => togglePermission(perm.id)}
                    >
                      {perm.enabled ? 'Enabled' : 'Disabled'}
                    </Button>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-danger" aria-hidden="true" />
                <h2 className="sv-h2 text-ink">Safeguarded governance actions</h2>
              </div>
              <p className="sv-body text-ink-secondary m-0">
                Destructive changes require two-step sheet verification and log to the immutable governance ledger.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <Button
                  variant="danger"
                  onClick={() => setDestructiveAction('delete-role')}
                >
                  Delete role
                </Button>
                <Button
                  variant="danger"
                  onClick={() => setDestructiveAction('revoke-access')}
                >
                  Revoke access
                </Button>
              </div>
            </Card>
          </div>
        )}
      </div>

      <ConfirmSheet
        open={Boolean(destructiveAction)}
        onClose={() => setDestructiveAction(null)}
        title={
          destructiveAction === 'delete-role' ? 'Delete role' : 'Revoke access'
        }
        targetLabel={
          destructiveAction === 'delete-role'
            ? 'Senior Escrow Mediator Role'
            : 'All active mediator API sessions'
        }
        consequence={
          destructiveAction === 'delete-role'
            ? 'Removing this role detaches all mediator permission bindings immediately.'
            : 'Revoking access signs out every mediator desk session and requires re-verification.'
        }
        confirmLabel={
          destructiveAction === 'delete-role'
            ? 'Confirm delete role'
            : 'Confirm revoke access'
        }
        onConfirm={() => {
          setAuditNote(
            destructiveAction === 'delete-role'
              ? 'Role deletion logged to governance audit trail.'
              : 'Session revocation logged to governance audit trail.',
          );
        }}
      />
      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AppShell>
  );
}
