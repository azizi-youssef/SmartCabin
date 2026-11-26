import { useTranslations } from 'next-intl';

import { HeaderSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';
import { Skeleton } from '@/shared/ui/states';

/** Preferences placeholder: header, then the appearance panel. */
export default function PreferencesLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton />
      <SectionSkeleton description>
        <Skeleton className="h-32 rounded-lg" />
      </SectionSkeleton>
    </PageSkeleton>
  );
}
