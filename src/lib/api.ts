import type { ChipTone } from '../components/ui';
import type { MediatorProfile, MediatorStatus } from '../data/mediator';
import type {
  AdminVerificationStatus,
  Brand,
  DirectOrder,
  DirectOrderStatus,
  OrderSubmission,
  PayoutStatus,
  PriceRequest,
  PricingMode,
  Product,
  ProductMediatorCommission,
  TriplePayoutStatus,
  VerificationStatus,
} from '../data/products';
import {
  apiClient,
  ApiHttpError,
  clearStoredAuthStorage,
  getAuthToken,
  getStoredUser,
  resolveAssetUrl,
  saveStoredSession,
  setStoredUser,
} from './apiClient';

import { formatINR } from './utils';
import {
  DEFAULT_TELEGRAM_CHANNEL_URL,
  loadCachedTelegramUrl,
  sanitizeExternalUrl,
  saveCachedTelegramUrl,
} from './constants';
import { queryClient, queryKeys } from './queryClient';
export { formatINR };

export type AuthRole = 'user' | 'mediator' | 'admin';

export interface AuthSession {
  id: string;
  name: string;
  email: string;
  role: AuthRole;
  mediatorId?: string;
  mediatorStatus?: 'NONE' | 'none' | MediatorStatus | null;
  phone?: string;
  isVerified?: boolean;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  upiId?: string;
}

interface AuthResponse {
  token: string;
  user: AuthSession;
}

const SAVED_KEY = 'sv_saved_products';
const RECENT_KEY = 'sv_recent_products';
const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;

export interface DerivedEscrowState {
  code:
    | 'REFUND_REQUESTED'
    | 'REFUND_APPROVED'
    | 'REFUND_REJECTED'
    | 'ADMIN_REJECTED'
    | 'AWAITING_ADMIN'
    | 'REVIEW_APPROVED'
    | 'REVIEW_REJECTED'
    | 'REVIEW_SUBMITTED'
    | 'WAIT_10_DAYS'
    | 'PENDING_REVIEW';
  label: string;
  tone: ChipTone;
  canSubmitReview: boolean;
  canRequestRefund: boolean;
  waitDaysRemaining: number;
}

export function isOrderEligibleAfterTenDays(
  order: Pick<OrderSubmission, 'createdAt' | 'submittedAt'>,
  nowMs: number = Date.now(),
): boolean {
  const baseTs = new Date(order.createdAt || order.submittedAt).getTime();
  if (!Number.isFinite(baseTs)) return false;
  return nowMs - baseTs >= TEN_DAYS_MS;
}

export function deriveEscrowOrderState(
  order: OrderSubmission,
  nowMs: number = Date.now(),
): DerivedEscrowState {
  const parsedCreatedTs = new Date(
    order.createdAt || order.submittedAt,
  ).getTime();
  const baseTs = Number.isFinite(parsedCreatedTs) ? parsedCreatedTs : nowMs;
  const unlockTs = baseTs + TEN_DAYS_MS;
  const isAfter10Days = nowMs - baseTs >= TEN_DAYS_MS;
  const waitDaysRemaining = isAfter10Days
    ? 0
    : Math.max(1, Math.ceil((unlockTs - nowMs) / (24 * 60 * 60 * 1000)));

  const adminStatus = order.adminVerificationStatus ?? 'PENDING';
  const refundStatus = order.refundStatus ?? 'NONE';
  const reviewApproval = order.reviewApprovalStatus ?? 'NONE';

  if (refundStatus === 'REQUESTED') {
    return {
      code: 'REFUND_REQUESTED',
      label: 'Refund Requested',
      tone: 'danger',
      canSubmitReview: false,
      canRequestRefund: false,
      waitDaysRemaining,
    };
  }
  if (refundStatus === 'APPROVED') {
    return {
      code: 'REFUND_APPROVED',
      label: 'Refund Approved',
      tone: 'success',
      canSubmitReview: false,
      canRequestRefund: false,
      waitDaysRemaining,
    };
  }
  if (refundStatus === 'REJECTED') {
    return {
      code: 'REFUND_REJECTED',
      label: 'Refund Rejected',
      tone: 'danger',
      canSubmitReview: false,
      canRequestRefund: false,
      waitDaysRemaining,
    };
  }

  if (adminStatus === 'REJECTED') {
    return {
      code: 'ADMIN_REJECTED',
      label: 'Rejected by Admin',
      tone: 'danger',
      canSubmitReview: false,
      canRequestRefund: false,
      waitDaysRemaining,
    };
  }

  if (adminStatus === 'PENDING') {
    return {
      code: 'AWAITING_ADMIN',
      label: 'Awaiting Admin Verification',
      tone: 'warning',
      canSubmitReview: false,
      canRequestRefund: false,
      waitDaysRemaining,
    };
  }

  if (order.finalReviewScreenshotUrl) {
    if (reviewApproval === 'APPROVED') {
      return {
        code: 'REVIEW_APPROVED',
        label: 'Completed / Approved',
        tone: 'success',
        canSubmitReview: false,
        canRequestRefund: false,
        waitDaysRemaining: 0,
      };
    }
    if (reviewApproval === 'REJECTED') {
      return {
        code: 'REVIEW_REJECTED',
        label: 'Review Rejected',
        tone: 'danger',
        canSubmitReview: isAfter10Days,
        canRequestRefund: true,
        waitDaysRemaining,
      };
    }
    return {
      code: 'REVIEW_SUBMITTED',
      label: 'Review Submitted - Awaiting Admin Approval',
      tone: 'purple',
      canSubmitReview: false,
      canRequestRefund: true,
      waitDaysRemaining: 0,
    };
  }

  if (!isAfter10Days) {
    return {
      code: 'WAIT_10_DAYS',
      label: 'Verified - 10 Day Wait',
      tone: 'blue',
      canSubmitReview: false,
      canRequestRefund: true,
      waitDaysRemaining,
    };
  }

  return {
    code: 'PENDING_REVIEW',
    label: 'Pending Review/Rating',
    tone: 'orange',
    canSubmitReview: true,
    canRequestRefund: true,
    waitDaysRemaining: 0,
  };
}

export function discountPercent(actual: number, offer: number): number {
  if (actual <= 0 || offer >= actual) return 0;
  return Math.round(((actual - offer) / actual) * 100);
}

export function loadSession(): AuthSession | null {
  return getStoredUser<AuthSession>();
}

export function saveSession(token: string, session: AuthSession): void {
  saveStoredSession(token, session);
}

export function updateStoredUser(session: AuthSession): void {
  setStoredUser(session);
}

export function clearSession(): void {
  clearStoredAuthStorage();
}

function normalizeOrder(order: OrderSubmission): OrderSubmission {
  return {
    ...order,
    screenshotUrl: resolveAssetUrl(order.screenshotUrl),
    finalReviewScreenshotUrl: order.finalReviewScreenshotUrl
      ? resolveAssetUrl(order.finalReviewScreenshotUrl)
      : undefined,
    productImage: order.productImage
      ? resolveAssetUrl(order.productImage)
      : order.productImage,
    product: order.product
      ? {
          ...order.product,
          imageUrl: order.product.imageUrl
            ? resolveAssetUrl(order.product.imageUrl)
            : order.product.imageUrl,
        }
      : order.product,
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
  saveSession(data.token, data.user);
  return data.user;
}

export async function loginWithPassword(input: {
  email: string;
  password: string;
}): Promise<AuthSession> {
  const data = await apiClient<AuthResponse>('/api/auth/login-password', {
    method: 'POST',
    body: JSON.stringify({
      email: input.email.trim(),
      password: input.password,
    }),
  });
  saveSession(data.token, data.user);
  return data.user;
}

export async function signupUser(input: {
  name: string;
  email: string;
  phone?: string;
  password: string;
  role?: 'user' | 'mediator' | 'USER' | 'MEDIATOR';
  otp?: string;
  verificationToken?: string;
}): Promise<AuthSession> {
  const data = await apiClient<AuthResponse>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      name: input.name.trim(),
      email: input.email.trim(),
      ...(input.phone?.trim() ? { phone: input.phone.trim() } : {}),
      password: input.password,
      role: input.role ?? 'USER',
      ...(input.otp?.trim() ? { otp: input.otp.trim() } : {}),
      ...(input.verificationToken
        ? { verificationToken: input.verificationToken }
        : {}),
    }),
  });
  saveSession(data.token, data.user);
  return data.user;
}

export async function verifySignupOtp(input: {
  email: string;
  otp: string;
}): Promise<{ verificationToken?: string }> {
  const data = await apiClient<AuthResponse & { verificationToken?: string }>(
    '/api/auth/verify-otp',
    {
      method: 'POST',
      body: JSON.stringify({
        email: input.email.trim(),
        otp: input.otp.trim(),
        type: 'signup',
      }),
    },
  );
  return { verificationToken: data.verificationToken };
}

