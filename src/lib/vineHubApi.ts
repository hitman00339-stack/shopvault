import { API_BASE_URL, getAuthToken } from './apiClient';

export type VineAdminAuth = string | { mode: 'jwt' };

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

export interface VineBundledItem {
  orderNumber: string;
  productTitle: string;
  productImageUrl: string | null;
  available: number;
  orderDate: string | null;
}

export interface VineExpectedItem {
  id: string;
  memberCode: VineMemberCode | string | null;
  orderNumber: string;
  asin?: string | null;
  sourceAccount?: string | null;
  sourceAccountDisplay?: string | null;
  orderPlacedAt?: string | null;
  deliveryStatus?: string | null;
  last4: string;
  trackingLast6?: string;
  manualEntry?: boolean;
  assignedToName?: string | null;
  assignedToType?: string | null;
  autoPublished?: boolean;
  productTitle: string;
  productImageUrl: string | null;
  category?: string | null;
  pricingMode?: string | null;
  sellingPrice?: number | null;
  mrp?: number | null;
  available?: number | null;
  description?: string | null;
  linkedProductId?: string | null;
  expectedDate: string | null;
  expectedDelivery?: string | null;
  orderDate?: string | null;
  bundleCount?: number;
  bundledItems?: VineBundledItem[];
  linkedOrderNumbers?: string | null;
  recipient: string | null;
  shipToName?: string | null;
  shipToAddress?: string | null;
  isNirmalAddress?: boolean;
  nirmalNotifiedAt?: string | null;
  nirmalReminderSentAt?: string | null;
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
  receivedByLinkedMediatorId?: string | null;
  receivedByLinkedMediatorName?: string | null;
  sentByLinkedMediatorId?: string | null;
  sentByLinkedMediatorName?: string | null;
  linkedMediatorId?: string | null;
  linkedMediatorName?: string | null;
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
    sharedPending?: number;
    received: number;
    myReceived?: number;
    sentPending: number;
    mySent?: number;
    completed?: number;
    receivedToday: number;
  };
}

export interface VineAdminListResponse {
  items: VineExpectedItem[];
  total: number;
  hasMore: boolean;
  publishedProductIds?: string[];
  holders?: string[];
  counters: {
    pending?: number;
    inDelivery: number;
    received?: number;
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
  options: RequestInit & {
    pinHeader?: string;
    pin?: string;
    useAdminJwt?: boolean;
    timeoutMs?: number;
  },
): Promise<T> {
  const { pinHeader, pin, useAdminJwt, timeoutMs = 12000, ...init } = options;
  const headers = new Headers(init.headers);
  if (useAdminJwt) {
    const token = getAuthToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  } else if (pinHeader && pin) {
    headers.set(pinHeader, pin);
  }
  const isFormData =
    typeof FormData !== 'undefined' && init.body instanceof FormData;
  if (isFormData) {
    // Let the browser set multipart/form-data with boundary automatically
    headers.delete('Content-Type');
  } else if (init.body && !headers.has('Content-Type')) {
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
    sort?: 'orderPlacedAt' | 'receivedAt';
    q?: string;
    limit?: number;
    skip?: number;
  },
): Promise<VineExpectedResponse> {
  const qs = new URLSearchParams();
  if (params?.member && params.member !== 'ALL') qs.set('member', params.member);
  if (params?.status) qs.set('status', params.status);
  if (params?.sort) qs.set('sort', params.sort);
  if (params?.q?.trim()) qs.set('q', params.q.trim());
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
  autoReceive?: boolean;
  alreadyReceived?: boolean;
  receivedAt?: string | null;
  receivedByReceiverName?: string | null;
  assignedToName?: string | null;
  sessionId?: string;
  tokensCount?: number;
  matchedBy?: string | null;
  item?: VineExpectedItem;
  candidates?: VineExpectedItem[];
  singleCandidate?: VineExpectedItem | null;
}

export interface VinePersonSummary {
  name: string;
  pending: number;
  receivedHeld: number;
  sentPending: number;
  completed: number;
  items: VineExpectedItem[];
}

export interface VineByPersonResponse {
  unclaimed: {
    count: number;
    items: VineExpectedItem[];
  };
  people: VinePersonSummary[];
}

export function fetchVineByPerson(
  adminAuth: VineAdminAuth,
  name?: string,
): Promise<VineByPersonResponse> {
  const qs = new URLSearchParams();
  if (name?.trim()) qs.set('name', name.trim());
  const qStr = qs.toString();
  return vineFetch<VineByPersonResponse>(
    `/api/vine-hub/by-person${qStr ? `?${qStr}` : ''}`,
    {
      method: 'GET',
      ...resolveAdminFetchAuth(adminAuth),
    },
  );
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

function resolveAdminFetchAuth(adminAuth: VineAdminAuth): {
  useAdminJwt?: boolean;
  pinHeader?: string;
  pin?: string;
} {
  if (typeof adminAuth === 'object' && adminAuth.mode === 'jwt') {
    return { useAdminJwt: true };
  }
  return {
    pinHeader: 'x-vine-admin-pin',
    pin: typeof adminAuth === 'string' ? adminAuth : undefined,
  };
}

export function fetchVineReceivers(
  adminAuth: VineAdminAuth,
): Promise<{ receivers: VineReceiverProfile[] }> {
  return vineFetch<{ receivers: VineReceiverProfile[] }>(
    '/api/vine-hub/receivers',
    {
      method: 'GET',
      ...resolveAdminFetchAuth(adminAuth),
    },
  );
}

export function upsertVineReceiver(
  adminAuth: VineAdminAuth,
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
      ...resolveAdminFetchAuth(adminAuth),
      body: JSON.stringify(payload),
    },
  );
}

