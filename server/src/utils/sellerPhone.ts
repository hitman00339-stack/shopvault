import { prisma } from '../prisma';

const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedSellerLast10: Set<string> | null = null;
let cacheExpiresAt = 0;

/**
 * Normalizes a phone string (Indian 10-digit, +91, 0-prefixed, or E.164)
 * to its last 10 digits for strict seller-number matching.
 */
export function normalizeSellerPhoneLast10(
  rawPhone: string | null | undefined,
): string {
  let digits = String(rawPhone ?? '').replace(/\D/g, '');
  if (!digits) return '';
  digits = digits.replace(/^0+/, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  if (digits.length < 10) return '';
  return digits.slice(-10);
}

/**
 * Invalidates the 5-minute seller WhatsApp cache (call after brand create/update).
 */
export function invalidateSellerWhatsappCache(): void {
  cachedSellerLast10 = null;
  cacheExpiresAt = 0;
}

/**
 * Returns a cached Set of normalized last-10-digit seller WhatsApp numbers
 * across all Brands with a non-empty sellerWhatsappNumber.
 */
export async function getSellerWhatsappLast10Set(
  now = Date.now(),
): Promise<Set<string>> {
  if (cachedSellerLast10 && now < cacheExpiresAt) {
    return cachedSellerLast10;
  }
  try {
    const brands = await prisma.brand.findMany({
      where: {
        sellerWhatsappNumber: { not: null },
      },
      select: { sellerWhatsappNumber: true },
    });
    const next = new Set<string>();
    for (const b of brands) {
      const last10 = normalizeSellerPhoneLast10(b.sellerWhatsappNumber);
      if (last10) next.add(last10);
    }
    cachedSellerLast10 = next;
    cacheExpiresAt = now + CACHE_TTL_MS;
    return next;
  } catch (err) {
    console.warn('[seller-phone] failed to load brand seller numbers:', err);
    return cachedSellerLast10 ?? new Set<string>();
  }
}

/**
 * Returns true if the given phone belongs to any Brand.sellerWhatsappNumber.
 */
export async function isSellerWhatsappNumber(
  rawPhone: string | null | undefined,
): Promise<boolean> {
  const last10 = normalizeSellerPhoneLast10(rawPhone);
  if (!last10) return false;
  const sellerSet = await getSellerWhatsappLast10Set();
  return sellerSet.has(last10);
}
