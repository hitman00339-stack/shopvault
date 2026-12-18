import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  triggerRef?: React.RefObject<HTMLElement | null>;
  variant?: 'sheet' | 'modal';
}

const SHEET_EXIT_MS = 240;

export function BottomSheet({
  open,
  onClose,
  title,
  children,
  triggerRef,
  variant = 'sheet',
}: BottomSheetProps) {
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      return;
    }

    if (!rendered) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setRendered(false);
      setClosing(false);
      return;
    }

    setClosing(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
    }, SHEET_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  useEffect(() => {
    if (open) {
      previousFocusRef.current =
        (triggerRef?.current as HTMLElement | null) ??
        (document.activeElement as HTMLElement | null);
      const timer = window.setTimeout(() => {
        const focusables = panelRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        focusables?.[0]?.focus();
      }, 10);
      return () => window.clearTimeout(timer);
    } else if (!rendered && previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open, rendered, triggerRef]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !panelRef.current) return;
    const focusables = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  if (!rendered) return null;

  const isModal = variant === 'modal';

  return (
    <div
      className={`sv-sheet-backdrop ${
        isModal ? 'sv-sheet-backdrop--modal' : ''
      } ${closing ? 'sv-sheet-backdrop--exit' : ''}`.trim()}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={handleKeyDown}
        className={`sv-sheet-panel ${
          isModal ? 'sv-sheet-panel--modal' : 'sv-sheet-panel--centered sv-sheet-panel--modal-mobile'
        } sv-glass ${closing ? 'sv-sheet-exit' : 'sv-sheet-enter'}`.trim()}
      >
        <div className="sv-sheet-handle" aria-hidden="true" />
        <div className="sv-sheet-header flex items-center justify-between gap-3 pb-3 mb-4 border-b border-line">
          <h2 className="sv-h2 text-ink truncate">{title}</h2>
          <button
            type="button"
            className="sv-icon-btn shrink-0"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
