export type AmazonMarketplace = 'amazon.in' | 'amazon.com';

export interface ResolvedAmazonLink {
  resolvedUrl: string;
  asin: string;
  marketplace: AmazonMarketplace;
  canonicalProductUrl: string;
}

export class AmazonLinkResolveError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'AmazonLinkResolveError';
    this.status = status;
  }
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

const MAX_HOPS = 5;
const TOTAL_TIMEOUT_MS = 7000;
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export function isAllowedAmazonHost(hostname: string): boolean {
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

export function normalizeAmazonAsin(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return /^[A-Z0-9]{10}$/.test(cleaned) ? cleaned : null;
}

export function extractAmazonAsinFromUrl(
  rawUrl: string | null | undefined,
): { asin: string; marketplace: AmazonMarketplace } | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase();
  if (!isAllowedAmazonHost(host)) return null;

  const pathAndSearch = `${parsed.pathname}${parsed.search}`;
  for (const re of ASIN_PATTERNS) {
    const match = pathAndSearch.match(re);
    if (match?.[1]) {
      const marketplace: AmazonMarketplace =
        host === 'amazon.com' || host.endsWith('.amazon.com')
          ? 'amazon.com'
          : 'amazon.in';
      return {
        asin: match[1].toUpperCase(),
        marketplace,
      };
    }
  }

  return null;
}

export function buildCanonicalAmazonProductUrl(
  asin: string,
  marketplace: AmazonMarketplace = 'amazon.in',
): string {
  return `https://www.${marketplace}/dp/${asin.toUpperCase()}`;
}

/**
 * Resolves Amazon short links (amzn.in, amzn.to, amazon.in/d/..., etc.) via a
 * strict SSRF-safe manual redirect loop (max 5 hops, 7s total deadline).
 */
export async function resolveAmazonShortLink(
  rawUrl: string,
): Promise<ResolvedAmazonLink> {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    throw new AmazonLinkResolveError(400, 'URL is required.');
  }

  let currentUrl: URL;
  try {
    currentUrl = new URL(trimmed);
  } catch {
    throw new AmazonLinkResolveError(400, 'Invalid URL format.');
  }

  if (currentUrl.protocol !== 'https:' && currentUrl.protocol !== 'http:') {
    throw new AmazonLinkResolveError(400, 'Only http/https Amazon URLs are supported.');
  }

  if (!isAllowedAmazonHost(currentUrl.hostname)) {
    throw new AmazonLinkResolveError(
      400,
      'Only Amazon links (amazon.in, amazon.com, amzn.in, amzn.to) can be resolved.',
    );
  }

  // Fast path: ASIN already present directly in URL (zero network hop)
  const directHit = extractAmazonAsinFromUrl(currentUrl.toString());
  if (directHit) {
    return {
      resolvedUrl: currentUrl.toString(),
      asin: directHit.asin,
      marketplace: directHit.marketplace,
      canonicalProductUrl: buildCanonicalAmazonProductUrl(
        directHit.asin,
        directHit.marketplace,
      ),
    };
  }

  const deadlineAt = Date.now() + TOTAL_TIMEOUT_MS;
  let lastUrl = currentUrl.toString();

  for (let hop = 0; hop < MAX_HOPS; hop += 1) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 100) {
      throw new AmazonLinkResolveError(
        504,
        'Timed out resolving Amazon short link. Paste the full /dp/ASIN link or enter ASIN manually.',
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remainingMs);
    let res: Response;
    try {
      res = await fetch(lastUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-IN,en;q=0.9',
        },
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AmazonLinkResolveError(
          504,
          'Timed out resolving Amazon short link. Paste the full /dp/ASIN link or enter ASIN manually.',
        );
      }
      throw new AmazonLinkResolveError(
        502,
        'Could not reach Amazon to resolve short link. Paste the full /dp/ASIN link or enter ASIN manually.',
      );
    } finally {
      clearTimeout(timer);
    }

    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      let nextUrl: URL;
      try {
        nextUrl = new URL(location, lastUrl);
      } catch {
        break;
      }
      if (
        (nextUrl.protocol !== 'https:' && nextUrl.protocol !== 'http:') ||
        !isAllowedAmazonHost(nextUrl.hostname)
      ) {
        throw new AmazonLinkResolveError(
          422,
          'Short link redirected outside allowed Amazon domains.',
        );
      }
      lastUrl = nextUrl.toString();
      const hopHit = extractAmazonAsinFromUrl(lastUrl);
      if (hopHit) {
        return {
          resolvedUrl: lastUrl,
          asin: hopHit.asin,
          marketplace: hopHit.marketplace,
          canonicalProductUrl: buildCanonicalAmazonProductUrl(
            hopHit.asin,
            hopHit.marketplace,
          ),
        };
      }
      continue;
    }

    // Check final URL if server answered 200 without another redirect
    const finalHit = extractAmazonAsinFromUrl(lastUrl);
    if (finalHit) {
      return {
        resolvedUrl: lastUrl,
        asin: finalHit.asin,
        marketplace: finalHit.marketplace,
        canonicalProductUrl: buildCanonicalAmazonProductUrl(
          finalHit.asin,
          finalHit.marketplace,
        ),
      };
    }

    // Some Amazon shorteners return HTML containing canonical <link rel="canonical"> or og:url
    try {
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('text/html')) {
        const html = (await res.text()).slice(0, 60_000);
        const canonicalMatch =
          html.match(
            /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i,
          ) ||
          html.match(
            /<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i,
          );
        if (canonicalMatch?.[1]) {
          const canonHit = extractAmazonAsinFromUrl(canonicalMatch[1]);
          if (canonHit) {
            return {
              resolvedUrl: canonicalMatch[1],
              asin: canonHit.asin,
              marketplace: canonHit.marketplace,
              canonicalProductUrl: buildCanonicalAmazonProductUrl(
                canonHit.asin,
                canonHit.marketplace,
              ),
            };
          }
        }
      }
    } catch {
      // Fall through to unresolved error
    }
    break;
  }

  throw new AmazonLinkResolveError(
    422,
    'Could not extract ASIN from this link. Paste the full Amazon /dp/ASIN link or enter ASIN manually.',
  );
}
