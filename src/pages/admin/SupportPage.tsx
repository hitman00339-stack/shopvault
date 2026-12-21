import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Skeleton,
  Table,
  Toast,
  type ChipTone,
  type TableColumn,
} from '../../components/ui';
import {
  fetchAllSupportTickets,
  updateSupportTicketStatus,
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

export function SupportPage() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SupportTicket | null>(null);
  const [updating, setUpdating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchAllSupportTickets()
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

  const handleStatusUpdate = async (
    ticket: SupportTicket,
    status: SupportTicketStatus,
  ) => {
    setUpdating(true);
    try {
      const updated = await updateSupportTicketStatus(ticket.id, status);
      setTickets((prev) =>
        prev.map((t) => (t.id === updated.id ? updated : t)),
      );
      setSelected(updated);
      setToast(
        `Ticket #${updated.id.slice(-6).toUpperCase()} marked as ${status}.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to update ticket status.',
      );
    } finally {
      setUpdating(false);
    }
  };

  const columns: TableColumn<SupportTicket>[] = [
    {
      key: 'subject',
      header: 'Ticket / Subject',
      align: 'left',
      render: (row) => (
        <div className="flex flex-col min-w-0">
          <span className="sv-body font-medium text-ink truncate max-w-xs">
            {row.subject}
          </span>
          <span className="sv-micro text-ink-secondary">
            #{row.id.slice(-6).toUpperCase()} · {row.user?.name ?? 'User'} (
            {row.user?.email ?? '—'})
          </span>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Portal Role',
      align: 'left',
      render: (row) => (
        <span className="sv-label text-ink-secondary uppercase">
          {row.user?.role ?? 'user'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'left',
      render: (row) => (
        <Chip tone={ticketTone(row.status)}>{row.status}</Chip>
      ),
    },
    {
      key: 'created',
      header: 'Submitted',
      align: 'right',
      render: (row) => (
        <span className="sv-label text-ink-secondary tabular-nums">
          {new Date(row.createdAt).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
          })}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (row) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            setSelected(row);
          }}
        >
          Inspect
        </Button>
      ),
    },
  ];

  return (
    <AppShell variant="admin" title="Support Tickets">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="sv-h1 text-ink">Support Tickets</h1>
          <p className="sv-body text-ink-secondary m-0">
            Review support requests from Members and Mediators and send automated resolution emails.
          </p>
        </header>

        {loading ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <Card key={i} className="p-4 flex flex-col gap-2">
                <Skeleton variant="heading" />
                <Skeleton variant="text" />
              </Card>
            ))}
          </div>
        ) : tickets.length === 0 ? (
          <EmptyState
            title="No support tickets"
            description="When users or mediators submit support inquiries, they will appear here for resolution."
          />
        ) : (
          <>
            <Table
              ariaLabel="All support tickets"
              columns={columns}
              rows={tickets}
              keyExtractor={(r) => r.id}
              onRowClick={(row) => setSelected(row)}
            />
            <div className="sv-mobile-cards">
              {tickets.map((row) => (
                <Card
                  key={row.id}
                  tappable
                  onClick={() => setSelected(row)}
                  className="flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="sv-body font-semibold text-ink truncate">
                        {row.subject}
                      </span>
                      <span className="sv-micro text-ink-secondary">
                        #{row.id.slice(-6).toUpperCase()} · {row.user?.name ?? 'User'}
                      </span>
                    </div>
                    <Chip tone={ticketTone(row.status)}>{row.status}</Chip>
                  </div>
                  <p className="sv-label text-ink-secondary m-0 line-clamp-2">
                    {row.description}
                  </p>
                </Card>
              ))}
            </div>
          </>
        )}
      </div>

      <BottomSheet
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={
          selected
            ? `Ticket #${selected.id.slice(-6).toUpperCase()}`
            : 'Ticket Detail'
        }
      >
        {selected && (
          <div className="flex flex-col gap-4 pt-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col min-w-0">
                <span className="sv-h2 text-ink">{selected.subject}</span>
                <span className="sv-label text-ink-secondary">
                  {selected.user?.name ?? 'User'} ({selected.user?.email ?? '—'})
                </span>
              </div>
              <Chip tone={ticketTone(selected.status)}>{selected.status}</Chip>
            </div>

            <div className="p-4 rounded-md bg-canvas border border-line">
              <p className="sv-body text-ink m-0 whitespace-pre-wrap">
                {selected.description}
              </p>
            </div>

            {selected.attachmentUrl && (
              <div className="flex flex-col gap-2">
                <a
                  href={selected.attachmentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 sv-label font-medium text-accent no-underline"
                >
                  <span>Open attachment in new tab</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-line">
              {selected.status !== 'RESOLVED' && (
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={updating}
                  leftIcon={<CheckCircle2 className="w-4 h-4" />}
                  onClick={() => handleStatusUpdate(selected, 'RESOLVED')}
                >
                  Mark as Resolved
                </Button>
              )}
              {selected.status !== 'CLOSED' && (
                <Button
                  variant="secondary"
                  size="lg"
                  fullWidth
                  disabled={updating}
                  onClick={() => handleStatusUpdate(selected, 'CLOSED')}
                >
                  Close Ticket
                </Button>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
