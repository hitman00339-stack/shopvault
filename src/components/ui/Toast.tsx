import { useEffect } from 'react';
import { CheckCircle2, X } from 'lucide-react';

export interface ToastProps {
  message: string | null;
  onDismiss: () => void;
  durationMs?: number;
}

export function Toast({ message, onDismiss, durationMs = 2400 }: ToastProps) {
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(onDismiss, durationMs);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss, durationMs]);

  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="sv-toast sv-glass sv-page-enter"
    >
      <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
      <span className="sv-label text-ink">{message}</span>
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
