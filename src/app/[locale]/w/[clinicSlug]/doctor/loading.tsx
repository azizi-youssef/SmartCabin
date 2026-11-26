import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { HeaderSkeleton, ListPanelSkeleton, MetricStripSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Doctor's console placeholder: day figures, the queue, the next patient and the agenda. */
export default function DoctorLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton meta />
      <MetricStripSkeleton count={4} />
      <ListPanelSkeleton rows={3} />
      <SectionSkeleton>
        <ListPanelSkeleton rows={1} />
      </SectionSkeleton>
      <SectionSkeleton>
        <TableSkeleton columns={5} rows={6} />
      </SectionSkeleton>
    </PageSkeleton>
  );
}
