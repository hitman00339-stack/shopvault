import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  clearReferralSessionToken,
  fetchReferralDashboard,
  getReferralSessionToken,
  ReferralApiError,
} from '../../../lib/referralApi';
import { RegisterForm } from './components/RegisterForm';
import { ReturningSignIn } from './components/ReturningSignIn';
import { Toast } from './components/Toast';
import { ReferralPublicShell } from './ReferralSharedChrome';

function ReferralRegisterBody() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const reduceMotion = Boolean(useReducedMotion());
  const initialMode = searchParams.get('mode') === 'login' ? 'login' : 'register';
  const [mode, setMode] = useState<'register' | 'login'>(initialMode);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');

  useEffect(() => {
    setMode(searchParams.get('mode') === 'login' ? 'login' : 'register');
  }, [searchParams]);

  useEffect(() => {
    if (!getReferralSessionToken()) return;
    let cancelled = false;
    void fetchReferralDashboard()
      .then(() => {
        if (!cancelled) navigate('/referral/dashboard', { replace: true });
      })
      .catch((err) => {
        if (!cancelled && err instanceof ReferralApiError && err.status === 401) {
          clearReferralSessionToken();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const showToast = (msg: string, tone: 'success' | 'danger' = 'success') => {
    setToastTone(tone);
    setToast(msg);
  };

  return (
    <div className="rf-form-shell flex flex-col gap-4 py-2">
      <div className="rf-segmented" role="tablist" aria-label="Account mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          onClick={() => setMode('register')}
          className={`rf-segmented-btn ${mode === 'register' ? 'rf-segmented-btn--active' : ''}`.trim()}
        >
          {mode === 'register' && (
            <motion.span
              layoutId="rf-auth-mode-pill"
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 420, damping: 32 }
              }
              className="rf-segmented-pill"
            />
          )}
          <span>New Member</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          onClick={() => setMode('login')}
          className={`rf-segmented-btn ${mode === 'login' ? 'rf-segmented-btn--active' : ''}`.trim()}
        >
          {mode === 'login' && (
            <motion.span
              layoutId="rf-auth-mode-pill"
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 420, damping: 32 }
              }
              className="rf-segmented-pill"
            />
          )}
          <span>Returning</span>
        </button>
      </div>

      <AnimatePresence mode="wait">
        {mode === 'register' ? (
          <motion.div
            key="mode-register"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
          >
            <RegisterForm
              idPrefix="rf-page"
              autoFocusName
              onSuccess={() => navigate('/referral/dashboard', { replace: true })}
            />
          </motion.div>
        ) : (
          <motion.div
            key="mode-login"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
          >
            <ReturningSignIn
              onSuccess={() => navigate('/referral/dashboard', { replace: true })}
              onToast={showToast}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </div>
  );
}

export function ReferralRegisterPage() {
  return (
    <ReferralPublicShell>
      <ReferralRegisterBody />
    </ReferralPublicShell>
  );
}
