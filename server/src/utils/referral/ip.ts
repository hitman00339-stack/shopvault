import type { Request } from 'express';
import { hashIp } from './crypto';

function parseTrustProxyHops(): number {
  const raw = process.env.REFERRAL_TRUST_PROXY_HOPS?.trim();
  if (raw !== undefined && raw !== '') {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 5) {
      return parsed;
    }
  }
  return process.env.NODE_ENV === 'production' ? 1 : 0;
}

/**
 * Extracts client IP safely without modifying global Express `trust proxy`.
 * Reads rightmost untrusted hop from X-Forwarded-For so spoofed leftmost values
 * are never blindly trusted.
 */
export function extractTrustedClientIp(req: Request): string {
  const hops = parseTrustProxyHops();
  const remote = req.socket?.remoteAddress || '0.0.0.0';

  if (hops <= 0) {
    return remote.replace(/^::ffff:/, '');
  }

  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    const chain = forwarded
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (chain.length > 0) {
      const idx = Math.max(0, chain.length - hops);
      return chain[idx].replace(/^::ffff:/, '');
    }
  }

  return remote.replace(/^::ffff:/, '');
}

export function extractIpRiskContext(req: Request): {
  ipHash: string;
  proxySuspect: boolean;
} {
  const ip = extractTrustedClientIp(req);
  const forwarded = req.headers['x-forwarded-for'];
  const via = req.headers.via;
  const xRealIp = req.headers['x-real-ip'];
  const chainLen =
    typeof forwarded === 'string'
      ? forwarded.split(',').filter((s) => s.trim()).length
      : 0;
  // Multiple proxy hops / explicit Via header raise a soft risk flag (never auto-reject)
  const proxySuspect =
    chainLen > Math.max(2, parseTrustProxyHops() + 1) ||
    (typeof via === 'string' && via.trim().length > 0 && Boolean(xRealIp));

  return {
    ipHash: hashIp(ip),
    proxySuspect,
  };
}
