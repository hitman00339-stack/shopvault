import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export interface ReferralToastProps {
  message: string | null;
  tone?: 'success' | 'danger';
  onDismiss: () => void;
  durationMs?: number;
}

export function ReferralToast({
  message,
  tone = 'success',
  onDismiss,
  durationMs = 2600,
}: ReferralToastProps) {
  const reduceMotion = Boolean(useReducedMotion());

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(onDismiss, durationMs);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss, durationMs]);

  const isDanger = tone === 'danger';

  return (
    <div className="rf-toast-wrap" aria-live={isDanger ? 'assertive' : 'polite'}>
      <AnimatePresence>
        {message && (
          <motion.div
            key="rf-active-toast"
            role={isDanger ? 'alert' : 'status'}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className={`rf-toast ${isDanger ? 'rf-toast--danger' : ''}`.trim()}
          >
            {isDanger ? (
              <AlertCircle className="w-4 h-4 text-danger shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{message}</span>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notification"
              className="rf-toast-close"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
