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
  'The server is waking up. Please wait 30 seconds and try again.';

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

  const method = (fetchOptions.method ?? 'GET').toUpperCase();
  const useMutationTimeout = method !== 'GET' && method !== 'HEAD';
  const resolvedTimeoutMs =
    typeof timeout === 'number' && Number.isFinite(timeout) && timeout > 0
      ? timeout
      : useMutationTimeout
        ? 10000
        : undefined;
  const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
  const controller =
    resolvedTimeoutMs !== undefined && !fetchOptions.signal
      ? new AbortController()
      : null;
  const timeoutId =
    controller !== null && resolvedTimeoutMs !== undefined
      ? window.setTimeout(() => controller.abort(), resolvedTimeoutMs)
      : undefined;

  try {
    let response: Response;
    try {
      response = await fetch(url, {
        ...fetchOptions,
        headers,
        signal: fetchOptions.signal ?? controller?.signal,
      });
    } catch (err) {
      if (
        (err instanceof Error && err.name === 'AbortError') ||
        (err instanceof DOMException &&
          (err.name === 'AbortError' || err.name === 'TimeoutError'))
      ) {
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
  } catch (err) {
    if (
      (err instanceof Error && err.name === 'AbortError') ||
      (err instanceof DOMException &&
        (err.name === 'AbortError' || err.name === 'TimeoutError'))
    ) {
      throw new RequestTimeoutError();
    }
    throw err;
  } finally {
    if (timeoutId !== undefined) {
      window.clearTimeout(timeoutId);
    }
  }
}
