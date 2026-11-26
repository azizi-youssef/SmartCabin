import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { HeaderSkeleton, PageSkeleton } from '@/shared/ui/page-skeleton';

/** Support placeholder: header with its action, then the list of requests. */
export default function SupportLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton actions={1} />
      <TableSkeleton columns={4} rows={5} />
    </PageSkeleton>
  );
}