export async function sendOtp(input: {
  email: string;
  phone?: string;
  method?: 'email' | 'voice' | 'whatsapp';
  name?: string;
  role?: 'user' | 'mediator';
  type: 'signup' | 'login' | 'reset';
}): Promise<{
  ok: boolean;
  method: 'whatsapp' | 'email' | 'voice';
  channelUsed?: 'whatsapp' | 'email' | 'voice';
  fallbackFrom?: 'whatsapp';
  cooldownSec?: number;
  message: string;
}> {
  return apiClient<{
    ok: boolean;
    method: 'whatsapp' | 'email' | 'voice';
    channelUsed?: 'whatsapp' | 'email' | 'voice';
    fallbackFrom?: 'whatsapp';
    cooldownSec?: number;
    message: string;
  }>('/api/auth/send-otp', {
    method: 'POST',
    body: JSON.stringify({
      email: input.email.trim(),
      phone: input.phone?.trim(),
      method: input.method ?? 'email',
      name: input.name?.trim(),
      role: input.role,
      type: input.type,
    }),
  });
}

export async function verifyOtp(input: {
  email: string;
  otp: string;
  type?: 'login' | 'reset';
}): Promise<AuthSession> {
  const data = await apiClient<AuthResponse & { token: string | null }>(
    '/api/auth/verify-otp',
    {
      method: 'POST',
      body: JSON.stringify({
        email: input.email.trim(),
        otp: input.otp.trim(),
        ...(input.type ? { type: input.type } : {}),
      }),
    },
  );
  if (input.type !== 'reset') {
    if (!data.token) {
      throw new Error('Account signup incomplete. Please complete registration first.');
    }
    saveSession(data.token, data.user);
  }
  return data.user;
}

export async function setAccountPassword(input: {
  email: string;
  password: string;
}): Promise<AuthSession> {
  const data = await apiClient<AuthResponse>('/api/auth/set-password', {
    method: 'POST',
    body: JSON.stringify({
      email: input.email.trim(),
      password: input.password,
    }),
  });
  saveSession(data.token, data.user);
  return data.user;
}

export async function fetchCurrentUser(): Promise<AuthSession | null> {
  const token = getAuthToken();
  if (!token) return null;
  try {
    const data = await apiClient<{ token?: string; user: AuthSession }>(
      '/api/auth/me',
      { timeout: 15000 },
    );
    saveSession(data.token || token, data.user);
    return data.user;
  } catch (err) {
    if (
      err instanceof ApiHttpError &&
      (err.status === 401 || err.status === 403)
    ) {
      return null;
    }
    return loadSession();
  }
}

