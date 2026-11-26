import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { HeaderSkeleton, PageSkeleton } from '@/shared/ui/page-skeleton';

/** Services placeholder: the add action, then the table. */
export default function ServicesLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton actions={1} />
      <TableSkeleton columns={5} rows={6} />
    </PageSkeleton>
  );
}
