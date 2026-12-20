import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ExternalLink,
  ImagePlus,
  LifeBuoy,
  Plus,
  X,
} from 'lucide-react';
import { AppShell, type PortalVariant } from '../../components/layout/AppShell';
import { compressUploadImage } from '../../lib/imageCompression';
import { isAllowedImageMime, useImagePaste } from '../../hooks/useImagePaste';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
  Skeleton,
  Toast,
  type ChipTone,
} from '../../components/ui';
import {
  createSupportTicket,
  fetchMySupportTickets,
  type SupportTicket,
  type SupportTicketStatus,
} from '../../lib/api';

function ticketTone(status: SupportTicketStatus): ChipTone {
  switch (status) {
    case 'RESOLVED':
      return 'success';
    case 'CLOSED':
      return 'neutral';
    default:
      return 'warning';
  }
}

function ticketLabel(status: SupportTicketStatus): string {
  switch (status) {
    case 'RESOLVED':
      return 'Resolved';
    case 'CLOSED':
      return 'Closed';
    default:
      return 'Open';
  }
}

export interface SupportPageProps {
  variant?: PortalVariant;
}

export function SupportPage({ variant = 'user' }: SupportPageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const raiseBtnRef = useRef<HTMLButtonElement>(null);

  const [loading, setLoading] = useState(true);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);

  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachmentName, setAttachmentName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | undefined>();
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');
  const [toastDurationMs, setToastDurationMs] = useState(2400);

  useEffect(() => {
    let active = true;
    fetchMySupportTickets()
      .then((list) => {
        if (active) setTickets(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAttachmentFile = (
    file: File | undefined,
    source: 'picker' | 'paste' = 'picker',
  ): boolean => {
    if (!file) return false;
    if (
      (source === 'paste' || file.type.startsWith('image/')) &&
      !isAllowedImageMime(file.type)
    ) {
      setFormError('Please select a PNG, JPG, or WebP image.');
      return false;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFormError('Attachment exceeds 5MB limit.');
      return false;
    }
    setFormError(undefined);
    setAttachmentFile(file);
    setAttachmentName(file.name);
    return true;
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    handleAttachmentFile(e.target.files?.[0], 'picker');
  };

  useImagePaste(
    (file) => {
      if (handleAttachmentFile(file, 'paste')) {
        setToastTone('success');
        setToastDurationMs(1500);
        setToast('Screenshot pasted');
      }
    },
    { enabled: sheetOpen && !submitting },
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (subject.trim().length < 3 || description.trim().length < 5) {
      setFormError('Please enter a subject and clear description.');
      return;
    }
    setFormError(undefined);
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('subject', subject.trim());
      formData.append('description', description.trim());
      if (attachmentFile) {
        const uploadFile = attachmentFile.type.startsWith('image/')
          ? await compressUploadImage(attachmentFile, {
              maxSizeMB: 0.5,
              maxWidthOrHeight: 1200,
              preferredMimeType: 'image/webp',
            })
          : attachmentFile;
        formData.append('attachment', uploadFile, uploadFile.name);
      }
      const created = await createSupportTicket(formData);
      setTickets((prev) => [created, ...prev]);
      setSubject('');
      setDescription('');
      setAttachmentFile(null);
      setAttachmentName('');
      setSheetOpen(false);
      setToastTone('success');
      setToastDurationMs(2400);
      setToast('Support ticket submitted. Confirmation emailed.');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to create support ticket.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell variant={variant} title="Support">
      <div className="sv-shop-container mx-auto flex flex-col gap-6">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="sv-h1 text-ink">Support</h1>
            <p className="sv-body text-ink-secondary m-0">
              Raise a ticket for order tracking, payouts, or account help and receive email updates.
            </p>
          </div>
          <Button
            ref={raiseBtnRef}
            variant="primary"
            size="lg"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => {
              setFormError(undefined);
              setSheetOpen(true);
            }}
            className="sv-btn-lift shrink-0"
          >
            Raise a Ticket
          </Button>
        </header>

        {loading ? (
          <div className="flex flex-col gap-4" aria-busy="true">
            {[0, 1, 2].map((idx) => (
              <Card key={idx} className="flex flex-col gap-3">
                <Skeleton variant="heading" />
                <Skeleton variant="text" />
              </Card>
            ))}
          </div>
        ) : tickets.length === 0 ? (
          <EmptyState
            title="No support tickets yet"
            description="Need help with an order, payout, or verification? Raise a support ticket and our Admin team will get back to you via email."
            action={{
              label: 'Raise a Ticket',
              onClick: () => setSheetOpen(true),
            }}
          />
        ) : (
          <div className="flex flex-col gap-4">
            {tickets.map((ticket) => (
              <Card key={ticket.id} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <LifeBuoy
                      className="w-5 h-5 text-accent shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="sv-h2 text-ink">{ticket.subject}</span>
                      <span className="sv-micro text-ink-secondary">
                        Ticket #{ticket.id.slice(-6).toUpperCase()} ·{' '}
                        {new Date(ticket.createdAt).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </span>
                    </div>
                  </div>
                  <Chip tone={ticketTone(ticket.status)}>
                    {ticketLabel(ticket.status)}
                  </Chip>
                </div>

                <p className="sv-body text-ink-secondary m-0">
                  {ticket.description}
                </p>

                {ticket.attachmentUrl && (
                  <div className="pt-2 border-t border-line">
                    <a
                      href={ticket.attachmentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 sv-label font-medium text-accent no-underline"
                    >
                      <span>View attachment</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </div>

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Raise a Support Ticket"
        triggerRef={raiseBtnRef}
      >
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 pt-1">
          <Input
            size="lg"
            label="Subject *"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Brief summary of your issue"
            required
          />

          <div className="flex flex-col gap-2">
            <label htmlFor="sv-ticket-desc" className="sv-label text-ink">
              Description *
            </label>
            <textarea
              id="sv-ticket-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Include your Order ID, screenshot details, or question..."
              className="sv-textarea"
              required
            />
          </div>

          <div className="flex flex-col gap-2">
            <span className="sv-label text-ink">
              Attachment (Optional, images auto-compressed &le; 2MB)
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf"
              onChange={handleFileChange}
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
            />
            {attachmentName ? (
              <>
                <div className="flex items-center justify-between gap-3 p-3 rounded-md bg-canvas border border-line">
                  <span className="sv-label text-ink truncate">{attachmentName}</span>
                  <button
                    type="button"
                    className="sv-icon-btn shrink-0"
                    aria-label="Remove attachment"
                    onClick={() => {
                      setAttachmentFile(null);
                      setAttachmentName('');
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                <span className="sv-micro text-ink-tertiary">
                  <span className="hidden sm:inline">
                    or press Ctrl+V to paste a screenshot
                  </span>
                  <span className="sm:hidden">
                    Tap remove to upload another or paste from clipboard
                  </span>
                </span>
              </>
            ) : (
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                aria-label="Upload screenshot or file attachment"
                className="sv-dropzone"
              >
                <ImagePlus className="w-5 h-5 text-ink-secondary" aria-hidden="true" />
                <span className="sv-label font-medium text-ink">
                  Upload Screenshot / File
                </span>
                <span className="sv-micro text-ink-tertiary">
                  <span className="hidden sm:inline">
                    or press Ctrl+V to paste a screenshot
                  </span>
                  <span className="sm:hidden">
                    Tap to upload or paste from clipboard
                  </span>
                </span>
              </div>
            )}
          </div>

          {formError && (
            <span className="sv-label text-danger" role="alert">
              {formError}
            </span>
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={submitting}
            className="sv-btn-lift mt-2"
          >
            {submitting ? 'Submitting ticket...' : 'Submit Ticket'}
          </Button>
        </form>
      </BottomSheet>

      <Toast
        message={toast}
        tone={toastTone}
        durationMs={toastDurationMs}
        onDismiss={() => setToast(null)}
      />
    </AppShell>
  );
}
