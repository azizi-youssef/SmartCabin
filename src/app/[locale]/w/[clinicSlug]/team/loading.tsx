import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { HeaderSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Team placeholder: members, then pending invitations. */
export default function TeamLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton actions={1} />
      <TableSkeleton columns={5} rows={6} />
      <SectionSkeleton description>
        <TableSkeleton columns={4} rows={2} />
      </SectionSkeleton>
    </PageSkeleton>
  );
}
