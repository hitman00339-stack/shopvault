import type { ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  buildLoginRedirectPath,
  getHomeRouteForRole,
  useAuth,
} from '../../context/AuthContext';
import { Button, EmptyState, Logo } from '../ui';

const ADMIN_ENABLED = true;

export interface RequireAdminProps {
  children: ReactNode;
}

export function RequireAdmin({ children }: RequireAdminProps) {
  const navigate = useNavigate();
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

  if ((user.role ?? '').trim().toLowerCase() !== 'admin') {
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
            Verifying admin access...
          </span>
        </div>
      );
    }
    return <Navigate to={getHomeRouteForRole(user.role)} replace />;
  }

  if (!ADMIN_ENABLED) {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-lg flex flex-col gap-6 sv-page-enter">
          <header className="flex flex-col gap-2">
            <h1 className="sv-h1 text-ink">This area is not available.</h1>
          </header>
          <EmptyState
            title="Restricted workspace"
            description="Admin access is restricted."
            secondarySlot={
              <Button variant="ghost" onClick={() => navigate('/')}>
                Return home
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
