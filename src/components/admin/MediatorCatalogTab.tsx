import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  IndianRupee,
  Package,
  RotateCcw,
  Save,
} from 'lucide-react';
import { Button, Chip, EmptyState, Input, Skeleton } from '../ui';
import {
  fetchAdminMediatorCatalog,
  saveAdminMediatorCatalog,
  type MediatorCatalogProduct,
  type MediatorCatalogUpdateItem,
} from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { formatINR } from '../../lib/utils';

export interface MediatorCatalogTabProps {
  mediatorId: string;
  mediatorName: string;
  onToast: (message: string, tone: 'success' | 'danger') => void;
}

interface ProductDraft {
  commissionInput: string;
  isVisible: boolean;
}

function ProductThumb({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="sv-med-product-thumb">
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <Package className="w-5 h-5" aria-hidden="true" />
      )}
    </div>
  );
}

function buildDraftMap(
  products: MediatorCatalogProduct[],
): Record<string, ProductDraft> {
  const map: Record<string, ProductDraft> = {};
  for (const p of products) {
    map[p.id] = {
      commissionInput: String(p.commissionAmount ?? 0),
      isVisible: p.isVisible,
    };
  }
  return map;
}

function isProductDirty(
  product: MediatorCatalogProduct,
  draft: ProductDraft | undefined,
): boolean {
  if (!draft) return false;
  const parsed = Number(draft.commissionInput.trim() === '' ? '0' : draft.commissionInput);
  if (!Number.isFinite(parsed)) return true;
  return (
    Math.round(parsed * 100) / 100 !==
      Math.round((product.commissionAmount ?? 0) * 100) / 100 ||
    draft.isVisible !== product.isVisible
  );
}

