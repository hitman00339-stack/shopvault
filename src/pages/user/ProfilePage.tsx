import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Landmark, ShieldCheck } from 'lucide-react';
import { AppShell, type PortalVariant } from '../../components/layout/AppShell';
import { Avatar, Button, Card, Chip, Input, Toast } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../lib/theme';
import {
  applyToBecomeMediator,
  fetchCurrentUser,
  fetchMediatorOrders,
  fetchUserOrders,
  loadSavedProductIds,
  loadSession,
  updateBankDetails,
} from '../../lib/api';

export interface ProfilePageProps {
  variant?: PortalVariant;
}

export function ProfilePage({ variant = 'user' }: ProfilePageProps) {
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const { theme, toggle } = useTheme();
  const [session, setSession] = useState(() => loadSession());
  const [ordersCount, setOrdersCount] = useState(0);
  const savedCount = loadSavedProductIds().length;

  const [bankName, setBankName] = useState(session?.bankName ?? '');
  const [accountNumber, setAccountNumber] = useState(session?.accountNumber ?? '');
  const [ifscCode, setIfscCode] = useState(session?.ifscCode ?? '');
  const [upiId, setUpiId] = useState(session?.upiId ?? '');
  const [whatsappNumber, setWhatsappNumber] = useState(
    session?.phone ? session.phone.replace(/\D/g, '').slice(-10) : '',
  );
  const [savingBank, setSavingBank] = useState(false);
  const [applyingMediator, setApplyingMediator] = useState(false);
  const [bankError, setBankError] = useState<string | undefined>();
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchCurrentUser().then((fresh) => {
      if (!active || !fresh) return;
      setSession(fresh);
      setUser(fresh);
      setBankName(fresh.bankName ?? '');
      setAccountNumber(fresh.accountNumber ?? '');
      setIfscCode(fresh.ifscCode ?? '');
      setUpiId(fresh.upiId ?? '');
      setWhatsappNumber(
        fresh.phone ? fresh.phone.replace(/\D/g, '').slice(-10) : '',
      );
    });

    const loadOrderCount =
      variant === 'mediator'
        ? fetchMediatorOrders({ take: 100 })
        : fetchUserOrders({ take: 100 });
    loadOrderCount
      .then((list) => {
        if (active) setOrdersCount(list.length);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [variant]);

  const handleSaveBank = async (e: FormEvent) => {
    e.preventDefault();
    const cleanBank = bankName.trim();
    const cleanAcc = accountNumber.trim();
    const cleanIfsc = ifscCode.trim().toUpperCase();
    const cleanUpi = upiId.trim();
    const cleanWhatsapp = whatsappNumber.replace(/\D/g, '');
    const hasAllBank = Boolean(cleanBank && cleanAcc && cleanIfsc);
    const hasAnyBank = Boolean(cleanBank || cleanAcc || cleanIfsc);

    if (!/^\d{10}$/.test(cleanWhatsapp)) {
      setBankError('Enter a valid 10-digit WhatsApp number.');
      return;
    }
    if (hasAnyBank && !hasAllBank) {
      setBankError('Bank name, account number, and IFSC code are all required when adding bank details.');
      return;
    }
    if (!hasAllBank && !cleanUpi) {
      setBankError('Enter a UPI ID or complete Bank Name, Account Number, and IFSC code.');
      return;
    }

    setBankError(undefined);
    setSavingBank(true);
    try {
      const updated = await updateBankDetails({
        bankName: cleanBank,
        accountNumber: cleanAcc,
        ifscCode: cleanIfsc,
        upiId: cleanUpi,
        phone: cleanWhatsapp,
      });
      setSession(updated);
      setUser(updated);
      setToast('Payout details (UPI & Bank) saved for payouts & refunds.');
    } catch (err) {
      setBankError(
        err instanceof Error ? err.message : 'Failed to save bank details.',
      );
    } finally {
      setSavingBank(false);
    }
  };

  const handleApplyMediator = async () => {
    setApplyingMediator(true);
    try {
      const res = await applyToBecomeMediator();
      setSession(res.user);
      setUser(res.user);
      setToast(res.message);
    } catch (err) {
      setToast(
        err instanceof Error
          ? err.message
          : 'Failed to submit mediator application.',
      );
    } finally {
      setApplyingMediator(false);
    }
  };

  const displayName = session?.name ?? 'ShopVault Member';
  const normalizedRole = (session?.role ?? 'user').toUpperCase();
  const normalizedMediatorStatus = (
    session?.mediatorStatus ?? 'NONE'
  ).toUpperCase();
  const isVerifiedMediator = normalizedRole === 'MEDIATOR';
  const isPendingMediator =
    !isVerifiedMediator && normalizedMediatorStatus === 'PENDING';
  const isRejectedMediator =
    !isVerifiedMediator && normalizedMediatorStatus === 'REJECTED';

  return (
    <AppShell variant={variant} title="Profile & Bank Details">
      <div className="sv-shop-container mx-auto flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="sv-h1 text-ink">Profile &amp; Bank Details</h1>
          <p className="sv-body text-ink-secondary m-0">
            Account summary, payout bank details, saved drops, and appearance preferences.
          </p>
        </header>

        {/* Upgrade to Mediator */}
        <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <ShieldCheck
              className="w-5 h-5 text-accent shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="sv-h2 text-ink">Upgrade to Mediator</h2>
                {isVerifiedMediator && (
                  <Chip tone="success">Verified Mediator</Chip>
                )}
                {isPendingMediator && (
                  <Chip tone="warning">Application under review.</Chip>
                )}
                {isRejectedMediator && <Chip tone="danger">Rejected</Chip>}
              </div>
              <p className="sv-label text-ink-secondary m-0">
                {isVerifiedMediator
                  ? 'You have full Mediator access to verify deals and place orders for customers.'
                  : isPendingMediator
                    ? 'An Admin is reviewing your request. You will get access once approved.'
                    : isRejectedMediator
                      ? 'Your previous application was declined. You may re-apply below.'
                      : 'Earn commissions by verifying deals and placing orders for customers.'}
              </p>
            </div>
          </div>

          {!isVerifiedMediator && !isPendingMediator && (
            <Button
              variant="primary"
              size="md"
              loading={applyingMediator}
              onClick={handleApplyMediator}
              className="shrink-0"
            >
              {applyingMediator ? 'Applying...' : 'Apply Now'}
            </Button>
          )}
        </Card>

        <Card className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={displayName} size="lg" />
            <div className="flex flex-col gap-1 min-w-0">
              <span className="sv-h2 text-ink">{displayName}</span>
              <span className="sv-label text-ink-secondary">
                {session?.email ?? 'Verified shopper'} ·{' '}
                {variant === 'mediator' ? 'Mediator' : 'Member'}
              </span>
            </div>
          </div>
          <Chip tone="success">Verified</Chip>
        </Card>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Card
            tappable
            onClick={() =>
              navigate(variant === 'mediator' ? '/mediator/queue' : '/user/orders')
            }
            className="flex flex-col gap-1"
          >
            <span className="sv-label text-ink-secondary">
              {variant === 'mediator' ? 'Assigned orders' : 'Submitted orders'}
            </span>
            <span className="sv-h1 text-ink">{ordersCount}</span>
          </Card>
          <Card
            tappable
            onClick={() => navigate('/user/saved')}
            className="flex flex-col gap-1"
          >
            <span className="sv-label text-ink-secondary">Saved products</span>
            <span className="sv-h1 text-ink">{savedCount}</span>
          </Card>
        </div>

        {/* Bank Details Form */}
        <Card className="flex flex-col gap-5">
          <div className="flex items-center gap-2">
            <Landmark className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <h2 className="sv-h2 text-ink">Bank Details</h2>
              <span className="sv-label text-ink-secondary">
                Used for cashback payouts, commissions, and approved refunds.
              </span>
            </div>
          </div>

          <form onSubmit={handleSaveBank} noValidate className="flex flex-col gap-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                size="lg"
                type="tel"
                label="WhatsApp Number *"
                value={whatsappNumber}
                onChange={(e) =>
                  setWhatsappNumber(e.target.value.replace(/\D/g, '').slice(0, 10))
                }
                placeholder="10-digit WhatsApp number"
                maxLength={10}
                required
              />
              <Input
                size="lg"
                label="UPI ID"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="yourname@upi"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Input
                size="lg"
                label="Bank Name"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. HDFC Bank"
              />
              <Input
                size="lg"
                label="Account Number"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="e.g. 501004829102"
              />
              <Input
                size="lg"
                label="IFSC Code"
                value={ifscCode}
                onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                placeholder="e.g. HDFC0001234"
                error={bankError}
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={savingBank}
              >
                {savingBank ? 'Saving...' : 'Save Bank Details'}
              </Button>
            </div>
          </form>
        </Card>

        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="sv-body font-medium text-ink">Appearance</span>
            <span className="sv-label text-ink-secondary">
              Current theme: {theme === 'dark' ? 'Dark' : 'Light'}
            </span>
          </div>
          <Button variant="secondary" onClick={toggle}>
            Switch to {theme === 'dark' ? 'light' : 'dark'} mode
          </Button>
        </Card>
      </div>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
