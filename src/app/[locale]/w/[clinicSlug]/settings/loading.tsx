import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { FormSkeleton, HeaderSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Settings placeholder: clinic profile, booking policy, then closures. */
export default function SettingsLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton />
      <SectionSkeleton description>
        <FormSkeleton fields={6} />
      </SectionSkeleton>
      <SectionSkeleton description>
        <FormSkeleton fields={4} />
      </SectionSkeleton>
      <SectionSkeleton description>
        <TableSkeleton columns={3} rows={3} />
      </SectionSkeleton>
    </PageSkeleton>
  );
}
