import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Send } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Button, Card, Chip, Input } from '../../components/ui';
import type { ThreadMessage } from '../../data/deals';
import { DISPUTE_CASES } from '../../data/mediator';

export function LogPage() {
  const { id } = useParams<{ id: string }>();
  const activeCase =
    DISPUTE_CASES.find((c) => c.id === id) ?? DISPUTE_CASES[0];

  const [entries, setEntries] = useState<ThreadMessage[]>(() => activeCase.log);
  const [draft, setDraft] = useState('');
  const [internalMode, setInternalMode] = useState(false);

  const handleAppend = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    const timestamp = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    setEntries((prev) => [
      ...prev,
      {
        id: `log-${Date.now()}`,
        sender: internalMode ? 'internal' : 'mediator',
        author: internalMode ? 'Elena Vance' : 'Elena Vance (Mediator)',
        body: trimmed,
        timestamp,
      },
    ]);
    setDraft('');
  };

  return (
    <AppShell variant="mediator" title={`Log ${activeCase.caseNumber}`}>
      <div className="flex flex-col gap-6 pb-32">
        <header className="flex flex-col gap-3 pb-4 border-b border-line">
          <div>
            <Link
              to={`/mediator/case/${activeCase.id}`}
              className="sv-btn sv-btn--ghost inline-flex items-center gap-2 px-0"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Case {activeCase.caseNumber}</span>
            </Link>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <h1 className="sv-h1 text-ink truncate">
                Communication &amp; Activity Log
              </h1>
              <span className="sv-label text-ink-secondary truncate">
                {activeCase.caseNumber} · {activeCase.dealTitle} · Append-only ledger
              </span>
            </div>
            <Chip tone="info">Immutable</Chip>
          </div>
        </header>

        {/* Chronological Stack of Cards (no chat bubbles) */}
        <section
          aria-label="Chronological case log"
          className="flex flex-col gap-3"
        >
          {entries.map((entry) => {
            if (entry.sender === 'internal') {
              return (
                <Card
                  key={entry.id}
                  className="sv-log-card--internal flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="sv-mono-label">INTERNAL NOTE</span>
                    <span className="sv-micro text-ink-tertiary">
                      {entry.timestamp}
                    </span>
                  </div>
                  <p className="sv-body text-ink m-0">{entry.body}</p>
                  <span className="sv-label text-ink-secondary">
                    Recorded by {entry.author}
                  </span>
                </Card>
              );
            }

            return (
              <Card key={entry.id} className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="sv-label text-ink-secondary">
                    {entry.author}
                  </span>
                  <span className="sv-micro text-ink-tertiary">
                    {entry.timestamp}
                  </span>
                </div>
                <p className="sv-body text-ink m-0">{entry.body}</p>
              </Card>
            );
          })}
        </section>
      </div>

      {/* Append-Only Log Entry Bar */}
      <form
        onSubmit={handleAppend}
        className="sv-thread-composer sv-glass"
        aria-label="Append log entry"
      >
        <div className="max-w-7xl mx-auto flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={!internalMode ? 'primary' : 'ghost'}
              size="sm"
              onClick={() => setInternalMode(false)}
            >
              Public entry
            </Button>
            <Button
              type="button"
              variant={internalMode ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setInternalMode(true)}
            >
              Internal note
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <Input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  internalMode
                    ? 'Append internal mediator note (warning-tagged)'
                    : 'Append public case communication'
                }
                aria-label="Log entry text"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              aria-label="Append entry"
              disabled={!draft.trim()}
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </form>
    </AppShell>
  );
}