export function resetVineReceiverPin(
  adminAuth: VineAdminAuth,
  receiverId: string,
  newPin: string,
): Promise<{ ok: boolean; receiver: VineReceiverProfile }> {
  return vineFetch<{ ok: boolean; receiver: VineReceiverProfile }>(
    `/api/vine-hub/receivers/${encodeURIComponent(receiverId)}/pin`,
    {
      method: 'PATCH',
      ...resolveAdminFetchAuth(adminAuth),
      body: JSON.stringify({ pin: newPin }),
    },
  );
}

export function disableVineReceiver(
  adminAuth: VineAdminAuth,
  receiverId: string,
): Promise<{ ok: boolean; receiver: VineReceiverProfile }> {
  return vineFetch<{ ok: boolean; receiver: VineReceiverProfile }>(
    `/api/vine-hub/receivers/${encodeURIComponent(receiverId)}`,
    {
      method: 'DELETE',
      ...resolveAdminFetchAuth(adminAuth),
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
  auth: VineAdminAuth,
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
  const authOpts =
    role === 'admin'
      ? resolveAdminFetchAuth(auth)
      : {
          pinHeader: 'x-vine-receiver-pin',
          pin: typeof auth === 'string' ? auth : '',
        };
  return vineFetch<VineExpectedItem>(`/api/vine-hub/mark-sent/${encodeURIComponent(id)}`, {
    method: 'POST',
    ...authOpts,
    headers: role === 'receiver' ? getReceiverAttributionHeaders() : undefined,
    body: JSON.stringify(payload ?? {}),
  });
}

export function approveVineSent(
  adminAuth: VineAdminAuth,
  id: string,
  approvedBy = 'Admin',
): Promise<VineExpectedItem> {
  return vineFetch<VineExpectedItem>(
    `/api/vine-hub/approve-sent/${encodeURIComponent(id)}`,
    {
      method: 'POST',
      ...resolveAdminFetchAuth(adminAuth),
      body: JSON.stringify({ approvedBy }),
    },
  );
}

export function rejectVineSent(
  adminAuth: VineAdminAuth,
  id: string,
  reason?: string,
): Promise<VineExpectedItem> {
  return vineFetch<VineExpectedItem>(
    `/api/vine-hub/reject-sent/${encodeURIComponent(id)}`,
    {
      method: 'POST',
      ...resolveAdminFetchAuth(adminAuth),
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

export interface VineReceiverSummaryRow {
  key: string;
  name: string;
  total: number;
  received: number;
  sent: number;
  held: number;
  pending: number;
}

export interface VineReceiverPdfResponse {
  ok: boolean;
  receiverLabel: string;
  dateRangeLabel: string;
  statusFilter: string;
  generatedAt: string;
  summary: {
    total: number;
    received: number;
    sent: number;
    held: number;
    pending: number;
  };
  receiversSummary: VineReceiverSummaryRow[];
  items: VineExpectedItem[];
}

export interface VineNirmalStatusResponse {
  ok: boolean;
  configured: boolean;
  phoneMasked: string | null;
  phoneDigits?: string | null;
  phoneSource?: 'env' | 'receiver' | 'linked_user' | 'user_name' | 'none';
  lastWeeklyReport: {
    weekKey: string;
    sentAt: string;
    payload: Record<string, unknown>;
  } | null;
  pending10DayCount: number;
  stats: {
    weekKey: string;
    totalAssigned: number;
    receivedCount: number;
    sentCount: number;
    currentlyHeld: number;
    pendingUnreceived: number;
    weekAdded: number;
  };
}

export function fetchVineReceiverPdfData(
  adminAuth: VineAdminAuth,
  params?: { receiver?: string; from?: string; to?: string; status?: string },
): Promise<VineReceiverPdfResponse> {
  const qs = new URLSearchParams();
  if (params?.receiver) qs.set('receiver', params.receiver);
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  if (params?.status) qs.set('status', params.status);
  return vineFetch<VineReceiverPdfResponse>(
    `/api/vine-hub/receiver-pdf?${qs.toString()}`,
    {
      method: 'GET',
      ...resolveAdminFetchAuth(adminAuth),
    },
  );
}

export function fetchVineNirmalStatus(
  adminAuth: VineAdminAuth,
): Promise<VineNirmalStatusResponse> {
  return vineFetch<VineNirmalStatusResponse>('/api/vine-hub/nirmal/status', {
    method: 'GET',
    ...resolveAdminFetchAuth(adminAuth),
  });
}

export function triggerNirmalUnreceivedReminder(
  adminAuth: VineAdminAuth,
  options?: { force?: boolean },
): Promise<{
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  count: number;
  sentTo?: string;
}> {
  return vineFetch('/api/vine-hub/nirmal/send-unreceived-reminder', {
    method: 'POST',
    ...resolveAdminFetchAuth(adminAuth),
    body: JSON.stringify({ force: Boolean(options?.force) }),
  });
}

export function setNirmalWhatsappNumberApi(
  adminAuth: VineAdminAuth,
  phone: string,
): Promise<{
  ok: boolean;
  phone?: string;
  phoneMasked?: string;
  envOverrides?: boolean;
  error?: string;
}> {
  return vineFetch('/api/vine-hub/nirmal/set-number', {
    method: 'POST',
    ...resolveAdminFetchAuth(adminAuth),
    body: JSON.stringify({ phone }),
  });
}

export function triggerNirmalWeeklyReport(
  adminAuth: VineAdminAuth,
  options?: { force?: boolean },
): Promise<{
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  weekKey: string;
  sentTo?: string;
}> {
  return vineFetch('/api/vine-hub/nirmal/send-weekly-report', {
    method: 'POST',
    ...resolveAdminFetchAuth(adminAuth),
    body: JSON.stringify({ force: Boolean(options?.force) }),
  });
}

export function fetchVineAdminList(
  adminAuth: VineAdminAuth,
  params?: {
    status?: VineStatus | 'ALL';
    holder?: string;
    q?: string;
    limit?: number;
    skip?: number;
  },
): Promise<VineAdminListResponse> {
  const qs = new URLSearchParams();
  if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
  if (params?.holder?.trim()) qs.set('holder', params.holder.trim());
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  qs.set('limit', String(params?.limit ?? 50));
  qs.set('skip', String(params?.skip ?? 0));
  return vineFetch<VineAdminListResponse>(`/api/vine-hub/list?${qs.toString()}`, {
    method: 'GET',
    ...resolveAdminFetchAuth(adminAuth),
  });
}

export function publishVineParcelToFixedStore(
  adminAuth: VineAdminAuth,
  id: string,
): Promise<{ ok: boolean; productId: string }> {
  return vineFetch<{ ok: boolean; productId: string }>(
    `/api/vine-hub/publish/${encodeURIComponent(id)}`,
    {
      method: 'POST',
      ...resolveAdminFetchAuth(adminAuth),
    },
  );
}

export function unpublishVineParcelFromFixedStore(
  adminAuth: VineAdminAuth,
  id: string,
): Promise<{ ok: boolean }> {
  return vineFetch<{ ok: boolean }>(
    `/api/vine-hub/unpublish/${encodeURIComponent(id)}`,
    {
      method: 'POST',
      ...resolveAdminFetchAuth(adminAuth),
    },
  );
}

export function deleteVineItem(
  adminAuth: VineAdminAuth,
  id: string,
  options: { confirm: boolean; hideProduct?: boolean },
): Promise<{ ok: boolean }> {
  return vineFetch<{ ok: boolean }>(`/api/vine-hub/item/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    ...resolveAdminFetchAuth(adminAuth),
    body: JSON.stringify({
      confirm: options.confirm,
      hideProduct: Boolean(options.hideProduct),
    }),
  });
}

export function deleteVineLog(
  adminAuth: VineAdminAuth,
  id: string,
  confirm: boolean,
): Promise<{ ok: boolean }> {
  return vineFetch<{ ok: boolean }>(`/api/vine-hub/log/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    ...resolveAdminFetchAuth(adminAuth),
    body: JSON.stringify({ confirm }),
  });
}

export function createManualVineItem(
  adminAuth: VineAdminAuth,
  payload: {
    productTitle: string;
    trackingId: string;
    productImageUrl?: string | null;
    category?: string | null;
    pricingMode?: 'FIXED' | 'REQUEST';
    sellingPrice?: number | null;
    mrp?: number | null;
    available?: number | null;
    description?: string | null;
    expectedDate?: string | null;
    orderDate?: string | null;
    note?: string | null;
    orderNumber?: string | null;
  },
): Promise<{ ok: boolean; item: VineExpectedItem }> {
  return vineFetch<{ ok: boolean; item: VineExpectedItem }>(
    '/api/vine-hub/manual-item',
    {
      method: 'POST',
      ...resolveAdminFetchAuth(adminAuth),
      body: JSON.stringify(payload),
    },
  );
}

export function updateVineExpectedItem(
  adminAuth: VineAdminAuth,
  id: string,
  payload: {
    productTitle?: string;
    productImageUrl?: string | null;
    trackingId?: string | null;
    expectedDate?: string | null;
    orderDate?: string | null;
    available?: number;
    category?: string | null;
    pricingMode?: 'FIXED' | 'REQUEST';
    sellingPrice?: number | null;
    mrp?: number | null;
    description?: string | null;
    recipient?: string | null;
  },
): Promise<{ ok: boolean; item: VineExpectedItem }> {
  return vineFetch<{ ok: boolean; item: VineExpectedItem }>(
    `/api/vine-hub/expected/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      ...resolveAdminFetchAuth(adminAuth),
      body: JSON.stringify(payload),
    },
  );
}

export function uploadVineImage(
  adminAuth: VineAdminAuth,
  file: File,
): Promise<{ url: string; imageUrl: string }> {
  const formData = new FormData();
  formData.append('image', file, file.name || 'vine-product.webp');
  return vineFetch<{ url: string; imageUrl: string }>(
    '/api/vine-hub/upload-image',
    {
      method: 'POST',
      ...resolveAdminFetchAuth(adminAuth),
      body: formData,
      timeoutMs: 45_000,
    },
  );
}

export interface VineFixedProductItem {
  id: string;
  name: string;
  imageUrl: string;
  category: string;
  pricingMode: string;
  offerPrice: number;
  actualPrice: number;
  available: number;
  isVisible: boolean;
  status: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  vineLink: {
    id: string;
    trackingId: string | null;
    status: string;
    receivedByReceiverName: string | null;
    receivedAt: string | null;
  } | null;
}

export function fetchVineFixedStoreProducts(
  adminAuth: VineAdminAuth,
  params?: {
    q?: string;
    filter?: 'all' | 'active' | 'hidden' | 'linked' | 'unlinked';
    limit?: number;
    skip?: number;
  },
): Promise<{ items: VineFixedProductItem[]; total: number; hasMore: boolean }> {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.filter && params.filter !== 'all') qs.set('filter', params.filter);
  qs.set('limit', String(params?.limit ?? 50));
  qs.set('skip', String(params?.skip ?? 0));
  return vineFetch<{ items: VineFixedProductItem[]; total: number; hasMore: boolean }>(
    `/api/vine-hub/fixed-store-products?${qs.toString()}`,
    {
      method: 'GET',
      ...resolveAdminFetchAuth(adminAuth),
    },
  );
}

export function linkVineTrackingToProduct(
  adminAuth: VineAdminAuth,
  payload: { productId: string; trackingId: string; expectedDate?: string | null },
): Promise<{ ok: boolean; item: VineExpectedItem }> {
  return vineFetch<{ ok: boolean; item: VineExpectedItem }>(
    '/api/vine-hub/link-tracking',
    {
      method: 'POST',
      ...resolveAdminFetchAuth(adminAuth),
      body: JSON.stringify(payload),
    },
  );
}

export interface VineFixedSaleRow {
  id: string;
  source: 'MANUAL' | 'DIRECT_ORDER';
  soldAt: string;
  productId: string | null;
  productName: string;
  buyerName: string;
  buyerPhone: string | null;
  quantity: number;
  amount: number;
  status: string;
  note: string | null;
}

export function markVineFixedSold(
  adminAuth: VineAdminAuth,
  payload: {
    productId?: string | null;
    productName?: string;
    amount: number;
    buyerName: string;
    buyerPhone?: string | null;
    quantity?: number;
    soldAt?: string;
    note?: string | null;
  },
): Promise<{ ok: boolean; sale: VineFixedSaleRow }> {
  return vineFetch<{ ok: boolean; sale: VineFixedSaleRow }>(
    '/api/vine-hub/mark-fixed-sold',
    {
      method: 'POST',
      ...resolveAdminFetchAuth(adminAuth),
      body: JSON.stringify(payload),
    },
  );
}

export function fetchVineFixedSales(
  adminAuth: VineAdminAuth,
  params?: {
    q?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
    skip?: number;
  },
): Promise<{
  items: VineFixedSaleRow[];
  total: number;
  hasMore: boolean;
  totals: { manualTotal: number; ordersTotal: number; grandTotal: number };
}> {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.startDate) qs.set('startDate', params.startDate);
  if (params?.endDate) qs.set('endDate', params.endDate);
  qs.set('limit', String(params?.limit ?? 50));
  qs.set('skip', String(params?.skip ?? 0));
  return vineFetch(
    `/api/vine-hub/fixed-sales?${qs.toString()}`,
    {
      method: 'GET',
      ...resolveAdminFetchAuth(adminAuth),
    },
  );
}

export function createBulkManualVineItems(
  adminAuth: VineAdminAuth,
  text: string,
): Promise<{
  created: number;
  skipped: number;
  errors: string[];
  items: VineExpectedItem[];
}> {
  return vineFetch<{
    created: number;
    skipped: number;
    errors: string[];
    items: VineExpectedItem[];
  }>('/api/vine-hub/manual-bulk', {
    method: 'POST',
    ...resolveAdminFetchAuth(adminAuth),
    body: JSON.stringify({ text }),
  });
}

export interface VineLedgerResponse {
  ok: boolean;
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
  summary: {
    total: number;
    byAccount: {
      rajat: number;
      vikas: number;
      satyendra: number;
      unassigned: number;
    };
    byStatus: {
      EXPECTED: number;
      RECEIVED: number;
      SENT: number;
      COMPLETED: number;
    };
    pending: number;
    received: number;
    sent: number;
    completed: number;
  };
  items: VineExpectedItem[];
}

export function fetchVineLedger(
  adminAuth: VineAdminAuth,
  params?: {
    sourceAccount?: string;
    status?: string;
    receiver?: string;
    shipToSearch?: string;
    fromDate?: string;
    toDate?: string;
    q?: string;
    sort?: 'orderPlacedAt' | 'receivedAt';
    page?: number;
    limit?: number;
  },
): Promise<VineLedgerResponse> {
  const qs = new URLSearchParams();
  if (params?.sourceAccount && params.sourceAccount !== 'all') {
    qs.set('sourceAccount', params.sourceAccount);
  }
  if (params?.status && params.status !== 'ALL') {
    qs.set('status', params.status);
  }
  if (params?.receiver && params.receiver !== 'all') {
    qs.set('receiver', params.receiver);
  }
  if (params?.shipToSearch?.trim()) qs.set('shipToSearch', params.shipToSearch.trim());
  if (params?.fromDate) qs.set('fromDate', params.fromDate);
  if (params?.toDate) qs.set('toDate', params.toDate);
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.sort) qs.set('sort', params.sort);
  qs.set('page', String(params?.page ?? 1));
  qs.set('limit', String(params?.limit ?? 50));
  return vineFetch<VineLedgerResponse>(`/api/vine-hub/ledger?${qs.toString()}`, {
    method: 'GET',
    ...resolveAdminFetchAuth(adminAuth),
  });
}

export function assignVineUnknownLog(
  adminAuth: VineAdminAuth,
  logId: string,
  payload: {
    assignedToName?: string;
    memberCode?: VineMemberCode;
    trackingId?: string;
    orderNumber?: string;
    productTitle: string;
    amwb?: string;
    markReceived?: boolean;
  },
): Promise<{ ok: boolean; item: VineExpectedItem }> {
  return vineFetch<{ ok: boolean; item: VineExpectedItem }>(
    `/api/vine-hub/unknown/${encodeURIComponent(logId)}/assign`,
    {
      method: 'POST',
      ...resolveAdminFetchAuth(adminAuth),
      body: JSON.stringify(payload),
    },
  );
}
