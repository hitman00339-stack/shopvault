export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000';

export const TOKEN_KEY = 'sv_auth_token';
export const USER_KEY = 'sv_auth_user';
export const AUTH_EXPIRED_EVENT = 'sv-auth-expired';

export function getAuthToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAuthToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getStoredUser<T>(): T | null {
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function setStoredUser<T>(user: T): void {
  try {
    window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveStoredSession<T>(token: string, user: T): void {
  setAuthToken(token);
  setStoredUser(user);
}

export function clearStoredAuthStorage(): void {
  clearAuthToken();
  try {
    window.localStorage.removeItem(USER_KEY);
  } catch {
    // Ignore storage errors
  }
}

function isProtectedAppPath(pathname: string): boolean {
  return (
    pathname.startsWith('/user') ||
    pathname.startsWith('/mediator') ||
    pathname.startsWith('/admin')
  );
}

function handleProtectedAuthFailure(): void {
  clearStoredAuthStorage();
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
  const { pathname, search } = window.location;
  if (isProtectedAppPath(pathname)) {
    const redirectTarget = encodeURIComponent(`${pathname}${search}`);
    window.location.replace(`/login?redirect=${redirectTarget}`);
  }
}

function shouldClearSessionForResponse(
  path: string,
  status: number,
  message: string,
): boolean {
  if (status === 401) return true;
  if (status !== 403) return false;
  if (path.startsWith('/api/auth/me')) return true;
  const lower = message.toLowerCase();
  return (
    lower.includes('account not verified') ||
    lower.includes('authentication required') ||
    lower.includes('authentication token') ||
    lower.includes('invalid or expired') ||
    lower.includes('account disabled') ||
    lower.includes('account suspended')
  );
}

export function resolveAssetUrl(url: string): string {
  if (!url) return url;
  if (url.startsWith('/uploads/') || url.startsWith('/api/')) {
    return `${API_BASE_URL}${url}`;
  }
  return url;
}

export const SERVER_WAKEUP_MESSAGE =
  'Server unreachable. Check internet or retry.';
export const SERVER_RETRY_EVENT = 'sv-server-retry';
export const SERVER_WAKEUP_DELAYS_MS = [5000, 10000, 15000, 20000] as const;
export const MAX_WAKEUP_ATTEMPTS = SERVER_WAKEUP_DELAYS_MS.length;
const WAKEUP_STATUS_CODES = new Set([502, 503, 504]);
const HEALTH_PING_TIMEOUT_MS = 8000;
const AUTH_LONG_TIMEOUT_MS = 60000;
const DEFAULT_REQUEST_TIMEOUT_MS = 20000;

export interface ServerRetryStatus {
  active: boolean;
  attempt: number;
  maxAttempts: number;
  message: string;
}

function emitServerRetryStatus(detail: ServerRetryStatus): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') {
    return;
  }
  window.dispatchEvent(new CustomEvent<ServerRetryStatus>(SERVER_RETRY_EVENT, { detail }));
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isAbortLikeError(err: unknown): boolean {
  return (
    (err instanceof Error && err.name === 'AbortError') ||
    (typeof DOMException !== 'undefined' &&
      err instanceof DOMException &&
      (err.name === 'AbortError' || err.name === 'TimeoutError'))
  );
}

function isLongTimeoutAuthPath(pathOrUrl: string): boolean {
  return (
    pathOrUrl.includes('/api/auth/login') ||
    pathOrUrl.includes('/api/auth/login-password') ||
    pathOrUrl.includes('/api/auth/me')
  );
}

/**
 * Lightweight probe to wake Render before retrying a failed request.
 */
export async function ensureBackendAwake(
  healthUrl = `${API_BASE_URL}/api/health`,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_PING_TIMEOUT_MS);
  try {
    const separator = healthUrl.includes('?') ? '&' : '?';
    const res = await fetch(`${healthUrl}${separator}t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOnceWithTimeout(
  url: string,
  fetchOptions: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = !fetchOptions.signal ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : undefined;
  try {
    return await fetch(url, {
      ...fetchOptions,
      signal: fetchOptions.signal ?? controller?.signal,
    });
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

export async function fetchWithWakeRetry(
  url: string,
  fetchOptions: RequestInit,
  options: { timeoutMs?: number; retryOnServerErrors?: boolean } = {},
): Promise<Response> {
  const method = (fetchOptions.method ?? 'GET').toUpperCase();
  const isSafeMethod = method === 'GET' || method === 'HEAD';
  const isRetrySafeAuth = isLongTimeoutAuthPath(url);
  const canRetryHttpWake =
    options.retryOnServerErrors ?? (isSafeMethod || isRetrySafeAuth);
  const timeoutMs =
    options.timeoutMs ??
    (isRetrySafeAuth ? AUTH_LONG_TIMEOUT_MS : DEFAULT_REQUEST_TIMEOUT_MS);

  const attemptFetch = () => fetchOnceWithTimeout(url, fetchOptions, timeoutMs);

  let lastError: unknown = null;
  try {
    const initialRes = await attemptFetch();
    if (!canRetryHttpWake || !WAKEUP_STATUS_CODES.has(initialRes.status)) {
      return initialRes;
    }
    lastError = new ServerWakeUpError();
  } catch (err) {
    if (fetchOptions.signal?.aborted) {
      throw isAbortLikeError(err) ? new RequestTimeoutError() : err;
    }
    const isNetworkFailure = err instanceof TypeError;
    const isTimeoutFailure = isAbortLikeError(err);
    if (!isNetworkFailure && !(isTimeoutFailure && canRetryHttpWake)) {
      throw err;
    }
    lastError = err;
  }

  // Wake-up retry loop: up to 4 retries with [5s, 10s, 15s, 20s] backoff
  let emittedRetry = false;
  try {
    for (let attempt = 1; attempt <= MAX_WAKEUP_ATTEMPTS; attempt++) {
      emittedRetry = true;
      emitServerRetryStatus({
        active: true,
        attempt,
        maxAttempts: MAX_WAKEUP_ATTEMPTS,
        message: `Connecting to server… attempt ${attempt}/${MAX_WAKEUP_ATTEMPTS}`,
      });

      const awake = await ensureBackendAwake();
      if (!awake) {
        await sleepMs(SERVER_WAKEUP_DELAYS_MS[attempt - 1]);
      }

      try {
        const res = await attemptFetch();
        if (!canRetryHttpWake || !WAKEUP_STATUS_CODES.has(res.status)) {
          return res;
        }
        lastError = new ServerWakeUpError();
      } catch (err) {
        if (fetchOptions.signal?.aborted) {
          throw isAbortLikeError(err) ? new RequestTimeoutError() : err;
        }
        if (!(err instanceof TypeError) && !isAbortLikeError(err)) {
          throw err;
        }
        lastError = err;
      }
    }
  } finally {
    if (emittedRetry) {
      emitServerRetryStatus({
        active: false,
        attempt: 0,
        maxAttempts: MAX_WAKEUP_ATTEMPTS,
        message: '',
      });
    }
  }

  if (lastError instanceof ServerWakeUpError) {
    throw lastError;
  }
  throw new ServerWakeUpError(SERVER_WAKEUP_MESSAGE);
}

export class ServerWakeUpError extends Error {
  constructor(message = SERVER_WAKEUP_MESSAGE) {
    super(message);
    this.name = 'ServerWakeUpError';
  }
}

export class ApiHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
  }
}

export class RequestTimeoutError extends Error {
  readonly isTimeout = true;
  constructor(
    message = 'Server is taking too long to respond. Please refresh.',
  ) {
    super(message);
    this.name = 'RequestTimeoutError';
  }
}

export interface ApiClientOptions extends RequestInit {
  timeout?: number;
}

export async function apiClient<T>(
  path: string,
  options: ApiClientOptions = {},
): Promise<T> {
  const { timeout, ...fetchOptions } = options;
  const token = getAuthToken();
  const headers = new Headers(fetchOptions.headers);

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const isFormData =
    typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;
  if (!isFormData && fetchOptions.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const explicitTimeout =
    typeof timeout === 'number' && Number.isFinite(timeout) && timeout > 0
      ? timeout
      : undefined;
  const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;

  let response: Response;
  try {
    response = await fetchWithWakeRetry(
      url,
      {
        ...fetchOptions,
        headers,
      },
      { timeoutMs: explicitTimeout },
    );
  } catch (err) {
    if (isAbortLikeError(err)) {
      throw new RequestTimeoutError();
    }
    if (err instanceof TypeError) {
      throw new ServerWakeUpError();
    }
    throw err;
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const message =
      typeof payload === 'object' && payload !== null && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : `Request failed with status ${response.status}`;

    const isPublicAuthAttempt =
      path.startsWith('/api/auth/login') ||
      path.startsWith('/api/auth/signup') ||
      path.startsWith('/api/auth/verify-otp') ||
      path.startsWith('/api/auth/send-otp') ||
      path.startsWith('/api/auth/set-password');

    if (
      token &&
      !isPublicAuthAttempt &&
      shouldClearSessionForResponse(path, response.status, message)
    ) {
      handleProtectedAuthFailure();
    }

    throw new ApiHttpError(response.status, message);
  }

  return payload as T;
}
