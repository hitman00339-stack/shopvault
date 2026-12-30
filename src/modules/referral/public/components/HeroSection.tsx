import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Gift, MessageCircle, ShieldCheck, Zap } from 'lucide-react';
import { buildFadeUpContainer, buildFadeUpItem, useIsDesktopHover } from '../referralMotion';

export interface HeroSectionProps {
  hasSession: boolean;
  onStartNow: () => void;
  onReturning: () => void;
  onGoDashboard: () => void;
}

export function HeroSection({
  hasSession,
  onStartNow,
  onReturning,
  onGoDashboard,
}: HeroSectionProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const canHover = useIsDesktopHover();
  const container = buildFadeUpContainer(reduceMotion, 0.06);
  const item = buildFadeUpItem(reduceMotion);

  const benefits = [
    { label: 'Instant', Icon: Zap },
    { label: 'No OTP', Icon: ShieldCheck },
    { label: 'Rewards', Icon: Gift },
  ];

  return (
    <motion.section
      variants={container}
      initial="hidden"
      animate="show"
      className="rf-hero"
    >
      <motion.span variants={item} className="rf-hero-chip">
        <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>No OTP • Verify on WhatsApp</span>
      </motion.span>

      <motion.div variants={item} className="flex flex-col gap-2">
        <h1 className="rf-hero-title">Invite 20 friends. Win rewards.</h1>
        <p className="rf-hero-subtitle">Fast. Instant verification.</p>
      </motion.div>

      <motion.div
        variants={item}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
      >
        {hasSession ? (
          <motion.button
            type="button"
            whileTap={reduceMotion ? undefined : { scale: 0.97 }}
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
              whileTap={reduceMotion ? undefined : { scale: 0.97 }}
              whileHover={reduceMotion || !canHover ? undefined : { scale: 1.02 }}
              onClick={onStartNow}
              className="rf-hero-btn-primary w-full sm:w-auto"
            >
              <span>Start Now</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </motion.button>

            <motion.button
              type="button"
              whileTap={reduceMotion ? undefined : { scale: 0.97 }}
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
    </motion.section>
  );
}
