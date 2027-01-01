import { API_BASE_URL, fetchWithWakeRetry, getAuthToken } from './apiClient';

export type OnboardingSource =
  | 'WA_INBOUND'
  | 'REFERRAL_REGISTER'
  | 'USER_SIGNUP'
  | 'ORDER'
  | 'DIRECT_ORDER'
  | 'SUPPORT'
  | 'MANUAL';

export type OnboardingStatus =
  | 'PENDING'
  | 'SENT'
  | 'SKIPPED_EXISTING'
  | 'SKIPPED_QUIET_HOURS'
  | 'FAILED';

export interface WhatsappOnboardingItem {
  id: string;
  phoneMasked: string;
  phoneLast4: string;
  source: OnboardingSource | string;
  messageSent: boolean;
  sentAt: string | null;
  status: OnboardingStatus | string;
  error: string | null;
  createdAt: string;
}

export interface WhatsappOnboardingListResponse {
  ok: boolean;
  items: WhatsappOnboardingItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  counts: {
    total: number;
    sent: number;
    skippedExisting: number;
    skippedQuietHours: number;
    failed: number;
    pending: number;
  };
}

export interface WhatsappOnboardingActionResponse {
  ok: boolean;
  result: {
    sent: boolean;
    status: string;
    reason?: string;
    error?: string;
  };
  item: WhatsappOnboardingItem | null;
}

async function onboardingRequest<T>(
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
    `${API_BASE_URL}/api/admin/whatsapp-onboarding${path}`,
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
      (data &&
        typeof data.result === 'object' &&
        data.result !== null &&
        'error' in data.result &&
        typeof (data.result as { error?: unknown }).error === 'string' &&
        (data.result as { error: string }).error) ||
      `Request failed (${res.status}).`;
    throw new Error(errMsg);
  }
  return data as T;
}

export function listWhatsappOnboarding(params: {
  page?: number;
  limit?: number;
  status?: string;
  source?: string;
  q?: string;
}): Promise<WhatsappOnboardingListResponse> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.status) qs.set('status', params.status);
  if (params.source) qs.set('source', params.source);
  if (params.q) qs.set('q', params.q);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return onboardingRequest<WhatsappOnboardingListResponse>(suffix);
}

export function resendWhatsappOnboarding(
  id: string,
  options: { force?: boolean; skipQuietHours?: boolean } = {},
): Promise<WhatsappOnboardingActionResponse> {
  return onboardingRequest<WhatsappOnboardingActionResponse>(
    `/${encodeURIComponent(id)}/resend`,
    {
      method: 'POST',
      body: JSON.stringify(options),
    },
  );
}

export function triggerManualWhatsappOnboarding(payload: {
  phone: string;
  skipQuietHours?: boolean;
  force?: boolean;
}): Promise<WhatsappOnboardingActionResponse> {
  return onboardingRequest<WhatsappOnboardingActionResponse>('/manual', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
