import { AlertCircle, RefreshCw } from 'lucide-react';

export interface ErrorBannerProps {
  message?: string;
  onRetry: () => void;
}

export function ErrorBanner({
  message = 'Connection issue. Tap retry.',
  onRetry,
}: ErrorBannerProps) {
  return (
    <div role="alert" className="rf-banner rf-banner--danger">
      <span className="inline-flex items-center gap-2 rf-label min-w-0">
        <AlertCircle className="w-4 h-4 text-danger shrink-0" aria-hidden="true" />
        <span className="truncate">{message}</span>
      </span>
      <button type="button" onClick={onRetry} className="rf-btn rf-btn--secondary">
        <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Retry</span>
      </button>
    </div>
  );
}
