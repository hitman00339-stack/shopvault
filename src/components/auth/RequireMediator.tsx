import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { buildLoginRedirectPath, useAuth } from '../../context/AuthContext';
import { Button, EmptyState, Logo } from '../ui';

export interface RequireMediatorProps {
  children: ReactNode;
}

export function RequireMediator({ children }: RequireMediatorProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isLoading, refreshUser, logout } = useAuth();

  const isMediator = (user?.role ?? '').trim().toUpperCase() === 'MEDIATOR';
  const mediatorStatus = (user?.mediatorStatus ?? '').trim().toUpperCase();
  const isApproved = isMediator && mediatorStatus === 'APPROVED';
  const isRejected = mediatorStatus === 'REJECTED';

  useEffect(() => {
    if (!isLoading && user && !isApproved) {
      void refreshUser(false);
    }
  }, [isLoading, user, isApproved, refreshUser]);

  const handleRefreshSession = () => {
    logout();
    navigate('/login', { replace: true });
  };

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
          Checking mediator approval status...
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

  if (isRejected) {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-lg flex flex-col gap-6 sv-page-enter">
          <header className="flex flex-col gap-2">
            <h1 className="sv-h1 text-ink">Mediator Portal</h1>
          </header>
          <EmptyState
            title="Mediator application not approved"
            description={`Your mediator access request for ${user?.email ?? 'this account'} was rejected by an Administrator.`}
            action={{
              label: 'Go to Login',
              onClick: () => {
                logout();
                navigate('/login');
              },
            }}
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

  if (!isApproved) {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-lg flex flex-col gap-6 sv-page-enter">
          <header className="flex flex-col gap-2">
            <h1 className="sv-h1 text-ink">Mediator Portal</h1>
          </header>
          <EmptyState
            title={
              isMediator || mediatorStatus === 'PENDING'
                ? 'Your application is pending Admin approval.'
                : 'Mediator sign-in required.'
            }
            description={
              user && (isMediator || mediatorStatus === 'PENDING')
                ? `Signed in as ${user.name} (${user.email}). Once an Admin approves your account in Users & Mediators, click Refresh Session to unlock your portal.`
                : 'Sign up or log in with an approved Mediator account to access order verifications.'
            }
            action={{
              label: 'Refresh Session',
              onClick: handleRefreshSession,
            }}
            secondarySlot={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => void refreshUser()}
                >
                  Check Status
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    logout();
                    navigate('/login');
                  }}
                >
                  Switch account
                </Button>
                <Button variant="ghost" onClick={() => navigate('/')}>
                  Return home
                </Button>
              </div>
            }
          />
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
