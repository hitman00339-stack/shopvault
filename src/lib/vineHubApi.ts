import { API_BASE_URL } from './apiClient';

export type VineMemberCode = 'A' | 'B' | 'C';
export type VineStatus =
  | 'EXPECTED'
  | 'RECEIVED'
  | 'SENT'
  | 'COMPLETED'
  | 'HANDED_OVER';

export interface VineReceiverProfile {
  id: string;
  name: string;
  linkedMediatorId?: string | null;
  linkedMediatorName?: string | null;
  isActive?: boolean;
  createdAt?: string;
}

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
  receivedByReceiverId: string | null;
  receivedByReceiverName: string | null;
  sentAt: string | null;
  sentBy: string | null;
  sentByReceiverId: string | null;
  sentByReceiverName: string | null;
  sentToName: string | null;
  sentToPhone: string | null;
  sentToMemberCode: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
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
    received: number;
    sentPending: number;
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
    sentPendingApproval: number;
    completed: number;
    handedOver: number;
    unknown: number;
  };
  grouped: {
    inDelivery: VineExpectedItem[];
    receivedAtHub: VineExpectedItem[];
    sentPendingApproval: VineExpectedItem[];
    completed: VineExpectedItem[];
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
export const VINE_RECEIVER_ID_KEY = 'vine_receiver_id';
export const VINE_RECEIVER_NAME_KEY = 'vine_receiver_name';
export const VINE_ADMIN_PIN_KEY = 'vine_admin_pin';

export function loadVineReceiverIdentity(): {
  pin: string;
  id: string;
  name: string;
} {
  return {
    pin: loadVinePin(VINE_RECEIVER_PIN_KEY),
    id: loadVinePin(VINE_RECEIVER_ID_KEY),
    name: loadVinePin(VINE_RECEIVER_NAME_KEY),
  };
}

export function saveVineReceiverIdentity(
  pin: string,
  receiver: VineReceiverProfile,
): void {
  saveVinePin(VINE_RECEIVER_PIN_KEY, pin);
  saveVinePin(VINE_RECEIVER_ID_KEY, receiver.id);
  saveVinePin(VINE_RECEIVER_NAME_KEY, receiver.name);
}

export function clearVineReceiverIdentity(): void {
  clearVinePin(VINE_RECEIVER_PIN_KEY);
  clearVinePin(VINE_RECEIVER_ID_KEY);
  clearVinePin(VINE_RECEIVER_NAME_KEY);
}

function getReceiverAttributionHeaders(): Record<string, string> {
  const id = loadVinePin(VINE_RECEIVER_ID_KEY);
  const name = loadVinePin(VINE_RECEIVER_NAME_KEY);
  const out: Record<string, string> = {};
  if (id) out['x-vine-receiver-id'] = id;
  if (name) out['x-vine-receiver-name'] = name;
  return out;
}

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

export function fetchVineReceivedToday(
  pin: string,
  limit = 20,
): Promise<VineExpectedResponse> {
  return vineFetch<VineExpectedResponse>(
    `/api/vine-hub/expected?receivedToday=1&limit=${Math.min(20, Math.max(1, limit))}`,
    {
      method: 'GET',
      pinHeader: 'x-vine-receiver-pin',
      pin,
    },
  );
}

export interface VineScanMatchResponse {
  matched: boolean;
  sessionId?: string;
  tokensCount?: number;
  matchedBy?: string | null;
  item?: VineExpectedItem;
  candidates?: VineExpectedItem[];
  singleCandidate?: VineExpectedItem | null;
}

export function scanMatchVineParcel(
  pin: string,
  code: string,
  sessionId?: string | null,
): Promise<VineScanMatchResponse> {
  return vineFetch<VineScanMatchResponse>('/api/vine-hub/scan-match', {
    method: 'POST',
    pinHeader: 'x-vine-receiver-pin',
    pin,
    body: JSON.stringify({ code, ...(sessionId ? { sessionId } : {}) }),
  });
}

export function resetVineScanSession(
  pin: string,
  sessionId?: string | null,
): Promise<{ ok: boolean }> {
  return vineFetch<{ ok: boolean }>('/api/vine-hub/scan-session/reset', {
    method: 'POST',
    pinHeader: 'x-vine-receiver-pin',
    pin,
    body: JSON.stringify({ sessionId: sessionId ?? '' }),
  });
}

export function loginVineReceiver(
  pin: string,
): Promise<{ ok: boolean; receiver: VineReceiverProfile }> {
  return vineFetch<{ ok: boolean; receiver: VineReceiverProfile }>(
    '/api/vine-hub/receiver-login',
    {
      method: 'POST',
      body: JSON.stringify({ pin }),
    },
  );
}

export function fetchVineReceivers(
  adminPin: string,
): Promise<{ receivers: VineReceiverProfile[] }> {
  return vineFetch<{ receivers: VineReceiverProfile[] }>(
    '/api/vine-hub/receivers',
    {
      method: 'GET',
      pinHeader: 'x-vine-admin-pin',
      pin: adminPin,
    },
  );
}

export function upsertVineReceiver(
  adminPin: string,
  payload: {
    id?: string;
    name: string;
    pin?: string;
    linkedMediatorId?: string | null;
    linkedMediatorName?: string | null;
    isActive?: boolean;
  },
): Promise<{ ok: boolean; receiver: VineReceiverProfile }> {
  return vineFetch<{ ok: boolean; receiver: VineReceiverProfile }>(
    '/api/vine-hub/receivers',
    {
      method: 'POST',
      pinHeader: 'x-vine-admin-pin',
      pin: adminPin,
      body: JSON.stringify(payload),
    },
  );
}

export function resetVineReceiverPin(
  adminPin: string,
  receiverId: string,
  newPin: string,
): Promise<{ ok: boolean; receiver: VineReceiverProfile }> {
  return vineFetch<{ ok: boolean; receiver: VineReceiverProfile }>(
    `/api/vine-hub/receivers/${encodeURIComponent(receiverId)}/pin`,
    {
      method: 'PATCH',
      pinHeader: 'x-vine-admin-pin',
      pin: adminPin,
      body: JSON.stringify({ pin: newPin }),
    },
  );
}

export function disableVineReceiver(
  adminPin: string,
  receiverId: string,
): Promise<{ ok: boolean; receiver: VineReceiverProfile }> {
  return vineFetch<{ ok: boolean; receiver: VineReceiverProfile }>(
    `/api/vine-hub/receivers/${encodeURIComponent(receiverId)}`,
    {
      method: 'DELETE',
      pinHeader: 'x-vine-admin-pin',
      pin: adminPin,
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
    headers: getReceiverAttributionHeaders(),
    body: JSON.stringify(payload ?? {}),
  });
}

export function markVineParcelSent(
  pin: string,
  id: string,
  payload?: {
    sentBy?: string;
    sentToName?: string;
    sentToPhone?: string;
    sentToMemberCode?: VineMemberCode | '';
    note?: string;
  },
  role: 'receiver' | 'admin' = 'receiver',
): Promise<VineExpectedItem> {
  return vineFetch<VineExpectedItem>(`/api/vine-hub/mark-sent/${encodeURIComponent(id)}`, {
    method: 'POST',
    pinHeader: role === 'admin' ? 'x-vine-admin-pin' : 'x-vine-receiver-pin',
    pin,
    headers: role === 'receiver' ? getReceiverAttributionHeaders() : undefined,
    body: JSON.stringify(payload ?? {}),
  });
}

export function approveVineSent(
  pin: string,
  id: string,
  approvedBy = 'Admin',
): Promise<VineExpectedItem> {
  return vineFetch<VineExpectedItem>(
    `/api/vine-hub/approve-sent/${encodeURIComponent(id)}`,
    {
      method: 'POST',
      pinHeader: 'x-vine-admin-pin',
      pin,
      body: JSON.stringify({ approvedBy }),
    },
  );
}

export function rejectVineSent(
  pin: string,
  id: string,
  reason?: string,
): Promise<VineExpectedItem> {
  return vineFetch<VineExpectedItem>(
    `/api/vine-hub/reject-sent/${encodeURIComponent(id)}`,
    {
      method: 'POST',
      pinHeader: 'x-vine-admin-pin',
      pin,
      body: JSON.stringify({ reason }),
    },
  );
}

export function reportVineUnknownParcel(
  pin: string,
  payload: { note?: string; memberCode?: VineMemberCode | ''; scanCode?: string },
): Promise<{ ok: boolean; log: VineUnknownLog }> {
  return vineFetch<{ ok: boolean; log: VineUnknownLog }>('/api/vine-hub/unknown', {
    method: 'POST',
    pinHeader: 'x-vine-receiver-pin',
    pin,
    headers: getReceiverAttributionHeaders(),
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

export function deleteVineItem(
  pin: string,
  id: string,
  options: { confirm: boolean; hideProduct?: boolean },
): Promise<{ ok: boolean }> {
  return vineFetch<{ ok: boolean }>(`/api/vine-hub/item/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    pinHeader: 'x-vine-admin-pin',
    pin,
    body: JSON.stringify({
      confirm: options.confirm,
      hideProduct: Boolean(options.hideProduct),
    }),
  });
}

export function deleteVineLog(
  pin: string,
  id: string,
  confirm: boolean,
): Promise<{ ok: boolean }> {
  return vineFetch<{ ok: boolean }>(`/api/vine-hub/log/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    pinHeader: 'x-vine-admin-pin',
    pin,
    body: JSON.stringify({ confirm }),
  });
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
