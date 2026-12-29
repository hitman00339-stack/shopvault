import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Gift,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { Card, EmptyState, Skeleton } from '../../../components/ui';
import { fetchPublicCampaign } from '../../../lib/referralApi';
import { ReferralPublicShell, ReferralStepChips } from './ReferralSharedChrome';

export function ReferralLandingPage() {
  const navigate = useNavigate();
  const shouldReduceMotion = useReducedMotion();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['referral', 'public-campaign'],
    queryFn: () => fetchPublicCampaign(),
    staleTime: 60_000,
  });

  const campaign = data?.campaign ?? null;
  const enterAnim = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 } };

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
          action={{ label: 'Go to Dashboard', onClick: () => navigate('/referral/dashboard') }}
        />
      ) : (
        <>
          {/* Luminous Hero */}
          <motion.section
            {...enterAnim}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
            className="rf-stage relative"
          >
            <div className="rf-glow-aura" aria-hidden="true" />
            <div className="rf-glow-card-wrap">
              <div className="rf-glow-card p-5 sm:p-10 flex flex-col gap-5">
                <span className="sv-chip rf-shimmer-badge self-start font-semibold inline-flex items-center gap-1.5 px-4 py-1.5 tabular-nums">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>TARGET: {campaign.targetReferrals} ELIGIBLE REFERRALS</span>
                </span>
                <h1 className="sv-display rf-shimmer-text m-0">{campaign.heroHeadline}</h1>
                <p className="sv-body text-ink-secondary m-0 max-w-2xl leading-relaxed">
                  {campaign.heroSubtitle}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    to="/referral/register"
                    className="rf-glow-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-12 px-6 rounded-[var(--r-md)] sv-body font-semibold no-underline"
                  >
                    <span>Participate Now</span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </Link>
                  {campaign.whatsappChannelUrl && (
                    <a
                      href={campaign.whatsappChannelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-12 px-5 rounded-[var(--r-md)] border border-line bg-surface text-ink sv-label font-semibold no-underline rf-card-glow-hover"
                    >
                      <MessageCircle className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      <span>Open WhatsApp Channel</span>
                      <ExternalLink className="w-3.5 h-3.5 text-ink-tertiary shrink-0" aria-hidden="true" />
                    </a>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-3 border-t border-line">
                  <span className="sv-label text-ink-secondary inline-flex items-center gap-2 tabular-nums">
                    <Users className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                    {campaign.targetReferrals} eligible referrals required
                  </span>
                  <span className="sv-label text-ink-secondary inline-flex items-center gap-2 tabular-nums">
                    <ShieldCheck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                    {campaign.retentionDays}-day retention review
                  </span>
                  <span className="sv-label text-ink-secondary inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                    Manual admin approval before dispatch
                  </span>
                </div>
              </div>
            </div>
          </motion.section>

          {/* 4-Step Progress Chips */}
          <ReferralStepChips activeStep={1} />

          {/* How It Works */}
          <section className="flex flex-col gap-4">
            <h2 className="sv-h1 text-ink m-0">How it works</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  step: '01',
                  title: 'Register & Verify OTP',
                  desc: 'Sign up with your name and secure 10-digit SMS OTP to get your unique link.',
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
                <div
                  key={item.step}
                  className="rf-glass-card rf-card-glow-hover p-5 flex flex-col gap-2 min-w-0"
                >
                  <span className="sv-micro font-bold text-accent">{item.step}</span>
                  <h3 className="sv-h2 text-ink m-0">{item.title}</h3>
                  <p className="sv-label text-ink-secondary m-0 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Reward Products */}
          {campaign.products.length > 0 && (
            <section className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="sv-h1 text-ink m-0">Reward Showcase</h2>
                <Link
                  to="/referral/rewards"
                  className="sv-label text-accent font-semibold no-underline min-h-11 inline-flex items-center"
                >
                  View all rewards
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {campaign.products.map((prod) => (
                  <div
                    key={prod.id}
                    className="rf-glass-card rf-card-glow-hover overflow-hidden flex flex-col min-w-0"
                  >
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
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Campaign Description */}
          {campaign.description && (
            <section className="rf-glass-card p-5 sm:p-6 flex flex-col gap-2">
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
              <div className="rf-glass-card px-5">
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
                        <span className="sv-body font-semibold min-w-0">{faq.question}</span>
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

          {/* Rules / Privacy / Bottom CTA */}
          <section className="rf-glass-card p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1 max-w-xl min-w-0">
              <h2 className="sv-h2 text-ink m-0">Ready to start inviting?</h2>
              <p className="sv-label text-ink-secondary m-0 leading-relaxed">
                Duplicate phone numbers and self-referrals are blocked automatically.
                {campaign.supportContact ? ` Support: ${campaign.supportContact}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                to="/referral/terms"
                className="inline-flex items-center justify-center min-h-12 px-5 rounded-[var(--r-md)] border border-line bg-surface text-ink sv-label font-semibold no-underline rf-card-glow-hover"
              >
                Read Rules
              </Link>
              <Link
                to="/referral/register"
                className="rf-glow-btn inline-flex items-center justify-center gap-2 min-h-12 px-5 rounded-[var(--r-md)] sv-label font-semibold no-underline whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>New Member — Start Now</span>
              </Link>
            </div>
          </section>
        </>
      )}
    </ReferralPublicShell>
  );
}
