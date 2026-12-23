import { Link } from 'react-router-dom';
import { ArrowRight, Store, Target } from 'lucide-react';
import { Chip } from '../ui';

export interface FixedStoreBannerProps {
  to: string;
  availableCount?: number;
  quotesCount?: number;
  className?: string;
}

/**
 * Prominent Bento discovery card surfacing the separate Fixed Store
 * (Price on Request) catalog directly above Normal product grids.
 */
export function FixedStoreBanner({
  to,
  availableCount,
  quotesCount = 0,
  className = '',
}: FixedStoreBannerProps) {
  return (
    <Link
      to={to}
      className={`sv-fixed-banner ${className}`.trim()}
      aria-label="Open Fixed Store — Price on Request"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="sv-fixed-banner-icon" aria-hidden="true">
          <Target className="w-5 h-5" />
        </span>
        <div className="flex flex-col gap-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="sv-body font-semibold text-ink">
              Fixed Store • Price on Request
            </span>
            {typeof availableCount === 'number' && availableCount > 0 ? (
              <Chip tone="success">{availableCount} items</Chip>
            ) : (
              <Chip tone="info">Request Price</Chip>
            )}
            {quotesCount > 0 && <Chip tone="purple">{quotesCount} Quotes</Chip>}
          </div>
          <span className="sv-micro text-ink-secondary">
            Request private offers — pick &amp; request, admin quotes, buy
          </span>
        </div>
      </div>

      <span className="inline-flex items-center gap-1 sv-label font-semibold text-accent shrink-0">
        <span>Explore</span>
        <ArrowRight className="w-4 h-4" aria-hidden="true" />
      </span>
    </Link>
  );
}

export interface CatalogSegmentTabsProps {
  activeTab: 'shop' | 'fixed';
  shopTo: string;
  fixedTo: string;
  fixedCount?: number;
  className?: string;
}

/**
 * Segmented navigation strip keeping Normal deals and Fixed Store strictly separate
 * while making switching instant on mobile and desktop.
 */
export function CatalogSegmentTabs({
  activeTab,
  shopTo,
  fixedTo,
  fixedCount,
  className = '',
}: CatalogSegmentTabsProps) {
  return (
    <nav
      aria-label="Catalog sections"
      className={`sv-filter-strip ${className}`.trim()}
    >
      <Link
        to={shopTo}
        aria-current={activeTab === 'shop' ? 'page' : undefined}
        className={`sv-catalog-seg-tab ${
          activeTab === 'shop' ? 'sv-catalog-seg-tab--active' : ''
        }`.trim()}
      >
        <Store className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Shop Deals</span>
      </Link>
      <Link
        to={fixedTo}
        aria-current={activeTab === 'fixed' ? 'page' : undefined}
        className={`sv-catalog-seg-tab ${
          activeTab === 'fixed' ? 'sv-catalog-seg-tab--active' : ''
        }`.trim()}
      >
        <Target className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Fixed Store (Request Price)</span>
        {typeof fixedCount === 'number' && fixedCount > 0 && (
          <span className="sv-catalog-seg-count tabular-nums">{fixedCount}</span>
        )}
      </Link>
    </nav>
  );
}
