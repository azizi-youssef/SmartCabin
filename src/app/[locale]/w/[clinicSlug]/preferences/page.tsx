import { getTranslations } from 'next-intl/server';

import { AppearanceSettings } from '@/modules/tenancy/ui/appearance';
import { loadWorkspace } from '@/modules/tenancy/workspace';
import { PageHeader, Section } from '@/shared/ui/layout';

export async function generateMetadata() {
  const t = await getTranslations('preferences');
  return { title: t('title') };
}

/**
 * Personal preferences, open to every member of the clinic whatever their role: theme and language.
 * They belong to the person and the device (cookie), not to the clinic, so no permission is needed
 * beyond being signed in to the workspace.
 */
export default async function PreferencesPage({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  const t = await getTranslations();
  const result = await loadWorkspace(clinicSlug);
  if (result.status !== 'ok') return null;
  return (
    <>
      <PageHeader title={t('preferences.title')} description={t('preferences.subtitle')} />
      <Section id="appearance" title={t('settings.appearance.title')} description={t('settings.appearance.hint')}>
        <AppearanceSettings />
      </Section>
    </>
  );
}
