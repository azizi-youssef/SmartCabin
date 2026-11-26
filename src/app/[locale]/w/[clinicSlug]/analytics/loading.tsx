import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { HeaderSkeleton, MetricStripSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Analytics placeholder: period figures, per doctor and per service, then per day. */
export default function AnalyticsLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton actions={1} />
      <MetricStripSkeleton count={6} />
      <div className="grid gap-6 xl:grid-cols-2">
        <SectionSkeleton>
          <TableSkeleton columns={5} rows={4} />
        </SectionSkeleton>
        <SectionSkeleton description>
          <TableSkeleton columns={5} rows={4} />
        </SectionSkeleton>
      </div>
      <SectionSkeleton>
        <TableSkeleton columns={6} rows={6} />
      </SectionSkeleton>
    </PageSkeleton>
  );
}
