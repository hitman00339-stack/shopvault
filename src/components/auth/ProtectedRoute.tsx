import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import {
  buildLoginRedirectPath,
  getHomeRouteForRole,
  useAuth,
} from '../../context/AuthContext';
import { Logo } from '../ui';

export interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles?: Array<'user' | 'mediator' | 'admin'>;
}

export function ProtectedRoute({
  children,
  allowedRoles,
}: ProtectedRouteProps) {
  const location = useLocation();
  const { user, isLoading } = useAuth();

  if (isLoading && !user) {
    return (
      <div
        className="min-h-dvh bg-canvas text-ink flex flex-col items-center justify-center gap-4 px-6"
        role="status"
        aria-live="polite"
      >
        <Logo size="md" />
        <span className="sv-spinner" aria-hidden="true" />
        <span className="sv-label text-ink-secondary">
          Restoring your ShopVault session...
        </span>
      </div>
    );
  }

  if (!user) {
    return (
      <Navigate
        to={buildLoginRedirectPath(location.pathname, location.search)}
        replace
      />
    );
  }

  if (allowedRoles && allowedRoles.length > 0) {
    const userRole = (user.role ?? 'user').toLowerCase();
    const allowed = allowedRoles.map((r) => r.toLowerCase());
    if (!allowed.includes(userRole)) {
      if (isLoading) {
        return (
          <div
            className="min-h-dvh bg-canvas text-ink flex flex-col items-center justify-center gap-4 px-6"
            role="status"
            aria-live="polite"
          >
            <Logo size="md" />
            <span className="sv-spinner" aria-hidden="true" />
            <span className="sv-label text-ink-secondary">
              Verifying account access...
            </span>
          </div>
        );
      }
      return <Navigate to={getHomeRouteForRole(user.role)} replace />;
    }
  }

  return <>{children}</>;
}
