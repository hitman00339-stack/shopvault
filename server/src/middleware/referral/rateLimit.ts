import type { NextFunction, Request, Response } from 'express';
import { extractTrustedClientIp } from '../../utils/referral/ip';
import { hashIp } from '../../utils/referral/crypto';

interface Bucket {
  count: number;
  resetAt: number;
}

const stores = new Map<string, Map<string, Bucket>>();

function getStore(name: string): Map<string, Bucket> {
  let store = stores.get(name);
  if (!store) {
    store = new Map<string, Bucket>();
    stores.set(name, store);
  }
  return store;
}

// Periodically prune expired rate-limit entries to keep memory bounded
const pruneTimer = setInterval(() => {
  const now = Date.now();
  for (const store of stores.values()) {
    for (const [key, bucket] of store.entries()) {
      if (bucket.resetAt <= now) {
        store.delete(key);
      }
    }
  }
}, 5 * 60 * 1000);
pruneTimer.unref?.();

export function createReferralRateLimiter(options: {
  name: string;
  windowMs: number;
  max: number;
  keyFn?: (req: Request) => string;
  message?: string;
}) {
  const store = getStore(options.name);
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = options.keyFn
      ? options.keyFn(req)
      : hashIp(extractTrustedClientIp(req));
    const now = Date.now();
    const existing = store.get(key);

    if (!existing || existing.resetAt <= now) {
      store.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.max) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((existing.resetAt - now) / 1000),
      );
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error:
          options.message ||
          'Too many requests. Please wait a moment and try again.',
        retryAfterSec,
      });
      return;
    }

    existing.count += 1;
    next();
  };
}
