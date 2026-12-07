import { useEffect, useMemo, useState } from 'react';
import { Check, IndianRupee, RotateCcw } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  Avatar,
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
  Skeleton,
  Table,
  Toast,
  type TableColumn,
} from '../../components/ui';
import type { MediatorProfile } from '../../data/mediator';
import type {
  Product,
  ProductMediatorCommission,
} from '../../data/products';
import {
  fetchAllProductMediatorCommissions,
  fetchMediators,
  fetchProducts,
  saveProductMediatorCommissions,
} from '../../lib/api';
import { formatINR } from '../../lib/utils';

export function CommissionsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [mediators, setMediators] = useState<MediatorProfile[]>([]);
  const [commissions, setCommissions] = useState<ProductMediatorCommission[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [bulkAmount, setBulkAmount] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      fetchProducts().catch(() => []),
      fetchMediators().catch(() => []),
      fetchAllProductMediatorCommissions().catch(() => []),
    ])
      .then(([prodList, medList, commList]) => {
        if (!active) return;
        setProducts(prodList);
        setMediators(medList.filter((m) => m.status === 'approved'));
        setCommissions(commList);
        if (prodList.length > 0) {
          setSelectedProductId((prev) =>
            prev && prodList.some((p) => p.id === prev) ? prev : prodList[0].id,
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId],
  );

  const savedForSelectedProduct = useMemo(() => {
    const map = new Map<string, number>();
    if (!selectedProductId) return map;
    for (const entry of commissions) {
      if (entry.productId === selectedProductId) {
        map.set(entry.mediatorId, entry.commissionAmount);
      }
    }
    return map;
  }, [commissions, selectedProductId]);

  useEffect(() => {
    const nextDrafts: Record<string, string> = {};
    for (const med of mediators) {
      const saved = savedForSelectedProduct.get(med.id);
      nextDrafts[med.id] = saved !== undefined ? String(saved) : '';
    }
    setDrafts(nextDrafts);
  }, [mediators, savedForSelectedProduct]);

  const modifiedCount = useMemo(() => {
    let count = 0;
    for (const med of mediators) {
      const saved = savedForSelectedProduct.get(med.id);
      const savedStr = saved !== undefined ? String(saved) : '';
      const currentStr = (drafts[med.id] ?? '').trim();
      if (currentStr !== savedStr) {
        count += 1;
      }
    }
    return count;
  }, [drafts, mediators, savedForSelectedProduct]);

  const handleBulkApply = () => {
    if (!selectedProduct) return;
    const raw = bulkAmount.trim();
    const parsed = Number(raw);
    if (raw === '' || !Number.isFinite(parsed) || parsed < 0) {
      setToast('Enter a valid non-negative commission amount to bulk apply.');
      return;
    }

    const nextDrafts: Record<string, string> = {};
    for (const med of mediators) {
      nextDrafts[med.id] = String(parsed);
    }
    setDrafts(nextDrafts);
    setToast(
      `Applied ${formatINR(parsed)} across ${mediators.length} mediator${
        mediators.length === 1 ? '' : 's'
      }. Click Save All Commissions to confirm.`,
    );
  };

  const handleResetDrafts = () => {
    const nextDrafts: Record<string, string> = {};
    for (const med of mediators) {
      const saved = savedForSelectedProduct.get(med.id);
      nextDrafts[med.id] = saved !== undefined ? String(saved) : '';
    }
    setDrafts(nextDrafts);
    setBulkAmount('');
  };

  const handleSaveAll = async () => {
    if (!selectedProduct || mediators.length === 0) return;

    const payload: Array<{ mediatorId: string; commissionAmount: number }> = [];
    for (const med of mediators) {
      const raw = (drafts[med.id] ?? '').trim();
      const parsed = raw === '' ? 0 : Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setToast(`Invalid commission amount for ${med.name}.`);
        return;
      }
      payload.push({
        mediatorId: med.id,
        commissionAmount: parsed,
      });
    }

    setSaving(true);
    try {
      const updatedRows = await saveProductMediatorCommissions(
        selectedProduct.id,
        payload,
      );

      setCommissions((prev) => {
        const remaining = prev.filter(
          (row) => row.productId !== selectedProduct.id,
        );
        return [...remaining, ...updatedRows];
      });
      setToast(
        `Saved commissions for ${selectedProduct.name} (${payload.length} mediator${
          payload.length === 1 ? '' : 's'
        }).`,
      );
    } catch (err) {
      setToast(
        err instanceof Error
          ? err.message
          : 'Failed to save product mediator commissions.',
      );
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<MediatorProfile>[] = [
    {
      key: 'mediator',
      header: 'Mediator Name',
      align: 'left',
      render: (med) => (
        <div className="flex items-center gap-3 min-w-0">
          <Avatar name={med.name} size="sm" />
          <div className="flex flex-col min-w-0">
            <span className="sv-body font-medium text-ink truncate">
              {med.name}
            </span>
            <span className="sv-micro text-ink-secondary truncate">
              {med.email}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'current',
      header: 'Current Commission (₹)',
      align: 'right',
      render: (med) => {
        const saved = savedForSelectedProduct.get(med.id);
        return saved !== undefined ? (
          <span className="sv-body font-semibold text-ink tabular-nums">
            {formatINR(saved)}
          </span>
        ) : (
          <Chip tone="neutral">Not set</Chip>
        );
      },
    },
    {
      key: 'update',
      header: 'Update Commission (₹)',
      align: 'right',
      render: (med) => (
        <div className="inline-flex justify-end w-full">
          <input
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            value={drafts[med.id] ?? ''}
            onChange={(e) => {
              const val = e.target.value;
              setDrafts((prev) => ({ ...prev, [med.id]: val }));
            }}
            placeholder="0"
            aria-label={`Commission in rupees for ${med.name}`}
            className="sv-input text-right tabular-nums max-w-36"
          />
        </div>
      ),
    },
  ];

  return (
    <AppShell variant="admin" title="Mediator Commissions">
      <div className="flex flex-col gap-3 pb-20 md:pb-8">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="sv-h2 text-ink truncate">Mediator Commissions</h1>
            {!loading && (
              <Chip tone="neutral">
                {mediators.length} mediator{mediators.length === 1 ? '' : 's'}
              </Chip>
            )}
          </div>
          {selectedProduct && mediators.length > 0 && (
            <Button
              variant="primary"
              size="sm"
              loading={saving}
              leftIcon={<Check className="w-4 h-4" />}
              onClick={handleSaveAll}
            >
              Save All Commissions
            </Button>
          )}
        </header>

        {/* Product Dropdown & Bulk Apply Toolbar */}
        <Card className="p-3 sm:p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="flex-1 min-w-0 flex flex-col gap-1">
            <label
              htmlFor="commission-product-select"
              className="sv-micro text-ink-secondary"
            >
              Select Product
            </label>
            <select
              id="commission-product-select"
              value={selectedProductId}
              onChange={(e) => {
                setSelectedProductId(e.target.value);
                setBulkAmount('');
              }}
              disabled={loading || products.length === 0}
              className="sv-select w-full"
            >
              {products.length === 0 ? (
                <option value="">No products available</option>
              ) : (
                products.map((prod) => (
                  <option key={prod.id} value={prod.id}>
                    {prod.name} ·{' '}
                    {(prod.dealModel ?? prod.adminEarningType) === 'COMMISSION'
                      ? `Commission (Fee ${formatINR(prod.dealFee ?? 0)})`
                      : `Margin (Cashback ${formatINR(prod.offerPrice)})`}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex items-end gap-2 shrink-0">
            <div className="w-40 sm:w-44">
              <Input
                label="Bulk Apply (₹)"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={bulkAmount}
                onChange={(e) => setBulkAmount(e.target.value)}
                placeholder="e.g. 80"
                leftIcon={<IndianRupee className="w-4 h-4" />}
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={!selectedProduct || mediators.length === 0}
              onClick={handleBulkApply}
            >
              Apply
            </Button>
          </div>
        </Card>

        {loading ? (
          <Card className="p-4 flex flex-col gap-3" aria-busy="true">
            <Skeleton variant="heading" />
            <Skeleton variant="text" />
            <Skeleton variant="text" />
            <Skeleton variant="text" />
          </Card>
        ) : products.length === 0 ? (
          <EmptyState
            title="No products found"
            description="Create a product first so you can assign mediator commissions."
          />
        ) : mediators.length === 0 ? (
          <EmptyState
            title="No approved mediators"
            description="Approve mediator accounts first to assign per-product commissions."
          />
        ) : (
          <>
            <Table
              ariaLabel="Mediator commissions spreadsheet"
              columns={columns}
              rows={mediators}
              keyExtractor={(med) => med.id}
            />

            <div className="sv-mobile-cards">
              {mediators.map((med) => {
                const saved = savedForSelectedProduct.get(med.id);
                return (
                  <Card key={med.id} className="p-3 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar name={med.name} size="sm" />
                        <div className="flex flex-col min-w-0">
                          <span className="sv-body font-medium text-ink truncate">
                            {med.name}
                          </span>
                          <span className="sv-micro text-ink-secondary truncate">
                            {med.email}
                          </span>
                        </div>
                      </div>
                      {saved !== undefined ? (
                        <Chip tone="neutral">{formatINR(saved)}</Chip>
                      ) : (
                        <Chip tone="neutral">Not set</Chip>
                      )}
                    </div>

                    <Input
                      label="Update Commission (₹)"
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      value={drafts[med.id] ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDrafts((prev) => ({ ...prev, [med.id]: val }));
                      }}
                      placeholder="0"
                      leftIcon={<IndianRupee className="w-4 h-4" />}
                    />
                  </Card>
                );
              })}
            </div>

            <Card className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="sv-label text-ink-secondary truncate">
                  Product:{' '}
                  <strong className="font-semibold text-ink">
                    {selectedProduct?.name}
                  </strong>
                </span>
                <Chip tone={modifiedCount > 0 ? 'warning' : 'success'}>
                  {modifiedCount > 0
                    ? `${modifiedCount} unsaved change${modifiedCount === 1 ? '' : 's'}`
                    : 'All synced'}
                </Chip>
              </div>

              <div className="flex items-center justify-end gap-2">
                {modifiedCount > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    leftIcon={<RotateCcw className="w-4 h-4" />}
                    onClick={handleResetDrafts}
                  >
                    Reset
                  </Button>
                )}
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  loading={saving}
                  leftIcon={<Check className="w-4 h-4" />}
                  onClick={handleSaveAll}
                  className="w-full sm:w-auto"
                >
                  Save All Commissions
                </Button>
              </div>
            </Card>
          </>
        )}
      </div>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
