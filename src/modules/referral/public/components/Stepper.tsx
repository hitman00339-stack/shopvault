import { motion, useReducedMotion } from 'framer-motion';
import { Check } from 'lucide-react';
import { useReferralI18n } from '../../i18n';
import { buildFadeUpContainer, buildFadeUpItem } from '../referralMotion';

export interface StepperProps {
  activeStep?: number;
  completedSteps?: number[];
}

export function Stepper({ activeStep = 1, completedSteps = [] }: StepperProps) {
  const { t } = useReferralI18n();
  const reduceMotion = Boolean(useReducedMotion());

  const steps = [
    { num: 1, label: t.chrome.step1 },
    { num: 2, label: t.chrome.step2 },
    { num: 3, label: t.chrome.step3 },
    { num: 4, label: t.chrome.step4 },
  ];

  return (
    <motion.ol
      aria-label={t.chrome.stepsAriaLabel}
      className="rf-stepper-grid"
      variants={buildFadeUpContainer(reduceMotion)}
      initial="hidden"
      animate="show"
    >
      {steps.map((step) => {
        const isDone = completedSteps.includes(step.num);
        const isActive = !isDone && activeStep === step.num;
        return (
          <motion.li
            key={step.num}
            variants={buildFadeUpItem(reduceMotion)}
            className={`rf-step-card ${
              isDone
                ? 'rf-step-card--done'
                : isActive
                  ? 'rf-step-card--active'
                  : ''
            }`.trim()}
          >
            <span className="rf-step-badge" aria-hidden="true">
              {isDone ? <Check className="w-3.5 h-3.5" /> : step.num}
            </span>
            <span className="rf-step-text">{step.label}</span>
          </motion.li>
        );
      })}
    </motion.ol>
  );
}
