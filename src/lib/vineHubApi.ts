import { API_BASE_URL } from './apiClient';

export type VineMemberCode = 'A' | 'B' | 'C';
export type VineStatus = 'EXPECTED' | 'RECEIVED' | 'HANDED_OVER';

export interface VineExpectedItem {
  id: string;
  memberCode: VineMemberCode | string;
  orderNumber: string;
  last4: string;
  productTitle: string;
  productImageUrl: string | null;
  expectedDate: string | null;
  recipient: string | null;
  shipmentId: string | null;
  trackingId: string | null;
  amwb: string | null;
  status: VineStatus;
  receivedAt: string | null;
  handedOverAt: string | null;
  publishedProductId: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VineUnknownLog {
  id: string;
  expectedId: string | null;
  orderNumber: string | null;
  memberCode: string | null;
  productTitle: string | null;
  productImageUrl: string | null;
  receivedBy: string | null;
  receivedAt: string;
  isUnknown: boolean;
  scanCode: string | null;
  notes: string | null;
}

export interface VineExpectedResponse {
  items: VineExpectedItem[];
  total: number;
  hasMore: boolean;
  counters: {
    toReceive: number;
    receivedToday: number;
  };
}

export interface VineAdminListResponse {
  items: VineExpectedItem[];
  total: number;
  hasMore: boolean;
  counters: {
    inDelivery: number;
    receivedAtHub: number;
    handedOver: number;
    unknown: number;
  };
  grouped: {
    inDelivery: VineExpectedItem[];
    receivedAtHub: VineExpectedItem[];
    handedOver: VineExpectedItem[];
  };
  unknownLogs: VineUnknownLog[];
}

export class VineApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'VineApiError';
    this.status = status;
  }
}

export const VINE_RECEIVER_PIN_KEY = 'vine_receiver_pin';
export const VINE_ADMIN_PIN_KEY = 'vine_admin_pin';

