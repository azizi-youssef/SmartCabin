import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { HeaderSkeleton, MetricStripSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Notifications dashboard skeleton: KPIs, channel breakdown, log, rules & templates. */
export default function NotificationsLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton />
      <MetricStripSkeleton count={4} />
      <SectionSkeleton description>
        <TableSkeleton columns={6} rows={6} />
      </SectionSkeleton>
      <SectionSkeleton description>
        <TableSkeleton columns={6} rows={4} />
      </SectionSkeleton>
    </PageSkeleton>
  );
}
