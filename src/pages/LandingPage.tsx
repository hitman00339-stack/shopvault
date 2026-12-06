import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Moon, Sun } from 'lucide-react';
import { PublicProductCard } from '../components/shop/PublicProductCard';
import { Button, Card, EmptyState, Skeleton, Toast } from '../components/ui';
import type { Brand, Product } from '../data/products';
import { fetchBrands, fetchProducts } from '../lib/api';
import { getAuthToken } from '../lib/apiClient';
import { useTheme } from '../lib/theme';

const BuyNowSheet = lazy(() =>
  import('../components/shop/BuyNowSheet').then((m) => ({
    default: m.BuyNowSheet,
  })),
);

export function LandingPage() {
  const { theme, toggle } = useTheme();
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [buyProduct, setBuyProduct] = useState<Product | null>(null);
  const [hasOpenedBuy, setHasOpenedBuy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const isLoggedIn = Boolean(getAuthToken());

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchProducts().catch(() => []),
      fetchBrands().catch(() => []),
    ]).then(([prods, brandList]) => {
      if (!active) return;
      setProducts(prods);
      setBrands(brandList);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const brandNameById = useMemo(
    () => new Map(brands.map((b) => [b.id, b.name])),
    [brands],
  );

  const liveOffers = useMemo(
    () => products.filter((p) => p.status !== 'paused'),
    [products],
  );

  return (
    <div className="min-h-dvh bg-canvas text-ink flex flex-col">
      <header className="sv-glass sticky top-0 z-20 border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 md:px-12 py-3 sm:py-4 flex items-center justify-between gap-2 sm:gap-4">
          <Link
            to="/"
            className="sv-tap-link gap-2 sm:gap-3 min-w-0 no-underline text-ink"
          >
            <span className="sv-avatar sv-avatar--sm shrink-0" aria-hidden="true">
              SV
            </span>
            <span className="sv-h2 text-ink truncate">ShapVault</span>
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggle}
              className="sv-icon-btn"
              aria-label={
                theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
              }
            >
              {theme === 'dark' ? (
                <Sun className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Moon className="w-5 h-5" aria-hidden="true" />
              )}
            </button>

            <Link to="/login" className="no-underline">
              <Button variant="ghost" size="sm">
                Login
              </Button>
            </Link>

            <Link to="/signup" className="no-underline">
              <Button variant="primary" size="sm">
                Register Now →
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-12 py-6 sm:py-10 flex flex-col gap-6 sm:gap-8">
        <section
          aria-label="Active Live Offers"
          className="flex flex-col sm:flex-row sm:items-end justify-between gap-3"
        >
          <div className="flex flex-col gap-1 min-w-0">
            <h1 className="sv-display text-ink">Active Live Offers</h1>
            <p className="sv-body text-ink-secondary m-0">
              Click any deal to register and claim instantly
            </p>
          </div>

          <Link
            to={isLoggedIn ? '/user/discover' : '/signup'}
            className="sv-tap-link gap-1 sv-label font-semibold text-accent no-underline shrink-0 self-start sm:self-auto"
          >
            <span>View All</span>
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </section>

        {loading ? (
          <div
            className="sv-product-grid"
            aria-busy="true"
            aria-label="Loading active live offers"
          >
            {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
              <Card key={idx} className="flex flex-col gap-3">
                <Skeleton variant="card" />
                <Skeleton variant="heading" />
                <Skeleton variant="pill" />
              </Card>
            ))}
          </div>
        ) : liveOffers.length === 0 ? (
          <EmptyState
            title="No active live offers right now"
            description="Check back soon or create an account to get notified when new verified deals go live."
            action={{
              label: 'Register Now',
              onClick: () => {
                window.location.assign('/signup');
              },
            }}
          />
        ) : (
          <section aria-label="Live offer catalog" className="sv-product-grid">
            {liveOffers.map((product) => (
              <PublicProductCard
                key={product.id}
                product={product}
                brandLabel={brandNameById.get(product.brandId)}
                onBuyNow={(p) => {
                  setHasOpenedBuy(true);
                  setBuyProduct(p);
                }}
              />
            ))}
          </section>
        )}
      </main>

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
    </div>
  );
}
