import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Gift,
  MessageCircle,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Button, Card, EmptyState, Skeleton } from '../../../components/ui';
import { fetchPublicCampaign } from '../../../lib/referralApi';
import { ReferralPublicShell } from './ReferralSharedChrome';

export function ReferralLandingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['referral', 'public-campaign'],
    queryFn: () => fetchPublicCampaign(),
    staleTime: 60_000,
  });

  const campaign = data?.campaign ?? null;

  return (
    <ReferralPublicShell>
      {isLoading ? (
        <div className="flex flex-col gap-6" aria-busy="true">
          <Skeleton variant="heading" className="w-2/3 h-12" />
          <Skeleton variant="text" className="w-1/2" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[0, 1, 2].map((idx) => (
              <Card key={idx} className="p-4 flex flex-col gap-3">
                <Skeleton variant="card" />
                <Skeleton variant="heading" />
              </Card>
            ))}
          </div>
        </div>
      ) : isError ? (
        <EmptyState
          title="Could not load referral campaign"
          description="Check your connection and try again."
          action={{ label: 'Retry', onClick: () => void refetch() }}
        />
      ) : !campaign ? (
        <EmptyState
          title="No active referral campaign right now"
          description="Check back soon once the administrator launches the next WhatsApp referral campaign."
          action={{ label: 'Go to Dashboard', onClick: () => { window.location.href = '/referral/dashboard'; } }}
        />
      ) : (
        <>
          {/* Hero */}
          <section className="rf-card-surface p-6 sm:p-10 flex flex-col gap-5 sv-page-enter">
            <span className="sv-chip sv-chip--success self-start font-semibold">
              TARGET: {campaign.targetReferrals} ELIGIBLE REFERRALS
            </span>
            <h1 className="sv-display text-ink m-0">{campaign.heroHeadline}</h1>
            <p className="sv-body text-ink-secondary m-0 max-w-2xl leading-relaxed">
              {campaign.heroSubtitle}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/referral/register"
                className="inline-flex items-center justify-center gap-2 min-h-12 px-6 rounded-[var(--r-md)] bg-accent text-white sv-body font-semibold no-underline"
              >
                <span>PARTICIPATE NOW</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              {campaign.whatsappChannelUrl && (
                <a
                  href={campaign.whatsappChannelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 min-h-12 px-5 rounded-[var(--r-md)] border border-line bg-surface text-ink sv-label font-semibold no-underline"
                >
                  <MessageCircle className="w-4 h-4 text-accent" aria-hidden="true" />
                  <span>Open WhatsApp Channel</span>
                  <ExternalLink className="w-3.5 h-3.5 text-ink-tertiary" aria-hidden="true" />
                </a>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 border-t border-line">
              <span className="sv-label text-ink-secondary inline-flex items-center gap-2 tabular-nums">
                <Users className="w-4 h-4 text-accent" aria-hidden="true" />
                {campaign.targetReferrals} eligible referrals required
              </span>
              <span className="sv-label text-ink-secondary inline-flex items-center gap-2 tabular-nums">
                <ShieldCheck className="w-4 h-4 text-accent" aria-hidden="true" />
                {campaign.retentionDays}-day retention review
              </span>
              <span className="sv-label text-ink-secondary inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-accent" aria-hidden="true" />
                Manual admin approval before dispatch
              </span>
            </div>
          </section>

          {/* How It Works */}
          <section className="flex flex-col gap-4">
            <h2 className="sv-h1 text-ink m-0">How it works</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  step: '01',
                  title: 'Register & Verify OTP',
                  desc: 'Sign up with your name, mobile number, and email verification code to get your unique link.',
                },
                {
                  step: '02',
                  title: 'Join Channel & Send Code',
                  desc: 'Follow the WhatsApp Channel and send your unique code (e.g. JOIN QTR-82941) so we mark your contact verified.',
                },
                {
                  step: '03',
                  title: 'Invite Genuine Friends',
                  desc: `Share your personal link. Only first-time valid registrations count toward your ${campaign.targetReferrals} goal.`,
                },
                {
                  step: '04',
                  title: `${campaign.retentionDays}-Day Review & Reward`,
                  desc: 'Eligible referrals pass fraud checks, the retention period, and manual admin approval before reward dispatch.',
                },
              ].map((item) => (
                <Card key={item.step} className="p-5 flex flex-col gap-2">
                  <span className="sv-micro font-bold text-accent">{item.step}</span>
                  <h3 className="sv-h2 text-ink m-0">{item.title}</h3>
                  <p className="sv-label text-ink-secondary m-0 leading-relaxed">{item.desc}</p>
                </Card>
              ))}
            </div>
          </section>

          {/* Reward Products */}
          {campaign.products.length > 0 && (
            <section className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="sv-h1 text-ink m-0">Reward Showcase</h2>
                <Link to="/referral/rewards" className="sv-label text-accent no-underline min-h-11 inline-flex items-center">
                  View all rewards
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {campaign.products.map((prod) => (
                  <Card key={prod.id} className="overflow-hidden flex flex-col">
                    {prod.imageUrl ? (
                      <img
                        src={prod.imageUrl}
                        alt={prod.title}
                        className="w-full aspect-[4/3] object-cover bg-canvas border-b border-line"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full aspect-[4/3] bg-canvas border-b border-line flex items-center justify-center">
                        <Gift className="w-10 h-10 text-ink-tertiary" aria-hidden="true" />
                      </div>
                    )}
                    <div className="p-4 flex flex-col gap-1.5 flex-1">
                      <h3 className="sv-h2 text-ink m-0">{prod.title}</h3>
                      {prod.description && (
                        <p className="sv-label text-ink-secondary m-0 leading-relaxed">
                          {prod.description}
                        </p>
                      )}
                      <span className="sv-chip sv-chip--neutral self-start mt-auto tabular-nums">
                        Stock: {prod.stock}
                      </span>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {/* Campaign Description */}
          {campaign.description && (
            <section className="rf-card-surface p-6 flex flex-col gap-2">
              <h2 className="sv-h2 text-ink m-0">About {campaign.title}</h2>
              <p className="sv-body text-ink-secondary m-0 whitespace-pre-line leading-relaxed">
                {campaign.description}
              </p>
            </section>
          )}

          {/* FAQ */}
          {campaign.faq.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="sv-h1 text-ink m-0">Frequently Asked Questions</h2>
              <div className="rf-card-surface px-5">
                {campaign.faq.map((faq, idx) => {
                  const isOpen = openFaq === idx;
                  return (
                    <div key={idx} className="rf-faq-item">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaq(isOpen ? null : idx)}
                        className="w-full py-4 min-h-12 flex items-center justify-between gap-3 text-left bg-transparent border-0 cursor-pointer text-ink"
                      >
                        <span className="sv-body font-semibold">{faq.question}</span>
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />
                        )}
                      </button>
                      {isOpen && (
                        <p className="sv-label text-ink-secondary pb-4 m-0 leading-relaxed">
                          {faq.answer}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Rules / Privacy / Contact CTA */}
          <section className="rf-card-surface p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1 max-w-xl">
              <h2 className="sv-h2 text-ink m-0">Ready to start inviting?</h2>
              <p className="sv-label text-ink-secondary m-0">
                Duplicate phone numbers and self-referrals are blocked automatically.
                {campaign.supportContact ? ` Support: ${campaign.supportContact}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="secondary"
                onClick={() => { window.location.href = '/referral/terms'; }}
              >
                Read Rules
              </Button>
              <Link
                to="/referral/register"
                className="inline-flex items-center justify-center min-h-11 px-5 rounded-[var(--r-md)] bg-accent text-white sv-label font-semibold no-underline"
              >
                Register Now
              </Link>
            </div>
          </section>
        </>
      )}
    </ReferralPublicShell>
  );
}
