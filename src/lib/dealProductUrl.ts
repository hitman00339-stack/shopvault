import { sanitizeExternalUrl } from './constants';

export type AmazonSearchDomain = 'amazon.in' | 'amazon.com';

export interface ExtractedAmazonAsin {
  asin: string;
  domain: AmazonSearchDomain;
}

export interface DealProductOrderUrlInfo {
  url: string;
  asin: string | null;
  domain: AmazonSearchDomain | null;
  mode: 'none' | 'asin-search' | 'title-search' | 'original';
}

export interface DealProductUrlInput {
  sourceUrl?: string | null;
  name?: string | null;
  brand?: string | { name?: string | null } | null;
}

const ASIN_PATTERNS: RegExp[] = [
  /\/dp\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/gp\/product\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/gp\/aw\/d\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/product-reviews\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/ASIN\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /[?&]asin=([A-Z0-9]{10})(?:[&#]|$)/i,
  /\/d\/([A-Z0-9]{10})(?:[/?#]|$)/i,
];

function isAmazonHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'amazon.in' ||
    host.endsWith('.amazon.in') ||
    host === 'amazon.com' ||
    host.endsWith('.amazon.com') ||
    host === 'amzn.in' ||
    host.endsWith('.amzn.in') ||
    host === 'amzn.to' ||
    host.endsWith('.amzn.to')
  );
}

/**
 * Extracts a 10-character Amazon ASIN strictly from known Amazon hosts and paths.
 * Short links (amzn.to / amzn.in) without an embedded ASIN return null.
 */
export function extractAmazonAsin(
  rawUrl: string | null | undefined,
): ExtractedAmazonAsin | null {
  const safe = sanitizeExternalUrl(rawUrl);
  if (!safe) return null;

  let parsed: URL;
  try {
    parsed = new URL(safe);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!isAmazonHost(host)) return null;

  // Match strictly on pathname + search (ignore tracking hashes/params unrelated to ASIN)
  const pathAndSearch = `${parsed.pathname}${parsed.search}`;
  for (const re of ASIN_PATTERNS) {
    const match = pathAndSearch.match(re);
    if (match?.[1]) {
      const domain: AmazonSearchDomain =
        host === 'amazon.com' || host.endsWith('.amazon.com')
          ? 'amazon.com'
          : 'amazon.in';
      return {
        asin: match[1].toUpperCase(),
        domain,
      };
    }
  }

  return null;
}

/**
 * Builds a clean, specific Amazon search query from product title (and optional brand
 * when not already present in the title), preserving model/variant/pack-size qualifiers.
 */
export function buildAmazonSearchQuery(
  name: string | null | undefined,
  brandName?: string | null,
): string {
  const cleanText = (input: string | null | undefined): string =>
    String(input ?? '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[\r\n\t]+/g, ' ')
      // Keep word chars, digits, spaces, and common model/variant punctuation; drop emojis/weird symbols
      .replace(/[^\w\s&()+.,/'":%-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const title = cleanText(name);
  const brand = cleanText(brandName);

  let combined = title;
  if (brand && title) {
    if (!title.toLowerCase().includes(brand.toLowerCase())) {
      combined = `${brand} ${title}`;
    }
  } else if (brand && !title) {
    combined = brand;
  }

  if (combined.length <= 150) return combined;
  const sliced = combined.slice(0, 150);
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace >= 80 ? sliced.slice(0, lastSpace) : sliced).trim();
}

/**
 * Resolves the customer-facing order link for a Deal Product with metadata for Admin preview:
 * - No admin-added sourceUrl -> { url: '', mode: 'none' } (leave untouched)
 * - Amazon URL with ASIN -> https://www.<amazon.in|amazon.com>/s?k=<ASIN>
 * - Amazon short/no-ASIN URL OR non-Amazon URL -> https://www.amazon.in/s?k=<encoded title>
 * - Fallback if both ASIN and title are missing -> sanitized original sourceUrl
 */
export function inspectDealProductOrderUrl(
  product: DealProductUrlInput | null | undefined,
): DealProductOrderUrlInfo {
  const rawSource =
    typeof product?.sourceUrl === 'string' ? product.sourceUrl.trim() : '';
  if (!rawSource) {
    return { url: '', asin: null, domain: null, mode: 'none' };
  }

  const asinHit = extractAmazonAsin(rawSource);
  if (asinHit) {
    return {
      url: `https://www.${asinHit.domain}/s?k=${encodeURIComponent(asinHit.asin)}`,
      asin: asinHit.asin,
      domain: asinHit.domain,
      mode: 'asin-search',
    };
  }

  const brandName =
    typeof product?.brand === 'string'
      ? product.brand
      : product?.brand?.name ?? null;
  const query = buildAmazonSearchQuery(product?.name, brandName);
  if (query) {
    return {
      url: `https://www.amazon.in/s?k=${encodeURIComponent(query)}`,
      asin: null,
      domain: 'amazon.in',
      mode: 'title-search',
    };
  }

  return {
    url: sanitizeExternalUrl(rawSource) ?? rawSource,
    asin: null,
    domain: null,
    mode: 'original',
  };
}

/**
 * Convenience wrapper returning only the resolved customer order URL string.
 * Returns '' when the product has no admin-added sourceUrl.
 */
export function buildDealProductOrderUrl(
  product: DealProductUrlInput | null | undefined,
): string {
  return inspectDealProductOrderUrl(product).url;
}
