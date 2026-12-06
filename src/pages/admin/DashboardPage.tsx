import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Download, TrendingDown, TrendingUp } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  Avatar,
  Button,
  Card,
  Chip,
  EmptyState,
  Table,
  Toast,
  type TableColumn,
} from '../../components/ui';
import {
  ADMIN_KPIS,
  MEDIATOR_LOAD,
  RECENT_SIGNUPS,
  VOLUME_SERIES,
} from '../../data/admin';
import type { MediatorProfile } from '../../data/mediator';
import {
  AVAILABLE_MEDIATORS,
  type Brand,
  type OrderSubmission,
  type Product,
} from '../../data/products';
import {
  fetchAllOrders,
  fetchBrands,
  fetchMediators,
  fetchProducts,
  formatINR,
} from '../../lib/api';

const ExportSheet = lazy(() =>
  import('../../components/admin/ExportSheet').then((m) => ({
    default: m.ExportSheet,
  })),
);

type AdminTab = 'Overview' | 'Brand View' | 'Mediator View';
const ADMIN_TABS: AdminTab[] = ['Overview', 'Brand View', 'Mediator View'];

interface BrandAggregate {
  id: string;
  name: string;
  totalOrders: number;
  totalRevenue: number;
  orderIds: string[];
}

interface MediatorAggregate {
  name: string;
  verifiedCount: number;
  pendingCount: number;
  revenue: number;
}

