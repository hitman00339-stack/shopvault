export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000';

const TOKEN_KEY = 'sv_auth_token';
export const USER_KEY = 'sv_auth_user';
const LEGACY_USER_KEY = 'sv_auth_session';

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

export function clearStoredAuthStorage(): void {
  clearAuthToken();
  try {
    window.localStorage.removeItem(USER_KEY);
    window.localStorage.removeItem(LEGACY_USER_KEY);
  } catch {
    // Ignore storage errors
  }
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
      const isPublicAuthAttempt =
        path.startsWith('/api/auth/login') ||
        path.startsWith('/api/auth/signup') ||
        path.startsWith('/api/auth/verify-otp') ||
        path.startsWith('/api/auth/send-otp') ||
        path.startsWith('/api/auth/set-password');

      if (
        token &&
        !isPublicAuthAttempt &&
        (response.status === 401 || response.status === 403)
      ) {
        clearStoredAuthStorage();
      }

      const message =
        typeof payload === 'object' && payload !== null && 'error' in payload
          ? String((payload as { error: unknown }).error)
          : `Request failed with status ${response.status}`;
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
