import { useQuery } from '@tanstack/react-query';
import { Lock, MessageCircle, ShieldCheck, Smartphone } from 'lucide-react';
import { Skeleton } from '../../../components/ui';
import { fetchPublicCampaign } from '../../../lib/referralApi';
import { useReferralI18n } from '../i18n';
import { ReferralPublicShell } from './ReferralSharedChrome';

function ReferralTermsBody() {
  const { t } = useReferralI18n();
  const { data, isLoading } = useQuery({
    queryKey: ['referral', 'public-campaign'],
    queryFn: () => fetchPublicCampaign(),
  });
  const campaign = data?.campaign ?? null;

  return (
    <>
      <header className="flex flex-col gap-2 max-w-2xl">
        <span className="rf-chip rf-chip--accent self-start">{t.terms.badge}</span>
        <h1 className="rf-title-h1">{t.terms.title}</h1>
        <p className="rf-body">{t.terms.subtitle}</p>
      </header>

      {isLoading ? (
        <div className="rf-card flex flex-col gap-3" aria-busy="true">
          <Skeleton variant="text" />
          <Skeleton variant="text" />
          <Skeleton variant="text" />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <section className="rf-card flex flex-col gap-2.5">
            <div className="flex items-center gap-3">
              <span className="rf-icon-tile">
                <Smartphone className="w-5 h-5" aria-hidden="true" />
              </span>
              <h2 className="rf-title-h2">{t.terms.smsTitle}</h2>
            </div>
            <p className="rf-body">{t.terms.smsBody}</p>
          </section>

          <section className="rf-card flex flex-col gap-2.5">
            <div className="flex items-center gap-3">
              <span className="rf-icon-tile rf-icon-tile--warning">
                <MessageCircle className="w-5 h-5" aria-hidden="true" />
              </span>
              <h2 className="rf-title-h2">{t.terms.waTitle}</h2>
            </div>
            <p className="rf-body">{t.terms.waBody}</p>
          </section>

          <section className="rf-card flex flex-col gap-2.5">
            <div className="flex items-center gap-3">
              <span className="rf-icon-tile">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </span>
              <h2 className="rf-title-h2">{t.terms.rulesTitle}</h2>
            </div>
            <p className="rf-body whitespace-pre-line">
              {campaign?.rulesText || t.terms.rulesFallback}
            </p>
          </section>

          <section className="rf-card flex flex-col gap-2.5">
            <div className="flex items-center gap-3">
              <span className="rf-icon-tile">
                <Lock className="w-5 h-5" aria-hidden="true" />
              </span>
              <h2 className="rf-title-h2">{t.terms.privacyTitle}</h2>
            </div>
            <p className="rf-body whitespace-pre-line">
              {campaign?.privacyText || t.terms.privacyFallback}
            </p>
          </section>

          {campaign?.supportContact && (
            <section className="rf-card flex flex-col gap-1">
              <h2 className="rf-title-h2">{t.terms.supportTitle}</h2>
              <p className="rf-body break-words">{campaign.supportContact}</p>
            </section>
          )}
        </div>
      )}
    </>
  );
}

export function ReferralTermsPage() {
  return (
    <ReferralPublicShell>
      <ReferralTermsBody />
    </ReferralPublicShell>
  );
}