export function MediatorCatalogTab({
  mediatorId,
  mediatorName,
  onToast,
}: MediatorCatalogTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedBrands, setCollapsedBrands] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, ProductDraft>>({});

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.mediatorCatalog(mediatorId),
    queryFn: () => fetchAdminMediatorCatalog(mediatorId),
    enabled: Boolean(mediatorId),
  });

  const brands = data?.brands ?? [];

  const allProducts = useMemo(
    () => brands.flatMap((b) => b.products),
    [brands],
  );

  useEffect(() => {
    if (!data) return;
    setDrafts(buildDraftMap(data.brands.flatMap((b) => b.products)));
  }, [data]);

  useEffect(() => {
    setSearchQuery('');
    setCollapsedBrands({});
  }, [mediatorId]);

  const filteredBrands = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return brands;
    return brands
      .map((brand) => {
        const brandMatch = brand.name.toLowerCase().includes(q);
        if (brandMatch) return brand;
        const matchingProducts = brand.products.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.sourcePlatform.toLowerCase().includes(q),
        );
        return { ...brand, products: matchingProducts };
      })
      .filter((brand) => brand.products.length > 0);
  }, [brands, searchQuery]);

  const { dirtyUpdates, invalidCount } = useMemo(() => {
    const updates: MediatorCatalogUpdateItem[] = [];
    let invalid = 0;

    for (const product of allProducts) {
      const draft = drafts[product.id];
      if (!draft || !isProductDirty(product, draft)) continue;

      const raw = draft.commissionInput.trim();
      const parsed = raw === '' ? 0 : Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        invalid += 1;
        continue;
      }
      updates.push({
        productId: product.id,
        commissionAmount: Math.round(parsed * 100) / 100,
        isVisible: draft.isVisible,
      });
    }

    return { dirtyUpdates: updates, invalidCount: invalid };
  }, [allProducts, drafts]);

  const totalProducts = allProducts.length;
  const allowedCount = useMemo(
    () =>
      allProducts.filter((p) => (drafts[p.id]?.isVisible ?? p.isVisible) === true)
        .length,
    [allProducts, drafts],
  );

  const allCollapsed =
    filteredBrands.length > 0 &&
    filteredBrands.every((b) => Boolean(collapsedBrands[b.id]));

  const toggleBrandCollapse = (brandId: string) => {
    setCollapsedBrands((prev) => ({
      ...prev,
      [brandId]: !prev[brandId],
    }));
  };

  const toggleAllBrands = () => {
    if (allCollapsed) {
      setCollapsedBrands({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const b of filteredBrands) {
      next[b.id] = true;
    }
    setCollapsedBrands(next);
  };

  const updateProductCommission = (productId: string, commissionInput: string) => {
    setDrafts((prev) => {
      const existing = prev[productId] ?? { commissionInput: '0', isVisible: true };
      return {
        ...prev,
        [productId]: { ...existing, commissionInput },
      };
    });
  };

  const toggleProductVisibility = (productId: string) => {
    setDrafts((prev) => {
      const existing = prev[productId] ?? { commissionInput: '0', isVisible: true };
      return {
        ...prev,
        [productId]: { ...existing, isVisible: !existing.isVisible },
      };
    });
  };

  const resetDrafts = () => {
    setDrafts(buildDraftMap(allProducts));
  };

  const saveMutation = useMutation({
    mutationFn: (updates: MediatorCatalogUpdateItem[]) =>
      saveAdminMediatorCatalog(mediatorId, updates),
    onSuccess: (res) => {
      onToast(
        `Saved ${res.updatedCount} catalog update${res.updatedCount === 1 ? '' : 's'} for ${mediatorName}.`,
        'success',
      );
    },
    onError: (err) => {
      onToast(
        err instanceof Error ? err.message : 'Failed to save catalog changes.',
        'danger',
      );
    },
  });

  const handleSave = () => {
    if (invalidCount > 0) {
      onToast('Commission amounts must be 0 or greater.', 'danger');
      return;
    }
    if (dirtyUpdates.length === 0) return;
    saveMutation.mutate(dirtyUpdates);
  };

  if (isLoading) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton variant="text" className="h-11 w-full rounded-md" />
        <Skeleton variant="card" className="h-36 w-full rounded-md" />
        <Skeleton variant="card" className="h-36 w-full rounded-md" />
      </div>
    );
  }

  if (isError) {
    return (
      <EmptyState
        title="Could not load catalog"
        description={
          error instanceof Error
            ? error.message
            : 'Unable to fetch brands and products for this mediator.'
        }
        action={{ label: 'Retry', onClick: () => void refetch() }}
      />
    );
  }

  if (brands.length === 0) {
    return (
      <EmptyState
        title="No products in catalog"
        description="Add brands and products first to configure mediator-specific visibility and commissions."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar: Search + Allowed Summary + Expand/Collapse */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onClear={() => setSearchQuery('')}
            placeholder="Search brand or product..."
            aria-label="Search brands or products"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2">
          <Chip tone="success">
            {allowedCount} / {totalProducts} allowed
          </Chip>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={toggleAllBrands}
          >
            {allCollapsed ? 'Expand all' : 'Collapse all'}
          </Button>
        </div>
      </div>

      {/* Brand Accordions */}
      {filteredBrands.length === 0 ? (
        <EmptyState
          title="No matching products"
          description="Try clearing your search term to see all brands and products."
          action={{ label: 'Clear search', onClick: () => setSearchQuery('') }}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {filteredBrands.map((brand) => {
            const isOpen = searchQuery.trim()
              ? true
              : !collapsedBrands[brand.id];
            const brandEnabledCount = brand.products.filter(
              (p) => (drafts[p.id]?.isVisible ?? p.isVisible) === true,
            ).length;

            return (
              <section key={brand.id} className="sv-med-brand-card">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleBrandCollapse(brand.id)}
                  className={`sv-med-brand-trigger ${
                    isOpen ? 'sv-med-brand-trigger--open' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="sv-label font-semibold text-ink truncate">
                      {brand.name}
                    </span>
                    <Chip tone="neutral">
                      {brand.products.length}{' '}
                      {brand.products.length === 1 ? 'product' : 'products'}
                    </Chip>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="sv-micro text-ink-secondary">
                      {brandEnabledCount}/{brand.products.length} visible
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 sv-med-brand-chevron ${
                        isOpen ? 'sv-med-brand-chevron--open' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                </button>

                {isOpen && (
                  <div className="flex flex-col">
                    {brand.products.map((product) => {
                      const draft = drafts[product.id] ?? {
                        commissionInput: String(product.commissionAmount ?? 0),
                        isVisible: product.isVisible,
                      };
                      const dirty = isProductDirty(product, draft);
                      const rawNum =
                        draft.commissionInput.trim() === ''
                          ? 0
                          : Number(draft.commissionInput);
                      const hasError =
                        !Number.isFinite(rawNum) || rawNum < 0;

                      return (
                        <div
                          key={product.id}
                          className={`sv-med-product-row ${
                            dirty ? 'sv-med-product-row--dirty' : ''
                          } ${
                            !draft.isVisible ? 'sv-med-product-row--hidden' : ''
                          }`}
                        >
                          <div className="sv-med-product-info flex items-start gap-3 min-w-0 flex-1">
                            <ProductThumb
                              src={product.imageUrl}
                              alt={product.name}
                            />
                            <div className="flex flex-col gap-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="sv-label font-medium text-ink break-words">
                                  {product.name}
                                </span>
                                {product.status.toUpperCase() === 'SOLD_OUT' && (
                                  <Chip tone="warning">Sold out</Chip>
                                )}
                                {!product.globalVisible && (
                                  <Chip tone="neutral">Globally hidden</Chip>
                                )}
                                {dirty && (
                                  <Chip tone="success">Edited</Chip>
                                )}
                              </div>

                              <div className="sv-micro text-ink-secondary flex flex-wrap items-center gap-2">
                                <span>
                                  MRP:{' '}
                                  <span className="line-through">
                                    {formatINR(product.actualPrice)}
                                  </span>
                                </span>
                                <span>•</span>
                                <span className="text-ink font-medium">
                                  Offer: {formatINR(product.offerPrice)}
                                </span>
                                <span>•</span>
                                <span className="capitalize">
                                  {product.sourcePlatform}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="sv-med-product-controls">
                            <div className="sv-med-commission-field">
                              <Input
                                type="number"
                                min="0"
                                step="10"
                                label="Commission (₹)"
                                leftIcon={
                                  <IndianRupee
                                    className="w-3.5 h-3.5"
                                    aria-hidden="true"
                                  />
                                }
                                value={draft.commissionInput}
                                onChange={(e) =>
                                  updateProductCommission(
                                    product.id,
                                    e.target.value,
                                  )
                                }
                                error={hasError ? 'Min ₹0' : undefined}
                                aria-label={`Commission in rupees for ${product.name}`}
                              />
                            </div>

                            <div className="flex flex-col items-start gap-1">
                              <span className="sv-micro text-ink-secondary">
                                Allow to Sell
                              </span>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={draft.isVisible}
                                aria-label={`Allow ${mediatorName} to sell ${product.name}`}
                                onClick={() =>
                                  toggleProductVisibility(product.id)
                                }
                                className="sv-ios-switch-btn"
                              >
                                <span
                                  className={`sv-ios-switch-track ${
                                    draft.isVisible
                                      ? 'sv-ios-switch-track--on'
                                      : ''
                                  }`}
                                >
                                  <span className="sv-ios-switch-thumb" />
                                </span>
                                <span className="sv-label text-ink">
                                  {draft.isVisible ? 'Allowed' : 'Hidden'}
                                </span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Sticky Bottom Save Changes Bar */}
      <div className="sv-med-catalog-save-bar">
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="sv-label font-medium text-ink">
            {invalidCount > 0
              ? `${invalidCount} invalid commission ${
                  invalidCount === 1 ? 'value' : 'values'
                }`
              : dirtyUpdates.length > 0
                ? `${dirtyUpdates.length} unsaved ${
                    dirtyUpdates.length === 1 ? 'change' : 'changes'
                  }`
                : 'Catalog permissions up to date'}
          </span>
          <span className="sv-micro text-ink-secondary">
            Only products toggled on are visible in {mediatorName}&apos;s shop.
          </span>
        </div>

        <div className="flex items-center gap-2 ml-auto">
          {dirtyUpdates.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="md"
              leftIcon={<RotateCcw className="w-4 h-4" />}
              disabled={saveMutation.isPending}
              onClick={resetDrafts}
            >
              Reset
            </Button>
          )}
          <Button
            type="button"
            variant="primary"
            size="md"
            leftIcon={<Save className="w-4 h-4" />}
            loading={saveMutation.isPending}
            disabled={dirtyUpdates.length === 0 || invalidCount > 0}
            onClick={handleSave}
          >
            Save Changes
          </Button>
        </div>
      </div>
    </div>
  );
}
