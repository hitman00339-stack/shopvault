import {
  createContext,
  useCallback,
  useContext,
  useEffect,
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
  setUser: (session: AuthSession | null) => void;
  refreshUser: () => Promise<AuthSession | null>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<AuthSession | null>(() =>
    getAuthToken() ? loadSession() : null,
  );
  const [loading, setLoading] = useState<boolean>(() => Boolean(getAuthToken()));

  const setUser = useCallback((session: AuthSession | null) => {
    setUserState(session);
    if (session) {
      saveSession(session);
    } else {
      queryClient.clear();
    }
  }, []);

  const logout = useCallback(() => {
    clearSession();
    queryClient.clear();
    setUserState(null);
  }, []);

  const refreshUser = useCallback(async (): Promise<AuthSession | null> => {
    const token = getAuthToken();
    if (!token) {
      setUserState(null);
      setLoading(false);
      return null;
    }

    try {
      const data = await apiClient<{ token?: string; user: AuthSession }>(
        '/api/auth/me',
      );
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
      if (err instanceof ApiHttpError && (err.status === 401 || err.status === 404)) {
        clearSession();
        setUserState(null);
        return null;
      }
      const cached = loadSession();
      setUserState(cached);
      return cached;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();

    const handleVisibilityOrFocus = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      if (getAuthToken()) {
        void refreshUser();
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [refreshUser]);

  return (
    <AuthContext.Provider
      value={{ user, loading, setUser, refreshUser, logout }}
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
