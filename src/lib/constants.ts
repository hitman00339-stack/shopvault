export const PRODUCT_CATEGORIES = [
  'Electronics',
  'Fashion',
  'Home Decor',
  'Storage & Organizers',
  'Solar & Lighting',
  'Kitchen',
  'Other',
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export const SHOPVAULT_SITE_URL = 'https://shopvault-two.vercel.app/';

export const DEFAULT_TELEGRAM_CHANNEL_URL =
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_TELEGRAM_CHANNEL_URL ?? '').trim() || 'https://t.me/shopvault';

export const TELEGRAM_URL_STORAGE_KEY = 'sv_telegram_channel_url';

export function sanitizeExternalUrl(
  raw: string | null | undefined,
  options?: { httpsOnly?: boolean },
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (options?.httpsOnly) {
      return parsed.protocol === 'https:' ? parsed.toString() : null;
    }
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export function loadCachedTelegramUrl(): string {
  try {
    const cached = window.localStorage.getItem(TELEGRAM_URL_STORAGE_KEY);
    return sanitizeExternalUrl(cached) ?? DEFAULT_TELEGRAM_CHANNEL_URL;
  } catch {
    return DEFAULT_TELEGRAM_CHANNEL_URL;
  }
}

export function saveCachedTelegramUrl(url: string): void {
  const safe = sanitizeExternalUrl(url);
  if (!safe) return;
  try {
    window.localStorage.setItem(TELEGRAM_URL_STORAGE_KEY, safe);
  } catch {
    // Ignore storage errors
  }
}
