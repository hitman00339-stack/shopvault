import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../../components/layout/AppShell';
import { Avatar, Button, Card, Chip } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import {
  fetchUserOrders,
  loadSavedProductIds,
  loadSession,
} from '../../lib/api';

export function ProfilePage() {
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const session = loadSession();
  const [ordersCount, setOrdersCount] = useState(0);
  const savedCount = loadSavedProductIds().length;

  useEffect(() => {
    let active = true;
    fetchUserOrders()
      .then((list) => {
        if (active) setOrdersCount(list.length);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const displayName = session?.name ?? 'ShapVault Member';

  return (
    <AppShell variant="user" title="Profile">
      <div className="sv-shop-container mx-auto flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="sv-h1 text-ink">Profile</h1>
          <p className="sv-body text-ink-secondary m-0">
            Account summary, saved drops, and appearance preferences.
          </p>
        </header>

        <Card className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={displayName} size="lg" />
            <div className="flex flex-col gap-1 min-w-0">
              <span className="sv-h2 text-ink">{displayName}</span>
              <span className="sv-label text-ink-secondary">
                {session?.email ?? 'Verified shopper'} · Member since 2024
              </span>
            </div>
          </div>
          <Chip tone="success">Verified</Chip>
        </Card>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Card
            tappable
            onClick={() => navigate('/user/orders')}
            className="flex flex-col gap-1"
          >
            <span className="sv-label text-ink-secondary">Submitted orders</span>
            <span className="sv-h1 text-ink">{ordersCount}</span>
          </Card>
          <Card
            tappable
            onClick={() => navigate('/user/saved')}
            className="flex flex-col gap-1"
          >
            <span className="sv-label text-ink-secondary">Saved products</span>
            <span className="sv-h1 text-ink">{savedCount}</span>
          </Card>
        </div>

        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="sv-body font-medium text-ink">Appearance</span>
            <span className="sv-label text-ink-secondary">
              Current theme: {theme === 'dark' ? 'Dark' : 'Light'}
            </span>
          </div>
          <Button variant="secondary" onClick={toggle}>
            Switch to {theme === 'dark' ? 'light' : 'dark'} mode
          </Button>
        </Card>
      </div>
    </AppShell>
  );
}
