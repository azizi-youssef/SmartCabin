import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { FormSkeleton, HeaderSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Doctor's schedule placeholder: regular hours, then overrides and time off. */
export default function DoctorScheduleLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton meta />
      <SectionSkeleton description>
        <FormSkeleton fields={7} columns={1} />
      </SectionSkeleton>
      <SectionSkeleton description actions>
        <TableSkeleton columns={4} rows={3} />
      </SectionSkeleton>
      <SectionSkeleton description actions>
        <TableSkeleton columns={4} rows={3} />
      </SectionSkeleton>
    </PageSkeleton>
  );
}