function buildVolumePath(
  values: number[],
  width: number,
  height: number,
  padY: number,
): string {
  const max = Math.max(...values, 1);
  const stepX = width / Math.max(values.length - 1, 1);
  return values
    .map((v, i) => {
      const x = i * stepX;
      const y = height - padY - (v / max) * (height - padY * 2);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export function DashboardPage() {
  const [activeTab, setActiveTab] = useState<AdminTab>('Overview');
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [brands, setBrands] = useState<Brand[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [mediators, setMediators] = useState<MediatorProfile[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchBrands().catch(() => []),
      fetchProducts().catch(() => []),
      fetchAllOrders().catch(() => []),
      fetchMediators().catch(() => []),
    ]).then(([b, p, o, m]) => {
      if (!active) return;
      setBrands(b);
      setProducts(p);
      setOrders(o);
      setMediators(m);
    });
    return () => {
      active = false;
    };
  }, [activeTab]);

  const brandRows: BrandAggregate[] = useMemo(() => {
    const prodById = new Map(products.map((p) => [p.id, p]));
    return brands.map((brand) => {
      const matching = orders.filter(
        (o) => prodById.get(o.productId)?.brandId === brand.id,
      );
      return {
        id: brand.id,
        name: brand.name,
        totalOrders: matching.length,
        totalRevenue: matching.reduce((sum, o) => sum + o.orderAmount, 0),
        orderIds: matching.map((o) => o.orderId),
      };
    });
  }, [brands, products, orders]);

  const mediatorRows: MediatorAggregate[] = useMemo(() => {
    const names = Array.from(
      new Set([
        ...AVAILABLE_MEDIATORS,
        ...mediators.map((m) => m.name),
        ...orders.map((o) => o.mediatorName).filter(Boolean),
      ]),
    );
    return names.map((name) => {
      const matching = orders.filter(
        (o) => o.mediatorName.trim().toLowerCase() === name.trim().toLowerCase(),
      );
      const verifiedCount = matching.filter(
        (o) => o.mediatorVerification.status === 'verified',
      ).length;
      const pendingCount = matching.filter(
        (o) => o.mediatorVerification.status === 'pending',
      ).length;
      const revenue = matching.reduce((sum, o) => sum + o.orderAmount, 0);
      return {
        name,
        verifiedCount,
        pendingCount,
        revenue,
      };
    });
  }, [mediators, orders]);

  const chartW = 640;
  const chartH = 200;
  const padY = 20;

  const gmvValues = VOLUME_SERIES.map((p) => p.gmvK);
  const disputeValues = VOLUME_SERIES.map((p) => p.disputes * 15);
  const gmvLine = buildVolumePath(gmvValues, chartW, chartH, padY);
  const gmvArea = `${gmvLine} L${chartW},${chartH} L0,${chartH} Z`;
  const disputeLine = buildVolumePath(disputeValues, chartW, chartH, padY);

  const brandColumns: TableColumn<BrandAggregate>[] = [
    {
      key: 'brand',
      header: 'Brand',
      align: 'left',
      render: (row) => (
        <span className="sv-body font-semibold text-ink">{row.name}</span>
      ),
    },
    {
      key: 'orders',
      header: 'Total Orders',
      align: 'right',
      render: (row) => (
        <span className="sv-body text-ink tabular-nums">{row.totalOrders}</span>
      ),
    },
    {
      key: 'revenue',
      header: 'Total Revenue',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(row.totalRevenue)}
        </span>
      ),
    },
    {
      key: 'ids',
      header: 'Order IDs',
      align: 'left',
      render: (row) =>
        row.orderIds.length === 0 ? (
          <span className="sv-micro text-ink-tertiary">No orders yet</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {row.orderIds.map((oid) => (
              <Chip key={oid} tone="neutral">
                #{oid}
              </Chip>
            ))}
          </div>
        ),
    },
  ];

  const mediatorColumns: TableColumn<MediatorAggregate>[] = [
    {
      key: 'mediator',
      header: 'Mediator',
      align: 'left',
      render: (row) => (
        <div className="flex items-center gap-3 min-w-0">
          <Avatar name={row.name} size="sm" />
          <span className="sv-body font-medium text-ink truncate">
            {row.name}
          </span>
        </div>
      ),
    },
    {
      key: 'verified',
      header: 'Orders Verified',
      align: 'right',
      render: (row) => (
        <span className="sv-body text-success font-semibold tabular-nums">
          {row.verifiedCount}
        </span>
      ),
    },
    {
      key: 'pending',
      header: 'Pending Verifications',
      align: 'right',
      render: (row) => (
        <span className="sv-body text-warning font-semibold tabular-nums">
          {row.pendingCount}
        </span>
      ),
    },
    {
      key: 'revenue',
      header: 'Revenue Generated',
      align: 'right',
      render: (row) => (
        <span className="sv-body font-semibold text-ink tabular-nums">
          {formatINR(row.revenue)}
        </span>
      ),
    },
  ];

  return (
    <AppShell variant="admin" title="Dashboard">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h1 className="sv-h1 text-ink">Admin Dashboard</h1>
            <p className="sv-body text-ink-secondary m-0">
              Marketplace volume, brand order telemetry, mediator verifications, and exports.
            </p>
          </div>
          <Button
            variant="primary"
            leftIcon={<Download className="w-4 h-4" />}
            onClick={() => setExportOpen(true)}
          >
            Export
          </Button>
        </header>

        {/* Dashboard View Tabs */}
        <div
          role="tablist"
          aria-label="Admin dashboard data views"
          className="sv-tablist"
        >
          {ADMIN_TABS.map((tab) => {
            const selected = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab)}
                className={`sv-tab-btn ${selected ? 'sv-tab-btn--active' : ''}`.trim()}
              >
                <span>{tab}</span>
                {selected && <span className="sv-tab-indicator" aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        {activeTab === 'Overview' && (
          <div className="sv-tab-panel flex flex-col gap-6">
            {/* KPI Row */}
            <section
              aria-label="Key marketplace metrics"
              className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
            >
              {ADMIN_KPIS.map((kpi) => (
                <Card key={kpi.label} className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="sv-label text-ink-secondary">{kpi.label}</span>
                    <Chip tone={kpi.tone}>
                      {kpi.trend === 'up' ? (
                        <TrendingUp className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <TrendingDown className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>{kpi.delta}</span>
                    </Chip>
                  </div>
                  <span className="sv-h1 text-ink">{kpi.value}</span>
                </Card>
              ))}
            </section>

            {/* Single Volume Trend Chart (max 4 semantic colors) */}
            <section aria-label="Weekly volume trend">
              <Card className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <h2 className="sv-h2 text-ink">Volume &amp; Dispute Trend</h2>
                    <span className="sv-label text-ink-secondary">
                      7-day gross marketplace value ($K) vs. dispute volume
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Chip tone="success">GMV ($K)</Chip>
                    <Chip tone="warning">Disputes</Chip>
                  </div>
                </div>

                <div className="w-full overflow-hidden">
                  <svg
                    viewBox={`0 0 ${chartW} ${chartH}`}
                    role="img"
                    aria-label="7-day GMV and dispute trend chart"
                    className="w-full h-auto block"
                  >
                    <line
                      x1="0"
                      y1={padY}
                      x2={chartW}
                      y2={padY}
                      stroke="var(--line)"
                      strokeWidth="1"
                    />
                    <line
                      x1="0"
                      y1={chartH / 2}
                      x2={chartW}
                      y2={chartH / 2}
                      stroke="var(--line)"
                      strokeWidth="1"
                    />
                    <line
                      x1="0"
                      y1={chartH - 1}
                      x2={chartW}
                      y2={chartH - 1}
                      stroke="var(--line)"
                      strokeWidth="1"
                    />
                    <path d={gmvArea} fill="var(--success-tint)" />
                    <path
                      d={gmvLine}
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={disputeLine}
                      fill="none"
                      stroke="var(--warning)"
                      strokeWidth="2"
                      strokeDasharray="4 4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>

                <div className="grid grid-cols-7 gap-2 pt-1">
                  {VOLUME_SERIES.map((pt) => (
                    <div key={pt.day} className="flex flex-col items-start min-w-0">
                      <span className="sv-micro text-ink-tertiary">{pt.day}</span>
                      <span className="sv-label text-ink">${pt.gmvK}k</span>
                    </div>
                  ))}
                </div>
              </Card>
            </section>

            {/* Two Lists: Mediator load + Recent signups */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section aria-label="Mediator load">
                <Card className="flex flex-col gap-4 h-full">
                  <h2 className="sv-h2 text-ink">Mediator load</h2>
                  <div className="flex flex-col divide-y divide-line">
                    {MEDIATOR_LOAD.map((med) => (
                      <div
                        key={med.id}
                        className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar name={med.name} size="sm" />
                          <div className="flex flex-col min-w-0">
                            <span className="sv-body font-medium text-ink truncate">
                              {med.name}
                            </span>
                            <span className="sv-label text-ink-secondary">
                              {med.resolvedWeek} resolved this week
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Chip tone="warning">{med.openCases} open</Chip>
                          <span className="sv-label text-ink">{med.slaRate}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              </section>

              <section aria-label="Recent signups">
                <Card className="flex flex-col gap-4 h-full">
                  <h2 className="sv-h2 text-ink">Recent signups</h2>
                  <div className="flex flex-col divide-y divide-line">
                    {RECENT_SIGNUPS.map((user) => (
                      <div
                        key={user.id}
                        className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar name={user.name} size="sm" />
                          <div className="flex flex-col min-w-0">
                            <span className="sv-body font-medium text-ink truncate">
                              {user.name}
                            </span>
                            <span className="sv-label text-ink-secondary">
                              {user.role} · {user.joined}
                            </span>
                          </div>
                        </div>
                        <Chip tone={user.status === 'Active' ? 'success' : 'warning'}>
                          {user.status}
                        </Chip>
                      </div>
                    ))}
                  </div>
                </Card>
              </section>
            </div>
          </div>
        )}

        {activeTab === 'Brand View' && (
          <section aria-label="Brand analytics" className="sv-tab-panel flex flex-col gap-4">
            {brandRows.length === 0 ? (
              <EmptyState
                title="No brand metrics"
                description="Add brands and assign products to see brand order breakdown here."
              />
            ) : (
              <>
                <Table
                  ariaLabel="Orders grouped by brand"
                  columns={brandColumns}
                  rows={brandRows}
                  keyExtractor={(r) => r.id}
                />
                <div className="sv-mobile-cards">
                  {brandRows.map((row) => (
                    <Card key={row.id} className="flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="sv-h2 text-ink">{row.name}</span>
                        <span className="sv-h2 font-semibold text-ink tabular-nums">
                          {formatINR(row.totalRevenue)}
                        </span>
                      </div>
                      <span className="sv-label text-ink-secondary">
                        Total Orders: {row.totalOrders}
                      </span>
                      {row.orderIds.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-2 border-t border-line">
                          {row.orderIds.map((oid) => (
                            <Chip key={oid} tone="neutral">
                              #{oid}
                            </Chip>
                          ))}
                        </div>
                      )}
                    </Card>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {activeTab === 'Mediator View' && (
          <section
            aria-label="Mediator analytics"
            className="sv-tab-panel flex flex-col gap-4"
          >
            <Table
              ariaLabel="Orders grouped by mediator"
              columns={mediatorColumns}
              rows={mediatorRows}
              keyExtractor={(r) => r.name}
            />
            <div className="sv-mobile-cards">
              {mediatorRows.map((row) => (
                <Card key={row.name} className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={row.name} size="sm" />
                      <span className="sv-h2 text-ink truncate">{row.name}</span>
                    </div>
                    <span className="sv-h2 font-semibold text-ink tabular-nums">
                      {formatINR(row.revenue)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line">
                    <Chip tone="success">{row.verifiedCount} verified</Chip>
                    <Chip tone="warning">{row.pendingCount} pending</Chip>
                  </div>
                </Card>
              ))}
            </div>
          </section>
        )}
      </div>

      {exportOpen && (
        <Suspense fallback={null}>
          <ExportSheet
            open={exportOpen}
            onClose={() => setExportOpen(false)}
            onExported={(msg) => setToast(msg)}
          />
        </Suspense>
      )}

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
