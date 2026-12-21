import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchCategories, type ProductCategoryRecord } from '../lib/api';
import { PRODUCT_CATEGORIES } from '../lib/constants';
import { queryKeys } from '../lib/queryClient';

export function useCategories() {
  const query = useQuery<ProductCategoryRecord[]>({
    queryKey: queryKeys.categories,
    queryFn: () => fetchCategories(),
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  const categories = useMemo<string[]>(() => {
    if (query.data && query.data.length > 0) {
      return query.data.filter((c) => c.isActive !== false).map((c) => c.name);
    }
    return [...PRODUCT_CATEGORIES];
  }, [query.data]);

  const categoryPills = useMemo<string[]>(
    () => ['All', ...categories],
    [categories],
  );

  return {
    ...query,
    categories,
    categoryPills,
  };
}
