import type { ReactNode } from 'react';
import { Button } from './Button';
import { Card } from './Card';

export interface EmptyStateAction {
  label: string;
  onClick: () => void;
}

export interface EmptyStateProps {
  title: string;
  description: string;
  action?: EmptyStateAction;
  secondarySlot?: ReactNode;
}

export function EmptyState({
  title,
  description,
  action,
  secondarySlot,
}: EmptyStateProps) {
  return (
    <Card className="flex flex-col items-start gap-4">
      <div className="sv-empty-watermark" aria-hidden="true">
        SV
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="sv-h2 text-ink">{title}</h2>
        <p className="sv-body text-ink-secondary m-0">{description}</p>
      </div>
      {(action || secondarySlot) && (
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {action && (
            <Button variant="primary" onClick={action.onClick}>
              {action.label}
            </Button>
          )}
          {secondarySlot}
        </div>
      )}
    </Card>
  );
}
