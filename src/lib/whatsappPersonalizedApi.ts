import { API_BASE_URL, fetchWithWakeRetry, getAuthToken } from './apiClient';

export type PersonalizedAudience = 'USERS' | 'MEDIATORS' | 'BOTH' | 'SELECTED';

export interface PersonalizedCampaign {
  id: string;
  title: string;
  audience: PersonalizedAudience | string;
  templateText: string;
  imageUrl: string | null;
  status: 'DRAFT' | 'READY' | 'SENDING' | 'SENT' | 'PARTIAL' | 'FAILED' | string;
  totalCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  createdBy: string | null;
  createdAt: string;
  sentAt: string | null;
}

export interface PersonalizedCampaignItem {
  id: string;
  userId: string | null;
  name: string;
  role: 'USER' | 'MEDIATOR' | string;
  phoneMasked: string;
  status: string;
  error: string | null;
  sentAt: string | null;
}

export interface EligibleRecipient {
  id: string;
  name: string;
  role: 'USER' | 'MEDIATOR';
  phoneMasked: string;
  hasValidPhone: boolean;
}

export interface PersonalizedPreviewResponse {
  ok: boolean;
  totalCount: number;
  sendableCount: number;
  skippedNoPhoneCount: number;
  audienceCounts: {
    users: number;
    mediators: number;
  };
  sampleRendered: Array<{
    name: string;
    role: string;
    phoneMasked: string;
    renderedText: string;
  }>;
  imageUrl: string | null;
}

export interface PersonalizedListResponse {
  ok: boolean;
  items: PersonalizedCampaign[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface PersonalizedDetailResponse {
  ok: boolean;
  campaign: PersonalizedCampaign;
  items: PersonalizedCampaignItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface PersonalizedSendResponse {
  ok: boolean;
  async: boolean;
  campaign?: PersonalizedCampaign;
  campaignId?: string;
  pendingCount?: number;
  failedCount?: number;
  status?: string;
  processedCount?: number;
  sentDelta?: number;
  failedDelta?: number;
  skippedDelta?: number;
}

async function personalizedRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  const isFormData =
    typeof FormData !== 'undefined' && init.body instanceof FormData;
  if (init.body && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getAuthToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetchWithWakeRetry(
    `${API_BASE_URL}/api/admin/whatsapp-personalized${path}`,
    {
      ...init,
      headers,
    },
  );
  const text = await res.text();
  let data: Record<string, unknown> | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const errMsg =
      (data && typeof data.error === 'string' && data.error) ||
      `Request failed (${res.status}).`;
    throw new Error(errMsg);
  }
  return data as T;
}

export function uploadPersonalizedCampaignImage(
  file: File,
): Promise<{ ok: boolean; url: string }> {
  const form = new FormData();
  form.append('image', file);
  return personalizedRequest<{ ok: boolean; url: string }>('/upload-image', {
    method: 'POST',
    body: form,
  });
}

export function fetchEligiblePersonalizedRecipients(params: {
  q?: string;
  role?: string;
}): Promise<{ ok: boolean; recipients: EligibleRecipient[] }> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.role) qs.set('role', params.role);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return personalizedRequest<{ ok: boolean; recipients: EligibleRecipient[] }>(
    `/recipients${suffix}`,
  );
}

export function previewPersonalizedCampaign(payload: {
  audience: PersonalizedAudience;
  templateText: string;
  imageUrl?: string | null;
  selectedUserIds?: string[];
}): Promise<PersonalizedPreviewResponse> {
  return personalizedRequest<PersonalizedPreviewResponse>('/preview', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createPersonalizedCampaign(payload: {
  title: string;
  audience: PersonalizedAudience;
  templateText: string;
  imageUrl?: string | null;
  selectedUserIds?: string[];
}): Promise<{
  ok: boolean;
  id: string;
  campaign: PersonalizedCampaign;
  audienceCounts: { users: number; mediators: number };
  sendableCount: number;
  skippedNoPhoneCount: number;
}> {
  return personalizedRequest('/create', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function sendPersonalizedCampaign(
  id: string,
  options: { skipQuietHours?: boolean } = {},
): Promise<PersonalizedSendResponse> {
  return personalizedRequest<PersonalizedSendResponse>(
    `/${encodeURIComponent(id)}/send`,
    {
      method: 'POST',
      body: JSON.stringify(options),
    },
  );
}

export function resendFailedPersonalizedCampaign(
  id: string,
  options: { skipQuietHours?: boolean } = {},
): Promise<PersonalizedSendResponse> {
  return personalizedRequest<PersonalizedSendResponse>(
    `/${encodeURIComponent(id)}/resend-failed`,
    {
      method: 'POST',
      body: JSON.stringify(options),
    },
  );
}

export function listPersonalizedCampaigns(params: {
  page?: number;
  limit?: number;
  q?: string;
  status?: string;
}): Promise<PersonalizedListResponse> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.q) qs.set('q', params.q);
  if (params.status) qs.set('status', params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return personalizedRequest<PersonalizedListResponse>(suffix);
}

export function getPersonalizedCampaignDetail(
  id: string,
  params: { page?: number; limit?: number; status?: string } = {},
): Promise<PersonalizedDetailResponse> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.status) qs.set('status', params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return personalizedRequest<PersonalizedDetailResponse>(
    `/${encodeURIComponent(id)}${suffix}`,
  );
}
