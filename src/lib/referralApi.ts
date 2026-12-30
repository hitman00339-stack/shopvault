import { API_BASE_URL, fetchWithWakeRetry, getAuthToken } from './apiClient';

const SESSION_KEY = 'sv_referral_session_token';
const ATTRIBUTION_KEY = 'sv_referral_attribution_token';
const REF_CODE_KEY = 'sv_referral_code_fallback';
const DEVICE_ID_KEY = 'sv_referral_device_id';

export class ReferralApiError extends Error {
  status: number;
  code?: string;
  retryAfterSec?: number;
  constructor(status: number, message: string, code?: string, retryAfterSec?: number) {
    super(message);
    this.name = 'ReferralApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export function getReferralSessionToken(): string | null {
  try {
    return window.localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function saveReferralSessionToken(token: string): void {
  try {
    window.localStorage.setItem(SESSION_KEY, token);
  } catch {
    // Ignore storage errors
  }
}

export function clearReferralSessionToken(): void {
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function saveAttribution(token: string, code: string): void {
  try {
    window.localStorage.setItem(ATTRIBUTION_KEY, token);
    window.localStorage.setItem(REF_CODE_KEY, code.toUpperCase());
  } catch {
    // Ignore storage errors
  }
}

export function getStoredAttribution(): { token: string | null; code: string | null } {
  try {
    return {
      token: window.localStorage.getItem(ATTRIBUTION_KEY),
      code: window.localStorage.getItem(REF_CODE_KEY),
    };
  } catch {
    return { token: null, code: null };
  }
}

export function clearStoredAttribution(): void {
  try {
    window.localStorage.removeItem(ATTRIBUTION_KEY);
    window.localStorage.removeItem(REF_CODE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Privacy-conscious pseudonymous browser risk ID (random UUID, NO canvas/audio fingerprinting).
 */
export function getReferralDeviceContext() {
  let deviceRiskId = '';
  try {
    deviceRiskId = window.localStorage.getItem(DEVICE_ID_KEY) || '';
    if (!deviceRiskId) {
      deviceRiskId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `rf-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      window.localStorage.setItem(DEVICE_ID_KEY, deviceRiskId);
    }
  } catch {
    deviceRiskId = '';
  }

  const w = typeof window !== 'undefined' ? window.screen?.width ?? 0 : 0;
  const h = typeof window !== 'undefined' ? window.screen?.height ?? 0 : 0;
  const screenBucket =
    w > 0 && h > 0 ? `${Math.round(w / 100) * 100}x${Math.round(h / 100) * 100}` : undefined;

  return {
    deviceRiskId: deviceRiskId || undefined,
    platformHint:
      typeof navigator !== 'undefined' ? navigator.platform?.slice(0, 64) : undefined,
    localeHint:
      typeof navigator !== 'undefined' ? navigator.language?.slice(0, 32) : undefined,
    tzOffsetMin: new Date().getTimezoneOffset(),
    screenBucket,
  };
}

async function referralRequest<T>(
  path: string,
  options: RequestInit & { authMode?: 'none' | 'participant' | 'admin' } = {},
): Promise<T> {
  const { authMode = 'none', ...init } = options;
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (authMode === 'participant') {
    const token = getReferralSessionToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  } else if (authMode === 'admin') {
    const token = getAuthToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetchWithWakeRetry(`${API_BASE_URL}/api/referral/v1${path}`, {
    ...init,
    headers,
  });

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
    const errObj = (data ?? {}) as {
      error?: string;
      code?: string;
      retryAfterSec?: number;
    };
    throw new ReferralApiError(
      res.status,
      errObj.error || `Request failed (${res.status}).`,
      errObj.code,
      errObj.retryAfterSec,
    );
  }

  return data as T;
}

export interface ReferralOtpProviderStatus {
  emailResendConfigured: boolean;
  smsProviderConfigured: boolean;
  configuredSmsProvider: string | null;
  devMockAllowed: boolean;
  availableChannels: string[];
}

export interface ReferralFaqItem {
  question: string;
  answer: string;
}

export interface ReferralPublicProduct {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  stock: number;
}

export interface ReferralPublicReward {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  requiredEligible: number;
  stock: number;
  unlocked?: boolean;
}

export interface ReferralPublicCampaignResponse {
  campaign: {
    id: string;
    slug: string;
    title: string;
    heroHeadline: string;
    heroSubtitle: string;
    description: string;
    rulesText: string;
    faq: ReferralFaqItem[];
    privacyText: string;
    supportContact: string | null;
    status: string;
    targetReferrals: number;
    retentionDays: number;
    maxWinners: number | null;
    whatsappChannelUrl: string | null;
    whatsappVerifyNumberConfigured?: boolean;
    startsAt: string | null;
    endsAt: string | null;
    products: ReferralPublicProduct[];
    rewards: ReferralPublicReward[];
  } | null;
  otpProvider: ReferralOtpProviderStatus;
  whatsappWebhook: {
    configured: boolean;
    label: string;
  };
}

export interface ReferralWhatsappInfo {
  code: string | null;
  expiresAt: string | null;
  contactVerifiedAt: string | null;
  contactVerifiedMethod: string | null;
  whatsappChannelUrl: string | null;
  clickToChatUrl: string | null;
  prefilledMessage: string | null;
  webhookConfigured?: boolean;
}

export interface ReferralDashboardResponse {
  participant: {
    id: string;
    fullName: string;
    phoneLast4: string;
    status: string;
    otpVerifiedAt: string | null;
    joinClaimedAt: string | null;
    contactVerifiedAt: string | null;
    contactVerifiedMethod: string | null;
    joinedAt: string;
  };
  campaign: {
    id: string;
    slug: string;
    title: string;
    targetReferrals: number;
    retentionDays: number;
    status: string;
    whatsappChannelUrl: string | null;
  };
  referralCode: string | null;
  shareCount: number;
  whatsapp: ReferralWhatsappInfo;
  stats: {
    visits: number;
    registrations: number;
    otpVerified: number;
    joinClaims: number;
    contactVerified: number;
    pending: number;
    eligible: number;
    rejected: number;
    target: number;
    remaining: number;
  };
  rewards: ReferralPublicReward[];
  claims: Array<{
    id: string;
    rewardId: string;
    status: string;
    eligibleCountSnap: number;
    reward: { id: string; title: string; description: string | null; imageUrl: string | null; requiredEligible: number };
    delivery: {
      status: string;
      courierName: string | null;
      trackingNumber: string | null;
      trackingUrl: string | null;
      dispatchedAt: string | null;
      deliveredAt: string | null;
    } | null;
  }>;
}

export interface ReferralMyReferralItem {
  id: string;
  maskedName: string;
  maskedPhone: string;
  status: string;
  statusLabel: string;
  statusTone: 'neutral' | 'info' | 'warning' | 'success' | 'danger';
  reason: string | null;
  contactVerifiedAt: string | null;
  retentionEndsAt: string | null;
  eligibleAt: string | null;
  createdAt: string;
}

export function fetchPublicCampaign(slug?: string) {
  const qs = slug ? `?slug=${encodeURIComponent(slug)}` : '';
  return referralRequest<ReferralPublicCampaignResponse>(`/campaign${qs}`);
}

export function trackReferralVisit(code: string) {
  return referralRequest<{
    attributionToken: string;
    code: string;
    campaign: { id: string; slug: string; title: string };
    referrerFirstName: string;
    expiresAt: string;
  }>('/referral/track', {
    method: 'POST',
    body: JSON.stringify({ code, ...getReferralDeviceContext() }),
  });
}

export function sendReferralOtp(payload: {
  phone: string;
  purpose: 'REGISTER' | 'LOGIN';
  campaignSlug?: string;
}) {
  return referralRequest<{
    ok: boolean;
    campaignId: string;
    verificationId: string;
    channel: string;
    expiresAt: string;
    cooldownSec: number;
    devOtp?: string;
  }>('/send-otp', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function verifyReferralOtp(payload: {
  phone: string;
  otp: string;
  purpose: 'REGISTER' | 'LOGIN';
  campaignSlug?: string;
}) {
  return referralRequest<{
    ok: boolean;
    purpose: 'REGISTER' | 'LOGIN';
    verificationId?: string;
    otpProof?: string;
    channel?: string;
    sessionToken?: string;
    participant?: {
      id: string;
      fullName: string;
      phoneLast4: string;
      status: string;
      referralCode: string | null;
      whatsapp: ReferralWhatsappInfo;
    };
  }>('/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ ...payload, ...getReferralDeviceContext() }),
  });
}

export function registerReferralParticipant(payload: {
  fullName: string;
  phone: string;
  whatsappNumber?: string;
  consentAccepted: boolean;
  verificationId?: string;
  otpProof?: string;
  attributionToken?: string | null;
  referralCode?: string | null;
  campaignSlug?: string;
}) {
  return referralRequest<{
    ok: boolean;
    sessionToken: string;
    participant: {
      id: string;
      fullName: string;
      phoneLast4: string;
      status: string;
      referralCode: string;
      whatsapp: ReferralWhatsappInfo;
    };
  }>('/register', {
    method: 'POST',
    body: JSON.stringify({ ...payload, ...getReferralDeviceContext() }),
  });
}

export function fetchReferralDashboard() {
  return referralRequest<ReferralDashboardResponse>('/dashboard', {
    authMode: 'participant',
  });
}

export function fetchMyReferrals(skip = 0, limit = 25) {
  return referralRequest<{ total: number; hasMore: boolean; items: ReferralMyReferralItem[] }>(
    `/my-referrals?skip=${skip}&limit=${limit}`,
    { authMode: 'participant' },
  );
}

export function fetchReferralRewardStatus() {
  return referralRequest<{
    eligibleCount: number;
    targetReferrals: number;
    rewards: ReferralPublicReward[];
    claims: Array<{
      id: string;
      rewardId: string;
      rewardTitle: string;
      status: string;
      eligibleCountSnap: number;
      delivery: {
        status: string;
        courierName: string | null;
        trackingNumber: string | null;
        trackingUrl: string | null;
        dispatchedAt: string | null;
        deliveredAt: string | null;
      } | null;
    }>;
  }>('/reward-status', { authMode: 'participant' });
}

export function claimChannelJoin() {
  return referralRequest<{ ok: boolean; whatsapp: ReferralWhatsappInfo }>('/claim-channel-join', {
    method: 'POST',
    authMode: 'participant',
  });
}

export function trackReferralShare() {
  return referralRequest<{ ok: boolean; updated: number }>('/referral/share', {
    method: 'POST',
    authMode: 'participant',
  });
}

export function logoutReferralSession() {
  return referralRequest<{ ok: boolean }>('/logout', {
    method: 'POST',
    authMode: 'participant',
  });
}

// =====================================================================
// Admin APIs (reuse existing ShopVault Admin JWT via getAuthToken())
// =====================================================================

export interface ReferralAdminOverview {
  metrics: {
    campaigns: number;
    activeCampaigns: number;
    participants: number;
    contactVerified: number;
    referrals: number;
    fraudReviewQueue: number;
    eligibleReferrals: number;
    pendingRewardClaims: number;
  };
  otpProvider: ReferralOtpProviderStatus;
  whatsappWebhook: {
    configured: boolean;
    verifyTokenConfigured: boolean;
    appSecretConfigured: boolean;
    label: string;
  };
}

export function fetchAdminReferralOverview() {
  return referralRequest<ReferralAdminOverview>('/admin/overview', {
    authMode: 'admin',
  });
}

export function fetchAdminReferralCampaigns() {
  return referralRequest<{ campaigns: Array<Record<string, unknown>> }>('/admin/campaigns', {
    authMode: 'admin',
  });
}

export function saveAdminReferralCampaign(payload: Record<string, unknown>) {
  return referralRequest<{ campaign: Record<string, unknown> }>('/admin/campaigns', {
    method: 'POST',
    authMode: 'admin',
    body: JSON.stringify(payload),
  });
}

export function deleteReferralCampaign(
  id: string,
  options?: { force?: boolean },
) {
  const qs = options?.force ? '?force=true' : '';
  return referralRequest<{
    ok: boolean;
    deleted: boolean;
    id: string;
    forced?: boolean;
    message: string;
  }>(`/admin/campaigns/${encodeURIComponent(id)}${qs}`, {
    method: 'DELETE',
    authMode: 'admin',
  });
}

export function addAdminCampaignProduct(campaignId: string, payload: Record<string, unknown>) {
  return referralRequest<{ product: Record<string, unknown> }>(
    `/admin/campaigns/${encodeURIComponent(campaignId)}/products`,
    {
      method: 'POST',
      authMode: 'admin',
      body: JSON.stringify(payload),
    },
  );
}

export function addAdminCampaignReward(campaignId: string, payload: Record<string, unknown>) {
  return referralRequest<{ reward: Record<string, unknown> }>(
    `/admin/campaigns/${encodeURIComponent(campaignId)}/rewards`,
    {
      method: 'POST',
      authMode: 'admin',
      body: JSON.stringify(payload),
    },
  );
}

export function fetchAdminReferralParticipants(params?: {
  q?: string;
  status?: string;
  skip?: number;
  limit?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.q) qs.set('q', params.q);
  if (params?.status) qs.set('status', params.status);
  if (params?.skip !== undefined) qs.set('skip', String(params.skip));
  if (params?.limit !== undefined) qs.set('limit', String(params.limit));
  return referralRequest<{
    total: number;
    hasMore: boolean;
    items: Array<Record<string, unknown>>;
  }>(`/admin/participants?${qs.toString()}`, { authMode: 'admin' });
}

export function suspendAdminParticipant(id: string, suspended: boolean, reason?: string) {
  return referralRequest<{ ok: boolean }>(
    `/admin/participants/${encodeURIComponent(id)}/suspend`,
    {
      method: 'PATCH',
      authMode: 'admin',
      body: JSON.stringify({ suspended, reason }),
    },
  );
}

export function manualContactVerifyParticipant(id: string, note: string) {
  return referralRequest<{ ok: boolean }>(
    `/admin/participants/${encodeURIComponent(id)}/contact-verify`,
    {
      method: 'POST',
      authMode: 'admin',
      body: JSON.stringify({ note }),
    },
  );
}

export function fetchAdminReferralFraud(category?: string) {
  const qs = category ? `?category=${encodeURIComponent(category)}` : '';
  return referralRequest<{
    total: number;
    hasMore: boolean;
    items: Array<Record<string, unknown>>;
  }>(`/admin/fraud${qs}`, { authMode: 'admin' });
}

export function submitAdminFraudReview(payload: {
  referralId: string;
  decision: string;
  note: string;
  newScore?: number;
}) {
  return referralRequest<{ ok: boolean }>('/admin/fraud/review', {
    method: 'POST',
    authMode: 'admin',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminReferralRewards() {
  return referralRequest<{
    rewards: Array<Record<string, unknown>>;
    claims: Array<Record<string, unknown>>;
  }>('/admin/rewards', { authMode: 'admin' });
}

export function approveAdminReferralReward(payload: {
  campaignId: string;
  rewardId: string;
  participantId: string;
  decision: 'APPROVE' | 'REJECT';
  note?: string;
}) {
  return referralRequest<{ ok: boolean }>('/admin/rewards/approve', {
    method: 'POST',
    authMode: 'admin',
    body: JSON.stringify(payload),
  });
}

export function dispatchAdminReferralReward(payload: {
  claimId: string;
  status: 'DISPATCHED' | 'DELIVERED';
  recipientName?: string;
  shippingAddr?: string;
  courierName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  notes?: string;
}) {
  return referralRequest<{ ok: boolean }>('/admin/rewards/dispatch', {
    method: 'POST',
    authMode: 'admin',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminReferralAuditLogs(skip = 0, limit = 40) {
  return referralRequest<{
    total: number;
    hasMore: boolean;
    items: Array<Record<string, unknown>>;
  }>(`/admin/audit-logs?skip=${skip}&limit=${limit}`, { authMode: 'admin' });
}
