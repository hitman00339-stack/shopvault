import type { Request } from 'express';

/**
 * Resolves a product image URL cleanly:
 * - External URLs (https://...) and repo-static assets (/seed-images/...) pass through as-is.
 * - Base64 data URIs are served from /api/products/:id/image with cache-busting version.
 */
export function resolveProductImageUrl(
  id: string,
  imageUrl: string | null | undefined,
  updatedAt?: Date | string | null,
): string {
  const trimmed = typeof imageUrl === 'string' ? imageUrl.trim() : '';
  if (trimmed && !trimmed.startsWith('data:')) {
    return trimmed;
  }
  if (!id) return '';
  const versionMs =
    updatedAt instanceof Date
      ? updatedAt.getTime()
      : typeof updatedAt === 'string'
        ? new Date(updatedAt).getTime()
        : 0;
  return Number.isFinite(versionMs) && versionMs > 0
    ? `/api/products/${id}/image?v=${versionMs}`
    : `/api/products/${id}/image`;
}

/**
 * Derives the public base URL for backend-served assets (Render env or request headers).
 */
export function getRequestBaseUrl(req?: Pick<Request, 'headers' | 'protocol' | 'get'>): string {
  const envBase = (
    process.env.PUBLIC_API_URL ||
    process.env.API_BASE_URL ||
    process.env.BACKEND_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (envBase && /^https?:\/\//i.test(envBase)) {
    return envBase;
  }
  if (!req) return '';
  const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '')
    .split(',')[0]
    .trim();
  const proto = forwardedProto || req.protocol || 'https';
  const forwardedHost = String(req.headers['x-forwarded-host'] ?? '')
    .split(',')[0]
    .trim();
  const host = forwardedHost || (typeof req.get === 'function' ? req.get('host') : '') || '';
  if (!host) return '';
  return `${proto}://${host}`.replace(/\/+$/, '');
}

/**
 * Ensures relative asset URLs (/uploads/..., /api/...) become full absolute HTTP(S) URLs
 * so CSV exports and read-only shared ledgers open directly when clicked.
 */
export function resolveAbsoluteAssetUrl(
  rawUrl: string | null | undefined,
  req?: Pick<Request, 'headers' | 'protocol' | 'get'>,
): string {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('data:')) return trimmed;
  if (trimmed.startsWith('/')) {
    const base = getRequestBaseUrl(req);
    return base ? `${base}${trimmed}` : trimmed;
  }
  return trimmed;
}