export async function updateBankDetails(input: {
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  upiId?: string;
  phone?: string;
}): Promise<AuthSession> {
  const data = await apiClient<{ user: AuthSession }>('/api/users/bank', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
  updateStoredUser(data.user);
  return data.user;
}

export async function applyToBecomeMediator(): Promise<{
  message: string;
  user: AuthSession;
}> {
  const data = await apiClient<{ message: string; user: AuthSession }>(
    '/api/users/apply-mediator',
    { method: 'POST' },
  );
  updateStoredUser(data.user);
  return data;
}

export interface AdminDirectoryUser {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: 'user' | 'mediator' | 'admin';
  mediatorStatus: string;
  trustScore: number;
  isVerified: boolean;
  joinedAt: string;
  dealsCount: number;
  totalVolume: number;
}

export interface AdminMediatorDetailsOrder extends OrderSubmission {
  brandId: string;
  brandName: string;
}

export interface AdminMediatorDetailsResponse {
  mediator: {
    id: string;
    name: string;
    email: string;
    phone?: string;
    role: string;
    mediatorStatus: string;
    status: 'approved' | 'pending' | 'rejected' | 'active';
    trustScore: number;
    isVerified: boolean;
    joinedAt: string;
  };
  stats: {
    totalPaidCommission: number;
    pendingCommission: number;
    totalOrders: number;
  };
  orders: AdminMediatorDetailsOrder[];
}

export interface PublicMediatorOrderRow {
  id: string;
  orderRef: string;
  orderDate: string;
  submittedAt: string;
  reviewerName: string;
  orderAmount: number;
  screenshotUrl: string;
  productId: string;
  productName: string;
  productImageUrl: string;
  brandName: string;
  statusLabel: string;
  statusTone:
    | 'success'
    | 'warning'
    | 'danger'
    | 'neutral'
    | 'blue'
    | 'orange'
    | 'purple';
  commission: number;
  commissionPaid: boolean;
}

export interface PublicMediatorReportResponse {
  shareId: string;
  createdAt: string;
  mediator: {
    name: string;
    status: 'approved' | 'pending' | 'rejected';
    trustScore: number;
    joinedAt: string;
  };
  stats: {
    totalPaidCommission: number;
    pendingCommission: number;
    totalOrders: number;
  };
  orders: PublicMediatorOrderRow[];
}

export interface MediatorCatalogProduct {
  id: string;
  name: string;
  imageUrl: string;
  sourcePlatform: string;
  actualPrice: number;
  offerPrice: number;
  available: number;
  status: string;
  globalVisible: boolean;
  dealType: string;
  dealCategory: string;
  commissionAmount: number;
  isVisible: boolean;
}

export interface MediatorCatalogBrand {
  id: string;
  name: string;
  products: MediatorCatalogProduct[];
}

export interface AdminMediatorCatalogResponse {
  mediatorId: string;
  mediatorName: string;
  brands: MediatorCatalogBrand[];
}

export interface MediatorCatalogUpdateItem {
  productId: string;
  commissionAmount: number;
  isVisible: boolean;
}

export interface SaveMediatorCatalogResponse {
  updatedCount: number;
  records: Array<{
    id: string;
    productId: string;
    mediatorId: string;
    commissionAmount: number;
    isVisible: boolean;
    updatedAt: string;
  }>;
}

export async function fetchAllUsers(): Promise<AdminDirectoryUser[]> {
  if (!getAuthToken()) return [];
  return apiClient<AdminDirectoryUser[]>('/api/users');
}

export async function fetchAdminMediatorDetails(
  id: string,
): Promise<AdminMediatorDetailsResponse> {
  const res = await apiClient<AdminMediatorDetailsResponse>(
    `/api/users/${encodeURIComponent(id)}/mediator-details`,
  );
  return {
    ...res,
    orders: res.orders.map((order) => ({
      ...normalizeOrder(order),
      brandId: order.brandId,
      brandName: order.brandName,
      product: order.product
        ? {
            ...order.product,
            imageUrl: order.product.imageUrl
              ? resolveAssetUrl(order.product.imageUrl)
              : undefined,
          }
        : undefined,
    })),
  };
}

export async function createSharedMediatorLink(id: string): Promise<{
  shareId: string;
  id: string;
  mediatorId: string;
  createdAt: string;
}> {
  return apiClient<{
    shareId: string;
    id: string;
    mediatorId: string;
    createdAt: string;
  }>(`/api/users/${encodeURIComponent(id)}/share-mediator`, {
    method: 'POST',
  });
}

export async function fetchPublicMediatorReport(
  shareId: string,
): Promise<PublicMediatorReportResponse> {
  const res = await apiClient<PublicMediatorReportResponse>(
    `/api/public/mediator/${encodeURIComponent(shareId)}`,
  );
  return {
    ...res,
    orders: res.orders.map((row) => ({
      ...row,
      screenshotUrl: resolveAssetUrl(row.screenshotUrl),
      productImageUrl: resolveAssetUrl(row.productImageUrl),
    })),
  };
}

export async function fetchAdminMediatorCatalog(
  mediatorId: string,
): Promise<AdminMediatorCatalogResponse> {
  const res = await apiClient<AdminMediatorCatalogResponse>(
    `/api/users/${encodeURIComponent(mediatorId)}/catalog`,
  );
  return {
    ...res,
    brands: res.brands.map((brand) => ({
      ...brand,
      products: brand.products.map((product) => ({
        ...product,
        imageUrl: resolveAssetUrl(product.imageUrl),
      })),
    })),
  };
}

export async function saveAdminMediatorCatalog(
  mediatorId: string,
  updates: MediatorCatalogUpdateItem[],
): Promise<SaveMediatorCatalogResponse> {
  const result = await apiClient<SaveMediatorCatalogResponse>(
    `/api/users/${encodeURIComponent(mediatorId)}/catalog`,
    {
      method: 'POST',
      body: JSON.stringify({ updates }),
    },
  );
  void queryClient.invalidateQueries({
    queryKey: queryKeys.mediatorCatalog(mediatorId),
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.commissions });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  return result;
}

export async function fetchMediators(): Promise<MediatorProfile[]> {
  return apiClient<MediatorProfile[]>('/api/auth/mediators');
}

export async function fetchUserMediators(): Promise<MediatorProfile[]> {
  if (!getAuthToken()) return [];
  return apiClient<MediatorProfile[]>('/api/users/mediators');
}

export async function updateMediatorStatus(
  id: string,
  status: MediatorStatus,
): Promise<MediatorProfile> {
  const updated =
    status === 'approved'
      ? await apiClient<MediatorProfile>(`/api/users/${id}/approve-mediator`, {
          method: 'PATCH',
        })
      : status === 'rejected'
        ? await apiClient<MediatorProfile>(`/api/users/${id}/reject-mediator`, {
            method: 'PATCH',
          })
        : await apiClient<MediatorProfile>(`/api/auth/mediators/${id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status }),
          });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediators });
  void queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers });
  return updated;
}

export async function fetchBrands(): Promise<Brand[]> {
  return apiClient<Brand[]>('/api/brands');
}

export async function createBrand(
  name: string,
  sellerWhatsappNumber?: string,
): Promise<Brand> {
  return apiClient<Brand>('/api/brands', {
    method: 'POST',
    body: JSON.stringify({
      name: name.trim(),
      sellerWhatsappNumber: sellerWhatsappNumber?.trim() || undefined,
    }),
  });
}

export async function updateBrand(
  id: string,
  payload: { name?: string; sellerWhatsappNumber?: string },
): Promise<Brand> {
  return apiClient<Brand>(`/api/brands/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function addBrandFunds(id: string, amount: number): Promise<Brand> {
  return apiClient<Brand>(`/api/brands/${id}/funds`, {
    method: 'POST',
    body: JSON.stringify({ amount }),
  });
}

export type BrandLedgerStatusFilter =
  | 'ALL'
  | 'COMPLETED'
  | 'PENDING'
  | 'PAID'
  | 'UNPAID';

export interface BrandLedgerSummary {
  totalProducts: number;
  totalOrders: number;
  completedOrders: number;
  pendingOrders: number;
  totalOrderAmount: number;
  completedOrderAmount: number;
  pendingOrderAmount: number;
  totalOrderVolume: number;
  completedVolume: number;
  totalEarned: number;
  amountReceivedFromSeller: number;
  pendingToBePaidToUs: number;
  pendingAmount: number;
  adminProfitTotal: number;
}

export interface BrandLedgerProduct {
  id: string;
  name: string;
  imageUrl: string;
  offerPrice: number;
  actualPrice: number;
  dealType: string;
  dealCategory?: string;
  category: string;
  catalogType: string;
  productCode: string | null;
  totalOrders: number;
  completedOrders: number;
}

export interface BrandLedgerOrder {
  id: string;
  type: 'NORMAL' | 'DIRECT';
  orderNumber: string;
  orderId: string;
  orderDate: string;
  createdAt: string;
  submittedAt: string;
  productId: string;
  productName: string;
  productImageUrl: string;
  productCode: string | null;
  amazonAsin: string | null;
  quantity: number;
  amount: number;
  orderAmount: number;
  isCompleted: boolean;
  sellerReceivable: number;
  adminProfit: number;
  dealFee: number;
  statusLabel: string;
  statusGroup: 'COMPLETED' | 'PENDING' | 'REJECTED';
  adminVerificationStatus: string;
  reviewApprovalStatus: string;
  submittedDealType: string | null;
  reviewLink: string | null;
  reviewScreenshotUrl: string | null;
  orderScreenshotUrl: string | null;
  reviewerName: string;
  mediatorName: string;
  userPayoutStatus: string;
  mediatorPayoutStatus: string;
  sellerPaymentStatus: string;
  amountReceived: boolean;
  deadline: string | null;
  deliveryAddress: string | null;
  directStatus: string | null;
  dealType: string;
  userEmail: string | null;
  forUserName: string | null;
  forUserPhone: string | null;
  whatsappNumber: string;
  createdByRole: string;
  reviewSubmittedAt: string | null;
  payoutStatus: string;
  refundStatus: string;
  verificationStatus: string;
  mediatorCommission: number;
}

export interface BrandLedgerMonthTotal {
  month: string;
  label: string;
  volume: number;
  completedCount: number;
  totalCount: number;
}

export interface BrandLedgerResponse {
  brand: Brand;
  summary: BrandLedgerSummary;
  products: BrandLedgerProduct[];
  orders: BrandLedgerOrder[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  totalsByMonth: BrandLedgerMonthTotal[];
}

export interface SharedBrandLedgerSnapshot {
  generatedAt: string;
  completedOnly?: boolean;
  filterLabel?: string;
  brand: { id: string; name: string };
  summary: {
    totalProducts: number;
    totalOrders: number;
    completedOrders: number;
    pendingOrders: number;
    totalOrderAmount: number;
    completedOrderAmount: number;
    pendingOrderAmount: number;
    amountReceivedFromSeller: number;
    pendingToBePaidToUs: number;
  };
  products: Array<{
    id: string;
    name: string;
    imageUrl: string;
    offerPrice: number;
    actualPrice: number;
    dealType: string;
    category: string;
    productCode: string | null;
    totalOrders: number;
    completedOrders: number;
  }>;
  orders: Array<{
    id: string;
    type: 'NORMAL' | 'DIRECT';
    orderNumber: string;
    orderDate: string;
    createdAt: string;
    productId: string;
    productName: string;
    productImageUrl: string;
    productCode: string | null;
    quantity: number;
    orderAmount: number;
    statusLabel: string;
    statusGroup: 'COMPLETED' | 'PENDING' | 'REJECTED';
    isCompleted: boolean;
    reviewerName: string;
    mediatorName: string;
    submittedDealType: string | null;
    reviewLink: string | null;
    reviewScreenshotUrl: string | null;
    orderScreenshotUrl: string | null;
    sellerPaymentStatus: string;
    amountReceived: boolean;
  }>;
  totalsByMonth?: BrandLedgerMonthTotal[];
}

export interface PublicBrandLedgerResponse {
  shareId: string;
  brandId: string;
  title: string | null;
  filters: Record<string, unknown> | null;
  createdAt: string;
  snapshot: SharedBrandLedgerSnapshot;
}

export async function fetchBrandLedger(
  id: string,
  params: {
    status?: BrandLedgerStatusFilter;
    fromDate?: string;
    toDate?: string;
    q?: string;
    page?: number;
    limit?: number;
  } = {},
): Promise<BrandLedgerResponse> {
  const qs = new URLSearchParams();
  if (params.status) qs.set('status', params.status);
  if (params.fromDate) qs.set('fromDate', params.fromDate);
  if (params.toDate) qs.set('toDate', params.toDate);
  if (params.q) qs.set('q', params.q);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiClient<BrandLedgerResponse>(
    `/api/brands/${encodeURIComponent(id)}/ledger${suffix}`,
  );
}

export async function recordBrandReceivedAmount(
  id: string,
  payload: { amount: number; mode?: 'ADD' | 'SET'; note?: string },
): Promise<
  Brand & {
    brand: Brand;
    totalOrderAmount: number;
    totalEarned: number;
    pendingToBePaidToUs: number;
    pendingAmount: number;
  }
> {
  return apiClient(`/api/brands/${encodeURIComponent(id)}/received-amount`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function shareBrandLedger(
  id: string,
  payload: {
    status?: BrandLedgerStatusFilter;
    fromDate?: string;
    toDate?: string;
    q?: string;
    title?: string;
  },
): Promise<{
  shareId: string;
  url: string;
  fullUrl: string;
  createdAt: string;
}> {
  return apiClient(`/api/brands/${encodeURIComponent(id)}/share-ledger`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchPublicBrandLedger(
  shareId: string,
): Promise<PublicBrandLedgerResponse> {
  return apiClient<PublicBrandLedgerResponse>(
    `/api/public/brand-ledger/${encodeURIComponent(shareId)}`,
  );
}

export async function sendBrandLedgerWhatsapp(
  id: string,
  payload: {
    status?: BrandLedgerStatusFilter;
    fromDate?: string;
    toDate?: string;
    q?: string;
    note?: string;
    includeThumbnails?: boolean;
  },
): Promise<{
  ok: boolean;
  shareId: string;
  shareUrl: string;
  url: string;
  sentTo: string;
  itemCount: number;
  thumbnailsSent: number;
  completedOrdersCount: number;
  completedOrderVolume: number;
  completedPendingBalance: number;
}> {
  return apiClient(
    `/api/brands/${encodeURIComponent(id)}/send-ledger-whatsapp`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

function normalizeProduct(p: Product): Product {
  return {
    ...p,
    description: typeof p.description === 'string' ? p.description : '',
    sourcePlatform: p.sourcePlatform ?? '',
    pricingMode:
      (p.pricingMode ?? 'FIXED').toUpperCase() === 'REQUEST'
        ? 'REQUEST'
        : 'FIXED',
    catalogType:
      (p.catalogType ?? 'NORMAL').toUpperCase() === 'FIXED'
        ? 'FIXED'
        : 'NORMAL',
    actualPrice: typeof p.actualPrice === 'number' ? p.actualPrice : 0,
    offerPrice: typeof p.offerPrice === 'number' ? p.offerPrice : 0,
    imageUrl: resolveAssetUrl(p.imageUrl),
    myRequest: p.myRequest
      ? {
          ...p.myRequest,
          product: p.myRequest.product
            ? {
                ...p.myRequest.product,
                imageUrl: p.myRequest.product.imageUrl
                  ? resolveAssetUrl(p.myRequest.product.imageUrl)
                  : p.myRequest.product.imageUrl,
              }
            : p.myRequest.product,
        }
      : p.myRequest,
  };
}

export interface PaginatedProductsResponse {
  items: Product[];
  total: number;
  page: number;
  hasMore: boolean;
}

export async function fetchProductsPaginated(params?: {
  page?: number;
  limit?: number;
  pricingMode?: PricingMode;
  catalogType?: 'NORMAL' | 'FIXED';
  category?: string;
}): Promise<PaginatedProductsResponse> {
  const qs = new URLSearchParams();
  qs.set('page', String(params?.page ?? 1));
  qs.set('limit', String(params?.limit ?? 24));
  qs.set('envelope', '1');
  if (params?.pricingMode) qs.set('pricingMode', params.pricingMode);
  if (params?.catalogType) qs.set('catalogType', params.catalogType);
  if (params?.category && params.category.toLowerCase() !== 'all') {
    qs.set('category', params.category);
  }
  const res = await apiClient<PaginatedProductsResponse>(
    `/api/products?${qs.toString()}`,
  );
  return {
    items: (res.items ?? []).map(normalizeProduct),
    total: Number(res.total ?? 0),
    page: Number(res.page ?? params?.page ?? 1),
    hasMore: Boolean(res.hasMore),
  };
}

export async function fetchMediatorProductsPaginated(params?: {
  page?: number;
  limit?: number;
  pricingMode?: PricingMode;
  catalogType?: 'NORMAL' | 'FIXED';
  category?: string;
}): Promise<PaginatedProductsResponse> {
  if (!getAuthToken()) {
    return { items: [], total: 0, page: params?.page ?? 1, hasMore: false };
  }
  const qs = new URLSearchParams();
  qs.set('page', String(params?.page ?? 1));
  qs.set('limit', String(params?.limit ?? 24));
  qs.set('envelope', '1');
  if (params?.pricingMode) qs.set('pricingMode', params.pricingMode);
  if (params?.catalogType) qs.set('catalogType', params.catalogType);
  if (params?.category && params.category.toLowerCase() !== 'all') {
    qs.set('category', params.category);
  }
  const res = await apiClient<PaginatedProductsResponse>(
    `/api/products/mediator?${qs.toString()}`,
    { cache: 'no-store' },
  );
  return {
    items: (res.items ?? []).map(normalizeProduct),
    total: Number(res.total ?? 0),
    page: Number(res.page ?? params?.page ?? 1),
    hasMore: Boolean(res.hasMore),
  };
}

export async function fetchProducts(params?: {
  pricingMode?: PricingMode;
  catalogType?: 'NORMAL' | 'FIXED';
  category?: string;
  take?: number;
  skip?: number;
}): Promise<Product[]> {
  const qs = new URLSearchParams();
  if (params?.pricingMode) qs.set('pricingMode', params.pricingMode);
  if (params?.catalogType) qs.set('catalogType', params.catalogType);
  if (params?.category) qs.set('category', params.category);
  if (typeof params?.take === 'number') qs.set('take', String(params.take));
  if (typeof params?.skip === 'number') qs.set('skip', String(params.skip));
  const query = qs.toString();
  const list = await apiClient<Product[]>(
    query ? `/api/products?${query}` : '/api/products',
  );
  return list.map(normalizeProduct);
}

export async function fetchMediatorProducts(params?: {
  pricingMode?: PricingMode;
  catalogType?: 'NORMAL' | 'FIXED';
  category?: string;
  take?: number;
  skip?: number;
}): Promise<Product[]> {
  if (!getAuthToken()) return [];
  const qs = new URLSearchParams();
  if (params?.pricingMode) qs.set('pricingMode', params.pricingMode);
  if (params?.catalogType) qs.set('catalogType', params.catalogType);
  if (params?.category) qs.set('category', params.category);
  if (typeof params?.take === 'number') qs.set('take', String(params.take));
  if (typeof params?.skip === 'number') qs.set('skip', String(params.skip));
  const query = qs.toString();
  const list = await apiClient<Product[]>(
    query ? `/api/products/mediator?${query}` : '/api/products/mediator',
    {
      cache: 'no-store',
    },
  );
  return list.map(normalizeProduct);
}

export async function fetchProductById(id: string): Promise<Product> {
  const item = await apiClient<Product>(`/api/products/${encodeURIComponent(id)}`);
  return normalizeProduct(item);
}

export async function uploadProductImage(file: File): Promise<string> {
  const formData = new FormData();
  formData.append('image', file, file.name || 'product.webp');
  const res = await apiClient<{ imageUrl: string }>(
    '/api/products/upload-image',
    {
      method: 'POST',
      body: formData,
      timeout: 45000,
    },
  );
  return res.imageUrl;
}

export async function createPriceRequest(productId: string): Promise<PriceRequest> {
  const created = await apiClient<PriceRequest>('/api/requests', {
    method: 'POST',
    body: JSON.stringify({ productId }),
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.products });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  void queryClient.invalidateQueries({ queryKey: queryKeys.myPriceRequests });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'requests'] });
  return created;
}

export async function fetchMyPriceRequests(params?: {
  take?: number;
  skip?: number;
}): Promise<PriceRequest[]> {
  if (!getAuthToken()) return [];
  const qs = new URLSearchParams();
  if (typeof params?.take === 'number') qs.set('take', String(params.take));
  if (typeof params?.skip === 'number') qs.set('skip', String(params.skip));
  const query = qs.toString();
  const rows = await apiClient<PriceRequest[]>(
    query ? `/api/requests/my?${query}` : '/api/requests/my',
  );
  return rows.map((r) => ({
    ...r,
    product: r.product?.imageUrl
      ? { ...r.product, imageUrl: resolveAssetUrl(r.product.imageUrl) }
      : r.product,
  }));
}

export async function fetchAdminPriceRequests(params?: {
  status?: string;
  take?: number;
  skip?: number;
}): Promise<PriceRequest[]> {
  if (!getAuthToken()) return [];
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (typeof params?.take === 'number') qs.set('take', String(params.take));
  if (typeof params?.skip === 'number') qs.set('skip', String(params.skip));
  const query = qs.toString();
  const rows = await apiClient<PriceRequest[]>(
    query ? `/api/admin/requests?${query}` : '/api/admin/requests',
  );
  return rows.map((r) => ({
    ...r,
    product: r.product?.imageUrl
      ? { ...r.product, imageUrl: resolveAssetUrl(r.product.imageUrl) }
      : r.product,
  }));
}

export async function quotePriceRequest(
  requestId: string,
  payload: {
    quotedMrp?: number | null;
    quotedOfferPrice?: number | null;
    quotedDealFee?: number | null;
    quotedSellerCommission?: number | null;
    quotedMediatorCommission?: number | null;
    adminNote?: string | null;
    status?: string;
  },
): Promise<PriceRequest> {
  const updated = await apiClient<PriceRequest>(
    `/api/admin/requests/${encodeURIComponent(requestId)}/quote`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  void queryClient.invalidateQueries({ queryKey: ['admin', 'requests'] });
  void queryClient.invalidateQueries({ queryKey: queryKeys.products });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  return updated;
}

export async function rejectPriceRequest(
  requestId: string,
  adminNote?: string,
): Promise<PriceRequest> {
  const updated = await apiClient<PriceRequest>(
    `/api/admin/requests/${encodeURIComponent(requestId)}/reject`,
    {
      method: 'PATCH',
      body: JSON.stringify({ adminNote }),
    },
  );
  void queryClient.invalidateQueries({ queryKey: ['admin', 'requests'] });
  return updated;
}

export async function createSharedSpecialCatalog(payload?: {
  productIds?: string[];
  title?: string;
}): Promise<{
  shareId: string;
  title: string;
  count: number;
  createdAt: string;
}> {
  return apiClient<{
    shareId: string;
    title: string;
    count: number;
    createdAt: string;
  }>('/api/admin/share-special-catalog', {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  });
}

export interface PublicSpecialCatalogProduct {
  id: string;
  name: string;
  imageUrl: string;
  category: string;
  pricingMode: 'REQUEST';
  badge: string;
  available: number;
  status: 'active' | 'paused' | 'sold_out';
  sourcePlatform: 'amazon' | 'flipkart';
  dealType: 'review' | 'rating' | 'both';
  dealCategory?: 'STANDARD' | 'EXCHANGE' | 'EMPTY_BOX';
  dealEndsAt?: string | null;
}

export interface PublicSpecialCatalogResponse {
  shareId: string;
  title: string;
  createdAt: string;
  totalCount: number;
  hasMore: boolean;
  products: PublicSpecialCatalogProduct[];
}

export async function fetchSharedSpecialCatalog(
  shareId: string,
  params?: { take?: number; skip?: number },
): Promise<PublicSpecialCatalogResponse> {
  const qs = new URLSearchParams();
  if (typeof params?.take === 'number') qs.set('take', String(params.take));
  if (typeof params?.skip === 'number') qs.set('skip', String(params.skip));
  const query = qs.toString();
  const res = await apiClient<PublicSpecialCatalogResponse>(
    query
      ? `/api/public/special-catalog/${encodeURIComponent(shareId)}?${query}`
      : `/api/public/special-catalog/${encodeURIComponent(shareId)}`,
  );
  return {
    ...res,
    products: res.products.map((p) => ({
      ...p,
      imageUrl: resolveAssetUrl(p.imageUrl),
    })),
  };
}

export interface PublicFixedCatalogItem {
  id: string;
  name: string;
  imageUrl: string;
  category: string;
  description?: string;
  pricingMode: 'FIXED' | 'REQUEST';
  actualPrice: number | null;
  offerPrice: number | null;
  available: number;
  status: string;
  sourceUrl?: string;
}

export interface PublicFixedCatalogResponse {
  shareId: string;
  title: string;
  createdAt: string;
  telegramChannelUrl?: string;
  totalCount: number;
  products: PublicFixedCatalogItem[];
}

export interface FixedCatalogSettings {
  telegramChannelUrl: string;
  updatedAt?: string;
}

export async function fetchFixedCatalogSettings(): Promise<FixedCatalogSettings> {
  try {
    const res = await apiClient<FixedCatalogSettings>(
      '/api/fixed-catalog/settings',
    );
    const safeUrl =
      sanitizeExternalUrl(res?.telegramChannelUrl) ??
      DEFAULT_TELEGRAM_CHANNEL_URL;
    saveCachedTelegramUrl(safeUrl);
    return { telegramChannelUrl: safeUrl, updatedAt: res?.updatedAt };
  } catch {
    return { telegramChannelUrl: loadCachedTelegramUrl() };
  }
}

export async function updateFixedCatalogSettings(payload: {
  telegramChannelUrl: string;
}): Promise<FixedCatalogSettings> {
  const res = await apiClient<FixedCatalogSettings>(
    '/api/admin/fixed-catalog/settings',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  const safeUrl =
    sanitizeExternalUrl(res?.telegramChannelUrl) ??
    DEFAULT_TELEGRAM_CHANNEL_URL;
  saveCachedTelegramUrl(safeUrl);
  void queryClient.invalidateQueries({
    queryKey: queryKeys.fixedCatalogSettings,
  });
  void queryClient.invalidateQueries({ queryKey: ['public', 'fixed-catalog'] });
  return { telegramChannelUrl: safeUrl, updatedAt: res?.updatedAt };
}

export interface AdminFixedCatalogProduct extends Product {
  brandName?: string;
}

export interface AdminFixedCatalogResponse {
  totalCount: number;
  hasMore: boolean;
  products: AdminFixedCatalogProduct[];
}

export async function createSharedFixedCatalog(payload?: {
  title?: string;
}): Promise<{
  shareId: string;
  title: string;
  url: string;
  count: number;
  createdAt: string;
}> {
  return apiClient<{
    shareId: string;
    title: string;
    url: string;
    count: number;
    createdAt: string;
  }>('/api/fixed-catalog/share', {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  });
}

export async function fetchSharedFixedCatalog(
  shareId: string,
): Promise<PublicFixedCatalogResponse> {
  const res = await apiClient<PublicFixedCatalogResponse>(
    `/api/fixed-catalog/${encodeURIComponent(shareId)}`,
  );
  return {
    ...res,
    products: res.products.map((p) => ({
      ...p,
      imageUrl: resolveAssetUrl(p.imageUrl),
    })),
  };
}

export async function fetchPublicFixedProduct(
  productId: string,
): Promise<PublicFixedCatalogItem> {
  const item = await apiClient<PublicFixedCatalogItem>(
    `/api/fixed-catalog/product/${encodeURIComponent(productId)}`,
  );
  return {
    ...item,
    imageUrl: resolveAssetUrl(item.imageUrl),
  };
}

export async function fetchAdminFixedCatalog(params?: {
  take?: number;
  skip?: number;
}): Promise<AdminFixedCatalogResponse> {
  const qs = new URLSearchParams();
  if (typeof params?.take === 'number') qs.set('take', String(params.take));
  if (typeof params?.skip === 'number') qs.set('skip', String(params.skip));
  const query = qs.toString();
  const res = await apiClient<AdminFixedCatalogResponse>(
    query ? `/api/admin/fixed-catalog?${query}` : '/api/admin/fixed-catalog',
  );
  return {
    ...res,
    products: res.products.map((p) => ({
      ...normalizeProduct(p),
      brandName: p.brandName,
    })),
  };
}

export async function fetchAdminFixedCatalogPdfData(params?: {
  includeHidden?: boolean;
}): Promise<{
  title: string;
  generatedAt: string;
  telegramChannelUrl?: string;
  totalCount: number;
  products: PublicFixedCatalogItem[];
}> {
  const qs = new URLSearchParams();
  if (params?.includeHidden) qs.set('includeHidden', 'true');
  const query = qs.toString();
  const res = await apiClient<{
    title: string;
    generatedAt: string;
    telegramChannelUrl?: string;
    totalCount: number;
    products: PublicFixedCatalogItem[];
  }>(
    query
      ? `/api/admin/fixed-catalog/pdf-data?${query}`
      : '/api/admin/fixed-catalog/pdf-data',
  );
  return {
    ...res,
    products: res.products.map((p) => ({
      ...p,
      imageUrl: resolveAssetUrl(p.imageUrl),
    })),
  };
}

export async function toggleProductVisibility(
  id: string,
  isVisible: boolean,
): Promise<Product> {
  const updated = await apiClient<Product>(`/api/products/${id}/visibility`, {
    method: 'PATCH',
    body: JSON.stringify({ isVisible }),
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.products });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'fixed-catalog'] });
  return normalizeProduct(updated);
}

export async function fetchProductCheckoutFee(
  productId: string,
): Promise<number> {
  if (!getAuthToken() || !productId) return 0;
  try {
    const res = await apiClient<{ processingFee?: number }>(
      `/api/products/${encodeURIComponent(productId)}/checkout-fee`,
    );
    return typeof res?.processingFee === 'number'
      ? Math.max(0, res.processingFee)
      : 0;
  } catch {
    return 0;
  }
}

export interface ResolveAmazonLinkResponse {
  resolvedUrl: string;
  asin: string;
  marketplace: 'amazon.in' | 'amazon.com';
  canonicalProductUrl: string;
}

export async function resolveAmazonLink(
  url: string,
): Promise<ResolveAmazonLinkResponse> {
  return apiClient<ResolveAmazonLinkResponse>('/api/utils/resolve-amazon-link', {
    method: 'POST',
    body: JSON.stringify({ url: url.trim() }),
  });
}

export async function createProduct(
  product: Omit<Product, 'id' | 'createdAt' | 'updatedAt' | 'brandId'> & {
    brandId?: string | null;
  },
): Promise<Product> {
  const created = await apiClient<Product>('/api/products', {
    method: 'POST',
    body: JSON.stringify(product),
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.products });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'fixed-catalog'] });
  return normalizeProduct(created);
}

export async function updateProduct(
  id: string,
  product: Partial<Product>,
): Promise<Product> {
  const updated = await apiClient<Product>(`/api/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(product),
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.products });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'fixed-catalog'] });
  return normalizeProduct(updated);
}

export async function deleteProduct(id: string): Promise<void> {
  await apiClient<void>(`/api/products/${id}`, {
    method: 'DELETE',
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.products });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'fixed-catalog'] });
}

export interface AbandonedCartRecord {
  id: string;
  userId: string;
  productId: string;
  userName: string;
  userPhone: string;
  userEmail: string;
  productName: string;
  createdAt: string;
  isCalled: boolean;
  isConverted: boolean;
}

export async function trackAbandonedCart(productId: string): Promise<void> {
  if (!getAuthToken() || !productId) return;
  await apiClient<{ ok: boolean; id: string }>('/api/orders/abandoned', {
    method: 'POST',
    body: JSON.stringify({ productId }),
  });
}

export async function markAbandonedCartConverted(
  productId: string,
): Promise<void> {
  if (!getAuthToken() || !productId) return;
  await apiClient<{ ok: boolean; updatedCount: number }>(
    '/api/orders/abandoned/convert',
    {
      method: 'POST',
      body: JSON.stringify({ productId }),
    },
  );
  void queryClient.invalidateQueries({ queryKey: queryKeys.abandonedCarts });
}

export async function fetchAbandonedCarts(): Promise<AbandonedCartRecord[]> {
  if (!getAuthToken()) return [];
  return apiClient<AbandonedCartRecord[]>('/api/orders/abandoned');
}

export async function triggerTestAbandonedCall(cartId?: string): Promise<{
  ok: boolean;
  id?: string;
  userName: string;
  phone: string;
  productName: string;
}> {
  const result = await apiClient<{
    ok: boolean;
    id?: string;
    userName: string;
    phone: string;
    productName: string;
  }>('/api/cron/test-abandoned-call', {
    method: 'POST',
    body: JSON.stringify(cartId ? { cartId } : {}),
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.abandonedCarts });
  return result;
}

export interface SharedLedgerFilterPayload {
  brandId?: string;
  productId?: string;
  mediatorId?: string;
  mediatorName?: string;
  startDate?: string;
  endDate?: string;
  submittedStartDate?: string;
  submittedEndDate?: string;
  statusFilter?: string;
  completedOnly?: boolean;
  includeDirectOrders?: boolean;
  query?: string;
}

export interface SharedLedgerOrderRow {
  id: string;
  orderId: string;
  orderDate: string;
  orderAmount: number;
  submittedAt: string;
  createdAt?: string;
  dealType: string;
  isDirectOrder?: boolean;
  quantity?: number;
  unitPrice?: number;
  submittedDealType?: 'REVIEW' | 'RATING' | null;
  productId: string;
  productName: string;
  productImageUrl: string;
  sourcePlatform: string;
  brandName: string;
  customerName: string;
  reviewerName?: string;
  reviewerProfileName?: string;
  createdByRole: string;
  mediatorName: string;
  screenshotUrl: string;
  finalReviewScreenshotUrl?: string | null;
  reviewLink?: string | null;
  reviewSubmittedAt?: string | null;
  status: string;
  verificationStatus: string;
  verifiedAt?: string;
  adminVerificationStatus: string;
  reviewApprovalStatus: string;
  payoutStatus: string;
  refundStatus: string;
}

export interface SharedLedgerResponse {
  id: string;
  createdAt: string;
  isSnapshot?: boolean;
  filters: SharedLedgerFilterPayload;
  filterSummary: {
    brandName?: string;
    productName?: string;
    mediatorName?: string;
    startDate?: string;
    endDate?: string;
    submittedStartDate?: string;
    submittedEndDate?: string;
    statusFilter?: string;
    completedOnly?: boolean;
    includeDirectOrders?: boolean;
    query?: string;
  };
  orders: SharedLedgerOrderRow[];
}

export async function createSharedLedgerLink(
  filters: SharedLedgerFilterPayload,
): Promise<{ id: string; createdAt: string; snapshotCount?: number }> {
  return apiClient<{ id: string; createdAt: string; snapshotCount?: number }>(
    '/api/orders/share-ledger',
    {
      method: 'POST',
      body: JSON.stringify(filters),
    },
  );
}

export async function fetchSharedLedger(
  id: string,
): Promise<SharedLedgerResponse> {
  const data = await apiClient<SharedLedgerResponse>(
    `/api/public/ledger/${encodeURIComponent(id)}`,
  );
  return {
    ...data,
    orders: data.orders.map((row) => ({
      ...row,
      productImageUrl: resolveAssetUrl(row.productImageUrl),
      screenshotUrl: resolveAssetUrl(row.screenshotUrl),
      finalReviewScreenshotUrl: row.finalReviewScreenshotUrl
        ? resolveAssetUrl(row.finalReviewScreenshotUrl)
        : undefined,
    })),
  };
}

export async function submitOrder(formData: FormData): Promise<OrderSubmission> {
  const created = await apiClient<OrderSubmission>('/api/orders', {
    method: 'POST',
    body: formData,
    timeout: 60000,
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.abandonedCarts });
  return normalizeOrder(created);
}

export async function fetchUserOrders(params?: {
  take?: number;
  skip?: number;
}): Promise<OrderSubmission[]> {
  if (!getAuthToken()) return [];
  const qs = new URLSearchParams();
  if (typeof params?.take === 'number') qs.set('take', String(params.take));
  if (typeof params?.skip === 'number') qs.set('skip', String(params.skip));
  const query = qs.toString();
  const orders = await apiClient<OrderSubmission[]>(
    query ? `/api/orders/user?${query}` : '/api/orders/user',
  );
  return orders.map(normalizeOrder);
}

export interface OrderTimelineStep {
  key: string;
  label: string;
  description: string;
  timestamp?: string;
  status: 'completed' | 'active' | 'pending' | 'rejected';
}

export interface OrderTrackingResponse {
  order: OrderSubmission;
  product: Partial<Product> | null;
  trackingStatus: string;
  timeline: OrderTimelineStep[];
}

export async function trackOrderById(
  orderId: string,
): Promise<OrderTrackingResponse> {
  const trimmed = orderId.trim();
  const res = await apiClient<OrderTrackingResponse>(
    `/api/orders/track/${encodeURIComponent(trimmed)}`,
  );
  return {
    ...res,
    order: normalizeOrder(res.order),
  };
}

export async function fetchMediatorOrders(params?: {
  take?: number;
  skip?: number;
}): Promise<OrderSubmission[]> {
  if (!getAuthToken()) return [];
  const qs = new URLSearchParams();
  if (typeof params?.take === 'number') qs.set('take', String(params.take));
  if (typeof params?.skip === 'number') qs.set('skip', String(params.skip));
  const query = qs.toString();
  const orders = await apiClient<OrderSubmission[]>(
    query ? `/api/orders/mediator?${query}` : '/api/orders/mediator',
  );
  return orders.map(normalizeOrder);
}

export type AdminCompletionFilter =
  | 'ALL'
  | 'COMPLETED'
  | 'COMPLETED_UNPAID'
  | 'USER_PAID'
  | 'NOT_COMPLETED';

export interface AdminOrderFilterCounts {
  total: number;
  completed: number;
  completedUnpaid: number;
  userPaid: number;
  notCompleted: number;
}

export interface AdminOrderUserOption {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
}

export interface AdminOrdersEnvelope {
  items: OrderSubmission[];
  counts: AdminOrderFilterCounts;
  users: AdminOrderUserOption[];
}

export async function fetchAllOrders(filters?: {
  submittedStartDate?: string;
  submittedEndDate?: string;
  brandId?: string;
  productId?: string;
  userId?: string;
  userSearch?: string;
  mediatorId?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
  completedOnly?: boolean;
  completionFilter?: AdminCompletionFilter;
  take?: number;
  skip?: number;
}): Promise<OrderSubmission[]> {
  if (!getAuthToken()) return [];
  const params = new URLSearchParams();
  if (filters?.submittedStartDate) {
    params.set('submittedStartDate', filters.submittedStartDate);
  }
  if (filters?.submittedEndDate) {
    params.set('submittedEndDate', filters.submittedEndDate);
  }
  if (filters?.brandId) params.set('brandId', filters.brandId);
  if (filters?.productId) params.set('productId', filters.productId);
  if (filters?.userId) params.set('userId', filters.userId);
  if (filters?.userSearch) params.set('userSearch', filters.userSearch);
  if (filters?.mediatorId) params.set('mediatorId', filters.mediatorId);
  if (filters?.startDate) params.set('startDate', filters.startDate);
  if (filters?.endDate) params.set('endDate', filters.endDate);
  if (filters?.search) params.set('search', filters.search);
  if (filters?.completedOnly) params.set('completedOnly', 'true');
  if (filters?.completionFilter) {
    params.set('completionFilter', filters.completionFilter);
  }
  if (typeof filters?.take === 'number') params.set('take', String(filters.take));
  if (typeof filters?.skip === 'number') params.set('skip', String(filters.skip));
  const qs = params.toString();
  const orders = await apiClient<OrderSubmission[]>(
    qs ? `/api/orders/admin?${qs}` : '/api/orders/admin',
  );
  return orders.map(normalizeOrder);
}

export async function fetchAllOrdersWithMeta(filters?: {
  submittedStartDate?: string;
  submittedEndDate?: string;
  brandId?: string;
  productId?: string;
  userId?: string;
  userSearch?: string;
  mediatorId?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
  completionFilter?: AdminCompletionFilter;
  take?: number;
  skip?: number;
}): Promise<AdminOrdersEnvelope> {
  if (!getAuthToken()) {
    return {
      items: [],
      counts: {
        total: 0,
        completed: 0,
        completedUnpaid: 0,
        userPaid: 0,
        notCompleted: 0,
      },
      users: [],
    };
  }
  const params = new URLSearchParams();
  params.set('includeMeta', 'true');
  if (filters?.submittedStartDate) {
    params.set('submittedStartDate', filters.submittedStartDate);
  }
  if (filters?.submittedEndDate) {
    params.set('submittedEndDate', filters.submittedEndDate);
  }
  if (filters?.brandId) params.set('brandId', filters.brandId);
  if (filters?.productId) params.set('productId', filters.productId);
  if (filters?.userId) params.set('userId', filters.userId);
  if (filters?.userSearch) params.set('userSearch', filters.userSearch);
  if (filters?.mediatorId) params.set('mediatorId', filters.mediatorId);
  if (filters?.startDate) params.set('startDate', filters.startDate);
  if (filters?.endDate) params.set('endDate', filters.endDate);
  if (filters?.search) params.set('search', filters.search);
  if (filters?.completionFilter) {
    params.set('completionFilter', filters.completionFilter);
  }
  if (typeof filters?.take === 'number') params.set('take', String(filters.take));
  if (typeof filters?.skip === 'number') params.set('skip', String(filters.skip));
  const data = await apiClient<AdminOrdersEnvelope>(
    `/api/orders/admin?${params.toString()}`,
  );
  return {
    items: (data.items ?? []).map(normalizeOrder),
    counts: data.counts ?? {
      total: 0,
      completed: 0,
      completedUnpaid: 0,
      userPaid: 0,
      notCompleted: 0,
    },
    users: data.users ?? [],
  };
}

export async function fetchCompletedAdminOrders(filters?: {
  brandId?: string;
  productId?: string;
  mediatorId?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
  take?: number;
  skip?: number;
}): Promise<OrderSubmission[]> {
  if (!getAuthToken()) return [];
  const params = new URLSearchParams();
  if (filters?.brandId) params.set('brandId', filters.brandId);
  if (filters?.productId) params.set('productId', filters.productId);
  if (filters?.mediatorId) params.set('mediatorId', filters.mediatorId);
  if (filters?.startDate) params.set('startDate', filters.startDate);
  if (filters?.endDate) params.set('endDate', filters.endDate);
  if (filters?.search) params.set('search', filters.search);
  if (typeof filters?.take === 'number') params.set('take', String(filters.take));
  if (typeof filters?.skip === 'number') params.set('skip', String(filters.skip));
  const qs = params.toString();
  const orders = await apiClient<OrderSubmission[]>(
    qs ? `/api/orders/admin/completed?${qs}` : '/api/orders/admin/completed',
  );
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

export async function fetchAdminOverdueReviews(filters?: {
  brandId?: string;
  mediatorId?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
}): Promise<OrderSubmission[]> {
  if (!getAuthToken()) return [];
  const params = new URLSearchParams();
  if (filters?.brandId) params.set('brandId', filters.brandId);
  if (filters?.mediatorId) params.set('mediatorId', filters.mediatorId);
  if (filters?.startDate) params.set('startDate', filters.startDate);
  if (filters?.endDate) params.set('endDate', filters.endDate);
  if (filters?.search) params.set('search', filters.search);
  const qs = params.toString();
  const orders = await apiClient<OrderSubmission[]>(
    qs
      ? `/api/orders/admin/overdue-reviews?${qs}`
      : '/api/orders/admin/overdue-reviews',
  );
  return orders.map(normalizeOrder);
}

export async function fetchMediatorOverdueReviews(filters?: {
  search?: string;
}): Promise<OrderSubmission[]> {
  if (!getAuthToken()) return [];
  const params = new URLSearchParams();
  if (filters?.search) params.set('search', filters.search);
  const qs = params.toString();
  const orders = await apiClient<OrderSubmission[]>(
    qs
      ? `/api/orders/mediator/overdue-reviews?${qs}`
      : '/api/orders/mediator/overdue-reviews',
  );
  return orders.map(normalizeOrder);
}

export interface SendOverdueReminderResponse {
  ok: boolean;
  orderId: string;
  daysOverdue: number;
  channels: {
    notification: boolean;
    email: boolean;
    voiceCall: boolean;
  };
  message: string;
}

export async function sendOverdueReviewReminder(
  orderId: string,
  options?: { includeVoiceCall?: boolean },
): Promise<SendOverdueReminderResponse> {
  return apiClient<SendOverdueReminderResponse>(
    `/api/orders/${encodeURIComponent(orderId)}/send-overdue-reminder`,
    {
      method: 'POST',
      body: JSON.stringify({
        includeVoiceCall: Boolean(options?.includeVoiceCall),
      }),
    },
  );
}

export async function submitOrderReview(
  orderId: string,
  formData: FormData,
): Promise<OrderSubmission> {
  const updated = await apiClient<OrderSubmission>(
    `/api/orders/${orderId}/review`,
    {
      method: 'POST',
      body: formData,
      timeout: 60000,
    },
  );
  void queryClient.invalidateQueries({ queryKey: queryKeys.userOrders });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorOrders });
  void queryClient.invalidateQueries({ queryKey: queryKeys.adminOrders });
  void queryClient.invalidateQueries({
    queryKey: ['orders', 'admin', 'overdue-reviews'],
  });
  void queryClient.invalidateQueries({
    queryKey: ['orders', 'mediator', 'overdue-reviews'],
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
  return normalizeOrder(updated);
}

export async function approveOrderReview(
  orderId: string,
  decision: 'APPROVED' | 'REJECTED',
  note?: string,
): Promise<OrderSubmission> {
  const updated = await apiClient<OrderSubmission>(
    `/api/orders/${orderId}/review-approval`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status: decision, decision, note }),
    },
  );
  void queryClient.invalidateQueries({ queryKey: ['orders', 'admin', 'completed'] });
  void queryClient.invalidateQueries({
    queryKey: ['orders', 'admin', 'overdue-reviews'],
  });
  void queryClient.invalidateQueries({
    queryKey: ['orders', 'mediator', 'overdue-reviews'],
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
  return normalizeOrder(updated);
}

export async function requestOrderRefund(
  orderId: string,
): Promise<OrderSubmission> {
  const updated = await apiClient<OrderSubmission>(
    `/api/orders/${orderId}/refund`,
    {
      method: 'POST',
    },
  );
  return normalizeOrder(updated);
}

export async function decideOrderRefund(
  orderId: string,
  decision: 'APPROVED' | 'REJECTED',
): Promise<OrderSubmission> {
  const updated = await apiClient<OrderSubmission>(
    `/api/orders/${orderId}/refund`,
    {
      method: 'PATCH',
      body: JSON.stringify({ decision }),
    },
  );
  return normalizeOrder(updated);
}

export async function updateOrderFinancials(
  orderId: string,
  payload: {
    mediatorCommission?: number;
    payoutStatus?: PayoutStatus;
    amountReceived?: boolean;
    adminVerificationStatus?: AdminVerificationStatus;
  },
): Promise<OrderSubmission> {
  const updated = await apiClient<OrderSubmission>(
    `/api/orders/${orderId}/financials`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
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

export type SupportTicketStatus = 'OPEN' | 'RESOLVED' | 'CLOSED';

export interface SupportTicket {
  id: string;
  userId: string;
  subject: string;
  description: string;
  status: SupportTicketStatus;
  attachmentUrl?: string;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    name: string;
    email: string;
    role: string;
  };
}

function normalizeTicket(t: SupportTicket): SupportTicket {
  return {
    ...t,
    attachmentUrl: t.attachmentUrl ? resolveAssetUrl(t.attachmentUrl) : undefined,
  };
}

export async function createSupportTicket(
  formData: FormData,
): Promise<SupportTicket> {
  const created = await apiClient<SupportTicket>('/api/support', {
    method: 'POST',
    body: formData,
  });
  return normalizeTicket(created);
}

export async function fetchMySupportTickets(): Promise<SupportTicket[]> {
  if (!getAuthToken()) return [];
  const list = await apiClient<SupportTicket[]>('/api/support/my-tickets');
  return list.map(normalizeTicket);
}

export async function fetchAllSupportTickets(): Promise<SupportTicket[]> {
  if (!getAuthToken()) return [];
  const list = await apiClient<SupportTicket[]>('/api/support/all');
  return list.map(normalizeTicket);
}

export async function updateOrderUserPayout(
  orderId: string,
  status: TriplePayoutStatus,
  options?: { note?: string; resend?: boolean },
): Promise<
  OrderSubmission & {
    ok?: boolean;
    order?: OrderSubmission;
    whatsappSent?: boolean;
    whatsappReason?: string;
    message?: string;
  }
> {
  const updated = await apiClient<
    OrderSubmission & {
      ok?: boolean;
      order?: OrderSubmission;
      whatsappSent?: boolean;
      whatsappReason?: string;
      message?: string;
    }
  >(`/api/orders/admin/${encodeURIComponent(orderId)}/user-payout`, {
    method: 'PATCH',
    body: JSON.stringify({
      status,
      ...(options?.note ? { note: options.note } : {}),
      ...(options?.resend ? { resend: true } : {}),
    }),
  });
  const baseOrder = updated.order ? normalizeOrder(updated.order) : normalizeOrder(updated);
  return {
    ...baseOrder,
    ok: updated.ok,
    order: baseOrder,
    whatsappSent: updated.whatsappSent,
    whatsappReason: updated.whatsappReason,
    ...(updated.message ? { message: updated.message } : {}),
  };
}

export async function updateOrderTriplePayoutStatus(
  orderId: string,
  payload: {
    userPayoutStatus?: TriplePayoutStatus;
    mediatorPayoutStatus?: TriplePayoutStatus;
    sellerPaymentStatus?: TriplePayoutStatus;
  },
): Promise<OrderSubmission> {
  const updated = await apiClient<OrderSubmission>(
    `/api/orders/${orderId}/payout-status`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  return normalizeOrder(updated);
}

export async function markOrderSentToSeller(
  orderId: string,
  sentToSeller: boolean,
): Promise<OrderSubmission> {
  const updated = await apiClient<OrderSubmission>(
    `/api/orders/${orderId}/sent-to-seller`,
    {
      method: 'PATCH',
      body: JSON.stringify({ sentToSeller }),
    },
  );
  return normalizeOrder(updated);
}

export interface InAppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  createdAt: string;
}

export async function fetchMyNotifications(): Promise<InAppNotification[]> {
  if (!getAuthToken()) return [];
  return apiClient<InAppNotification[]>('/api/notifications');
}

export async function markNotificationRead(id: string): Promise<InAppNotification> {
  return apiClient<InAppNotification>(`/api/notifications/${id}/read`, {
    method: 'PATCH',
  });
}

export async function markAllNotificationsRead(): Promise<void> {
  await apiClient<{ ok: boolean }>('/api/notifications/read-all', {
    method: 'PATCH',
  });
}

export async function updateSupportTicketStatus(
  id: string,
  status: SupportTicketStatus,
): Promise<SupportTicket> {
  const updated = await apiClient<SupportTicket>(`/api/support/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  return normalizeTicket(updated);
}

export async function fetchAllProductMediatorCommissions(): Promise<
  ProductMediatorCommission[]
> {
  if (!getAuthToken()) return [];
  return apiClient<ProductMediatorCommission[]>('/api/commissions');
}

export async function fetchMediatorCommissionLookup(
  productId: string,
  mediator: { mediatorId?: string; mediatorName?: string },
): Promise<number> {
  if (!getAuthToken() || !productId) return 0;
  const params = new URLSearchParams({ productId });
  if (mediator.mediatorId) params.set('mediatorId', mediator.mediatorId);
  if (mediator.mediatorName) params.set('mediatorName', mediator.mediatorName);
  const res = await apiClient<{ commissionAmount: number }>(
    `/api/commissions/lookup?${params.toString()}`,
  );
  return Number(res.commissionAmount) || 0;
}

export async function saveProductMediatorCommissions(
  productId: string,
  commissions: Array<{ mediatorId: string; commissionAmount: number }>,
): Promise<ProductMediatorCommission[]> {
  const saved = await apiClient<ProductMediatorCommission[]>('/api/commissions', {
    method: 'POST',
    body: JSON.stringify({ productId, commissions }),
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.commissions });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  return saved;
}

export async function applyBulkMediatorCommissions(payload: {
  productIds: string[];
  mediatorIds: string[];
  commissionAmount: number;
}): Promise<{ count: number; records: ProductMediatorCommission[] }> {
  const result = await apiClient<{ count: number; records: ProductMediatorCommission[] }>(
    '/api/commissions/bulk',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  void queryClient.invalidateQueries({ queryKey: queryKeys.commissions });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  return result;
}

function normalizeDirectOrder(d: DirectOrder): DirectOrder {
  return {
    ...d,
    productImage: resolveAssetUrl(d.productImage),
  };
}

export interface CreateDirectOrderPayload {
  productId: string;
  customerName: string;
  phone: string;
  deliveryAddress: string;
  quantity?: number;
  note?: string;
  priceRequestId?: string;
}

export async function createDirectOrder(
  payload: CreateDirectOrderPayload,
): Promise<DirectOrder> {
  const created = await apiClient<DirectOrder>('/api/direct-orders', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.products });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  void queryClient.invalidateQueries({ queryKey: queryKeys.myDirectOrders });
  void queryClient.invalidateQueries({ queryKey: ['direct-orders', 'admin'] });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'fixed-catalog'] });
  void queryClient.invalidateQueries({ queryKey: ['fixed-catalog'] });
  void queryClient.invalidateQueries({
    queryKey: queryKeys.fixedProduct(payload.productId),
  });
  return normalizeDirectOrder(created);
}

export async function fetchMyDirectOrders(): Promise<DirectOrder[]> {
  if (!getAuthToken()) return [];
  const list = await apiClient<DirectOrder[]>('/api/direct-orders/my', {
    cache: 'no-store',
  });
  return list.map(normalizeDirectOrder);
}

export async function fetchAdminDirectOrders(params?: {
  status?: DirectOrderStatus | 'ALL' | '';
  search?: string;
  submittedStartDate?: string;
  submittedEndDate?: string;
  take?: number;
  skip?: number;
}): Promise<DirectOrder[]> {
  if (!getAuthToken()) return [];
  const qs = new URLSearchParams();
  if (params?.status && params.status !== 'ALL') {
    qs.set('status', params.status);
  }
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  if (params?.submittedStartDate) {
    qs.set('submittedStartDate', params.submittedStartDate);
  }
  if (params?.submittedEndDate) {
    qs.set('submittedEndDate', params.submittedEndDate);
  }
  if (typeof params?.take === 'number') qs.set('take', String(params.take));
  if (typeof params?.skip === 'number') qs.set('skip', String(params.skip));
  const query = qs.toString();
  const list = await apiClient<DirectOrder[]>(
    query ? `/api/direct-orders/admin?${query}` : '/api/direct-orders/admin',
    { cache: 'no-store' },
  );
  return list.map(normalizeDirectOrder);
}

export async function updateDirectOrderStatus(
  id: string,
  status: DirectOrderStatus,
): Promise<DirectOrder> {
  const updated = await apiClient<DirectOrder>(
    `/api/direct-orders/${encodeURIComponent(id)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    },
  );
  void queryClient.invalidateQueries({ queryKey: ['direct-orders', 'admin'] });
  void queryClient.invalidateQueries({ queryKey: queryKeys.myDirectOrders });
  void queryClient.invalidateQueries({ queryKey: queryKeys.products });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'fixed-catalog'] });
  return normalizeDirectOrder(updated);
}

export interface ProductCategoryRecord {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  productCount?: number;
}

export async function fetchCategories(options?: {
  includeInactive?: boolean;
}): Promise<ProductCategoryRecord[]> {
  const qs = options?.includeInactive ? '?includeInactive=true' : '';
  return apiClient<ProductCategoryRecord[]>(`/api/categories${qs}`);
}

export async function createCategory(payload: {
  name: string;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<ProductCategoryRecord> {
  const created = await apiClient<ProductCategoryRecord>('/api/categories', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.categories });
  void queryClient.invalidateQueries({ queryKey: queryKeys.adminCategories });
  return created;
}

export async function updateCategory(
  id: string,
  payload: { name?: string; sortOrder?: number; isActive?: boolean },
): Promise<ProductCategoryRecord> {
  const updated = await apiClient<ProductCategoryRecord>(
    `/api/categories/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  void queryClient.invalidateQueries({ queryKey: queryKeys.categories });
  void queryClient.invalidateQueries({ queryKey: queryKeys.adminCategories });
  void queryClient.invalidateQueries({ queryKey: queryKeys.products });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  return updated;
}

export async function deleteCategory(
  id: string,
  options?: { reassignToOther?: boolean },
): Promise<{ deleted: boolean; reassignedCount: number }> {
  const qs = options?.reassignToOther ? '?reassign=other' : '';
  const res = await apiClient<{ deleted: boolean; reassignedCount: number }>(
    `/api/categories/${encodeURIComponent(id)}${qs}`,
    { method: 'DELETE' },
  );
  void queryClient.invalidateQueries({ queryKey: queryKeys.categories });
  void queryClient.invalidateQueries({ queryKey: queryKeys.adminCategories });
  void queryClient.invalidateQueries({ queryKey: queryKeys.products });
  void queryClient.invalidateQueries({ queryKey: queryKeys.mediatorProducts });
  return res;
}
