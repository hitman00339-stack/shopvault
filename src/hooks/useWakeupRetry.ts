import { useCallback, useEffect, useRef, useState } from 'react';

export const WAKEUP_BACKOFF_SECONDS = [6, 8, 10, 12, 14] as const;
export const MAX_WAKEUP_RETRIES = WAKEUP_BACKOFF_SECONDS.length;
const CACHE_PREFIX = 'sv_marketplace_cache_v1:';
const MAX_CACHED_ITEMS = 48;

export interface MarketplaceCacheSnapshot<T> {
  items: T[];
  total: number;
  savedAt: number;
}

export function getNextBackoffSeconds(attemptIndex: number): number | null {
  if (attemptIndex < 0 || attemptIndex >= WAKEUP_BACKOFF_SECONDS.length) {
    return null;
  }
  return WAKEUP_BACKOFF_SECONDS[attemptIndex];
}

export function loadMarketplaceCache<T>(
  cacheKey: string,
): MarketplaceCacheSnapshot<T> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${CACHE_PREFIX}${cacheKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MarketplaceCacheSnapshot<T>>;
    if (
      !parsed ||
      !Array.isArray(parsed.items) ||
      typeof parsed.savedAt !== 'number'
    ) {
      return null;
    }
    return {
      items: parsed.items,
      total: typeof parsed.total === 'number' ? parsed.total : parsed.items.length,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function saveMarketplaceCache<T>(
  cacheKey: string,
  items: T[],
  total: number,
): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: MarketplaceCacheSnapshot<T> = {
      items: items.slice(0, MAX_CACHED_ITEMS),
      total,
      savedAt: Date.now(),
    };
    window.localStorage.setItem(
      `${CACHE_PREFIX}${cacheKey}`,
      JSON.stringify(payload),
    );
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export interface UseWakeupRetryOptions {
  isError: boolean;
  isFetching: boolean;
  onRetry: () => void;
  enabled?: boolean;
}

export interface UseWakeupRetryResult {
  retryAttempt: number;
  maxRetries: number;
  secondsLeft: number;
  isWaking: boolean;
  exhausted: boolean;
  progressPct: number;
  triggerManualRetry: () => void;
}

/**
 * Bounded auto-retry controller for Render cold-start wake-ups.
 * Retries up to 5 times (6s, 8s, 10s, 12s, 14s) and stops cleanly on success
 * or exhaustion so it never loops infinitely.
 */
export function useWakeupRetry({
  isError,
  isFetching,
  onRetry,
  enabled = true,
}: UseWakeupRetryOptions): UseWakeupRetryResult {
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [exhausted, setExhausted] = useState(false);

  const onRetryRef = useRef(onRetry);
  const intervalRef = useRef<number | null>(null);
  const awaitingResultRef = useRef(false);

  useEffect(() => {
    onRetryRef.current = onRetry;
  }, [onRetry]);

  const clearTimer = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      clearTimer();
      return;
    }

    if (!isError && !isFetching) {
      clearTimer();
      awaitingResultRef.current = false;
      setRetryAttempt(0);
      setSecondsLeft(0);
      setExhausted(false);
      return;
    }

    if (isFetching) {
      clearTimer();
      return;
    }

    if (isError && !isFetching) {
      if (awaitingResultRef.current) {
        awaitingResultRef.current = false;
      }
      const delaySec = getNextBackoffSeconds(retryAttempt);
      if (delaySec === null) {
        clearTimer();
        setSecondsLeft(0);
        setExhausted(true);
        return;
      }

      if (intervalRef.current !== null) return;

      setExhausted(false);
      setSecondsLeft(delaySec);
      intervalRef.current = window.setInterval(() => {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            clearTimer();
            awaitingResultRef.current = true;
            setRetryAttempt((n) => n + 1);
            onRetryRef.current();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
  }, [enabled, isError, isFetching, retryAttempt, clearTimer]);

  useEffect(() => {
    return () => clearTimer();
  }, [clearTimer]);

  const triggerManualRetry = useCallback(() => {
    clearTimer();
    awaitingResultRef.current = true;
    setExhausted(false);
    setRetryAttempt(0);
    setSecondsLeft(0);
    onRetryRef.current();
  }, [clearTimer]);

  const isWaking = enabled && isError && !exhausted;
  const activeAttempt = Math.min(MAX_WAKEUP_RETRIES, retryAttempt + (isWaking ? 1 : 0));
  const progressPct = isWaking
    ? Math.min(100, Math.round((activeAttempt / MAX_WAKEUP_RETRIES) * 100))
    : exhausted
      ? 100
      : 0;

  return {
    retryAttempt: activeAttempt,
    maxRetries: MAX_WAKEUP_RETRIES,
    secondsLeft,
    isWaking,
    exhausted,
    progressPct,
    triggerManualRetry,
  };
}
