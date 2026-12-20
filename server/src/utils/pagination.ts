export interface PaginationResult {
  take: number;
  skip: number;
}

export function parsePaginationParams(
  query: Record<string, unknown>,
  defaultTake = 24,
  maxTake = 100,
): PaginationResult {
  const rawTake = query.take ?? query.limit;
  const parsedTake = Number(rawTake);
  const take =
    Number.isFinite(parsedTake) && parsedTake > 0
      ? Math.min(Math.floor(parsedTake), maxTake)
      : defaultTake;

  const rawSkip = query.skip;
  if (rawSkip !== undefined && rawSkip !== '') {
    const parsedSkip = Number(rawSkip);
    return {
      take,
      skip: Number.isFinite(parsedSkip) && parsedSkip > 0 ? Math.floor(parsedSkip) : 0,
    };
  }

  const parsedPage = Number(query.page);
  const skip =
    Number.isFinite(parsedPage) && parsedPage > 1
      ? (Math.floor(parsedPage) - 1) * take
      : 0;

  return { take, skip };
}
