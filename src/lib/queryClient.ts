import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10 * 60 * 1000,
      gcTime: 15 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
      networkMode: 'always',
    },
  },
});

export const queryKeys = {
  products: ['products'] as const,
  mediatorProducts: ['products', 'mediator'] as const,
  brands: ['brands'] as const,
  categories: ['categories'] as const,
  adminCategories: ['categories', 'admin'] as const,
  userOrders: ['orders', 'user'] as const,
  mediatorOrders: ['orders', 'mediator'] as const,
  adminOrders: ['orders', 'admin'] as const,
  adminOrdersFiltered: (submittedStartDate?: string, submittedEndDate?: string) =>
    ['orders', 'admin', submittedStartDate ?? '', submittedEndDate ?? ''] as const,
  adminCompletedOrders: (filters?: {
    brandId?: string;
    productId?: string;
    mediatorId?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  }) =>
    [
      'orders',
      'admin',
      'completed',
      filters?.brandId ?? '',
      filters?.productId ?? '',
      filters?.mediatorId ?? '',
      filters?.startDate ?? '',
      filters?.endDate ?? '',
      filters?.search ?? '',
    ] as const,
  adminOverdueReviews: (filters?: {
    brandId?: string;
    mediatorId?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  }) =>
    [
      'orders',
      'admin',
      'overdue-reviews',
      filters?.brandId ?? '',
      filters?.mediatorId ?? '',
      filters?.startDate ?? '',
      filters?.endDate ?? '',
      filters?.search ?? '',
    ] as const,
  mediatorOverdueReviews: (filters?: { search?: string }) =>
    ['orders', 'mediator', 'overdue-reviews', filters?.search ?? ''] as const,
  notifications: ['notifications'] as const,
  mediators: ['mediators'] as const,
  adminUsers: ['users', 'admin'] as const,
  mediatorDetails: (id: string) => ['users', 'mediator-details', id] as const,
  mediatorCatalog: (id: string) => ['users', 'mediator-catalog', id] as const,
  sharedMediatorView: (shareId: string) => ['public', 'mediator', shareId] as const,
  specialCatalog: (shareId: string) => ['public', 'special-catalog', shareId] as const,
  fixedCatalog: (shareId: string) => ['public', 'fixed-catalog', shareId] as const,
  fixedCatalogSettings: ['fixed-catalog', 'settings'] as const,
  fixedProduct: (productId: string) => ['public', 'fixed-product', productId] as const,
  myDirectOrders: ['direct-orders', 'my'] as const,
  adminDirectOrders: (status?: string, limit?: number) =>
    ['direct-orders', 'admin', status ?? 'ALL', limit ?? 50] as const,
  adminProducts: (catalogFilter?: string, limit?: number) =>
    ['admin', 'products', catalogFilter ?? 'All', limit ?? 24] as const,
  adminFixedCatalog: (take?: number, skip?: number) =>
    ['admin', 'fixed-catalog', take ?? 24, skip ?? 0] as const,
  myPriceRequests: ['requests', 'my'] as const,
  adminPriceRequests: (status?: string) =>
    ['admin', 'requests', status ?? 'ALL'] as const,
  commissions: ['commissions'] as const,
  abandonedCarts: ['orders', 'abandoned'] as const,
};
