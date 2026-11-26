import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { HeaderSkeleton, MetricStripSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Revenue placeholder: period figures, payment methods, then one row per day. */
export default function RevenueLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton actions={1} />
      <MetricStripSkeleton count={4} />
      <SectionSkeleton>
        <TableSkeleton columns={3} rows={3} />
      </SectionSkeleton>
      <SectionSkeleton description>
        <TableSkeleton columns={5} rows={7} />
      </SectionSkeleton>
    </PageSkeleton>
  );
}
