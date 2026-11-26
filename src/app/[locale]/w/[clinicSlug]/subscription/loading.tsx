import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { DetailsSkeleton, FormSkeleton, HeaderSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Subscription placeholder: current plan and limits, then the change request. */
export default function SubscriptionLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <SectionSkeleton>
          <DetailsSkeleton rows={5} />
        </SectionSkeleton>
        <SectionSkeleton description>
          <TableSkeleton columns={3} rows={3} />
        </SectionSkeleton>
      </div>
      <SectionSkeleton description>
        <FormSkeleton fields={2} columns={1} />
      </SectionSkeleton>
    </PageSkeleton>
  );
}
