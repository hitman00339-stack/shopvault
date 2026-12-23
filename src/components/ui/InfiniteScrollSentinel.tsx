import { Card } from './Card';
import { Skeleton } from './Skeleton';
import { useInfiniteScroll } from '../../hooks/useInfiniteScroll';

export interface InfiniteScrollSentinelProps {
  hasMore: boolean;
  isFetchingNextPage: boolean;
  onLoadMore: () => void;
  itemCount: number;
  variant?: 'grid' | 'list';
  endLabel?: string;
}

/**
 * Invisible IntersectionObserver trigger paired with an inline skeleton loader
 * while the next page loads, and a quiet end-of-list caption once exhausted.
 */
export function InfiniteScrollSentinel({
  hasMore,
  isFetchingNextPage,
  onLoadMore,
  itemCount,
  variant = 'grid',
  endLabel = "You've reached the end",
}: InfiniteScrollSentinelProps) {
  const sentinelRef = useInfiniteScroll({
    hasMore,
    isFetchingNextPage,
    onLoadMore,
  });

  if (itemCount === 0 && !isFetchingNextPage) return null;

  return (
    <div className="sv-infinite-sentinel w-full">
      {hasMore && (
        <div
          ref={sentinelRef}
          aria-hidden="true"
          className="h-1 w-full pointer-events-none"
        />
      )}

      {isFetchingNextPage &&
        (variant === 'grid' ? (
          <div
            className="sv-product-grid w-full"
            aria-busy="true"
            aria-label="Loading more items"
          >
            {[0, 1].map((idx) => (
              <Card key={idx} className="flex flex-col gap-3">
                <Skeleton variant="card" />
                <Skeleton variant="heading" />
                <Skeleton variant="pill" />
              </Card>
            ))}
          </div>
        ) : (
          <Card
            className="p-4 flex flex-col gap-2 w-full"
            aria-busy="true"
            aria-label="Loading more rows"
          >
            <Skeleton variant="text" />
            <Skeleton variant="text" />
          </Card>
        ))}

      {!hasMore && !isFetchingNextPage && itemCount >= 24 && (
        <p className="sv-micro text-ink-tertiary text-center m-0 py-2">
          {endLabel}
        </p>
      )}
    </div>
  );
}
