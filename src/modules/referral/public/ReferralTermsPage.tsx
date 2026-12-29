import { useQuery } from '@tanstack/react-query';
import { Card, Skeleton } from '../../../components/ui';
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
      <header className="flex flex-col gap-1.5">
        <h1 className="sv-h1 text-ink m-0">Campaign Rules &amp; Privacy Notice</h1>
        <p className="sv-label text-ink-secondary m-0">
          Transparent eligibility rules, WhatsApp verification limits, and privacy handling.
        </p>
      </header>

      {isLoading ? (
        <Card className="p-6 flex flex-col gap-3">
          <Skeleton variant="text" />
          <Skeleton variant="text" />
          <Skeleton variant="text" />
        </Card>
      ) : (
        <div className="flex flex-col gap-5">
          <Card className="p-6 flex flex-col gap-2">
            <h2 className="sv-h2 text-ink m-0">WhatsApp Verification Disclosure</h2>
            <p className="sv-body text-ink-secondary m-0 leading-relaxed">
              WhatsApp Channels do not provide a public API to verify individual follower/member
              identity or join/leave events. Our system records separate verification stages:
              <strong> OTP Verified</strong>, <strong>Join Claimed</strong>,{' '}
              <strong>Contact Verified</strong> (confirmed when your unique verification code is
              received from your registered WhatsApp number or reviewed manually by an admin),{' '}
              <strong>Retention Verified</strong> (after the waiting period), and{' '}
              <strong>Eligible</strong>. Rewards require manual admin approval before dispatch.
            </p>
          </Card>

          <Card className="p-6 flex flex-col gap-2">
            <h2 className="sv-h2 text-ink m-0">Campaign Rules &amp; Eligibility</h2>
            <p className="sv-body text-ink-secondary m-0 whitespace-pre-line leading-relaxed">
              {campaign?.rulesText ||
                '• Each normalized phone number may register once per campaign.\n• Self-referrals and duplicate accounts are automatically blocked.\n• First valid completed registration owns referral attribution.\n• Referrals are subject to fraud review and the configured retention waiting period before becoming eligible.\n• Administrators manually review and approve every reward before dispatch.'}
            </p>
          </Card>

          <Card className="p-6 flex flex-col gap-2">
            <h2 className="sv-h2 text-ink m-0">Privacy &amp; Data Handling</h2>
            <p className="sv-body text-ink-secondary m-0 whitespace-pre-line leading-relaxed">
              {campaign?.privacyText ||
                '• OTP codes, session tokens, and historical IP addresses are cryptographically hashed.\n• Device risk checks use a random pseudonymous identifier (no invasive canvas/audio fingerprinting).\n• Shared Wi-Fi or hostel devices are flagged for review only and never automatically rejected.\n• Other participants never see your full phone number or email address.'}
            </p>
          </Card>

          {campaign?.supportContact && (
            <Card className="p-6 flex flex-col gap-1">
              <h2 className="sv-h2 text-ink m-0">Support</h2>
              <p className="sv-body text-ink-secondary m-0">{campaign.supportContact}</p>
            </Card>
          )}
        </div>
      )}
    </ReferralPublicShell>
  );
}
