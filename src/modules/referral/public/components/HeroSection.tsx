import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Gift, MessageCircle, ShieldCheck, Zap } from 'lucide-react';
import { buildFadeUpContainer, buildFadeUpItem, useIsDesktopHover } from '../referralMotion';

export interface HeroShowcaseReward {
  id: string;
  title: string;
  description?: string | null;
  imageUrl?: string | null;
  requiredEligible?: number | null;
}

export interface HeroSectionProps {
  hasSession: boolean;
  onStartNow: () => void;
  onReturning: () => void;
  onGoDashboard: () => void;
  featuredReward?: HeroShowcaseReward | null;
  targetReferrals?: number;
}

export function HeroSection({
  hasSession,
  onStartNow,
  onReturning,
  onGoDashboard,
  featuredReward,
  targetReferrals = 20,
}: HeroSectionProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const canHover = useIsDesktopHover();
  const container = buildFadeUpContainer(reduceMotion, 0.06);
  const item = buildFadeUpItem(reduceMotion);
  const [imgFailed, setImgFailed] = useState(false);

  const rawImageUrl = featuredReward?.imageUrl?.trim() || '';
  const hasValidUrl =
    /^https?:\/\/\S+$/i.test(rawImageUrl) || /^\/\S+/.test(rawImageUrl);
  const showImage = hasValidUrl && !imgFailed;

  useEffect(() => {
    setImgFailed(false);
  }, [rawImageUrl]);

  const badgeCount = featuredReward?.requiredEligible || targetReferrals || 20;
  const displayTitle = featuredReward?.title?.trim() || 'Rewards Coming Soon';
  const displayDesc = featuredReward?.description?.trim() || null;

  const benefits = [
    { label: 'Instant', Icon: Zap },
    { label: 'No OTP', Icon: ShieldCheck },
    { label: 'Rewards', Icon: Gift },
  ];

  return (
    <div className="rf-hero-stage rf-hero-stage--overlap">
      <motion.section
        variants={container}
        initial="hidden"
        animate="show"
        className="rf-hero"
      >
        <div className="rf-hero-grid">
          <div className="rf-hero-copy">
            <motion.span variants={item} className="rf-hero-chip">
              <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>No OTP • Verify on WhatsApp</span>
            </motion.span>

            <motion.div variants={item} className="flex flex-col gap-2">
              <h1 className="rf-hero-title">
                Invite {targetReferrals} friends. Win rewards.
              </h1>
              <p className="rf-hero-subtitle">Fast. Instant verification.</p>
            </motion.div>

            <motion.div
              variants={item}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
            >
              {hasSession ? (
                <motion.button
                  type="button"
                  whileTap={reduceMotion ? undefined : { scale: 0.96 }}
                  whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
                  onClick={onGoDashboard}
                  className="rf-hero-btn-primary w-full sm:w-auto"
                >
                  <span>Open Dashboard</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </motion.button>
              ) : (
                <>
                  <motion.button
                    type="button"
                    whileTap={reduceMotion ? undefined : { scale: 0.96 }}
                    whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
                    onClick={onStartNow}
                    className="rf-hero-btn-primary w-full sm:w-auto"
                  >
                    <span>Start Now</span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={reduceMotion ? undefined : { scale: 0.96 }}
                    whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
                    onClick={onReturning}
                    className="rf-hero-btn-ghost w-full sm:w-auto"
                  >
                    <span>Returning? Sign in</span>
                  </motion.button>
                </>
              )}
            </motion.div>

            <motion.div variants={item} className="rf-benefit-row">
              {benefits.map(({ label, Icon }) => (
                <span key={label} className="rf-benefit-chip">
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </span>
              ))}
            </motion.div>
          </div>

          <motion.aside
            variants={item}
            aria-label="Featured campaign reward"
            className="rf-showcase-card"
          >
            <div className="rf-showcase-media">
              {showImage ? (
                <img
                  src={rawImageUrl}
                  alt={displayTitle}
                  loading="lazy"
                  onError={() => setImgFailed(true)}
                  className="rf-showcase-img"
                />
              ) : (
                <div className="rf-showcase-fallback">
                  <span className="rf-showcase-monogram" aria-hidden="true">
                    <Gift className="w-6 h-6" />
                  </span>
                  <span className="rf-micro text-ink-secondary font-semibold">
                    {featuredReward ? 'Reward preview soon' : 'Rewards announcing soon'}
                  </span>
                </div>
              )}

              <div className="rf-showcase-badges">
                <span className="rf-showcase-badge-gold">
                  <span aria-hidden="true">🎁</span>
                  <span>Win This Reward</span>
                </span>
                <span className="rf-showcase-badge-target tabular-nums">
                  {badgeCount} Friends
                </span>
              </div>
            </div>

            <div className="rf-showcase-body">
              <h2 className="rf-showcase-title">{displayTitle}</h2>
              {displayDesc ? (
                <p className="rf-showcase-desc">{displayDesc}</p>
              ) : (
                <p className="rf-showcase-desc tabular-nums">
                  Unlock when {badgeCount} verified friends join
                </p>
              )}
            </div>
          </motion.aside>
        </div>
      </motion.section>
    </div>
  );
}
