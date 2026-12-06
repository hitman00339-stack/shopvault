import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ThreadView } from '../../components/thread/ThreadView';
import { Avatar, Chip } from '../../components/ui';
import {
  ALL_DEALS_BY_ID,
  INITIAL_THREAD_MESSAGES,
  type ThreadMessage,
} from '../../data/deals';

export function ThreadPage() {
  const { id } = useParams<{ id: string }>();
  const activeId = id ?? 'deal-disp-08';
  const deal = ALL_DEALS_BY_ID[activeId] ?? ALL_DEALS_BY_ID['deal-disp-08'];

  const [messages, setMessages] = useState<ThreadMessage[]>(
    () =>
      INITIAL_THREAD_MESSAGES[activeId] ??
      INITIAL_THREAD_MESSAGES['deal-disp-08'],
  );

  const handleSend = (body: string) => {
    const timestamp = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    setMessages((prev) => [
      ...prev,
      {
        id: `m-${Date.now()}`,
        sender: 'user',
        author: 'You',
        body,
        timestamp,
      },
    ]);
  };

  return (
    <AppShell variant="user" title="Mediator Thread">
      <div className="flex flex-col gap-6">
        <header className="flex items-center justify-between gap-3 pb-4 border-b border-line">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/user/deals"
              className="sv-icon-btn shrink-0"
              aria-label="Back to My Deals"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </Link>
            <Avatar name="Elena Vance" size="sm" />
            <div className="flex flex-col min-w-0">
              <h1 className="sv-h2 text-ink truncate">Elena Vance</h1>
              <span className="sv-label text-ink-secondary truncate">
                Assigned Mediator
              </span>
            </div>
          </div>

          <Chip tone="neutral" className="max-w-32 sm:max-w-56 overflow-hidden">
            <span className="truncate">{deal.title}</span>
          </Chip>
        </header>

        <ThreadView messages={messages} onSend={handleSend} />
      </div>
    </AppShell>
  );
}
