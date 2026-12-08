import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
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
  userOrders: ['orders', 'user'] as const,
  mediatorOrders: ['orders', 'mediator'] as const,
  adminOrders: ['orders', 'admin'] as const,
  adminOrdersFiltered: (submittedStartDate?: string, submittedEndDate?: string) =>
    ['orders', 'admin', submittedStartDate ?? '', submittedEndDate ?? ''] as const,
  mediators: ['mediators'] as const,
  adminUsers: ['users', 'admin'] as const,
  mediatorDetails: (id: string) => ['users', 'mediator-details', id] as const,
  mediatorCatalog: (id: string) => ['users', 'mediator-catalog', id] as const,
  sharedMediatorView: (shareId: string) => ['public', 'mediator', shareId] as const,
  commissions: ['commissions'] as const,
  abandonedCarts: ['orders', 'abandoned'] as const,
};
