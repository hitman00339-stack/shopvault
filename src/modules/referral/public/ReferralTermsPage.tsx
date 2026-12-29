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
        <span className="sv-chip rf-shimmer-badge self-start font-bold px-3.5 py-1">
          {t.terms.badge}
        </span>
        <h1 className="sv-h1 rf-shimmer-text m-0">{t.terms.title}</h1>
        <p className="sv-label text-ink-secondary m-0 leading-relaxed">{t.terms.subtitle}</p>
      </header>

      {isLoading ? (
        <div className="rf-glass-card p-6 flex flex-col gap-3">
          <Skeleton variant="text" />
          <Skeleton variant="text" />
          <Skeleton variant="text" />
        </div>
      ) : (
        <div className="flex flex-col gap-4 sm:gap-5">
          <div className="rf-glass-card rf-card-glow-hover p-5 sm:p-6 flex flex-col gap-2.5">
            <div className="flex items-center gap-2.5">
              <span className="rf-sticker w-10 h-10">
                <Smartphone className="w-5 h-5" aria-hidden="true" />
              </span>
              <h2 className="sv-h2 text-ink m-0">{t.terms.smsTitle}</h2>
            </div>
            <p className="sv-body text-ink-secondary m-0 leading-relaxed">{t.terms.smsBody}</p>
          </div>

          <div className="rf-glass-card rf-card-glow-hover p-5 sm:p-6 flex flex-col gap-2.5">
            <div className="flex items-center gap-2.5">
              <span className="rf-sticker rf-sticker--amber w-10 h-10">
                <MessageCircle className="w-5 h-5" aria-hidden="true" />
              </span>
              <h2 className="sv-h2 text-ink m-0">{t.terms.waTitle}</h2>
            </div>
            <p className="sv-body text-ink-secondary m-0 leading-relaxed">{t.terms.waBody}</p>
          </div>

          <div className="rf-glass-card p-5 sm:p-6 flex flex-col gap-2.5">
            <div className="flex items-center gap-2.5">
              <span className="rf-sticker w-10 h-10">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </span>
              <h2 className="sv-h2 text-ink m-0">{t.terms.rulesTitle}</h2>
            </div>
            <p className="sv-body text-ink-secondary m-0 whitespace-pre-line leading-relaxed">
              {campaign?.rulesText || t.terms.rulesFallback}
            </p>
          </div>

          <div className="rf-glass-card p-5 sm:p-6 flex flex-col gap-2.5">
            <div className="flex items-center gap-2.5">
              <span className="rf-sticker w-10 h-10">
                <Lock className="w-5 h-5" aria-hidden="true" />
              </span>
              <h2 className="sv-h2 text-ink m-0">{t.terms.privacyTitle}</h2>
            </div>
            <p className="sv-body text-ink-secondary m-0 whitespace-pre-line leading-relaxed">
              {campaign?.privacyText || t.terms.privacyFallback}
            </p>
          </div>

          {campaign?.supportContact && (
            <div className="rf-glass-card p-5 sm:p-6 flex flex-col gap-1">
              <h2 className="sv-h2 text-ink m-0">{t.terms.supportTitle}</h2>
              <p className="sv-body text-ink-secondary m-0 break-words">{campaign.supportContact}</p>
            </div>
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
