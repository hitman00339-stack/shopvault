import type { MediatorProfile, MediatorStatus } from '../data/mediator';
import type {
  Brand,
  OrderSubmission,
  Product,
  VerificationStatus,
} from '../data/products';
import {
  apiClient,
  clearAuthToken,
  getAuthToken,
  resolveAssetUrl,
  setAuthToken,
} from './apiClient';

export type AuthRole = 'user' | 'mediator' | 'admin';

export interface AuthSession {
  id: string;
  name: string;
  email: string;
  role: AuthRole;
  mediatorId?: string;
  mediatorStatus?: MediatorStatus | null;
}

interface AuthResponse {
  token: string;
  user: AuthSession;
}

const SESSION_KEY = 'sv_auth_session';
const SAVED_KEY = 'sv_saved_products';
const RECENT_KEY = 'sv_recent_products';

export function formatINR(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function discountPercent(actual: number, offer: number): number {
  if (actual <= 0 || offer >= actual) return 0;
  return Math.round(((actual - offer) / actual) * 100);
}

export function loadSession(): AuthSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (raw) {
      return JSON.parse(raw) as AuthSession;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function saveSession(session: AuthSession): void {
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSession(): void {
  clearAuthToken();
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

function normalizeOrder(order: OrderSubmission): OrderSubmission {
  return {
    ...order,
    screenshotUrl: resolveAssetUrl(order.screenshotUrl),
  };
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<AuthSession> {
  const data = await apiClient<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: input.email.trim(),
      password: input.password,
    }),
  });
  setAuthToken(data.token);
  saveSession(data.user);
  return data.user;
}

export async function signupUser(input: {
  name: string;
  email: string;
  password: string;
  role: 'user' | 'mediator';
}): Promise<AuthSession> {
  const data = await apiClient<AuthResponse>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      name: input.name.trim(),
      email: input.email.trim(),
      password: input.password,
      role: input.role,
    }),
  });
  setAuthToken(data.token);
  saveSession(data.user);
  return data.user;
}

export async function fetchCurrentUser(): Promise<AuthSession | null> {
  if (!getAuthToken()) return null;
  try {
    const data = await apiClient<{ user: AuthSession }>('/api/auth/me');
    saveSession(data.user);
    return data.user;
  } catch {
    return loadSession();
  }
}

export async function fetchMediators(): Promise<MediatorProfile[]> {
  return apiClient<MediatorProfile[]>('/api/auth/mediators');
}

export async function updateMediatorStatus(
  id: string,
  status: MediatorStatus,
): Promise<MediatorProfile> {
  return apiClient<MediatorProfile>(`/api/auth/mediators/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function fetchBrands(): Promise<Brand[]> {
  return apiClient<Brand[]>('/api/brands');
}

export async function createBrand(name: string): Promise<Brand> {
  return apiClient<Brand>('/api/brands', {
    method: 'POST',
    body: JSON.stringify({ name: name.trim() }),
  });
}

export async function fetchProducts(): Promise<Product[]> {
  return apiClient<Product[]>('/api/products');
}

export async function createProduct(
  product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<Product> {
  return apiClient<Product>('/api/products', {
    method: 'POST',
    body: JSON.stringify(product),
  });
}

export async function updateProduct(
  id: string,
  product: Partial<Product>,
): Promise<Product> {
  return apiClient<Product>(`/api/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(product),
  });
}

export async function deleteProduct(id: string): Promise<void> {
  await apiClient<void>(`/api/products/${id}`, {
    method: 'DELETE',
  });
}

export async function submitOrder(formData: FormData): Promise<OrderSubmission> {
  const created = await apiClient<OrderSubmission>('/api/orders', {
    method: 'POST',
    body: formData,
  });
  return normalizeOrder(created);
}

export async function fetchUserOrders(): Promise<OrderSubmission[]> {
  if (!getAuthToken()) return [];
  const orders = await apiClient<OrderSubmission[]>('/api/orders/user');
  return orders.map(normalizeOrder);
}

export async function fetchMediatorOrders(): Promise<OrderSubmission[]> {
  if (!getAuthToken()) return [];
  const orders = await apiClient<OrderSubmission[]>('/api/orders/mediator');
  return orders.map(normalizeOrder);
}

export async function fetchAllOrders(): Promise<OrderSubmission[]> {
  if (!getAuthToken()) return [];
  const orders = await apiClient<OrderSubmission[]>('/api/orders');
  return orders.map(normalizeOrder);
}

export async function verifyOrder(
  orderId: string,
  status: VerificationStatus,
  note?: string,
): Promise<OrderSubmission> {
  const updated = await apiClient<OrderSubmission>(
    `/api/orders/${orderId}/verify`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status, note }),
    },
  );
  return normalizeOrder(updated);
}

export function loadSavedProductIds(): string[] {
  try {
    const raw = window.localStorage.getItem(SAVED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as string[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Fallback
  }
  return ['prod-keychron-k2', 'prod-anker-gan'];
}

export function toggleSavedProductId(id: string): string[] {
  const current = loadSavedProductIds();
  const next = current.includes(id)
    ? current.filter((x) => x !== id)
    : [id, ...current];
  try {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

export function loadRecentProductIds(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as string[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Fallback
  }
  return ['prod-sony-wh1000', 'prod-apple-pencil', 'prod-benq-screenbar'];
}

export function recordRecentProductId(id: string): string[] {
  const current = loadRecentProductIds().filter((x) => x !== id);
  const next = [id, ...current].slice(0, 6);
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}
