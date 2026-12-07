import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ChevronRight,
  Cpu,
  Home,
  LayoutGrid,
  Lock,
  Moon,
  Search,
  Shirt,
  Sparkles,
  Sun,
} from 'lucide-react';
import { PublicProductCard } from '../components/shop/PublicProductCard';
import { Button, Card, EmptyState, Logo, Skeleton, Toast } from '../components/ui';
import {
  matchesStoreCategory,
  STORE_CATEGORIES,
  type StoreCategory,
} from '../data/categories';
import type { Brand, Product } from '../data/products';
import { fetchBrands, fetchProducts } from '../lib/api';
import { getAuthToken } from '../lib/apiClient';
import { useTheme } from '../lib/theme';

const BuyNowSheet = lazy(() =>
  import('../components/shop/BuyNowSheet').then((m) => ({
    default: m.BuyNowSheet,
  })),
);

const LOCKED_PREVIEW_SLOTS = [
  { id: 'slot-1', tag: 'AMZ', label: 'Audio & ANC Drop' },
  { id: 'slot-2', tag: 'FLK', label: 'Creator Desk Gear' },
  { id: 'slot-3', tag: 'AMZ', label: 'Fast Charging Tech' },
  { id: 'slot-4', tag: 'FLK', label: 'Smart Accessories' },
];

const CATEGORY_ICONS: Record<StoreCategory, typeof LayoutGrid> = {
  All: LayoutGrid,
  Electronics: Cpu,
  Home: Home,
  Fashion: Shirt,
  Beauty: Sparkles,
};

export function LandingPage() {
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<StoreCategory>('All');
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

  const filteredOffers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return liveOffers.filter((p) => {
      const brand = brandNameById.get(p.brandId) ?? '';
      if (!matchesStoreCategory(p, activeCategory, brand)) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sourcePlatform.toLowerCase().includes(q) ||
        brand.toLowerCase().includes(q)
      );
    });
  }, [liveOffers, searchQuery, brandNameById, activeCategory]);

  const handleHeroSearch = (e: FormEvent) => {
    e.preventDefault();
    const target = document.getElementById('live-offers');
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="relative min-h-dvh bg-canvas text-ink flex flex-col overflow-x-clip">
      <div className="sv-mesh-bg" aria-hidden="true" />
      <header className="sv-glass sticky top-0 z-20 border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 md:px-12 py-3 sm:py-4 flex items-center justify-between gap-2 sm:gap-4">
          <Link
            to="/"
            className="sv-tap-link gap-2 sm:gap-3 min-w-0 no-underline text-ink"
            aria-label="ShopVault home"
          >
            <Logo size="md" />
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggle}
              className="sv-icon-btn sv-btn-glass"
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
              <Button variant="secondary" size="sm" className="sv-btn-glass">
                Login
              </Button>
            </Link>

            <Link to="/signup" className="no-underline">
              <Button variant="primary" size="sm" className="sv-btn-lift">
                Register Now →
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-12 py-6 sm:py-10 flex flex-col gap-8 sm:gap-12">
        {/* Hero Section */}
        <section
          aria-label="ShopVault hero"
          className="sv-landing-hero sv-page-enter"
        >
          <div className="sv-hero-glow-center" aria-hidden="true" />

          <div className="relative z-10 max-w-3xl mx-auto flex flex-col items-center text-center gap-6">
            <div className="flex flex-col items-center gap-3">
              <span className="sv-micro text-accent">
                ESCROW-PROTECTED BRAND DROPS
              </span>
              <h1 className="sv-display text-ink">
                Get paid to shop the brands you love.
              </h1>
              <p className="sv-body text-ink-secondary m-0 max-w-2xl">
                Claim exclusive deals on Amazon and Flipkart. Submit your review, get verified, and earn your cashback.
              </p>
            </div>

            <form
              onSubmit={handleHeroSearch}
              role="search"
              aria-label="Search live deals"
              className="sv-hero-search sv-glass"
            >
              <div className="sv-hero-search-input-wrap">
                <Search
                  className="w-5 h-5 text-ink-secondary shrink-0"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search headphones, keyboards, Amazon or Flipkart..."
                  aria-label="Search deals"
                  className="sv-hero-search-input"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="sv-btn-lift rounded-full shrink-0 w-full sm:w-auto"
              >
                Search Deals
              </Button>
            </form>
          </div>
        </section>

        {/* Active Live Offers */}
        <section id="live-offers" className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <h2 className="sv-h1 text-ink">Active Live Offers</h2>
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
          </div>

          {/* Horizontal Snap-Scroll Category Pills */}
          <div
            role="group"
            aria-label="Browse categories"
            className="sv-category-strip"
          >
            {STORE_CATEGORIES.map((category) => {
              const Icon = CATEGORY_ICONS[category];
              const active = activeCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => setActiveCategory(category)}
                  aria-pressed={active}
                  className={`sv-category-pill ${
                    active ? 'sv-category-pill--active' : ''
                  }`.trim()}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{category}</span>
                </button>
              );
            })}
          </div>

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
            /* Locked Preview Grid when DB has no active offers */
            <div
              className="sv-product-grid"
              aria-label="Upcoming locked deals preview"
            >
              {LOCKED_PREVIEW_SLOTS.map((slot) => (
                <Card
                  key={slot.id}
                  className="sv-product-card"
                  media={
                    <div className="sv-locked-preview-media">
                      <div className="sv-brand-float">
                        <span className="sv-public-badge">{slot.tag}</span>
                      </div>
                      <div className="sv-stock-float">
                        <span className="sv-public-badge sv-public-badge--stock">
                          Dropping soon
                        </span>
                      </div>
                      <div className="sv-locked-preview-overlay">
                        <span className="sv-locked-icon-circle" aria-hidden="true">
                          <Lock className="w-4 h-4 sm:w-5 sm:h-5" />
                        </span>
                        <span className="sv-micro sm:sv-label font-medium text-ink">
                          New deals dropping soon. Register to unlock.
                        </span>
                      </div>
                    </div>
                  }
                >
                  <div className="flex flex-col gap-2 flex-1">
                    <h3 className="sv-product-title text-ink">{slot.label}</h3>
                    <div
                      className="flex items-center gap-2 pt-1"
                      aria-hidden="true"
                    >
                      <span className="sv-locked-price-bar" />
                    </div>
                    <div className="mt-auto pt-2">
                      <Link to="/signup" className="no-underline block w-full">
                        <Button
                          variant="primary"
                          fullWidth
                          className="sv-btn-lift"
                        >
                          Register to Unlock
                        </Button>
                      </Link>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          ) : filteredOffers.length === 0 ? (
            <EmptyState
              title="No matching live offers"
              description="Try another category or product keyword to see available drops."
              action={{
                label: 'Show all offers',
                onClick: () => {
                  setSearchQuery('');
                  setActiveCategory('All');
                },
              }}
            />
          ) : (
            <div className="sv-product-grid">
              {filteredOffers.map((product, idx) => (
                <motion.div
                  key={product.id}
                  initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
                  whileInView={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{
                    duration: 0.35,
                    delay: Math.min(idx * 0.05, 0.3),
                  }}
                  whileHover={shouldReduceMotion ? undefined : { scale: 1.02 }}
                  className="flex"
                >
                  <PublicProductCard
                    product={product}
                    onBuyNow={(p) => {
                      setHasOpenedBuy(true);
                      setBuyProduct(p);
                    }}
                    className="w-full"
                  />
                </motion.div>
              ))}
            </div>
          )}
        </section>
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
