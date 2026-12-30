import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';

const FALLBACK_SUPPORT_NUMBER = '639542207905';

function resolveSupportWhatsappDigits(): string {
  const configured =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_WHATSAPP_SUPPORT_NUMBER === 'string'
      ? import.meta.env.VITE_WHATSAPP_SUPPORT_NUMBER
      : '';
  const digits = configured.replace(/\D/g, '');
  return digits.length >= 10 ? digits : FALLBACK_SUPPORT_NUMBER;
}

function shouldHideForPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return (
    lower === '/admin' ||
    lower.startsWith('/admin/') ||
    lower === '/referral' ||
    lower.startsWith('/referral/') ||
    lower === '/vine-scan-receiver' ||
    lower.startsWith('/vine-')
  );
}

/**
 * Floating WhatsApp help launcher mounted across public, shop, user, and mediator routes.
 * Hidden on /admin/*, /vine-scan-receiver (/vine-*), and whenever a full-screen scanner is active.
 * Consumes locked design tokens only (zero raw hex literals) and honors prefers-reduced-motion.
 */
export function WhatsappFloatingButton() {
  const { pathname } = useLocation();
  const [scannerOpen, setScannerOpen] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }
    const checkScanner = () => {
      setScannerOpen(Boolean(document.getElementById('vine-qr-reader')));
    };
    checkScanner();
    const observer = new MutationObserver(checkScanner);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  if (shouldHideForPath(pathname) || scannerOpen) {
    return null;
  }

  const number = resolveSupportWhatsappDigits();
  const prefill = `Hi ShopVault, I need help. (Page: ${pathname})`;
  const href = `https://wa.me/${number}?text=${encodeURIComponent(prefill)}`;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with ShopVault on WhatsApp"
      className={[
        'fixed right-4 z-40 inline-flex items-center justify-center',
        'h-12 w-12 md:h-14 md:w-14 rounded-[var(--r-full)]',
        'bg-[var(--accent)] text-[var(--on-accent)]',
        'border border-[var(--line)] shadow-lg',
        'bottom-[calc(88px+env(safe-area-inset-bottom,0px))] md:bottom-[calc(24px+env(safe-area-inset-bottom,0px))]',
        'transition-transform duration-150 ease-out',
        'hover:scale-105 active:scale-95',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring-accent)] focus-visible:ring-offset-2',
        'motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:active:scale-100',
      ].join(' ')}
    >
      <MessageCircle className="h-6 w-6" aria-hidden="true" />
    </a>
  );
}
