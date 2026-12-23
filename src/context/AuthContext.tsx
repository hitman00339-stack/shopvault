import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  clearSession,
  loadSession,
  saveSession,
  updateStoredUser,
  type AuthSession,
} from '../lib/api';
import { queryClient } from '../lib/queryClient';
import {
  apiClient,
  ApiHttpError,
  AUTH_EXPIRED_EVENT,
  getAuthToken,
  TOKEN_KEY,
  USER_KEY,
} from '../lib/apiClient';

export function getHomeRouteForRole(role?: string | null): string {
  const normalized = (role ?? '').trim().toUpperCase();
  if (normalized === 'ADMIN') return '/admin/dashboard';
  if (normalized === 'MEDIATOR') return '/mediator/dashboard';
  return '/user/discover';
}

export function buildLoginRedirectPath(pathname: string, search = ''): string {
  const fullPath = `${pathname}${search}`;
  if (
    !fullPath.startsWith('/') ||
    fullPath.startsWith('//') ||
    fullPath.startsWith('/login') ||
    fullPath.startsWith('/signup') ||
    fullPath.startsWith('/forgot-password')
  ) {
    return '/login';
  }
  return `/login?redirect=${encodeURIComponent(fullPath)}`;
}

export function resolveSafePostLoginRedirect(
  rawRedirect: string | null,
  role?: string | null,
): string {
  const fallback = getHomeRouteForRole(role);
  if (!rawRedirect) return fallback;
  const trimmed = rawRedirect.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/login') ||
    trimmed.startsWith('/signup') ||
    trimmed.startsWith('/forgot-password')
  ) {
    return fallback;
  }
  const normalizedRole = (role ?? '').trim().toUpperCase();
  if (trimmed.startsWith('/admin') && normalizedRole !== 'ADMIN') {
    return fallback;
  }
  if (trimmed.startsWith('/mediator') && normalizedRole !== 'MEDIATOR') {
    return fallback;
  }
  if (trimmed.startsWith('/user') && normalizedRole !== 'USER') {
    return fallback;
  }
  return trimmed;
}

interface AuthContextValue {
  user: AuthSession | null;
  loading: boolean;
  isLoading: boolean;
  setUser: (session: AuthSession | null) => void;
  refreshUser: (allowRetry?: boolean) => Promise<AuthSession | null>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const ME_TIMEOUT_MS = 15000;
const ME_RETRY_DELAY_MS = 5000;
const FOCUS_REFRESH_THROTTLE_MS = 30000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<AuthSession | null>(() => {
    const token = getAuthToken();
    return token ? loadSession() : null;
  });
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    const token = getAuthToken();
    const cached = token ? loadSession() : null;
    return Boolean(token && !cached);
  });
  const retryTimerRef = useRef<number | null>(null);
  const lastFetchedAtRef = useRef<number>(0);

  const clearScheduledRetry = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const setUser = useCallback(
    (session: AuthSession | null) => {
      clearScheduledRetry();
      setUserState(session);
      if (session) {
        updateStoredUser(session);
      } else {
        clearSession();
        queryClient.clear();
      }
      setIsLoading(false);
    },
    [clearScheduledRetry],
  );

  const logout = useCallback(() => {
    clearScheduledRetry();
    clearSession();
    queryClient.clear();
    setUserState(null);
    setIsLoading(false);
  }, [clearScheduledRetry]);

  const refreshUser = useCallback(
    async (allowRetry = true): Promise<AuthSession | null> => {
      const token = getAuthToken();
      if (!token) {
        clearScheduledRetry();
        setUserState(null);
        setIsLoading(false);
        return null;
      }

      const cachedUser = loadSession();
      if (cachedUser) {
        setUserState((prev) => prev ?? cachedUser);
      }

      try {
        const data = await apiClient<{ token?: string; user: AuthSession }>(
          '/api/auth/me',
          { timeout: ME_TIMEOUT_MS },
        );
        clearScheduledRetry();
        lastFetchedAtRef.current = Date.now();
        const prevCached = loadSession();
        saveSession(data.token || token, data.user);
        setUserState(data.user);
        if (
          prevCached &&
          (prevCached.role !== data.user.role ||
            (prevCached.mediatorStatus ?? '') !==
              (data.user.mediatorStatus ?? ''))
        ) {
          void queryClient.invalidateQueries();
        }
        return data.user;
      } catch (err) {
        if (
          err instanceof ApiHttpError &&
          (err.status === 401 || err.status === 403)
        ) {
          clearScheduledRetry();
          clearSession();
          queryClient.clear();
          setUserState(null);
          return null;
        }

        const fallbackUser = loadSession();
        setUserState((prev) => prev ?? fallbackUser);

        if (allowRetry && retryTimerRef.current === null && getAuthToken()) {
          retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            void refreshUser(false);
          }, ME_RETRY_DELAY_MS);
        }

        return fallbackUser;
      } finally {
        setIsLoading(false);
      }
    },
    [clearScheduledRetry],
  );

  useEffect(() => {
    void refreshUser(true);

    const handleVisibilityOrFocus = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      if (!getAuthToken()) return;
      if (Date.now() - lastFetchedAtRef.current < FOCUS_REFRESH_THROTTLE_MS) {
        return;
      }
      void refreshUser(false);
    };

    const handleStorageSync = (event: StorageEvent) => {
      if (
        event.key !== null &&
        event.key !== TOKEN_KEY &&
        event.key !== USER_KEY
      ) {
        return;
      }
      const nextToken = getAuthToken();
      if (!nextToken) {
        clearScheduledRetry();
        queryClient.clear();
        setUserState(null);
        setIsLoading(false);
        return;
      }
      const nextUser = loadSession();
      if (nextUser) {
        setUserState(nextUser);
        setIsLoading(false);
      } else {
        void refreshUser(false);
      }
    };

    const handleAuthExpired = () => {
      clearScheduledRetry();
      queryClient.clear();
      setUserState(null);
      setIsLoading(false);
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('storage', handleStorageSync);
    window.addEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
    return () => {
      clearScheduledRetry();
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('storage', handleStorageSync);
      window.removeEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
    };
  }, [clearScheduledRetry, refreshUser]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading: isLoading,
        isLoading,
        setUser,
        refreshUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
