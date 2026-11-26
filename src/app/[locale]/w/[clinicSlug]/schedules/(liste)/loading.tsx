import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { HeaderSkeleton, PageSkeleton } from '@/shared/ui/page-skeleton';

/** Schedules placeholder: one row per doctor. */
export default function SchedulesLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton />
      <TableSkeleton columns={4} rows={5} />
    </PageSkeleton>
  );
}
