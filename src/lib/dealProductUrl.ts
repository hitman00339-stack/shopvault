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
  mode: 'none' | 'dp-link' | 'exact-search' | 'original';
}

export interface DealProductUrlInput {
  sourceUrl?: string | null;
  amazonAsin?: string | null;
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

function getMarketplaceFromUrl(rawUrl: string): AmazonSearchDomain {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === 'amazon.com' || host.endsWith('.amazon.com')
      ? 'amazon.com'
      : 'amazon.in';
  } catch {
    return 'amazon.in';
  }
}

export function normalizeAmazonAsin(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return /^[A-Z0-9]{10}$/.test(cleaned) ? cleaned : null;
}

/**
 * Extracts a 10-character Amazon ASIN strictly from known Amazon hosts and paths.
 * Short links (e.g. https://amzn.in/d/04AF8BYm with 8-char slugs) return null.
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

  const pathAndSearch = `${parsed.pathname}${parsed.search}`;
  for (const re of ASIN_PATTERNS) {
    const match = pathAndSearch.match(re);
    if (match?.[1]) {
      return {
        asin: match[1].toUpperCase(),
        domain: getMarketplaceFromUrl(safe),
      };
    }
  }

  return null;
}

/**
 * Builds a clean exact product title query (stripping HTML tags, stray quotes,
 * newlines, and control symbols while preserving model/variant/pack qualifiers).
 */
export function buildAmazonSearchQuery(
  name: string | null | undefined,
  brandName?: string | null,
): string {
  const cleanText = (input: string | null | undefined): string =>
    String(input ?? '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/["“”]+/g, ' ')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/[^\w\s&()+.,/'`:%-]+/g, ' ')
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
 * Resolves the customer-facing order link for a Deal Product:
 * - No admin-added sourceUrl -> { url: '', mode: 'none' } (no link/button)
 * - Known ASIN (product.amazonAsin or extracted from sourceUrl) -> clean https://www.<amazon.in|amazon.com>/dp/<ASIN>
 * - Non-Amazon or unresolved short/no-ASIN link -> quoted exact-phrase search https://www.amazon.in/s?k=%22<title>%22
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

  const storedAsin = normalizeAmazonAsin(product?.amazonAsin);
  if (storedAsin) {
    const domain = getMarketplaceFromUrl(rawSource);
    return {
      url: `https://www.${domain}/dp/${storedAsin}`,
      asin: storedAsin,
      domain,
      mode: 'dp-link',
    };
  }

  const asinHit = extractAmazonAsin(rawSource);
  if (asinHit) {
    return {
      url: `https://www.${asinHit.domain}/dp/${asinHit.asin}`,
      asin: asinHit.asin,
      domain: asinHit.domain,
      mode: 'dp-link',
    };
  }

  const brandName =
    typeof product?.brand === 'string'
      ? product.brand
      : product?.brand?.name ?? null;
  const query = buildAmazonSearchQuery(product?.name, brandName);
  if (query) {
    return {
      url: `https://www.amazon.in/s?k=%22${encodeURIComponent(query)}%22`,
      asin: null,
      domain: 'amazon.in',
      mode: 'exact-search',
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
