import { AppShell, type PortalVariant } from './AppShell';
import { EmptyState } from '../ui';

export interface PortalPlaceholderProps {
  variant: PortalVariant;
  shellTitle: string;
  heading: string;
  subtitle: string;
  emptyTitle: string;
  emptyDescription: string;
}

export function PortalPlaceholder({
  variant,
  shellTitle,
  heading,
  subtitle,
  emptyTitle,
  emptyDescription,
}: PortalPlaceholderProps) {
  return (
    <AppShell variant={variant} title={shellTitle}>
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="sv-h1 text-ink">{heading}</h1>
          <p className="sv-body text-ink-secondary m-0">{subtitle}</p>
        </header>
        <EmptyState title={emptyTitle} description={emptyDescription} />
      </div>
    </AppShell>
  );
}
