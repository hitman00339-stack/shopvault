import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, EmptyState } from '../ui';

const ADMIN_ENABLED = true;

export interface RequireAdminProps {
  children: ReactNode;
}

export function RequireAdmin({ children }: RequireAdminProps) {
  const navigate = useNavigate();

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
