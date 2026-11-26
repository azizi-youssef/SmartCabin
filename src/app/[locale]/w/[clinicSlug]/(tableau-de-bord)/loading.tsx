import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { HeaderSkeleton, ListPanelSkeleton, MetricStripSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Dashboard placeholder: day figures, the day's appointments, then queue, "À traiter" and the week. */
export default function DashboardLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton meta actions={1} />
      <MetricStripSkeleton dense count={5} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:items-start">
        <SectionSkeleton actions>
          <TableSkeleton columns={4} rows={6} />
        </SectionSkeleton>
        <div className="grid content-start gap-6">
          <SectionSkeleton>
            <ListPanelSkeleton rows={2} />
          </SectionSkeleton>
          <SectionSkeleton>
            <ListPanelSkeleton rows={3} />
          </SectionSkeleton>
        </div>
      </div>
    </PageSkeleton>
  );
}
