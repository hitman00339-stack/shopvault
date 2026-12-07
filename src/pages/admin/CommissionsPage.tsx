import { useEffect, useMemo, useState } from 'react';
import { Check, IndianRupee } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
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
  applyBulkMediatorCommissions,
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

  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [selectedMediatorIds, setSelectedMediatorIds] = useState<string[]>([]);
  const [bulkAmount, setBulkAmount] = useState('');
  const [bulkSubmitting, setBulkSubmitting] = useState(false);

  const [matrixDrafts, setMatrixDrafts] = useState<
    Record<string, Record<string, string>>
  >({});
  const [rowBulkDrafts, setRowBulkDrafts] = useState<Record<string, string>>({});
  const [dirtyProductIds, setDirtyProductIds] = useState<string[]>([]);
  const [matrixSaving, setMatrixSaving] = useState(false);

  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [sheetBulkAmount, setSheetBulkAmount] = useState('');
  const [sheetDrafts, setSheetDrafts] = useState<Record<string, string>>({});
  const [sheetSaving, setSheetSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px)').matches
      : false,
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [prodList, medList, commList] = await Promise.all([
        fetchProducts().catch(() => []),
        fetchMediators().catch(() => []),
        fetchAllProductMediatorCommissions().catch(() => []),
      ]);
      setProducts(prodList);
      setMediators(medList.filter((m) => m.status === 'approved'));
      setCommissions(commList);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const commissionLookup = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of commissions) {
      map.set(`${row.productId}:${row.mediatorId}`, row.commissionAmount);
    }
    return map;
  }, [commissions]);

  useEffect(() => {
    const nextDrafts: Record<string, Record<string, string>> = {};
    for (const prod of products) {
      nextDrafts[prod.id] = {};
      for (const med of mediators) {
        const val = commissionLookup.get(`${prod.id}:${med.id}`);
        nextDrafts[prod.id][med.id] = val !== undefined ? String(val) : '0';
      }
    }
    setMatrixDrafts(nextDrafts);
    setDirtyProductIds([]);
  }, [products, mediators, commissionLookup]);

  const handleMatrixCellChange = (
    productId: string,
    mediatorId: string,
    value: string,
  ) => {
    setMatrixDrafts((prev) => ({
      ...prev,
      [productId]: {
        ...(prev[productId] ?? {}),
        [mediatorId]: value,
      },
    }));
    setDirtyProductIds((prev) =>
      prev.includes(productId) ? prev : [...prev, productId],
    );
  };

  const handleApplyRowBulk = (productId: string) => {
    const raw = (rowBulkDrafts[productId] ?? '').trim();
    const num = Number(raw);
    if (raw === '' || !Number.isFinite(num) || num < 0) {
      setToast('Enter a valid amount (₹0 or greater) before applying.');
      return;
    }
    setMatrixDrafts((prev) => {
      const updatedRow: Record<string, string> = {};
      for (const med of mediators) {
        updatedRow[med.id] = String(num);
      }
      return {
        ...prev,
        [productId]: updatedRow,
      };
    });
    setDirtyProductIds((prev) =>
      prev.includes(productId) ? prev : [...prev, productId],
    );
    setToast(`Filled ${formatINR(num)} across all mediators. Click Save Matrix to persist.`);
  };

  const handleSaveMatrix = async () => {
    if (dirtyProductIds.length === 0) return;
    setMatrixSaving(true);
    try {
      const results = await Promise.all(
        dirtyProductIds.map((prodId) => {
          const drafts = matrixDrafts[prodId] ?? {};
          const entries = mediators.map((med) => ({
            mediatorId: med.id,
            commissionAmount: Math.max(0, Number(drafts[med.id] || 0) || 0),
          }));
          return saveProductMediatorCommissions(prodId, entries);
        }),
      );
      setCommissions((prev) => {
        const next = new Map(
          prev.map((item) => [`${item.productId}:${item.mediatorId}`, item]),
        );
        for (const list of results) {
          for (const rec of list) {
            next.set(`${rec.productId}:${rec.mediatorId}`, rec);
          }
        }
        return Array.from(next.values());
      });
      setDirtyProductIds([]);
      setToast(`Saved commission matrix for ${results.length} product(s).`);
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to save commission matrix.',
      );
    } finally {
      setMatrixSaving(false);
    }
  };

  const toggleProductSelection = (productId: string) => {
    setSelectedProductIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId],
    );
  };

  const toggleMediatorSelection = (mediatorId: string) => {
    setSelectedMediatorIds((prev) =>
      prev.includes(mediatorId)
        ? prev.filter((id) => id !== mediatorId)
        : [...prev, mediatorId],
    );
  };

  const allProductsSelected =
    products.length > 0 && selectedProductIds.length === products.length;
  const allMediatorsSelected =
    mediators.length > 0 && selectedMediatorIds.length === mediators.length;

  const handleBulkAssign = async () => {
    const parsedAmount = Number(bulkAmount);
    if (selectedProductIds.length === 0 || selectedMediatorIds.length === 0) {
      setToast('Select at least one product and one mediator.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0 || bulkAmount.trim() === '') {
      setToast('Enter a valid commission amount (₹0 or greater).');
      return;
    }

    setBulkSubmitting(true);
    try {
      const result = await applyBulkMediatorCommissions({
        productIds: selectedProductIds,
        mediatorIds: selectedMediatorIds,
        commissionAmount: parsedAmount,
      });
      setCommissions((prev) => {
        const next = new Map(
          prev.map((item) => [`${item.productId}:${item.mediatorId}`, item]),
        );
        for (const rec of result.records) {
          next.set(`${rec.productId}:${rec.mediatorId}`, rec);
        }
        return Array.from(next.values());
      });
      setToast(
        `Applied ${formatINR(parsedAmount)} across ${result.count} mediator-product pair(s).`,
      );
      setSelectedProductIds([]);
      setSelectedMediatorIds([]);
      setBulkAmount('');
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to apply bulk commissions.',
      );
    } finally {
      setBulkSubmitting(false);
    }
  };

  const openProductSheet = (product: Product) => {
    const initialDrafts: Record<string, string> = {};
    for (const med of mediators) {
      const existing = commissionLookup.get(`${product.id}:${med.id}`);
      initialDrafts[med.id] = existing !== undefined ? String(existing) : '0';
    }
    setSheetDrafts(initialDrafts);
    setSheetBulkAmount('');
    setActiveProduct(product);
  };

  const handleApplySheetBulk = () => {
    const raw = sheetBulkAmount.trim();
    const num = Number(raw);
    if (raw === '' || !Number.isFinite(num) || num < 0) {
      setToast('Enter a valid amount (₹0 or greater).');
      return;
    }
    const filled: Record<string, string> = {};
    for (const med of mediators) {
      filled[med.id] = String(num);
    }
    setSheetDrafts(filled);
  };

  const handleSaveProductSheet = async () => {
    if (!activeProduct) return;
    setSheetSaving(true);
    try {
      const entries = mediators.map((med) => ({
        mediatorId: med.id,
        commissionAmount: Math.max(0, Number(sheetDrafts[med.id] || 0) || 0),
      }));
      const saved = await saveProductMediatorCommissions(activeProduct.id, entries);
      setCommissions((prev) => {
        const next = new Map(
          prev.map((item) => [`${item.productId}:${item.mediatorId}`, item]),
        );
        for (const rec of saved) {
          next.set(`${rec.productId}:${rec.mediatorId}`, rec);
        }
        return Array.from(next.values());
      });
      setToast(`Saved mediator commissions for ${activeProduct.name}.`);
      setActiveProduct(null);
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : 'Failed to save commissions.',
      );
    } finally {
      setSheetSaving(false);
    }
  };

  const summarizeProductCommissions = (productId: string) => {
    const values = mediators
      .map((m) => commissionLookup.get(`${productId}:${m.id}`))
      .filter((v): v is number => v !== undefined);
    if (values.length === 0) {
      return { assigned: 0, summary: 'Not configured' };
    }
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    return {
      assigned: values.length,
      summary:
        minVal === maxVal
          ? formatINR(minVal)
          : `${formatINR(minVal)} – ${formatINR(maxVal)}`,
    };
  };

  const columns: TableColumn<Product>[] = [
    {
      key: 'product',
      header: 'Product',
      align: 'left',
      render: (row) => (
        <div className="flex items-center gap-3 min-w-0">
          <div className="sv-table-thumb">
            <img src={row.imageUrl} alt={row.name} />
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <span className="sv-body font-medium text-ink truncate max-w-xs">
              {row.name}
            </span>
            <div>
              <Chip
                tone={
                  (row.dealModel ?? row.adminEarningType) === 'COMMISSION'
                    ? 'info'
                    : 'neutral'
                }
              >
                {(row.dealModel ?? row.adminEarningType) === 'COMMISSION'
                  ? 'Commission'
                  : 'Margin'}
              </Chip>
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'pricing',
      header: 'MRP / Seller Value',
      align: 'right',
      render: (row) => {
        const isComm = (row.dealModel ?? row.adminEarningType) === 'COMMISSION';
        return (
          <div className="flex flex-col items-end">
            <span className="sv-body font-semibold text-ink tabular-nums">
              {formatINR(row.actualPrice)}
            </span>
            <span className="sv-micro text-ink-secondary tabular-nums">
              {isComm
                ? `Seller Fee: ${formatINR(row.sellerCommission ?? 0)}`
                : `Seller Deal: ${formatINR(row.sellerDealAmount ?? 0)}`}
            </span>
          </div>
        );
      },
    },
    {
      key: 'mediators',
      header: 'Mediator Payouts',
      align: 'right',
      render: (row) => {
        const info = summarizeProductCommissions(row.id);
        return (
          <div className="flex flex-col items-end">
            <span className="sv-body font-semibold text-ink tabular-nums">
              {info.summary}
            </span>
            <span className="sv-micro text-ink-secondary tabular-nums">
              {info.assigned}/{mediators.length} mediator(s)
            </span>
          </div>
        );
      },
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (row) => (
        <Button
          variant="secondary"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            openProductSheet(row);
          }}
        >
          Assign Commissions
        </Button>
      ),
    },
  ];

  return (
    <AppShell variant="admin" title="Mediator Commissions">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="sv-h1 text-ink">Mediator Commissions</h1>
          <p className="sv-body text-ink-secondary m-0">
            Configure custom commission payouts per product and per approved mediator, or bulk assign rates.
          </p>
        </header>

        {/* Bulk Assign Section */}
        <Card className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="sv-h2 text-ink m-0">Bulk Assign Commissions</h2>
            <p className="sv-label text-ink-secondary m-0">
              Select multiple products and mediators to apply a flat commission amount at once.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Multi-select Products */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="sv-label text-ink">
                  Products ({selectedProductIds.length}/{products.length})
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setSelectedProductIds(
                      allProductsSelected ? [] : products.map((p) => p.id),
                    )
                  }
                >
                  {allProductsSelected ? 'Clear all' : 'Select all'}
                </Button>
              </div>
              <div className="rounded-sm border border-line bg-canvas p-3 max-h-56 overflow-y-auto flex flex-col gap-2">
                {products.length === 0 ? (
                  <span className="sv-label text-ink-secondary">
                    No products available.
                  </span>
                ) : (
                  products.map((p) => {
                    const checked = selectedProductIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className="flex items-center gap-3 p-2 rounded-sm bg-surface border border-line cursor-pointer min-h-11"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleProductSelection(p.id)}
                          className="sv-checkbox-input shrink-0"
                        />
                        <span className="sv-label text-ink truncate flex-1">
                          {p.name}
                        </span>
                        <span className="sv-micro text-ink-secondary shrink-0">
                          {(p.dealModel ?? p.adminEarningType) === 'COMMISSION'
                            ? 'Commission'
                            : 'Margin'}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            {/* Multi-select Mediators */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="sv-label text-ink">
                  Approved Mediators ({selectedMediatorIds.length}/{mediators.length})
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setSelectedMediatorIds(
                      allMediatorsSelected ? [] : mediators.map((m) => m.id),
                    )
                  }
                >
                  {allMediatorsSelected ? 'Clear all' : 'Select all'}
                </Button>
              </div>
              <div className="rounded-sm border border-line bg-canvas p-3 max-h-56 overflow-y-auto flex flex-col gap-2">
                {mediators.length === 0 ? (
                  <span className="sv-label text-ink-secondary">
                    No approved mediators found.
                  </span>
                ) : (
                  mediators.map((m) => {
                    const checked = selectedMediatorIds.includes(m.id);
                    return (
                      <label
                        key={m.id}
                        className="flex items-center gap-3 p-2 rounded-sm bg-surface border border-line cursor-pointer min-h-11"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMediatorSelection(m.id)}
                          className="sv-checkbox-input shrink-0"
                        />
                        <div className="flex flex-col min-w-0 flex-1">
                          <span className="sv-label text-ink truncate">
                            {m.name}
                          </span>
                          <span className="sv-micro text-ink-secondary truncate">
                            {m.email}
                          </span>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-3 pt-2 border-t border-line">
            <div className="sm:w-64">
              <Input
                type="number"
                min={0}
                label="Flat Commission Amount (₹)"
                leftIcon={<IndianRupee className="w-4 h-4 text-ink-secondary" aria-hidden="true" />}
                value={bulkAmount}
                onChange={(e) => setBulkAmount(e.target.value)}
                placeholder="20"
              />
            </div>
            <Button
              type="button"
              variant="primary"
              disabled={bulkSubmitting}
              onClick={handleBulkAssign}
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              <span>{bulkSubmitting ? 'Applying...' : 'Apply to Selected'}</span>
            </Button>
          </div>
        </Card>

        {/* Inline Spreadsheet Matrix (Desktop) & Mobile Cards */}
        {loading ? (
          <Card>
            <p className="sv-body text-ink-secondary m-0">
              Loading product commission schedules...
            </p>
          </Card>
        ) : products.length === 0 ? (
          <EmptyState
            title="No products configured"
            description="Create a product first before assigning per-mediator commissions."
          />
        ) : (
          <>
            {mediators.length > 0 && (
              <Card className="hidden md:flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <h2 className="sv-h2 text-ink m-0">
                      Commission Spreadsheet Matrix
                    </h2>
                    <p className="sv-label text-ink-secondary m-0">
                      Edit any product-mediator payout directly, or set all mediators on a row in one click.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={dirtyProductIds.length === 0 || matrixSaving}
                    loading={matrixSaving}
                    onClick={handleSaveMatrix}
                  >
                    {dirtyProductIds.length > 0
                      ? `Save Matrix (${dirtyProductIds.length} modified)`
                      : 'Matrix Saved'}
                  </Button>
                </div>

                <div className="sv-table-wrap">
                  <table
                    className="sv-table"
                    aria-label="Product by Mediator Commission Spreadsheet"
                  >
                    <thead>
                      <tr>
                        <th scope="col" className="text-left">
                          Product
                        </th>
                        <th scope="col" className="text-left">
                          Set All Mediators
                        </th>
                        {mediators.map((med) => (
                          <th key={med.id} scope="col" className="text-right">
                            {med.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {products.map((prod) => {
                        const rowDrafts = matrixDrafts[prod.id] ?? {};
                        const isDirty = dirtyProductIds.includes(prod.id);
                        return (
                          <tr key={prod.id}>
                            <td className="text-left">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="sv-body font-medium text-ink truncate max-w-44">
                                  {prod.name}
                                </span>
                                {isDirty && <Chip tone="warning">Edited</Chip>}
                              </div>
                            </td>
                            <td className="text-left">
                              <div className="inline-flex items-center gap-2">
                                <input
                                  type="number"
                                  min={0}
                                  value={rowBulkDrafts[prod.id] ?? ''}
                                  onChange={(e) =>
                                    setRowBulkDrafts((prev) => ({
                                      ...prev,
                                      [prod.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="₹ all"
                                  aria-label={`Set all mediators commission for ${prod.name}`}
                                  className="sv-select w-20"
                                />
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => handleApplyRowBulk(prod.id)}
                                >
                                  Apply
                                </Button>
                              </div>
                            </td>
                            {mediators.map((med) => (
                              <td key={med.id} className="text-right">
                                <input
                                  type="number"
                                  min={0}
                                  value={rowDrafts[med.id] ?? '0'}
                                  onChange={(e) =>
                                    handleMatrixCellChange(
                                      prod.id,
                                      med.id,
                                      e.target.value,
                                    )
                                  }
                                  aria-label={`Commission for ${prod.name} and ${med.name}`}
                                  className="sv-select w-24 text-right tabular-nums"
                                />
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            <Table
              ariaLabel="Product mediator commissions table"
              columns={columns}
              rows={products}
              keyExtractor={(r) => r.id}
              onRowClick={openProductSheet}
            />

            <div className="sv-mobile-cards">
              {products.map((row) => {
                const info = summarizeProductCommissions(row.id);
                const isComm =
                  (row.dealModel ?? row.adminEarningType) === 'COMMISSION';
                return (
                  <Card
                    key={row.id}
                    tappable
                    onClick={() => openProductSheet(row)}
                    className="flex flex-col gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <div className="sv-table-thumb shrink-0">
                        <img src={row.imageUrl} alt={row.name} />
                      </div>
                      <div className="flex flex-col gap-1 min-w-0 flex-1">
                        <span className="sv-body font-semibold text-ink truncate">
                          {row.name}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <Chip tone={isComm ? 'info' : 'neutral'}>
                            {isComm ? 'Commission' : 'Margin'}
                          </Chip>
                          <span className="sv-micro text-ink-secondary tabular-nums">
                            {info.assigned}/{mediators.length} mediator(s)
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                      <span className="sv-label text-ink-secondary">
                        Commission Range
                      </span>
                      <span className="sv-label font-semibold text-ink tabular-nums">
                        {info.summary}
                      </span>
                    </div>
                  </Card>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Per-Product Commission Assignment BottomSheet */}
      <BottomSheet
        open={Boolean(activeProduct)}
        onClose={() => setActiveProduct(null)}
        title={activeProduct ? activeProduct.name : 'Assign Commissions'}
        variant={isDesktop ? 'modal' : 'sheet'}
      >
        {activeProduct && (
          <div className="flex flex-col gap-4">
            <p className="sv-label text-ink-secondary m-0">
              Set the commission fee (₹) each approved mediator earns when a user submits an order for this product.
            </p>

            {mediators.length === 0 ? (
              <EmptyState
                title="No approved mediators"
                description="Approve mediator applications in Users & Mediators first."
              />
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex items-end gap-2 p-3 rounded-sm bg-surface border border-line">
                  <div className="flex-1">
                    <Input
                      type="number"
                      min={0}
                      label="Quick Apply to All Mediators (₹)"
                      leftIcon={<span className="sv-label text-ink-secondary">₹</span>}
                      value={sheetBulkAmount}
                      onChange={(e) => setSheetBulkAmount(e.target.value)}
                      placeholder="e.g. 50"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleApplySheetBulk}
                  >
                    Apply All
                  </Button>
                </div>

                {mediators.map((med) => (
                  <div
                    key={med.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-sm bg-canvas border border-line"
                  >
                    <div className="flex flex-col min-w-0">
                      <span className="sv-body font-medium text-ink truncate">
                        {med.name}
                      </span>
                      <span className="sv-micro text-ink-secondary truncate">
                        {med.email}
                      </span>
                    </div>
                    <div className="w-32 shrink-0">
                      <Input
                        type="number"
                        min={0}
                        aria-label={`Commission for ${med.name}`}
                        leftIcon={<span className="sv-label text-ink-secondary">₹</span>}
                        value={sheetDrafts[med.id] ?? '0'}
                        onChange={(e) =>
                          setSheetDrafts((prev) => ({
                            ...prev,
                            [med.id]: e.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <Button
                type="button"
                variant="primary"
                disabled={sheetSaving || mediators.length === 0}
                onClick={handleSaveProductSheet}
              >
                {sheetSaving ? 'Saving...' : 'Save Commissions'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setActiveProduct(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </BottomSheet>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
