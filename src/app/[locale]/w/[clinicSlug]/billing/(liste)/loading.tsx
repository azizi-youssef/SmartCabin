import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { ChipsSkeleton, HeaderSkeleton, PageSkeleton } from '@/shared/ui/page-skeleton';

/** Invoice list placeholder: status filters, search in the table frame, then the rows. */
export default function BillingLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton actions={1} />
      <ChipsSkeleton count={5} />
      <TableSkeleton columns={6} rows={10} toolbar={['w-full max-w-md', 'w-24']} />
    </PageSkeleton>
  );
}