export function loadVinePin(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

export function saveVinePin(key: string, pin: string): void {
  try {
    window.localStorage.setItem(key, pin.trim());
  } catch {
    // Ignore storage quota errors
  }
}

export function clearVinePin(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

async function vineFetch<T>(
  path: string,
  options: RequestInit & { pinHeader?: string; pin?: string; timeoutMs?: number },
): Promise<T> {
  const { pinHeader, pin, timeoutMs = 12000, ...init } = options;
  const headers = new Headers(init.headers);
  if (pinHeader && pin) {
    headers.set(pinHeader, pin);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
    const text = await res.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }
    if (!res.ok) {
      const msg =
        typeof payload === 'object' && payload !== null && 'error' in payload
          ? String((payload as { error: unknown }).error)
          : `Request failed (${res.status})`;
      throw new VineApiError(res.status, msg);
    }
    return payload as T;
  } catch (err) {
    if (err instanceof VineApiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new VineApiError(408, 'Request timed out. Please retry.');
    }
    throw new VineApiError(0, 'Network error. Please check connection and retry.');
  } finally {
    window.clearTimeout(timer);
  }
}

export function fetchVineExpected(
  pin: string,
  params?: {
    member?: VineMemberCode | 'ALL';
    status?: VineStatus;
    limit?: number;
    skip?: number;
  },
): Promise<VineExpectedResponse> {
  const qs = new URLSearchParams();
  if (params?.member && params.member !== 'ALL') qs.set('member', params.member);
  if (params?.status) qs.set('status', params.status);
  qs.set('limit', String(params?.limit ?? 50));
  qs.set('skip', String(params?.skip ?? 0));
  return vineFetch<VineExpectedResponse>(`/api/vine-hub/expected?${qs.toString()}`, {
    method: 'GET',
    pinHeader: 'x-vine-receiver-pin',
    pin,
  });
}

export function scanMatchVineParcel(
  pin: string,
  code: string,
): Promise<{ matched: boolean; item?: VineExpectedItem }> {
  return vineFetch<{ matched: boolean; item?: VineExpectedItem }>(
    '/api/vine-hub/scan-match',
    {
      method: 'POST',
      pinHeader: 'x-vine-receiver-pin',
      pin,
      body: JSON.stringify({ code }),
    },
  );
}

export function markVineParcelReceived(
  pin: string,
  id: string,
  payload?: { scanCode?: string; notes?: string },
): Promise<VineExpectedItem> {
  return vineFetch<VineExpectedItem>(`/api/vine-hub/receive/${encodeURIComponent(id)}`, {
    method: 'POST',
    pinHeader: 'x-vine-receiver-pin',
    pin,
    body: JSON.stringify(payload ?? {}),
  });
}

export function reportVineUnknownParcel(
  pin: string,
  payload: { note?: string; memberCode?: VineMemberCode | ''; scanCode?: string },
): Promise<{ ok: boolean; log: VineUnknownLog }> {
  return vineFetch<{ ok: boolean; log: VineUnknownLog }>('/api/vine-hub/unknown', {
    method: 'POST',
    pinHeader: 'x-vine-receiver-pin',
    pin,
    body: JSON.stringify(payload),
  });
}

export function fetchVineAdminList(
  pin: string,
  params?: {
    status?: VineStatus | 'ALL';
    member?: VineMemberCode | 'ALL';
    q?: string;
    limit?: number;
    skip?: number;
  },
): Promise<VineAdminListResponse> {
  const qs = new URLSearchParams();
  if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
  if (params?.member && params.member !== 'ALL') qs.set('member', params.member);
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  qs.set('limit', String(params?.limit ?? 50));
  qs.set('skip', String(params?.skip ?? 0));
  return vineFetch<VineAdminListResponse>(`/api/vine-hub/list?${qs.toString()}`, {
    method: 'GET',
    pinHeader: 'x-vine-admin-pin',
    pin,
  });
}

export function markVineParcelHandedOver(
  pin: string,
  id: string,
): Promise<VineExpectedItem> {
  return vineFetch<VineExpectedItem>(`/api/vine-hub/handover/${encodeURIComponent(id)}`, {
    method: 'POST',
    pinHeader: 'x-vine-admin-pin',
    pin,
  });
}

export function publishVineParcelToFixedStore(
  pin: string,
  id: string,
): Promise<{ ok: boolean; productId: string }> {
  return vineFetch<{ ok: boolean; productId: string }>(
    `/api/vine-hub/publish/${encodeURIComponent(id)}`,
    {
      method: 'POST',
      pinHeader: 'x-vine-admin-pin',
      pin,
    },
  );
}

export function unpublishVineParcelFromFixedStore(
  pin: string,
  id: string,
): Promise<{ ok: boolean }> {
  return vineFetch<{ ok: boolean }>(
    `/api/vine-hub/unpublish/${encodeURIComponent(id)}`,
    {
      method: 'POST',
      pinHeader: 'x-vine-admin-pin',
      pin,
    },
  );
}

export function assignVineUnknownLog(
  pin: string,
  logId: string,
  payload: {
    memberCode: VineMemberCode;
    orderNumber: string;
    productTitle: string;
    amwb?: string;
    markReceived?: boolean;
  },
): Promise<{ ok: boolean; item: VineExpectedItem }> {
  return vineFetch<{ ok: boolean; item: VineExpectedItem }>(
    `/api/vine-hub/unknown/${encodeURIComponent(logId)}/assign`,
    {
      method: 'POST',
      pinHeader: 'x-vine-admin-pin',
      pin,
      body: JSON.stringify(payload),
    },
  );
}

export function deleteVineUnknownLog(
  pin: string,
  logId: string,
): Promise<{ ok: boolean }> {
  return vineFetch<{ ok: boolean }>(
    `/api/vine-hub/unknown/${encodeURIComponent(logId)}`,
    {
      method: 'DELETE',
      pinHeader: 'x-vine-admin-pin',
      pin,
    },
  );
}
