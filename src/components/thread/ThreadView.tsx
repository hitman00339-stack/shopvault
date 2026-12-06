import { useState, type FormEvent } from 'react';
import { Paperclip, Send } from 'lucide-react';
import { Button, Input } from '../ui';
import type { ThreadMessage } from '../../data/deals';

export interface ThreadViewProps {
  messages: ThreadMessage[];
  onSend: (body: string) => void;
  placeholder?: string;
}

export function ThreadView({
  messages,
  onSend,
  placeholder = 'Write a message to your mediator',
}: ThreadViewProps) {
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setDraft('');
  };

  return (
    <>
      <div className="sv-thread-wrap" role="log" aria-label="Conversation messages">
        {messages.map((msg) => {
          if (msg.sender === 'system') {
            return (
              <div key={msg.id} className="sv-system-divider">
                <span className="sv-micro text-ink-tertiary">{msg.body}</span>
              </div>
            );
          }

          const isUser = msg.sender === 'user';
          return (
            <div
              key={msg.id}
              className={`sv-bubble ${
                isUser ? 'sv-bubble--user' : 'sv-bubble--mediator'
              }`.trim()}
            >
              <div className="flex items-center justify-between gap-3 pb-1">
                <span className="sv-label opacity-80">{msg.author}</span>
                <span className="sv-micro opacity-70">{msg.timestamp}</span>
              </div>
              <p className="m-0">{msg.body}</p>
            </div>
          );
        })}
      </div>

      <form
        onSubmit={handleSubmit}
        className="sv-thread-composer sv-glass"
        aria-label="Message composer"
      >
        <div className="max-w-7xl mx-auto flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled
            aria-label="Attach evidence (coming soon)"
          >
            <Paperclip className="w-4 h-4" aria-hidden="true" />
          </Button>
          <div className="flex-1 min-w-0">
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={placeholder}
              aria-label="Message text"
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            aria-label="Send message"
            disabled={!draft.trim()}
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </Button>
        </div>
      </form>
    </>
  );
}
