import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Button, EmptyState } from '../ui';

export interface RequireMediatorProps {
  children: ReactNode;
}

export function RequireMediator({ children }: RequireMediatorProps) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const isMediator = (user?.role ?? '').toLowerCase() === 'mediator';
  const medStatus = (user?.mediatorStatus ?? '').toLowerCase();

  if (
    !user ||
    !isMediator ||
    (medStatus !== 'approved' && medStatus !== 'rejected')
  ) {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-lg flex flex-col gap-6 sv-page-enter">
          <header className="flex flex-col gap-2">
            <h1 className="sv-h1 text-ink">Mediator Portal</h1>
          </header>
          <EmptyState
            title={
              isMediator
                ? 'Your account is pending approval by an Admin.'
                : 'Mediator sign-in required.'
            }
            description={
              isMediator && user
                ? `Signed in as ${user.name} (${user.email}). Once an Admin approves your account in Users & Mediators, your verification queue will unlock.`
                : 'Sign up or log in with an approved Mediator account to access order verifications.'
            }
            action={{
              label: 'Switch account',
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

  if (medStatus === 'rejected') {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-lg flex flex-col gap-6 sv-page-enter">
          <header className="flex flex-col gap-2">
            <h1 className="sv-h1 text-ink">Mediator Portal</h1>
          </header>
          <EmptyState
            title="Mediator application not approved"
            description={`Your mediator access request for ${user.email} was rejected by an Administrator.`}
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

  return <>{children}</>;
}
