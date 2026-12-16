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
  type AuthSession,
} from '../lib/api';
import { queryClient } from '../lib/queryClient';
import {
  apiClient,
  ApiHttpError,
  getAuthToken,
  setAuthToken,
} from '../lib/apiClient';

export function getHomeRouteForRole(role?: string | null): string {
  const normalized = (role ?? '').trim().toUpperCase();
  if (normalized === 'ADMIN') return '/admin/dashboard';
  if (normalized === 'MEDIATOR') return '/mediator/dashboard';
  return '/user/discover';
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<AuthSession | null>(() => {
    const token = getAuthToken();
    return token ? loadSession() : null;
  });
  const [isLoading, setIsLoading] = useState<boolean>(() =>
    Boolean(getAuthToken()),
  );
  const retryTimerRef = useRef<number | null>(null);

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
        saveSession(session);
      } else {
        queryClient.clear();
      }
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
        if (data.token) {
          setAuthToken(data.token);
        }
        const prevCached = loadSession();
        saveSession(data.user);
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
      if (getAuthToken()) {
        void refreshUser(false);
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      clearScheduledRetry();
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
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
