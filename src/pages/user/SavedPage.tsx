import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../../components/layout/AppShell';
import { ProductCard } from '../../components/shop/ProductCard';
import { EmptyState, Toast } from '../../components/ui';
import type { Product } from '../../data/products';
import {
  fetchProducts,
  loadSavedProductIds,
  toggleSavedProductId,
} from '../../lib/api';

const BuyNowSheet = lazy(() =>
  import('../../components/shop/BuyNowSheet').then((m) => ({
    default: m.BuyNowSheet,
  })),
);

export interface SavedPageProps {
  onOpenBuyNow?: (product: Product) => void;
}

export function SavedPage({ onOpenBuyNow }: SavedPageProps) {
  const navigate = useNavigate();
  const [products, setProducts] = useState<Product[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>(() =>
    loadSavedProductIds(),
  );
  const [buyProduct, setBuyProduct] = useState<Product | null>(null);
  const [hasOpenedBuy, setHasOpenedBuy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchProducts({ take: 100 })
      .then((list) => {
        if (active) setProducts(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const savedProducts = useMemo(
    () =>
      products.filter((p) => p.status !== 'paused' && savedIds.includes(p.id)),
    [products, savedIds],
  );

  return (
    <AppShell variant="user" title="Saved">
      <div className="sv-shop-container mx-auto flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="sv-h1 text-ink">Saved</h1>
          <p className="sv-body text-ink-secondary m-0">
            Bookmarked Amazon and Flipkart offer drops ready to order.
          </p>
        </header>

        {savedProducts.length === 0 ? (
          <EmptyState
            title="No saved products"
            description="Tap the heart icon on any shop listing in Discover to keep it pinned here."
            action={{
              label: 'Browse shop',
              onClick: () => navigate('/user/discover'),
            }}
          />
        ) : (
          <div className="sv-product-grid">
            {savedProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                saved
                onToggleSave={(id) => setSavedIds(toggleSavedProductId(id))}
                onBuyNow={(p) => {
                  if (onOpenBuyNow) {
                    onOpenBuyNow(p);
                  } else {
                    setHasOpenedBuy(true);
                    setBuyProduct(p);
                  }
                }}
              />
            ))}
          </div>
        )}
      </div>

      {hasOpenedBuy && (
        <Suspense fallback={null}>
          <BuyNowSheet
            product={buyProduct}
            onClose={() => setBuyProduct(null)}
            onSubmitted={(_order, message) => setToast(message)}
          />
        </Suspense>
      )}

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
