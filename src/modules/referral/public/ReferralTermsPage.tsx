import { useQuery } from '@tanstack/react-query';
import { Lock, MessageCircle, ShieldCheck, Smartphone } from 'lucide-react';
import { Skeleton } from '../../../components/ui';
import { fetchPublicCampaign } from '../../../lib/referralApi';
import { ReferralPublicShell } from './ReferralSharedChrome';

export function ReferralTermsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['referral', 'public-campaign'],
    queryFn: () => fetchPublicCampaign(),
  });
  const campaign = data?.campaign ?? null;

  return (
    <ReferralPublicShell>
      <header className="flex flex-col gap-2 max-w-2xl">
        <span className="sv-chip rf-shimmer-badge self-start font-semibold px-3.5 py-1">
          Transparent Rules
        </span>
        <h1 className="sv-h1 rf-shimmer-text m-0">Campaign Rules &amp; Privacy Notice</h1>
        <p className="sv-label text-ink-secondary m-0 leading-relaxed">
          Clear SMS-only verification, honest WhatsApp Channel limits, and privacy-conscious data handling.
        </p>
      </header>

      {isLoading ? (
        <div className="rf-glass-card p-6 flex flex-col gap-3">
          <Skeleton variant="text" />
          <Skeleton variant="text" />
          <Skeleton variant="text" />
        </div>
      ) : (
        <div className="flex flex-col gap-4 sm:gap-5">
          <div className="rf-glass-card p-5 sm:p-6 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
              <h2 className="sv-h2 text-ink m-0">SMS-Only OTP Verification</h2>
            </div>
            <p className="sv-body text-ink-secondary m-0 leading-relaxed">
              Registration and sign-in use <strong>Instant Mobile OTP via SMS</strong> for your
              10-digit Indian mobile number. Each normalized mobile number may register only once
              per campaign.
            </p>
          </div>

          <div className="rf-glass-card p-5 sm:p-6 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
              <h2 className="sv-h2 text-ink m-0">WhatsApp Verification Honesty Disclosure</h2>
            </div>
            <p className="sv-body text-ink-secondary m-0 leading-relaxed">
              WhatsApp Channels do <strong>not</strong> provide a public API to verify individual
              follower/member identity or join/leave events. Our system records separate stages:
              <strong> OTP Verified</strong>, <strong>Join Claimed</strong>,{' '}
              <strong>Contact Verified</strong> (confirmed when your unique code message is
              received from your registered WhatsApp number or reviewed manually by an admin),{' '}
              <strong>Retention Verified</strong> (after the waiting period), and{' '}
              <strong>Eligible</strong>. Rewards require manual admin approval before dispatch.
            </p>
          </div>

          <div className="rf-glass-card p-5 sm:p-6 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
              <h2 className="sv-h2 text-ink m-0">Campaign Rules &amp; Eligibility</h2>
            </div>
            <p className="sv-body text-ink-secondary m-0 whitespace-pre-line leading-relaxed">
              {campaign?.rulesText ||
                '• Each normalized mobile number may register once per campaign.\n• Self-referrals and duplicate accounts are automatically blocked.\n• First valid completed registration owns referral attribution.\n• Referrals are subject to fraud review and the configured retention waiting period before becoming eligible.\n• Administrators manually review and approve every reward before dispatch.'}
            </p>
          </div>

          <div className="rf-glass-card p-5 sm:p-6 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
              <h2 className="sv-h2 text-ink m-0">Privacy &amp; Data Handling</h2>
            </div>
            <p className="sv-body text-ink-secondary m-0 whitespace-pre-line leading-relaxed">
              {campaign?.privacyText ||
                '• OTP codes, session tokens, and historical IP addresses are cryptographically hashed.\n• Device risk checks use a random pseudonymous identifier (no invasive canvas/audio fingerprinting).\n• Shared Wi-Fi or hostel devices are flagged for review only and never automatically rejected.\n• Other participants never see your full mobile number.'}
            </p>
          </div>

          {campaign?.supportContact && (
            <div className="rf-glass-card p-5 sm:p-6 flex flex-col gap-1">
              <h2 className="sv-h2 text-ink m-0">Support</h2>
              <p className="sv-body text-ink-secondary m-0 break-words">{campaign.supportContact}</p>
            </div>
          )}
        </div>
      )}
    </ReferralPublicShell>
  );
}
