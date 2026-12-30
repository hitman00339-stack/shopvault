import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Gift,
  MessageCircle,
  Phone,
  ShieldCheck,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import { Card, EmptyState, Input, Skeleton } from '../../../components/ui';
import { SERVER_RETRY_EVENT } from '../../../lib/apiClient';
import {
  clearStoredAttribution,
  fetchPublicCampaign,
  getReferralSessionToken,
  getStoredAttribution,
  registerReferralParticipant,
  saveReferralSessionToken,
} from '../../../lib/referralApi';
import { interpolate, useReferralI18n } from '../i18n';
import { ReferralPublicShell, ReferralStepChips } from './ReferralSharedChrome';

function ReferralLandingBody() {
  const navigate = useNavigate();
  const { t } = useReferralI18n();
  const shouldReduceMotion = useReducedMotion();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const hasSession = Boolean(getReferralSessionToken());
  const attribution = getStoredAttribution();

  useEffect(() => {
    const onRetry = () => setWakingUp(true);
    window.addEventListener(SERVER_RETRY_EVENT, onRetry);
    return () => window.removeEventListener(SERVER_RETRY_EVENT, onRetry);
  }, []);

  const handleQuickRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanedPhone = phone.trim();
    const digitsCount = cleanedPhone.replace(/\D/g, '').length;
    if (fullName.trim().length < 2) {
      setErrorMsg(t.register.errName);
      return;
    }
    if (digitsCount < 8 || digitsCount > 15) {
      setErrorMsg(t.register.errMobile);
      return;
    }
    if (!consentAccepted) {
      setErrorMsg(t.register.errConsent);
      return;
    }
    setBusy(true);
    try {
      const reg = await registerReferralParticipant({
        fullName: fullName.trim(),
        phone: cleanedPhone,
        whatsappNumber: cleanedPhone,
        consentAccepted: true,
        attributionToken: attribution.token,
        referralCode: attribution.code,
      });
      saveReferralSessionToken(reg.sessionToken);
      clearStoredAttribution();
      navigate('/referral/dashboard', { replace: true });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Registration could not be completed.',
      );
    } finally {
      setBusy(false);
      setWakingUp(false);
    }
  };

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['referral', 'public-campaign'],
    queryFn: () => fetchPublicCampaign(),
    staleTime: 60_000,
  });

  const campaign = data?.campaign ?? null;
  const enterAnim = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 14, scale: 0.98 }, animate: { opacity: 1, y: 0, scale: 1 } };

  if (isLoading) {
    return (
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
    );
  }

  if (isError) {
    return (
      <div className="rf-glass-card p-6 sm:p-10">
        <EmptyState
          title={t.landing.loadErrorTitle}
          description={t.landing.loadErrorDesc}
          action={{ label: t.landing.retry, onClick: () => void refetch() }}
        />
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="rf-glass-card p-6 sm:p-10">
        <EmptyState
          title={t.landing.emptyTitle}
          description={t.landing.emptyDesc}
          action={{ label: t.landing.goDashboard, onClick: () => navigate('/referral/dashboard') }}
        />
      </div>
    );
  }

  const steps = [
    { step: '01', title: t.landing.how1Title, desc: t.landing.how1Desc, Icon: Sparkles },
    { step: '02', title: t.landing.how2Title, desc: t.landing.how2Desc, Icon: MessageCircle },
    {
      step: '03',
      title: t.landing.how3Title,
      desc: interpolate(t.landing.how3Desc, { count: campaign.targetReferrals }),
      Icon: Users,
    },
    {
      step: '04',
      title: t.landing.how4Title,
      desc: t.landing.how4Desc,
      Icon: Gift,
    },
  ];

  return (
    <>
      {/* FamPay Vibrant Hero */}
      <motion.section
        {...enterAnim}
        transition={{ type: 'spring', stiffness: 280, damping: 24 }}
        className="rf-stage relative"
      >
        <div className="rf-glow-aura" aria-hidden="true" />
        <div className="rf-glow-card-wrap">
          <div className="rf-glow-card p-5 sm:p-10 flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="sv-chip rf-shimmer-badge font-bold inline-flex items-center gap-1.5 px-4 py-1.5 tabular-nums">
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{interpolate(t.landing.targetBadge, { count: campaign.targetReferrals })}</span>
              </span>
              <span className="rf-sticker rf-sticker--amber" aria-hidden="true">
                <Gift className="w-5 h-5" />
              </span>
            </div>

            <h1 className="rf-hero-title rf-shimmer-text m-0">{campaign.heroHeadline}</h1>
            <p className="sv-body text-ink-secondary m-0 max-w-2xl leading-relaxed">
              {campaign.heroSubtitle}
            </p>

            {/* Clean inline no-OTP registration right on /referral */}
            {hasSession ? (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to="/referral/dashboard"
                  className="rf-glow-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-12 px-6 rounded-[var(--r-md)] sv-body font-bold no-underline"
                >
                  <span>{t.chrome.navDashboard}</span>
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
                    <span>{t.landing.openChannel}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-ink-tertiary shrink-0" aria-hidden="true" />
                  </a>
                )}
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleQuickRegister(e)}
                noValidate
                className="rf-glow-inputs w-full max-w-xl flex flex-col gap-3.5 pt-2"
              >
                <span className="sv-micro text-accent font-bold uppercase tracking-wide">
                  {t.register.smsBadge}
                </span>

                {attribution.code && (
                  <div className="rf-referrer-banner p-3 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                    <span className="sv-label text-ink break-words">
                      {t.register.inviteAttached} <strong>{attribution.code}</strong>
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label={t.register.fullNameLabel}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={t.register.fullNamePlaceholder}
                    autoComplete="name"
                    leftIcon={<User className="w-4 h-4" aria-hidden="true" />}
                    required
                  />
                  <Input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    label="WhatsApp Number"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="9876543210 or +63..."
                    leftIcon={<Phone className="w-4 h-4" aria-hidden="true" />}
                    required
                  />
                </div>

                <label className="flex items-start gap-2.5 cursor-pointer min-h-11">
                  <input
                    type="checkbox"
                    checked={consentAccepted}
                    onChange={(e) => setConsentAccepted(e.target.checked)}
                    className="mt-0.5 w-5 h-5 shrink-0 accent-accent"
                  />
                  <span className="sv-micro text-ink-secondary leading-relaxed">
                    {t.register.consentPrefix}{' '}
                    <Link to="/referral/terms" className="text-accent underline">
                      {t.register.consentLink}
                    </Link>
                    {t.register.consentSuffix}
                  </span>
                </label>

                {wakingUp && busy && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="rf-wake-banner p-2.5 flex items-center justify-center gap-2 sv-micro text-center"
                  >
                    <span className="sv-spinner shrink-0" aria-hidden="true" />
                    <span>{t.register.wakingUpBanner}</span>
                  </div>
                )}

                {errorMsg && (
                  <p role="alert" className="sv-label text-danger m-0">
                    {errorMsg}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  <motion.button
                    type="submit"
                    disabled={busy}
                    whileTap={shouldReduceMotion || busy ? undefined : { scale: 0.96 }}
                    className="rf-glow-btn w-full sm:w-auto flex-1 inline-flex items-center justify-center gap-2 min-h-12 px-6 rounded-[var(--r-md)] sv-body font-bold cursor-pointer"
                  >
                    <span>{busy ? 'Opening Dashboard…' : 'Continue to Dashboard'}</span>
                    {!busy && <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />}
                  </motion.button>

                  <Link
                    to="/referral/register?mode=login"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-12 px-5 rounded-[var(--r-md)] border border-line bg-surface text-ink sv-label font-semibold no-underline rf-card-glow-hover"
                  >
                    <span>Returning Sign In</span>
                  </Link>
                </div>
              </form>
            )}

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-3 border-t border-line">
              <span className="sv-label text-ink-secondary inline-flex items-center gap-2 tabular-nums">
                <Users className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                {interpolate(t.landing.reqReferrals, { count: campaign.targetReferrals })}
              </span>
              <span className="sv-label text-ink-secondary inline-flex items-center gap-2 tabular-nums">
                <ShieldCheck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                {t.landing.retentionReview}
              </span>
              <span className="sv-label text-ink-secondary inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                {t.landing.manualApproval}
              </span>
            </div>
          </div>
        </div>
      </motion.section>

      {/* 4-Step Progress Chips */}
      <ReferralStepChips activeStep={1} />

      {/* How It Works */}
      <section className="flex flex-col gap-4">
        <h2 className="sv-h1 text-ink m-0">{t.landing.howItWorks}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {steps.map((item, idx) => (
            <motion.div
              key={item.step}
              initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: shouldReduceMotion ? 0 : idx * 0.05, type: 'spring', stiffness: 300, damping: 24 }}
              whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
              className="rf-glass-card rf-card-glow-hover p-5 flex flex-col gap-3 min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <span className={idx % 2 === 1 ? 'rf-sticker rf-sticker--amber' : 'rf-sticker'}>
                  <item.Icon className="w-4 h-4" aria-hidden="true" />
                </span>
                <span className="sv-chip sv-chip--neutral font-bold tabular-nums">{item.step}</span>
              </div>
              <h3 className="sv-h2 text-ink m-0">{item.title}</h3>
              <p className="sv-label text-ink-secondary m-0 leading-relaxed">{item.desc}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Reward Showcase */}
      {campaign.products.length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="sv-h1 text-ink m-0">{t.landing.rewardShowcase}</h2>
            <Link
              to="/referral/rewards"
              className="sv-label text-accent font-bold no-underline min-h-11 inline-flex items-center"
            >
              {t.landing.viewAllRewards}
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
                <div className="p-4 flex flex-col gap-2 flex-1">
                  <h3 className="sv-h2 text-ink m-0">{prod.title}</h3>
                  {prod.description && (
                    <p className="sv-label text-ink-secondary m-0 leading-relaxed">
                      {prod.description}
                    </p>
                  )}
                  <span className="sv-chip rf-shimmer-badge self-start mt-auto font-semibold tabular-nums">
                    {interpolate(t.landing.stockLabel, { stock: prod.stock })}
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
          <h2 className="sv-h2 text-ink m-0">
            {t.landing.aboutPrefix} {campaign.title}
          </h2>
          <p className="sv-body text-ink-secondary m-0 whitespace-pre-line leading-relaxed">
            {campaign.description}
          </p>
        </section>
      )}

      {/* FAQ */}
      {campaign.faq.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="sv-h1 text-ink m-0">{t.landing.faqTitle}</h2>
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
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                        transition={{ duration: 0.22 }}
                        className="overflow-hidden"
                      >
                        <p className="sv-label text-ink-secondary pb-4 m-0 leading-relaxed">
                          {faq.answer}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Bottom CTA Card */}
      <section className="rf-glass-card p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1 max-w-xl min-w-0">
          <h2 className="sv-h2 text-ink m-0">{t.landing.readyTitle}</h2>
          <p className="sv-label text-ink-secondary m-0 leading-relaxed">
            {t.landing.readyDesc}
            {campaign.supportContact ? ` ${t.landing.supportPrefix} ${campaign.supportContact}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            to="/referral/terms"
            className="inline-flex items-center justify-center min-h-12 px-5 rounded-[var(--r-md)] border border-line bg-surface text-ink sv-label font-semibold no-underline rf-card-glow-hover"
          >
            {t.landing.readRules}
          </Link>
          <Link
            to="/referral/register"
            className="rf-glow-btn inline-flex items-center justify-center gap-2 min-h-12 px-5 rounded-[var(--r-md)] sv-label font-bold no-underline whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t.landing.newMemberCta}</span>
          </Link>
        </div>
      </section>

      {/* Mobile Sticky Bottom CTA */}
      <div className="sm:hidden rf-sticky-spacer" aria-hidden="true" />
      <div className="sm:hidden rf-sticky-bar">
        <Link
          to="/referral/register"
          className="rf-glow-btn w-full inline-flex items-center justify-center gap-2 min-h-12 px-5 rounded-[var(--r-md)] sv-body font-bold no-underline"
        >
          <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t.landing.participateCta}</span>
          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
        </Link>
      </div>
    </>
  );
}

export function ReferralLandingPage() {
  return (
    <ReferralPublicShell>
      <ReferralLandingBody />
    </ReferralPublicShell>
  );
}
