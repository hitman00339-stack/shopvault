import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  BottomSheet,
  Card,
  Chip,
  EmptyState,
  Input,
  Table,
  type ChipTone,
  type TableColumn,
} from '../../components/ui';
import type { AdminDealRecord } from '../../data/admin';
import type { DealStatus } from '../../data/deals';
import { fetchAllOrders, fetchProducts } from '../../lib/api';
import { formatINR } from '../../lib/utils';

type LedgerFilter = 'All' | DealStatus;
const STATUS_TABS: LedgerFilter[] = [
  'All',
  'Active',
  'Pending',
  'Completed',
  'Disputed',
];

function dealTone(status: DealStatus): ChipTone {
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

export function AdminDealsPage() {
  const [statusFilter, setStatusFilter] = useState<LedgerFilter>('All');
  const [query, setQuery] = useState('');
  const [selectedDeal, setSelectedDeal] = useState<AdminDealRecord | null>(null);
  const [ledgerRows, setLedgerRows] = useState<AdminDealRecord[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchAllOrders().catch(() => []),
      fetchProducts().catch(() => []),
    ]).then(([orders, products]) => {
      if (!active) return;
      const prodMap = new Map(products.map((p) => [p.id, p]));
      setLedgerRows(
        orders.map((o) => {
          const prod = prodMap.get(o.productId);
          const status: DealStatus =
            o.refundStatus === 'REQUESTED' || o.adminVerificationStatus === 'REJECTED'
              ? 'Disputed'
              : o.reviewApprovalStatus === 'APPROVED' || o.payoutStatus === 'PAID_TO_USER'
                ? 'Completed'
                : o.adminVerificationStatus === 'VERIFIED'
                  ? 'Active'
                  : 'Pending';
          return {
            id: o.id,
            reference: o.orderId || `#${o.id.slice(-6)}`,
            title: prod?.name ?? 'Shop Product',
            buyer: o.forUserName || o.reviewerProfileName || o.userEmail || 'Member',
            seller: o.mediatorName || 'Direct',
            amount: formatINR(o.orderAmount),
            fee: formatINR(o.mediatorCommission ?? prod?.mediatorCommission ?? 0),
            status,
            updatedAt: new Date(o.submittedAt).toLocaleDateString('en-IN', {
              day: '2-digit',
              month: 'short',
            }),
          };
        }),
      );
    });
    return () => {
      active = false;
    };
  }, []);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ledgerRows.filter((row) => {
      if (statusFilter !== 'All' && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.title.toLowerCase().includes(q) ||
        row.reference.toLowerCase().includes(q) ||
        row.buyer.toLowerCase().includes(q) ||
        row.seller.toLowerCase().includes(q)
      );
    });
  }, [ledgerRows, statusFilter, query]);

  const columns: TableColumn<AdminDealRecord>[] = [
    {
      key: 'deal',
      header: 'Deal / Parties',
      align: 'left',
      render: (row) => (
        <div className="flex flex-col min-w-0">
          <span className="sv-body font-medium text-ink truncate">
            {row.title}
          </span>
          <span className="sv-label text-ink-secondary truncate">
            {row.buyer} → {row.seller}
          </span>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'left',
      render: (row) => (
        <span className="sv-body font-medium text-ink">{row.amount}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'left',
      render: (row) => <Chip tone={dealTone(row.status)}>{row.status}</Chip>,
    },
    {
      key: 'fee',
      header: 'Escrow Fee',
      align: 'right',
      render: (row) => (
        <span className="sv-label text-ink-secondary">{row.fee}</span>
      ),
    },
    {
      key: 'ref',
      header: 'Ref / Updated',
      align: 'right',
      render: (row) => (
        <div className="flex flex-col items-end">
          <span className="sv-label text-ink">{row.reference}</span>
          <span className="sv-micro text-ink-tertiary">{row.updatedAt}</span>
        </div>
      ),
    },
  ];

  return (
    <AppShell variant="admin" title="Deals Ledger">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="sv-h1 text-ink">Deals Ledger</h1>
          <p className="sv-body text-ink-secondary m-0">
            Filterable transaction ledger of escrow amounts, fees, and dispute standings.
          </p>
        </header>

        {/* Filter Bar: Status Tabs + Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div role="tablist" aria-label="Ledger status filter" className="sv-tablist">
            {STATUS_TABS.map((tab) => {
              const active = tab === statusFilter;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(tab)}
                  className={`sv-tab-btn ${
                    active ? 'sv-tab-btn--active' : ''
                  }`.trim()}
                >
                  <span>{tab}</span>
                  {active && <span className="sv-tab-indicator" aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          <div className="w-full md:w-64">
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by ref or party"
              aria-label="Filter deals ledger"
              leftIcon={<Search className="w-4 h-4" />}
            />
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            title="No matching ledger entries"
            description="No deals match your current status tab and search query."
            action={{
              label: 'Reset filters',
              onClick: () => {
                setStatusFilter('All');
                setQuery('');
              },
            }}
          />
        ) : (
          <>
            <Table
              ariaLabel="Deals ledger table"
              columns={columns}
              rows={rows}
              keyExtractor={(row) => row.id}
              onRowClick={(row) => setSelectedDeal(row)}
            />

            <div className="sv-mobile-cards">
              {rows.map((row) => (
                <Card
                  key={row.id}
                  tappable
                  onClick={() => setSelectedDeal(row)}
                  className="flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="sv-label text-ink-secondary">
                        {row.reference} · {row.updatedAt}
                      </span>
                      <h2 className="sv-h2 text-ink">{row.title}</h2>
                    </div>
                    <Chip tone={dealTone(row.status)}>{row.status}</Chip>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                    <span className="sv-label text-ink-secondary truncate">
                      {row.buyer} → {row.seller}
                    </span>
                    <span className="sv-body font-medium text-ink shrink-0">
                      {row.amount}
                    </span>
                  </div>
                </Card>
              ))}
            </div>
          </>
        )}
      </div>

      <BottomSheet
        open={Boolean(selectedDeal)}
        onClose={() => setSelectedDeal(null)}
        title={selectedDeal ? `Ledger ${selectedDeal.reference}` : 'Deal details'}
      >
        {selectedDeal && (
          <div className="flex flex-col gap-3">
            <Input label="Listing" value={selectedDeal.title} readOnly />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Buyer" value={selectedDeal.buyer} readOnly />
              <Input label="Seller" value={selectedDeal.seller} readOnly />
              <Input label="Escrow amount" value={selectedDeal.amount} readOnly />
              <Input label="Platform fee" value={selectedDeal.fee} readOnly />
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
              <Chip tone={dealTone(selectedDeal.status)}>
                {selectedDeal.status}
              </Chip>
              <span className="sv-label text-ink-secondary">
                Updated {selectedDeal.updatedAt}
              </span>
            </div>
          </div>
        )}
      </BottomSheet>
    </AppShell>
  );
}
