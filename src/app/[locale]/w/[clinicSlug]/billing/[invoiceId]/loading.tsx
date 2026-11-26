import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { DetailsSkeleton, HeaderSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Invoice placeholder: lines on the start side, details and payments on the end side. */
export default function InvoiceLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton meta actions={2} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,1.4fr)]">
        <SectionSkeleton>
          <TableSkeleton columns={4} rows={4} />
        </SectionSkeleton>
        <div className="grid content-start gap-6">
          <SectionSkeleton>
            <DetailsSkeleton rows={5} />
          </SectionSkeleton>
          <SectionSkeleton description>
            <TableSkeleton columns={3} rows={2} />
          </SectionSkeleton>
        </div>
      </div>
    </PageSkeleton>
  );
}
