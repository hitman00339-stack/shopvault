import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Clock,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  Avatar,
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Skeleton,
} from '../../components/ui';
import { ALL_DEALS_BY_ID } from '../../data/deals';

type SectionKey = 'description' | 'terms' | 'timeline';

export function DealDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [claimed, setClaimed] = useState(false);
  const [scrollRatio, setScrollRatio] = useState(0);
  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
  const profileBtnRef = useRef<HTMLButtonElement>(null);

  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    description: true,
    terms: false,
    timeline: false,
  });

  const deal = id ? ALL_DEALS_BY_ID[id] : undefined;

  useEffect(() => {
    setLoading(true);
    setClaimed(false);
    const timer = window.setTimeout(() => {
      setLoading(false);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [id]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setScrollRatio(0);
      return;
    }

    const handleScroll = () => {
      const maxScroll = Math.max(
        document.documentElement.scrollHeight - window.innerHeight,
        1,
      );
      const ratio = Math.min(Math.max(window.scrollY / maxScroll, 0), 1);
      setScrollRatio(Number(ratio.toFixed(3)));
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const toggleSection = (key: SectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <AppShell variant="user" title={deal ? deal.title : 'Deal Detail'}>
      {loading ? (
        <div
          className="flex flex-col gap-6"
          aria-busy="true"
          aria-label="Loading deal details"
        >
          <Skeleton variant="card" />
          <Skeleton variant="heading" />
          <Skeleton variant="text" />
          <Skeleton variant="text" />
        </div>
      ) : !deal ? (
        <div className="flex flex-col gap-6">
          <header className="flex flex-col gap-2">
            <h1 className="sv-h1 text-ink">Deal unavailable</h1>
            <p className="sv-body text-ink-secondary m-0">
              We could not locate the requested listing.
            </p>
          </header>
          <EmptyState
            title="Deal not found"
            description="This deal may have expired, settled, or been removed from active escrow listings."
            action={{
              label: 'Back to Discover',
              onClick: () => navigate('/user/discover'),
            }}
          />
        </div>
      ) : (
        <>
          <div className="sv-detail-content flex flex-col gap-6">
            <div>
              <Link
                to="/user/discover"
                className="sv-btn sv-btn--ghost inline-flex items-center gap-2 px-0"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Back to Discover</span>
              </Link>
            </div>

            {/* Full-width Hero Image with subtle -8% scroll parallax */}
            <div
              className="sv-detail-hero"
              style={{ '--scroll-ratio': scrollRatio } as CSSProperties}
            >
              <img src={deal.image} alt={deal.title} />
            </div>

            {/* Deal Header & Counterparty */}
            <header className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone={claimed ? 'success' : 'info'}>
                    {claimed ? 'Claimed' : deal.category}
                  </Chip>
                  <Chip tone="warning" pulse={!claimed}>
                    {deal.urgencyLabel}
                  </Chip>
                </div>
                <span className="sv-label text-ink-secondary">{deal.location}</span>
              </div>

              <h1 className="sv-h1 text-ink">{deal.title}</h1>

              {/* Trust Strip */}
              <div className="sv-trust-strip" aria-label="Deal protections">
                <Chip tone="neutral" className="sv-trust-chip">
                  <ShieldCheck className="w-4 h-4 text-accent" aria-hidden="true" />
                  <span>Mediator-backed</span>
                </Chip>
                <Chip tone="neutral" className="sv-trust-chip">
                  <Lock className="w-4 h-4 text-accent" aria-hidden="true" />
                  <span>Escrow protected</span>
                </Chip>
                <Chip tone="neutral" className="sv-trust-chip">
                  <Clock className="w-4 h-4 text-accent" aria-hidden="true" />
                  <span>Cancel window 24h</span>
                </Chip>
              </div>

              {/* Counterparty Block */}
              <Card className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar name={deal.counterparty.name} size="md" />
                  <div className="flex flex-col min-w-0">
                    <span className="sv-body font-medium text-ink truncate">
                      {deal.counterparty.name}
                    </span>
                    <span className="sv-label text-ink-secondary truncate">
                      Member since 2024 · Rating {deal.counterparty.rating}
                    </span>
                  </div>
                </div>
                <Button
                  ref={profileBtnRef}
                  variant="ghost"
                  size="sm"
                  onClick={() => setProfileSheetOpen(true)}
                >
                  View profile
                </Button>
              </Card>
            </header>

            {/* Expandable Sections: Description, Terms, Timeline */}
            <section aria-label="Deal specifications" className="flex flex-col gap-3">
              {/* Description */}
              <Card className="p-0 overflow-hidden">
                <button
                  type="button"
                  aria-expanded={openSections.description}
                  aria-controls="section-description"
                  onClick={() => toggleSection('description')}
                  className="w-full min-h-11 px-5 py-4 flex items-center justify-between gap-3 bg-transparent border-none text-ink cursor-pointer text-left"
                >
                  <span className="sv-h2">Description</span>
                  <ChevronDown
                    className={`w-5 h-5 text-ink-secondary sv-accordion-chevron ${
                      openSections.description ? 'sv-accordion-chevron--open' : ''
                    }`.trim()}
                    aria-hidden="true"
                  />
                </button>
                <div
                  id="section-description"
                  className={`sv-accordion-panel ${
                    openSections.description ? 'sv-accordion-panel--open' : ''
                  }`.trim()}
                >
                  <p className="sv-body text-ink-secondary px-5 pb-5 m-0">
                    {deal.description}
                  </p>
                </div>
              </Card>

              {/* Terms */}
              <Card className="p-0 overflow-hidden">
                <button
                  type="button"
                  aria-expanded={openSections.terms}
                  aria-controls="section-terms"
                  onClick={() => toggleSection('terms')}
                  className="w-full min-h-11 px-5 py-4 flex items-center justify-between gap-3 bg-transparent border-none text-ink cursor-pointer text-left"
                >
                  <span className="sv-h2">Escrow Terms</span>
                  <ChevronDown
                    className={`w-5 h-5 text-ink-secondary sv-accordion-chevron ${
                      openSections.terms ? 'sv-accordion-chevron--open' : ''
                    }`.trim()}
                    aria-hidden="true"
                  />
                </button>
                <div
                  id="section-terms"
                  className={`sv-accordion-panel ${
                    openSections.terms ? 'sv-accordion-panel--open' : ''
                  }`.trim()}
                >
                  <ul className="px-5 pb-5 m-0 flex flex-col gap-2 list-disc pl-8 text-ink-secondary sv-body">
                    {deal.terms.map((term) => (
                      <li key={term}>{term}</li>
                    ))}
                  </ul>
                </div>
              </Card>

              {/* Timeline */}
              <Card className="p-0 overflow-hidden">
                <button
                  type="button"
                  aria-expanded={openSections.timeline}
                  aria-controls="section-timeline"
                  onClick={() => toggleSection('timeline')}
                  className="w-full min-h-11 px-5 py-4 flex items-center justify-between gap-3 bg-transparent border-none text-ink cursor-pointer text-left"
                >
                  <span className="sv-h2">Verification Timeline</span>
                  <ChevronDown
                    className={`w-5 h-5 text-ink-secondary sv-accordion-chevron ${
                      openSections.timeline ? 'sv-accordion-chevron--open' : ''
                    }`.trim()}
                    aria-hidden="true"
                  />
                </button>
                <div
                  id="section-timeline"
                  className={`sv-accordion-panel ${
                    openSections.timeline ? 'sv-accordion-panel--open' : ''
                  }`.trim()}
                >
                  <div className="px-5 pb-5 flex flex-col gap-3">
                    {deal.timeline.map((step) => (
                      <div
                        key={step.label}
                        className="flex flex-col gap-1 border-l border-line pl-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="sv-label text-ink">{step.label}</span>
                          <span className="sv-micro text-ink-tertiary">
                            {step.timestamp}
                          </span>
                        </div>
                        <span className="sv-body text-ink-secondary">
                          {step.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </Card>
            </section>
          </div>

          {/* Floating Glass Bottom Price Bar */}
          <div
            className="sv-floating-cta-bar sv-glass"
            role="region"
            aria-label="Deal purchase summary"
          >
            <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
              <div className="flex flex-col min-w-0">
                <div className="sv-price-enter flex items-baseline gap-2">
                  <span className="sv-h1 text-ink">{deal.price}</span>
                  <span className="sv-label text-ink-tertiary line-through">
                    {deal.originalPrice}
                  </span>
                </div>
                {claimed ? (
                  <span className="sv-label text-success inline-flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    Escrow reservation active
                  </span>
                ) : (
                  <Link
                    to={`/user/thread/${deal.id}`}
                    className="sv-label text-ink-secondary no-underline sv-tap-link"
                  >
                    Message mediator
                  </Link>
                )}
              </div>

              <div className="shrink-0">
                {claimed ? (
                  <Button
                    variant="ghost"
                    className="rounded-full"
                    onClick={() => navigate('/user/deals')}
                  >
                    View in My Deals
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    leadingDot
                    className="rounded-full"
                    onClick={() => setClaimed(true)}
                  >
                    Claim Deal
                  </Button>
                )}
              </div>
            </div>
          </div>

          <BottomSheet
            open={profileSheetOpen}
            onClose={() => setProfileSheetOpen(false)}
            title={deal.counterparty.name}
            triggerRef={profileBtnRef}
          >
            <div className="flex flex-col gap-4">
              <p className="sv-body text-ink-secondary m-0">
                Profile coming soon. Full member verification history and escrow
                metrics will appear here.
              </p>
              <Button
                variant="primary"
                fullWidth
                onClick={() => {
                  setProfileSheetOpen(false);
                  navigate(`/user/thread/${deal.id}`);
                }}
              >
                Message mediator
              </Button>
            </div>
          </BottomSheet>
        </>
      )}
    </AppShell>
  );
}
