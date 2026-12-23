import { useEffect, useRef } from 'react';

export interface UseInfiniteScrollOptions {
  hasMore: boolean;
  isFetchingNextPage: boolean;
  onLoadMore: () => void;
  rootMargin?: string;
  enabled?: boolean;
}

/**
 * Triggers `onLoadMore` automatically via IntersectionObserver when the returned
 * sentinel element scrolls near the viewport.
 */
export function useInfiniteScroll({
  hasMore,
  isFetchingNextPage,
  onLoadMore,
  rootMargin = '320px 0px',
  enabled = true,
}: UseInfiniteScrollOptions) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onLoadMore);

  useEffect(() => {
    callbackRef.current = onLoadMore;
  }, [onLoadMore]);

  useEffect(() => {
    if (!enabled || !hasMore || isFetchingNextPage) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          callbackRef.current();
        }
      },
      { rootMargin, threshold: 0 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, hasMore, isFetchingNextPage, rootMargin]);

  return sentinelRef;
}

/**
 * Deduplicates paginated list items by `id`, preserving first-seen order.
 */
export function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}
