import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export interface ToastProps {
  message: string | null;
  onDismiss: () => void;
  tone?: 'success' | 'danger';
  durationMs?: number;
}

export function Toast({
  message,
  onDismiss,
  tone = 'success',
  durationMs = 2400,
}: ToastProps) {
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(onDismiss, durationMs);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss, durationMs]);

  if (!message) return null;

  const isDanger = tone === 'danger';

  return (
    <div
      role={isDanger ? 'alert' : 'status'}
      aria-live={isDanger ? 'assertive' : 'polite'}
      className={`sv-toast sv-page-enter ${
        isDanger ? 'sv-toast--danger' : 'sv-glass'
      }`.trim()}
    >
      {isDanger ? (
        <AlertCircle className="w-4 h-4 text-danger shrink-0" aria-hidden="true" />
      ) : (
        <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
      )}
      <span className={`sv-label ${isDanger ? 'text-danger font-medium' : 'text-ink'}`}>
        {message}
      </span>
      <button
        type="button"
        onClick={onDismiss}
        className="sv-icon-btn sv-toast-close"
        aria-label="Dismiss notification"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}
