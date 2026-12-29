import { useEffect, useState, type FormEvent } from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Clock,
  Eye,
  EyeOff,
  Lock,
  Mail,
  MessageCircle,
  Moon,
  PhoneCall,
  ShieldCheck,
  Sun,
  Zap,
} from 'lucide-react';
import { Button, Input, Logo, OtpInput, Toast } from '../components/ui';
import { getHomeRouteForRole, useAuth } from '../context/AuthContext';
import { sendOtp, signupUser, verifySignupOtp } from '../lib/api';
import { SERVER_WAKEUP_MESSAGE, ServerWakeUpError } from '../lib/apiClient';
import { useTheme } from '../lib/theme';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SIGNUP_ROLES: Array<{ id: 'USER' | 'MEDIATOR'; label: string }> = [
  { id: 'USER', label: 'Member' },
  { id: 'MEDIATOR', label: 'Mediator' },
];

const SIGNUP_OTP_METHODS: Array<{ id: 'whatsapp' | 'email' | 'voice'; label: string }> = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'email', label: 'Email' },
  { id: 'voice', label: 'Voice' },
];

interface SignupLocationState {
  role?: 'USER' | 'MEDIATOR';
}

export function SignupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { setUser } = useAuth();
  const { theme, toggle } = useTheme();
  const shouldReduceMotion = useReducedMotion();

  const stateRole = (location.state as SignupLocationState | null)?.role;
  const paramRole = searchParams.get('role')?.toUpperCase();
  const initialRole: 'USER' | 'MEDIATOR' =
    stateRole === 'MEDIATOR' || paramRole === 'MEDIATOR' ? 'MEDIATOR' : 'USER';

  const [step, setStep] = useState<'details' | 'otp'>('details');
  const [role, setRole] = useState<'USER' | 'MEDIATOR'>(initialRole);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [otp, setOtp] = useState('');
  const [otpMethod, setOtpMethod] = useState<'whatsapp' | 'email' | 'voice'>('whatsapp');
  const [deliveredChannel, setDeliveredChannel] = useState<'whatsapp' | 'email' | 'voice'>('whatsapp');
  const [fallbackUsed, setFallbackUsed] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);

  const [submitted, setSubmitted] = useState(false);
  const [otpSubmitted, setOtpSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [wakeUpNotice, setWakeUpNotice] = useState<string | undefined>();
  const [accountExistsBanner, setAccountExistsBanner] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | undefined>();

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setTimeout(() => {
      setResendSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  const cleanPhoneDigits = phone.replace(/\D/g, '');

  const nameError =
    submitted && name.trim().length < 2
      ? 'Full name is required (min 2 characters).'
      : undefined;

  const emailError =
    submitted && !EMAIL_REGEX.test(email.trim())
      ? 'Enter a valid email address.'
      : undefined;

  const phoneError =
    submitted && cleanPhoneDigits.length < 10
      ? 'Enter a valid 10-digit phone number.'
      : undefined;

  const passwordError =
    submitted && password.length < 6
      ? 'Password must be at least 6 characters.'
      : undefined;

  const otpError =
    otpSubmitted && otp.trim().length !== 6
      ? deliveredChannel === 'voice'
        ? 'Enter the 6-digit verification code from your voice call.'
        : deliveredChannel === 'whatsapp'
          ? 'Enter the 6-digit verification code sent to your WhatsApp.'
          : 'Enter the 6-digit verification code sent to your email.'
      : undefined;

  const applyCaughtError = (err: unknown, fallback: string) => {
    const message = err instanceof Error ? err.message : fallback;
    if (
      err instanceof ServerWakeUpError ||
      message === SERVER_WAKEUP_MESSAGE
    ) {
      setApiError(undefined);
      setAccountExistsBanner(false);
      setWakeUpNotice(message);
      return;
    }
    if (message.toLowerCase().includes('already exists')) {
      setApiError(undefined);
      setWakeUpNotice(undefined);
      setAccountExistsBanner(true);
      setToastMessage('This email is already registered on ShopVault.');
      return;
    }
    setWakeUpNotice(undefined);
    setAccountExistsBanner(false);
    setApiError(message);
  };

  const dispatchSignupOtp = async (
    overrideMethod?: 'whatsapp' | 'email' | 'voice',
  ): Promise<boolean> => {
    const requested = overrideMethod ?? otpMethod;
    setApiError(undefined);
    setWakeUpNotice(undefined);
    setAccountExistsBanner(false);
    setSubmitting(true);
    try {
      const res = await sendOtp({
        email: email.trim(),
        phone: cleanPhoneDigits,
        name: name.trim(),
        role: role === 'MEDIATOR' ? 'mediator' : 'user',
        method: requested,
        type: 'signup',
      });
      const actualChannel = res.channelUsed ?? res.method ?? requested;
      setDeliveredChannel(actualChannel);
      setFallbackUsed(res.fallbackFrom === 'whatsapp' && actualChannel === 'email');
      setToastMessage(res.message);
      setResendSeconds(res.cooldownSec || 30);
      return true;
    } catch (err) {
      applyCaughtError(err, 'Failed to send verification OTP.');
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);

    if (
      name.trim().length < 2 ||
      !EMAIL_REGEX.test(email.trim()) ||
      cleanPhoneDigits.length < 10 ||
      password.length < 6
    ) {
      return;
    }

    const ok = await dispatchSignupOtp();
    if (ok) {
      setOtp('');
      setOtpSubmitted(false);
      setStep('otp');
    }
  };

  const handleVerifyAndCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    setOtpSubmitted(true);
    setApiError(undefined);
    setWakeUpNotice(undefined);

    const cleanOtp = otp.trim();
    if (cleanOtp.length !== 6) {
      return;
    }

    setSubmitting(true);
    try {
      const { verificationToken } = await verifySignupOtp({
        email: email.trim(),
        otp: cleanOtp,
      });
      const session = await signupUser({
        name: name.trim(),
        email: email.trim(),
        phone: cleanPhoneDigits,
        password,
        role,
        otp: cleanOtp,
        verificationToken,
      });
      setUser(session);
      navigate(getHomeRouteForRole(session.role), { replace: true });
    } catch (err) {
      applyCaughtError(err, 'OTP verification failed. Please check your code.');
    } finally {
      setSubmitting(false);
    }
  };

  const roleIndex = SIGNUP_ROLES.findIndex((r) => r.id === role);
  const otpMethodIndex = SIGNUP_OTP_METHODS.findIndex((m) => m.id === otpMethod);

  const cardMotion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 } };

  const alertMotion = shouldReduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, y: -6 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -6 },
      };

  return (
    <div className="sv-auth-split">
      {/* Left Deep Green Brand Panel */}
      <aside className="sv-auth-brand-panel" aria-label="ShopVault highlights">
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
          <span className="sv-micro opacity-85">EXCLUSIVE ACCESS</span>
          <h1 className="sv-display">
            Join the quiet place for loud deals.
          </h1>
          <p className="sv-body opacity-90 m-0">
            Verify once on WhatsApp (with instant Email fallback) to join
            ShopVault as a Member or apply as a Mediator.
          </p>
        </div>

        <div className="relative z-10 sv-auth-trust-list max-w-lg">
          <div className="sv-auth-trust-item">
            <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Escrow Protected</span>
              <span className="sv-micro opacity-80">
                Every order proof verified before settlement
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <Zap className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">10-Day Settlements</span>
              <span className="sv-micro opacity-80">
                Clean payouts tracked directly in your dashboard
              </span>
            </div>
          </div>
          <div className="sv-auth-trust-item">
            <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="sv-label font-semibold">Partner Program</span>
              <span className="sv-micro opacity-80">
                Mediators earn per-order commissions after Admin approval
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Floating Card Form Panel */}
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

        <main className="flex-1 flex items-center justify-center px-4 py-6 sm:px-8">
          <div className="w-full max-w-md sv-auth-card flex flex-col gap-5 overflow-hidden">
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

              {accountExistsBanner && (
                <motion.div
                  key="exists"
                  {...alertMotion}
                  transition={{ duration: 0.2 }}
                  className="sv-banner-account-exists"
                  role="alert"
                >
                  <div className="flex items-start gap-3">
                    <AlertTriangle
                      className="w-5 h-5 shrink-0 text-danger mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="flex flex-col gap-1">
                      <span className="sv-label font-semibold text-danger">
                        This email is already registered.
                      </span>
                      <span className="sv-label text-ink-secondary">
                        Sign in to {email.trim()} to continue.
                      </span>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="danger"
                    size="md"
                    fullWidth
                    onClick={() =>
                      navigate('/login', {
                        state: { prefillEmail: email.trim() },
                      })
                    }
                  >
                    Sign in to Continue
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>

            {step === 'details' ? (
              <motion.div
                key="signup-step-1"
                {...cardMotion}
                transition={{ duration: 0.25 }}
                className="flex flex-col gap-4"
              >
                <header className="flex flex-col gap-1">
                  <span className="sv-micro text-accent">Step 1 of 2</span>
                  <h2 className="sv-h1 font-bold text-ink">Create account</h2>
                <p className="sv-label text-ink-secondary m-0">
                    Choose your role and details to receive your verification OTP.
                  </p>
                </header>

                {/* Role Pill Segmented Control: Member | Mediator */}
                <div className="flex flex-col gap-1.5">
                  <div
                    role="group"
                    aria-label="Account role"
                    className="sv-segmented-control"
                  >
                    <span
                      aria-hidden="true"
                      className="sv-segmented-slider"
                      style={{
                        width: 'calc((100% - var(--space-8)) / 2)',
                        transform: `translateX(${roleIndex * 100}%)`,
                      }}
                    />
                    {SIGNUP_ROLES.map((item) => {
                      const selected = role === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setRole(item.id)}
                          aria-pressed={selected}
                          className={`sv-segmented-option ${
                            selected ? 'sv-segmented-option--active' : ''
                          }`.trim()}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                  {role === 'MEDIATOR' && (
                    <span className="sv-micro text-ink-secondary">
                      Mediator accounts start as Pending until approved by an Admin.
                    </span>
                  )}
                </div>

                <form
                  onSubmit={handleSendOtp}
                  noValidate
                  className="flex flex-col gap-3.5"
                >
                  <Input
                    size="lg"
                    label="Full Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your full name"
                    error={nameError}
                    required
                  />

                  <Input
                    size="lg"
                    type="email"
                    label="Email address"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (accountExistsBanner) setAccountExistsBanner(false);
                    }}
                    placeholder="name@example.com"
                    error={emailError}
                    required
                  />

                  <Input
                    size="lg"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    label="Mobile / WhatsApp Number"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit Indian mobile number"
                    error={phoneError}
                    required
                  />

                  {/* Primary WhatsApp OTP Indicator */}
                  <div
                    className="p-3 rounded-[var(--r-md)] border border-line flex items-center gap-2.5"
                    style={{ backgroundColor: 'var(--success-soft)' }}
                  >
                    <MessageCircle
                      className="w-4 h-4 text-accent shrink-0"
                      aria-hidden="true"
                    />
                    <span className="sv-micro text-ink leading-relaxed">
                      <strong>OTP will be sent on WhatsApp</strong> (auto-falls back to Email if unavailable).
                    </span>
                  </div>

                  {/* OTP Delivery Method Pill Segmented Toggle: WhatsApp | Email | Voice */}
                  <div className="flex flex-col gap-1.5">
                    <span className="sv-label text-ink">Verification Method</span>
                    <div
                      role="group"
                      aria-label="OTP verification method"
                      className="sv-segmented-control"
                    >
                      <span
                        aria-hidden="true"
                        className="sv-segmented-slider"
                        style={{
                          width: 'calc((100% - var(--space-8)) / 3)',
                          transform: `translateX(${otpMethodIndex * 100}%)`,
                        }}
                      />
                      {SIGNUP_OTP_METHODS.map((item) => {
                        const selected = otpMethod === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setOtpMethod(item.id)}
                            aria-pressed={selected}
                            className={`sv-segmented-option ${
                              selected ? 'sv-segmented-option--active' : ''
                            }`.trim()}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <Input
                    size="lg"
                    type={showPassword ? 'text' : 'password'}
                    label="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    error={passwordError}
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

                  <AnimatePresence mode="wait">
                    {apiError && (
                      <motion.span
                        key={apiError}
                        {...alertMotion}
                        transition={{ duration: 0.2 }}
                        className="sv-label text-danger"
                        role="alert"
                      >
                        {apiError}
                      </motion.span>
                    )}
                  </AnimatePresence>

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    fullWidth
                    loading={submitting}
                    className="sv-btn-lift mt-1"
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                  >
                    {submitting ? 'Sending OTP...' : 'Send OTP'}
                  </Button>
                </form>
              </motion.div>
            ) : (
              <motion.div
                key="signup-step-2"
                {...cardMotion}
                transition={{ duration: 0.25 }}
                className="flex flex-col gap-4"
              >
                <header className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="sv-micro text-accent">Step 2 of 2</span>
                    <button
                      type="button"
                      onClick={() => {
                        setStep('details');
                        setApiError(undefined);
                      }}
                      className="sv-tap-link sv-label text-ink-secondary"
                    >
                      <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                      <span>Edit details</span>
                    </button>
                  </div>
                  <h2 className="sv-h1 font-bold text-ink">
                    {deliveredChannel === 'voice'
                      ? 'Answer your voice call'
                      : deliveredChannel === 'whatsapp'
                        ? 'Verify your WhatsApp'
                        : 'Verify your email'}
                  </h2>
                  <p className="sv-label text-ink-secondary m-0">
                    {deliveredChannel === 'voice' ? (
                      <>
                        You will receive an automated call on{' '}
                        <strong className="text-ink">{phone.trim()}</strong>{' '}
                        with your code.
                      </>
                    ) : deliveredChannel === 'whatsapp' ? (
                      <>
                        We sent a 6-digit code to your WhatsApp{' '}
                        <strong className="text-ink">{phone.trim()}</strong>.
                        Valid for 5 minutes.
                      </>
                    ) : (
                      <>
                        {fallbackUsed
                          ? 'WhatsApp OTP was unavailable — we sent your 6-digit code to '
                          : 'We sent a 6-digit code to '}
                        <strong className="text-ink">{email.trim()}</strong>.
                      </>
                    )}
                  </p>
                </header>

                <div className="bg-canvas p-3 rounded-[var(--r-sm)] border border-line flex items-center gap-2.5">
                  {deliveredChannel === 'voice' ? (
                    <PhoneCall
                      className="w-4 h-4 text-accent shrink-0"
                      aria-hidden="true"
                    />
                  ) : deliveredChannel === 'whatsapp' ? (
                    <MessageCircle
                      className="w-4 h-4 text-accent shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <Mail
                      className="w-4 h-4 text-accent shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span className="sv-label text-ink-secondary truncate">
                    {role === 'MEDIATOR'
                      ? 'Details locked · Mediator (Admin approval required)'
                      : 'Details locked · Verify OTP to activate'}
                  </span>
                </div>

                <form
                  onSubmit={handleVerifyAndCreateAccount}
                  noValidate
                  className="flex flex-col gap-4"
                >
                  <OtpInput
                    value={otp}
                    onChange={(val) => {
                      setOtp(val);
                      if (apiError) setApiError(undefined);
                    }}
                    label="6-Digit OTP"
                    error={otpError}
                    disabled={submitting}
                  />

                  <AnimatePresence mode="wait">
                    {apiError && (
                      <motion.span
                        key={apiError}
                        {...alertMotion}
                        transition={{ duration: 0.2 }}
                        className="sv-label text-danger"
                        role="alert"
                      >
                        {apiError}
                      </motion.span>
                    )}
                  </AnimatePresence>

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    fullWidth
                    loading={submitting}
                    className="sv-btn-lift"
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                  >
                    {submitting
                      ? 'Verifying & Creating...'
                      : 'Verify & Create Account'}
                  </Button>

                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="sv-label text-ink-secondary">
                        Didn&apos;t receive the code?
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={resendSeconds > 0 || submitting}
                        onClick={() => void dispatchSignupOtp(deliveredChannel)}
                      >
                        {resendSeconds > 0
                          ? `Resend in ${resendSeconds}s`
                          : 'Resend OTP'}
                      </Button>
                    </div>
                    {deliveredChannel !== 'email' && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        fullWidth
                        disabled={resendSeconds > 0 || submitting}
                        leftIcon={<Mail className="w-4 h-4" aria-hidden="true" />}
                        onClick={() => {
                          setOtpMethod('email');
                          void dispatchSignupOtp('email');
                        }}
                      >
                        {resendSeconds > 0
                          ? `Send OTP on Email in ${resendSeconds}s`
                          : 'Send OTP on Email instead'}
                      </Button>
                    )}
                  </div>
                </form>
              </motion.div>
            )}

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-line">
              <span className="sv-label text-ink-secondary">
                Already have an account?
              </span>
              <Link
                to={role === 'MEDIATOR' ? '/login?role=mediator' : '/login'}
                className="sv-tap-link sv-label font-semibold text-accent no-underline"
              >
                Sign in →
              </Link>
            </div>
          </div>
        </main>
      </div>

      <Toast message={toastMessage} onDismiss={() => setToastMessage(null)} />
    </div>
  );
}
