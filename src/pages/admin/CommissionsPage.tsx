import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronDown,
  IndianRupee,
  RotateCcw,
} from 'lucide-react';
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
import { queryKeys } from '../../lib/queryClient';
import { formatINR } from '../../lib/utils';

const EMPTY_PRODUCTS: Product[] = [];
const EMPTY_MEDIATORS: MediatorProfile[] = [];
const EMPTY_COMMISSIONS: ProductMediatorCommission[] = [];

function truncateProductTitle(name: string, maxLength = 40): string {
  const clean = name.trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength).trimEnd()}...`;
}

function formatProductDealMeta(prod: Product): string {
  const model = prod.dealModel ?? prod.adminEarningType ?? 'MARGIN';
  if (model === 'COMMISSION') {
    return `Commission - Fee ${formatINR(prod.dealFee ?? 0)}`;
  }
  return `Margin - Cashback ${formatINR(prod.offerPrice)}`;
}

function formatProductCompactLabel(prod: Product): string {
  return `${truncateProductTitle(prod.name)} (${formatProductDealMeta(prod)})`;
}

export function CommissionsPage() {
  const queryClient = useQueryClient();

  const {
    data: products = EMPTY_PRODUCTS,
    isLoading: productsLoading,
    isError: productsError,
    error: productsErrorObj,
  } = useQuery({
    queryKey: queryKeys.products,
    queryFn: () => fetchProducts({ take: 100 }),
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
    isError: commissionsError,
  } = useQuery({
    queryKey: queryKeys.commissions,
    queryFn: fetchAllProductMediatorCommissions,
  });

  const mediators = useMemo(
    () =>
      rawMediators
        .filter((m) => m.status.toLowerCase() !== 'rejected')
        .sort((a, b) => {
          const aApproved = a.status.toLowerCase() === 'approved';
          const bApproved = b.status.toLowerCase() === 'approved';
          if (aApproved && !bApproved) return -1;
          if (!aApproved && bApproved) return 1;
          return a.name.localeCompare(b.name);
        }),
    [rawMediators],
  );

  const loading = productsLoading || mediatorsLoading;
  const hasLoadError = productsError || mediatorsError;
  const loadError = hasLoadError
    ? ([productsErrorObj, mediatorsErrorObj]
        .find((err): err is Error => err instanceof Error && Boolean(err.message))
        ?.message ?? 'Failed to load products or mediators. Please retry.')
    : null;

  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [bulkAmount, setBulkAmount] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (commissionsError) {
      setToastTone('danger');
      setToast('Could not load saved commission history. Showing default values.');
    }
  }, [commissionsError]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const handleOutsideClick = (event: PointerEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDropdownOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [dropdownOpen]);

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

  const filteredProducts = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    if (!query) return products;
    return products.filter(
      (prod) =>
        prod.name.toLowerCase().includes(query) ||
        prod.sourcePlatform.toLowerCase().includes(query) ||
        formatProductDealMeta(prod).toLowerCase().includes(query),
    );
  }, [productSearch, products]);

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

  const handleSelectProduct = (prodId: string) => {
    setSelectedProductId(prodId);
    setBulkAmount('');
    setProductSearch('');
    setDropdownOpen(false);
    triggerRef.current?.focus();
  };

  const handleBulkApply = () => {
    if (!selectedProduct) return;
    const raw = bulkAmount.trim();
    const parsed = Number(raw);
    if (raw === '' || !Number.isFinite(parsed) || parsed < 0) {
      setToastTone('danger');
      setToast('Enter a valid non-negative amount (e.g., 50) to apply.');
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
        `Saved commissions for ${truncateProductTitle(selectedProduct.name)} (${
          payload.length
        } mediator${payload.length === 1 ? '' : 's'}).`,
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
            <span className="sv-body font-semibold text-ink truncate">
              {med.name}
            </span>
            {med.status.toLowerCase() !== 'approved' && (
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
      header: 'Current Commission',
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
      <div className="flex flex-col gap-3 pb-28 md:pb-6">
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

        {/* PHASE 1: Compact Searchable Product Dropdown */}
        <Card className="p-3 sm:p-4 flex flex-col gap-2 relative z-20">
          <label
            htmlFor="commission-product-trigger"
            className="sv-label font-semibold text-ink"
          >
            Select Product
          </label>
          <div ref={dropdownRef} className="sv-combobox-wrap">
            <button
              ref={triggerRef}
              id="commission-product-trigger"
              type="button"
              disabled={loading || products.length === 0}
              aria-haspopup="listbox"
              aria-expanded={dropdownOpen}
              aria-controls="commission-product-listbox"
              onClick={() => setDropdownOpen((open) => !open)}
              className="sv-combobox-trigger"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2 min-w-0 flex-1">
                <span className="sv-body font-medium text-ink truncate">
                  {selectedProduct
                    ? truncateProductTitle(selectedProduct.name)
                    : products.length === 0
                      ? 'No products available'
                      : 'Choose a product'}
                </span>
                {selectedProduct && (
                  <span className="sv-micro text-ink-secondary shrink-0">
                    ({formatProductDealMeta(selectedProduct)})
                  </span>
                )}
              </div>
              <ChevronDown
                className={`w-4 h-4 text-ink-secondary shrink-0 transition-transform ${
                  dropdownOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {dropdownOpen && products.length > 0 && (
              <div className="sv-combobox-menu">
                <div className="sv-combobox-search">
                  <Input
                    type="search"
                    autoFocus
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    onClear={() => setProductSearch('')}
                    placeholder="Search product (e.g. DOORMAT)..."
                    aria-label="Search products"
                  />
                </div>

                <div
                  id="commission-product-listbox"
                  role="listbox"
                  aria-label="Available products"
                  className="sv-combobox-list"
                >
                  {filteredProducts.length === 0 ? (
                    <p className="sv-label text-ink-secondary px-3 py-3">
                      No matching products found.
                    </p>
                  ) : (
                    filteredProducts.map((prod) => {
                      const isSelected = prod.id === activeProductId;
                      return (
                        <button
                          key={prod.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => handleSelectProduct(prod.id)}
                          className={`sv-combobox-option ${
                            isSelected ? 'sv-combobox-option--active' : ''
                          }`}
                        >
                          <div className="flex flex-col min-w-0 flex-1">
                            <span className="sv-body font-medium text-ink truncate">
                              {truncateProductTitle(prod.name)}
                            </span>
                            <span className="sv-micro text-ink-secondary truncate">
                              ({formatProductDealMeta(prod)})
                            </span>
                          </div>
                          {isSelected && (
                            <Check
                              className="w-4 h-4 text-accent shrink-0"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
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
          <section
            aria-label="Mediator commission matrix"
            className="sv-commissions-panel"
          >
            {/* Bulk Apply Header Toolbar */}
            <div className="sv-commissions-toolbar">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="sv-micro text-ink-secondary">
                  Commission Matrix
                </span>
                <span
                  className="sv-body font-semibold text-ink truncate"
                  title={selectedProduct?.name}
                >
                  {selectedProduct
                    ? formatProductCompactLabel(selectedProduct)
                    : ''}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                <label
                  htmlFor="bulk-apply-amount"
                  className="sv-label text-ink-secondary"
                >
                  Apply ₹
                </label>
                <div className="w-24">
                  <Input
                    id="bulk-apply-amount"
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    value={bulkAmount}
                    onChange={(e) => setBulkAmount(e.target.value)}
                    placeholder="50"
                    aria-label="Bulk commission amount in rupees"
                  />
                </div>
                <span className="sv-label text-ink-secondary hidden sm:inline">
                  to all mediators
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!selectedProduct || mediators.length === 0}
                  onClick={handleBulkApply}
                >
                  Bulk Apply
                </Button>
              </div>
            </div>

            {/* Desktop Table */}
            <Table
              ariaLabel="Mediator commissions assignment matrix"
              columns={columns}
              rows={mediators}
              keyExtractor={(med) => med.id}
            />

            {/* Mobile Stacked Cards (< md) */}
            <div className="sv-commissions-mobile-wrap">
              <div className="sv-mobile-cards">
                {mediators.map((med) => {
                  const saved = savedForSelectedProduct.get(med.id);
                  return (
                    <div key={med.id} className="sv-commissions-mobile-card">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar name={med.name} size="sm" />
                          <div className="flex flex-col min-w-0">
                            <span className="sv-body font-semibold text-ink truncate">
                              {med.name}
                            </span>
                            <span className="sv-label text-ink-secondary truncate">
                              {med.email}
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="sv-micro text-ink-secondary">
                            Current
                          </span>
                          {saved !== undefined ? (
                            <Chip tone="neutral">{formatINR(saved)}</Chip>
                          ) : (
                            <Chip tone="neutral">Not set</Chip>
                          )}
                        </div>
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
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bottom Save Bar: Sticky on mobile, right-aligned on desktop */}
            <div className="sv-commissions-save-bar">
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
          </section>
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
