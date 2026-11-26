import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { CardGridSkeleton, HeaderSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Reception placeholder: waiting room, then the day list with its day navigation and doctor filter. */
export default function ReceptionLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton actions={2} />
      <SectionSkeleton description>
        <CardGridSkeleton count={3} />
      </SectionSkeleton>
      <TableSkeleton columns={6} rows={8} toolbar={['w-56', 'w-44']} />
    </PageSkeleton>
  );
}
