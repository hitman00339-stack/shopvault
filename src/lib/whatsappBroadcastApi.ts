import { API_BASE_URL, fetchWithWakeRetry, getAuthToken } from './apiClient';

export type BroadcastMode = 'COPY_READY' | 'PROVIDER_BROADCAST';

export interface BroadcastPreviewItem {
  productId: string;
  name: string;
  imageUrl: string | null;
  imageMissing?: boolean;
  category: string;
  sourcePlatform: string;
  pricingMode: string;
  catalogType?: string;
  offerPrice: number;
  actualPrice: number;
  visiblePrice?: number | null;
  mrp?: number;
  discountPercent?: number;
  dealFee: number | null;
  dealModel: string | null;
  available: number;
  status: string;
  productCode: string;
  publicUrl: string;
  orderLink: string;
  caption: string;
  channelPost: string;
  waOrderLink: string | null;
  dealTypeLabel: string;
}

export interface BroadcastProductFilter {
  category?: string;
  brandId?: string;
  status?: string;
  pricingMode?: string;
  search?: string;
}

export interface BroadcastRecord {
  id: string;
  title: string | null;
  messageTemplate: string | null;
  productIds: string[];
  mode: BroadcastMode;
  provider: string | null;
  status: string;
  totalCount: number;
  sentCount: number;
  failedCount: number;
  createdBy: string | null;
  createdAt: string;
  sentAt: string | null;
}

export interface BroadcastDetailItem {
  id: string;
  productId: string;
  status: string;
  deliveryMode?: 'image' | 'text_fallback' | 'text' | null;
  error: string | null;
  sentAt: string | null;
  preview: BroadcastPreviewItem | null;
}

export interface BroadcastSubscriber {
  id: string;
  phone: string;
  name: string | null;
  isActive: boolean;
  optedInAt: string;
}

export interface WhatsappSenderStatus {
  provider: string | null;
  configured: boolean;
  graphVersion: string;
}

async function broadcastRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getAuthToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetchWithWakeRetry(
    `${API_BASE_URL}/api/admin/whatsapp-broadcast${path}`,
    {
      ...init,
      headers,
    },
  );
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error?: unknown }).error ?? 'Request failed.')
        : `Request failed (${res.status}).`;
    throw new Error(msg);
  }
  return data as T;
}

export function previewWhatsappBroadcast(payload: {
  productIds?: string[];
  filter?: BroadcastProductFilter;
  messageTemplate?: string;
}) {
  return broadcastRequest<{
    ok: boolean;
    items: BroadcastPreviewItem[];
    total: number;
    publicAppUrl: string;
    orderWhatsappNumber?: string | null;
    channelPostsAll?: string | null;
    senderStatus: WhatsappSenderStatus;
  }>('/preview', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createWhatsappBroadcast(payload: {
  productIds?: string[];
  filter?: BroadcastProductFilter;
  mode: BroadcastMode;
  title?: string;
  messageTemplate?: string;
}) {
  return broadcastRequest<{
    ok: boolean;
    broadcast: BroadcastRecord;
    items: BroadcastPreviewItem[];
    orderWhatsappNumber?: string | null;
    channelPostsAll?: string | null;
  }>('/create', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function listWhatsappBroadcasts(take = 20, skip = 0) {
  return broadcastRequest<{
    ok: boolean;
    total: number;
    hasMore: boolean;
    broadcasts: BroadcastRecord[];
    senderStatus: WhatsappSenderStatus;
  }>(`?take=${take}&skip=${skip}`);
}

export function getWhatsappBroadcastDetail(id: string) {
  return broadcastRequest<{
    ok: boolean;
    broadcast: BroadcastRecord;
    items: BroadcastDetailItem[];
    orderWhatsappNumber?: string | null;
    channelPostsAll?: string | null;
    copyReadyText: string;
  }>(`/${encodeURIComponent(id)}`);
}

export function sendWhatsappBroadcast(
  id: string,
  target: 'channel' | 'subscribers' = 'subscribers',
) {
  return broadcastRequest<{
    ok: boolean;
    status: string;
    fallbackMode?: 'COPY_READY';
    queued?: boolean;
    sentCount?: number;
    failedCount?: number;
    skippedCount?: number;
    subscriberCount?: number;
    instructions?: string;
    copyReadyText?: string;
  }>(`/${encodeURIComponent(id)}/send`, {
    method: 'POST',
    body: JSON.stringify({ target }),
  });
}

export function listBroadcastSubscribers(includeInactive = true) {
  return broadcastRequest<{
    ok: boolean;
    total: number;
    activeCount: number;
    subscribers: BroadcastSubscriber[];
  }>(`/subscribers?includeInactive=${includeInactive ? 'true' : 'false'}`);
}

export function addBroadcastSubscriber(payload: { phone: string; name?: string }) {
  return broadcastRequest<{
    ok: boolean;
    subscriber: BroadcastSubscriber;
  }>('/subscribers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deactivateBroadcastSubscriber(id: string) {
  return broadcastRequest<{
    ok: boolean;
    subscriber: BroadcastSubscriber;
  }>(`/subscribers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
