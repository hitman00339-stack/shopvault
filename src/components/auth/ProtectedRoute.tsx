import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { getHomeRouteForRole, useAuth } from '../../context/AuthContext';

export interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles?: Array<'user' | 'mediator' | 'admin'>;
}

export function ProtectedRoute({
  children,
  allowedRoles,
}: ProtectedRouteProps) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div
        className="min-h-dvh bg-canvas text-ink flex flex-col items-center justify-center gap-3 px-6"
        role="status"
        aria-live="polite"
      >
        <span className="sv-spinner" aria-hidden="true" />
        <span className="sv-label text-ink-secondary">
          Restoring your ShopVault session...
        </span>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && allowedRoles.length > 0) {
    const userRole = (user.role ?? 'user').toLowerCase();
    const allowed = allowedRoles.map((r) => r.toLowerCase());
    if (!allowed.includes(userRole)) {
      return <Navigate to={getHomeRouteForRole(user.role)} replace />;
    }
  }

  return <>{children}</>;
}
