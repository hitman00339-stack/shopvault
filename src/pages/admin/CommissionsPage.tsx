import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
import { queryKeys } from '../../lib/queryClient';

const EMPTY_PRODUCTS: Product[] = [];
const EMPTY_MEDIATORS: MediatorProfile[] = [];
const EMPTY_COMMISSIONS: ProductMediatorCommission[] = [];

export function CommissionsPage() {
  const queryClient = useQueryClient();

  const {
    data: products = EMPTY_PRODUCTS,
    isLoading: productsLoading,
    isError: productsError,
    error: productsErrorObj,
  } = useQuery({
    queryKey: queryKeys.products,
    queryFn: fetchProducts,
  });

  const {
    data: rawMediators = EMPTY_MEDIATORS,
    isLoading: mediatorsLoading,
    isError: mediatorsError,
    error: mediatorsErrorObj,
  } = useQuery({
    queryKey: queryKeys.mediators,
    queryFn: fetchMediators,
  });

  const {
    data: commissions = EMPTY_COMMISSIONS,
    isLoading: commissionsLoading,
    isError: commissionsError,
    error: commissionsErrorObj,
  } = useQuery({
    queryKey: queryKeys.commissions,
    queryFn: fetchAllProductMediatorCommissions,
  });

  const mediators = useMemo(
    () =>
      rawMediators
        .filter((m) => m.status !== 'rejected')
        .sort((a, b) => {
          if (a.status === 'approved' && b.status !== 'approved') return -1;
          if (a.status !== 'approved' && b.status === 'approved') return 1;
          return a.name.localeCompare(b.name);
        }),
    [rawMediators],
  );

  const loading = productsLoading || mediatorsLoading || commissionsLoading;
  const hasLoadError = productsError || mediatorsError || commissionsError;
  const loadError = hasLoadError
    ? ([productsErrorObj, mediatorsErrorObj, commissionsErrorObj]
        .find((err): err is Error => err instanceof Error && Boolean(err.message))
        ?.message ?? 'Failed to load products. Server might be waking up.')
    : null;

  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [bulkAmount, setBulkAmount] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const handleRetryLoad = () => {
    void queryClient.refetchQueries({ queryKey: queryKeys.products });
    void queryClient.refetchQueries({ queryKey: queryKeys.mediators });
    void queryClient.refetchQueries({ queryKey: queryKeys.commissions });
  };

  const activeProductId = useMemo(() => {
    if (selectedProductId && products.some((p) => p.id === selectedProductId)) {
      return selectedProductId;
    }
    return products[0]?.id ?? '';
  }, [products, selectedProductId]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === activeProductId) ?? null,
    [products, activeProductId],
  );

  const savedForSelectedProduct = useMemo(() => {
    const map = new Map<string, number>();
    if (!activeProductId) return map;
    for (const entry of commissions) {
      if (entry.productId === activeProductId) {
        map.set(entry.mediatorId, entry.commissionAmount);
      }
    }
    return map;
  }, [commissions, activeProductId]);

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
      setToastTone('danger');
      setToast('Enter a valid non-negative amount (e.g., 50) to bulk apply.');
      return;
    }

    const nextDrafts: Record<string, string> = {};
    for (const med of mediators) {
      nextDrafts[med.id] = String(parsed);
    }
    setDrafts(nextDrafts);
    setToastTone('success');
    setToast(
      `Applied ${formatINR(parsed)} to all ${mediators.length} mediator${
        mediators.length === 1 ? '' : 's'
      }. Click Save All Commissions to save.`,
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
        setToastTone('danger');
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

      queryClient.setQueryData<ProductMediatorCommission[]>(
        queryKeys.commissions,
        (prev = EMPTY_COMMISSIONS) => {
          const remaining = prev.filter(
            (row) => row.productId !== selectedProduct.id,
          );
          return [...remaining, ...updatedRows];
        },
      );
      setToastTone('success');
      setToast(
        `Saved commissions for ${selectedProduct.name} (${payload.length} mediator${
          payload.length === 1 ? '' : 's'
        }).`,
      );
    } catch (err) {
      setToastTone('danger');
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
      key: 'name',
      header: 'Mediator Name',
      align: 'left',
      render: (med) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar name={med.name} size="sm" />
          <div className="flex items-center gap-2 min-w-0">
            <span className="sv-body font-medium text-ink truncate">
              {med.name}
            </span>
            {med.status !== 'approved' && (
              <Chip tone="warning">Pending</Chip>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'email',
      header: 'Mediator Email',
      align: 'left',
      render: (med) => (
        <span className="sv-label text-ink-secondary truncate block max-w-xs">
          {med.email}
        </span>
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
    <AppShell variant="admin" title="Commission Assignment">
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
          {modifiedCount > 0 && (
            <Chip tone="warning">
              {modifiedCount} unsaved change{modifiedCount === 1 ? '' : 's'}
            </Chip>
          )}
        </header>

        {/* STEP 1: Prominent Product Selector Dropdown */}
        <Card className="p-3 sm:p-4 flex flex-col gap-1.5">
          <label
            htmlFor="commission-product-select"
            className="sv-label font-semibold text-ink"
          >
            Select Product to assign commissions
          </label>
          <select
            id="commission-product-select"
            value={activeProductId}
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
        </Card>

        {loading ? (
          <Card className="p-4 flex flex-col gap-3" aria-busy="true">
            <Skeleton variant="heading" />
            <Skeleton variant="text" />
            <Skeleton variant="text" />
            <Skeleton variant="text" />
          </Card>
        ) : loadError ? (
          <EmptyState
            title="Unable to load commissions"
            description={loadError}
            action={{
              label: 'Retry',
              onClick: handleRetryLoad,
            }}
          />
        ) : products.length === 0 ? (
          <EmptyState
            title="No products available"
            description="Please add products to assign commissions."
          />
        ) : mediators.length === 0 ? (
          <EmptyState
            title="No registered mediators"
            description="Mediators will appear here once accounts register or are approved."
          />
        ) : (
          <div className="flex flex-col gap-3">
            {/* STEP 2 Toolbar: Selected Product Info + Right-Aligned Bulk Apply */}
            <Card className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="sv-micro text-ink-secondary">
                  Commission Matrix
                </span>
                <span className="sv-body font-semibold text-ink truncate">
                  {selectedProduct?.name}
                </span>
              </div>

              <div className="flex items-end justify-end gap-2 shrink-0">
                <div className="w-36 sm:w-44">
                  <Input
                    label="Bulk Apply (₹)"
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    value={bulkAmount}
                    onChange={(e) => setBulkAmount(e.target.value)}
                    placeholder="e.g. 50"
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
                  Bulk Apply
                </Button>
              </div>
            </Card>

            {/* Spreadsheet Table (Desktop) */}
            <Table
              ariaLabel="Mediator commissions assignment matrix"
              columns={columns}
              rows={mediators}
              keyExtractor={(med) => med.id}
            />

            {/* Stacked Cards (Mobile 320px Safe) */}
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

            {/* Bottom Action Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <Chip tone={modifiedCount > 0 ? 'warning' : 'success'}>
                  {modifiedCount > 0
                    ? `${modifiedCount} pending update${modifiedCount === 1 ? '' : 's'}`
                    : 'All commissions synced'}
                </Chip>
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
              </div>

              <Button
                type="button"
                variant="primary"
                size="lg"
                loading={saving}
                leftIcon={<Check className="w-4 h-4" />}
                onClick={handleSaveAll}
                className="w-full sm:w-auto sv-btn-lift"
              >
                Save All Commissions
              </Button>
            </div>
          </div>
        )}
      </div>

      <Toast
        message={toast}
        tone={toastTone}
        onDismiss={() => setToast(null)}
      />
    </AppShell>
  );
}
