import { ShieldCheck } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import { ProfileForm } from '@/modules/identity/ui/profile-form';
import { AppearanceSettings } from '@/modules/tenancy/ui/appearance';
import { loadMemberships } from '@/modules/tenancy/workspace';
import { getSupabase } from '@/shared/lib/supabase/server';
import { Badge } from '@/shared/ui/badge';
import { PageHeader, Section } from '@/shared/ui/layout';
import { ErrorState, UnavailableState } from '@/shared/ui/states';

export async function generateMetadata() {
  const t = await getTranslations('profile');
  return { title: t('title') };
}

/**
 * The platform administrator's own profile: name, phone and e-mail language (user_profiles, own row
 * only), the sign-in security level of this session, and the appearance of the application on this
 * device. Nothing here concerns a clinic or a patient.
 */
export default async function PlatformProfilePage() {
  const t = await getTranslations();
  const memberships = await loadMemberships();
  const header = <PageHeader title={t('profile.title')} description={t('profile.subtitle')} />;
  if (memberships.status !== 'ok') {
    return (<>{header}<div className="rounded-xl border border-line bg-surface"><UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} /></div></>);
  }
  if (!memberships.isPlatformAdmin) {
    return (<>{header}<div className="rounded-xl border border-line bg-surface"><ErrorState title={t('states.forbiddenTitle')} description={t('platform.forbidden')} /></div></>);
  }
  const { session } = memberships;
  const supabase = await getSupabase();
  const { data } = supabase
    ? await supabase.from('user_profiles').select('full_name, phone_e164, locale').eq('id', session.userId).maybeSingle()
    : { data: null };

  return (
    <>
      {header}
      <Section id="profile" title={t('profile.identityTitle')} description={t('profile.identityHint')}>
        <ProfileForm
          email={session.email ?? ''}
          initial={{ fullName: data?.full_name ?? '', phone: data?.phone_e164 ?? '', locale: data?.locale === 'ar' ? 'ar' : 'fr' }}
        />
      </Section>
      <Section id="security" title={t('profile.securityTitle')}>
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface p-4 sm:p-5">
          <ShieldCheck aria-hidden className="size-5 text-success" />
          <span className="text-body text-ink">{t('profile.mfaActive')}</span>
          <Badge tone={session.aal === 'aal2' ? 'success' : 'warning'} dot>{session.aal === 'aal2' ? t('profile.mfaVerified') : t('profile.mfaNotVerified')}</Badge>
        </div>
      </Section>
      <Section id="appearance" title={t('settings.appearance.title')} description={t('settings.appearance.hint')}>
        <AppearanceSettings />
      </Section>
    </>
  );
}
