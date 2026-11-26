import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { HeaderSkeleton, PageSkeleton } from '@/shared/ui/page-skeleton';

/** Patient list placeholder: search in the table frame, then the rows. */
export default function PatientsLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton actions={1} />
      <TableSkeleton columns={5} rows={10} toolbar={['w-full max-w-md', 'w-24']} />
    </PageSkeleton>
  );
}
