import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { Button, Input, Logo, OtpInput } from '../components/ui';
import { getHomeRouteForRole, useAuth } from '../context/AuthContext';
import { sendOtp, setAccountPassword, verifyOtp } from '../lib/api';
import { SERVER_WAKEUP_MESSAGE, ServerWakeUpError } from '../lib/apiClient';
import { useTheme } from '../lib/theme';

type ResetStep = 'email' | 'otp' | 'password';

interface ForgotLocationState {
  prefillEmail?: string;
}

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { setUser } = useAuth();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();

  const prefillState = location.state as ForgotLocationState | null;
  const [step, setStep] = useState<ResetStep>('email');
  const [email, setEmail] = useState(prefillState?.prefillEmail ?? '');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [wakeUpNotice, setWakeUpNotice] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    if (step !== 'otp' || resendSeconds <= 0) return;
    const timer = window.setTimeout(() => {
      setResendSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [step, resendSeconds]);

  const applyCaughtError = (err: unknown, fallback: string) => {
    if (
      err instanceof ServerWakeUpError ||
      (err instanceof Error && err.message === SERVER_WAKEUP_MESSAGE)
    ) {
      setError(undefined);
      setWakeUpNotice(err.message);
      return;
    }
    setWakeUpNotice(undefined);
    setError(err instanceof Error ? err.message : fallback);
  };

  const handleSendResetOtp = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setWakeUpNotice(undefined);
      setError('Enter a valid email address.');
      return;
    }

    setError(undefined);
    setWakeUpNotice(undefined);
    setSubmitting(true);
    try {
      await sendOtp({
        email: trimmed,
        method: 'email',
        type: 'reset',
      });
      setOtp('');
      setStep('otp');
      setResendSeconds(30);
    } catch (err) {
      applyCaughtError(err, 'Failed to send reset OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyResetOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (otp.trim().length !== 6) {
      setWakeUpNotice(undefined);
      setError('Enter the 6-digit verification code.');
      return;
    }

    setError(undefined);
    setWakeUpNotice(undefined);
    setSubmitting(true);
    try {
      await verifyOtp({ email: email.trim(), otp: otp.trim(), type: 'reset' });
      setStep('password');
    } catch (err) {
      applyCaughtError(err, 'Invalid or expired OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      setWakeUpNotice(undefined);
      setError('Password must be at least 6 characters.');
      return;
    }
    if (confirmPassword && confirmPassword !== password) {
      setWakeUpNotice(undefined);
      setError('Passwords do not match.');
      return;
    }

    setError(undefined);
    setWakeUpNotice(undefined);
    setSubmitting(true);
    try {
      const session = await setAccountPassword({
        email: email.trim(),
        password,
      });
      setUser(session);
      navigate(getHomeRouteForRole(session.role), { replace: true });
    } catch (err) {
      applyCaughtError(err, 'Failed to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  const step1Motion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, x: -20 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: -20 },
      };

  const stepRightMotion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, x: 20 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: -20 },
      };

  const alertMotion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, y: -6 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -6 },
      };

  return (
    <div className="sv-auth-split">
      {/* Left Brand Panel */}
      <aside className="sv-auth-brand-panel" aria-label="ShopVault recovery">
        <div className="sv-auth-brand-glow" aria-hidden="true" />
        <div className="sv-auth-brand-glow-secondary" aria-hidden="true" />

        <Link
          to="/"
          className="relative z-10 inline-flex items-center no-underline text-inherit self-start"
          aria-label="ShopVault home"
        >
          <span className="sv-auth-logo-glass">
            <Logo size="xl" />
          </span>
        </Link>

        <div className="relative z-10 flex flex-col gap-4 max-w-lg my-auto py-12">
          <span className="sv-micro opacity-85">ACCOUNT RECOVERY</span>
          <h1 className="sv-display">Reset your password with email OTP.</h1>
          <p className="sv-body opacity-90 m-0">
            Verify your email address with a 6-digit code and choose a new password to regain access to your deals.
          </p>
        </div>

        <div className="relative z-10 sv-auth-trust-list max-w-lg">
          <div className="sv-auth-trust-item">
            <KeyRound className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Verified Reset</span>
              <span className="sv-micro opacity-80">
                10-minute single-use code sent directly to your inbox
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Protected Workspace</span>
              <span className="sv-micro opacity-80">
                All existing escrow orders and payouts remain untouched
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Instant Sign In</span>
              <span className="sv-micro opacity-80">
                You are automatically redirected to your portal after reset
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Form Panel */}
      <div className="sv-auth-form-panel">
        <header className="lg:hidden sv-glass sticky top-0 z-20 border-b border-line">
          <div className="px-6 py-3 flex items-center justify-between gap-4">
            <Link
              to="/"
              className="sv-tap-link gap-3 min-w-0 no-underline text-ink"
              aria-label="ShopVault home"
            >
              <Logo size="sm" />
            </Link>
            <button
              type="button"
              onClick={toggle}
              className="sv-icon-btn"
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
          </div>
        </header>

        <div className="hidden lg:flex justify-end px-8 pt-6">
          <button
            type="button"
            onClick={toggle}
            className="sv-icon-btn"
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
        </div>

        <main className="flex-1 flex items-center justify-center px-4 py-8 sm:px-8">
          <div className="w-full max-w-md sv-auth-card flex flex-col gap-6 overflow-hidden">
            <AnimatePresence mode="wait">
              {wakeUpNotice && (
                <motion.div
                  key="wakeup"
                  {...alertMotion}
                  transition={{ duration: 0.2 }}
                  className="sv-banner-warning"
                  role="status"
                  aria-live="polite"
                >
                  <Clock className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="sv-label font-medium">{wakeUpNotice}</span>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
              {step === 'email' && (
                <motion.div
                  key="reset-step-email"
                  {...step1Motion}
                  transition={{ duration: 0.3 }}
                  className="flex flex-col gap-6"
                >
                  <header className="flex flex-col gap-2">
                    <span className="sv-micro text-accent">STEP 1 OF 3</span>
                    <h2 className="sv-display font-bold text-ink">
                      Forgot password?
                    </h2>
                    <p className="sv-body text-ink-secondary m-0">
                      Enter your registered email address and we will send you a 6-digit verification code.
                    </p>
                  </header>

                  <form
                    onSubmit={handleSendResetOtp}
                    noValidate
                    className="flex flex-col gap-4"
                  >
                    <Input
                      size="lg"
                      type="email"
                      label="Email address"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      required
                    />

                    <AnimatePresence mode="wait">
                      {error && (
                        <motion.span
                          key={error}
                          {...alertMotion}
                          transition={{ duration: 0.2 }}
                          className="sv-label text-danger"
                          role="alert"
                        >
                          {error}
                        </motion.span>
                      )}
                    </AnimatePresence>

                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      fullWidth
                      loading={submitting}
                      className="sv-btn-lift mt-2"
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                    >
                      {submitting ? 'Sending OTP...' : 'Send Reset OTP'}
                    </Button>
                  </form>
                </motion.div>
              )}

              {step === 'otp' && (
                <motion.div
                  key="reset-step-otp"
                  {...stepRightMotion}
                  transition={{ duration: 0.3 }}
                  className="flex flex-col gap-6"
                >
                  <header className="flex flex-col gap-2">
                    <span className="sv-micro text-accent">STEP 2 OF 3</span>
                    <h2 className="sv-display font-bold text-ink">
                      Check your Email
                    </h2>
                    <p className="sv-body text-ink-secondary m-0">
                      Enter the 6-digit code sent to {email.trim()}.
                    </p>
                  </header>

                  <form
                    onSubmit={handleVerifyResetOtp}
                    noValidate
                    className="flex flex-col gap-5"
                  >
                    <OtpInput
                      label="6-digit OTP code"
                      value={otp}
                      onChange={setOtp}
                      error={error}
                      disabled={submitting}
                    />

                    <div className="flex items-center justify-between gap-2">
                      {resendSeconds > 0 ? (
                        <span className="sv-label text-ink-secondary">
                          Didn&apos;t receive it? Resend in {resendSeconds}s
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleSendResetOtp()}
                          className="sv-label font-semibold text-accent bg-transparent border-0 p-0 cursor-pointer"
                        >
                          Didn&apos;t receive it? Resend OTP
                        </button>
                      )}
                    </div>

                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      fullWidth
                      loading={submitting}
                      className="sv-btn-lift"
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                    >
                      {submitting ? 'Verifying...' : 'Verify Code'}
                    </Button>

                    <div className="flex items-center justify-start">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setStep('email');
                          setOtp('');
                          setResendSeconds(0);
                          setError(undefined);
                        }}
                      >
                        ← Change email
                      </Button>
                    </div>
                  </form>
                </motion.div>
              )}

              {step === 'password' && (
                <motion.div
                  key="reset-step-password"
                  {...stepRightMotion}
                  transition={{ duration: 0.3 }}
                  className="flex flex-col gap-6"
                >
                  <header className="flex flex-col gap-2">
                    <span className="sv-micro text-accent">STEP 3 OF 3</span>
                    <h2 className="sv-display font-bold text-ink">
                      Set new password
                    </h2>
                    <p className="sv-body text-ink-secondary m-0">
                      Choose a strong password of at least 6 characters.
                    </p>
                  </header>

                  <form
                    onSubmit={handleResetPassword}
                    noValidate
                    className="flex flex-col gap-4"
                  >
                    <Input
                      size="lg"
                      type={showPassword ? 'text' : 'password'}
                      label="New Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      rightElement={
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="sv-input-clear"
                          aria-label={
                            showPassword ? 'Hide password' : 'Show password'
                          }
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      }
                      required
                    />

                    <Input
                      size="lg"
                      type={showPassword ? 'text' : 'password'}
                      label="Confirm New Password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      required
                    />

                    <AnimatePresence mode="wait">
                      {error && (
                        <motion.span
                          key={error}
                          {...alertMotion}
                          transition={{ duration: 0.2 }}
                          className="sv-label text-danger"
                          role="alert"
                        >
                          {error}
                        </motion.span>
                      )}
                    </AnimatePresence>

                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      fullWidth
                      loading={submitting}
                      className="sv-btn-lift mt-2"
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                    >
                      {submitting ? 'Resetting...' : 'Reset Password'}
                    </Button>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex items-center justify-between gap-2 pt-4 border-t border-line">
              <Link
                to="/login"
                className="sv-tap-link sv-label font-semibold text-accent no-underline inline-flex items-center gap-1"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Back to Sign In</span>
              </Link>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
