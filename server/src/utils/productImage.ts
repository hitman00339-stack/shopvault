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
