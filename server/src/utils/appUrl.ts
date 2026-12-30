export const DEFAULT_PUBLIC_APP_URL = 'https://shopvault.earnpk.in';
export const VERCEL_FALLBACK_URL = 'https://shopvault-two.vercel.app';

/**
 * Resolves the canonical public frontend URL in priority order:
 * 1) process.env.PUBLIC_APP_URL (must be https://)
 * 2) process.env.VITE_APP_URL (must be https://)
 * 3) https://shopvault.earnpk.in
 */
export function getPublicAppUrl(): string {
  const candidates = [
    process.env.PUBLIC_APP_URL,
    process.env.VITE_APP_URL,
  ];
  for (const raw of candidates) {
    const clean = String(raw ?? '').trim().replace(/\/+$/, '');
    if (/^https:\/\//i.test(clean)) {
      return clean;
    }
  }
  return DEFAULT_PUBLIC_APP_URL;
}

/**
 * Explicit secondary Vercel fallback URL (for diagnostics/env fallback only).
 */
export function getVercelFallbackUrl(): string {
  return VERCEL_FALLBACK_URL;
}
