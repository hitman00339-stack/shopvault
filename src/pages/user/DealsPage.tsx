import { useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, MessageSquare } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  Avatar,
  Button,
  Card,
  Chip,
  EmptyState,
  type ChipTone,
} from '../../components/ui';
import { MY_DEALS, type DealStatus } from '../../data/deals';

const TABS: DealStatus[] = ['Active', 'Pending', 'Completed', 'Disputed'];

function statusTone(status: DealStatus): ChipTone {
  switch (status) {
    case 'Active':
      return 'success';
    case 'Pending':
      return 'warning';
    case 'Completed':
      return 'info';
    case 'Disputed':
      return 'danger';
  }
}

export function UserDealsPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<DealStatus>('Active');
  const tabIndex = TABS.indexOf(activeTab);

  const items = useMemo(
    () => MY_DEALS.filter((d) => d.status === activeTab),
    [activeTab],
  );

  return (
    <AppShell variant="user" title="My Appeals">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="sv-h1 text-ink">My Appeals</h1>
          <p className="sv-body text-ink-secondary m-0">
            Track active appeals, pending settlements, completed purchases, and open disputes.
          </p>
        </header>

        <div
          role="tablist"
          aria-label="Deal status filter"
          className="sv-tablist--segmented"
          style={{ '--tab-index': tabIndex } as CSSProperties}
        >
          {TABS.map((tab) => {
            const isSelected = tab === activeTab;
            return (
              <button
                key={tab}
                id={`tab-${tab}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`panel-${tab}`}
                onClick={() => setActiveTab(tab)}
                className={`sv-tab-btn ${
                  isSelected ? 'sv-tab-btn--active' : ''
                }`.trim()}
              >
                <span>{tab}</span>
              </button>
            );
          })}
          <span className="sv-tab-slider" aria-hidden="true" />
        </div>

        <div
          key={activeTab}
          id={`panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
          className="sv-tab-panel flex flex-col gap-4"
        >
          {items.length === 0 ? (
            <EmptyState
              title={`No ${activeTab.toLowerCase()} deals`}
              description={`Deals currently in the ${activeTab.toLowerCase()} state will appear here once claimed or settled.`}
              secondarySlot={
                <Button
                  variant="ghost"
                  onClick={() => navigate('/user/discover')}
                >
                  Browse deals
                </Button>
              }
            />
          ) : (
            items.map((deal) => (
              <Card
                key={deal.id}
                className={`flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  deal.status === 'Disputed' ? 'sv-card--disputed-edge' : ''
                }`.trim()}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <Avatar name={deal.counterparty.name} size="md" />
                  <div className="flex flex-col gap-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip tone={statusTone(deal.status)}>{deal.status}</Chip>
                      <span className="sv-label text-ink-secondary">
                        {deal.counterparty.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`sv-status-dot sv-status-dot--${deal.status}`}
                        aria-hidden="true"
                      />
                      <h2 className="sv-h2 text-ink">{deal.title}</h2>
                    </div>
                    <span className="sv-label text-ink-secondary">
                      {deal.urgencyLabel} · {deal.location}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between md:justify-end gap-4 pt-2 md:pt-0 border-t md:border-t-0 border-line shrink-0">
                  <span className="sv-h2 text-ink">{deal.price}</span>
                  {deal.status === 'Disputed' ? (
                    <Button
                      variant="primary"
                      leftIcon={<MessageSquare className="w-4 h-4" />}
                      onClick={() => navigate(`/user/thread/${deal.id}`)}
                    >
                      Open mediator chat
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                      onClick={() => navigate(`/user/deal/${deal.id}`)}
                    >
                      View deal
                    </Button>
                  )}
                </div>
              </Card>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
