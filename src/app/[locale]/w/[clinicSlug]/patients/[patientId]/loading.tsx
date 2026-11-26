import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { DetailsSkeleton, HeaderSkeleton, ListPanelSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Patient file placeholder: identity and consents on the start side, records and appointments on the end side. */
export default function PatientLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton meta actions={2} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="grid content-start gap-6">
          <SectionSkeleton>
            <DetailsSkeleton rows={6} />
          </SectionSkeleton>
          <SectionSkeleton description>
            <DetailsSkeleton rows={3} />
          </SectionSkeleton>
        </div>
        <div className="grid content-start gap-6">
          <SectionSkeleton actions>
            <ListPanelSkeleton rows={2} />
          </SectionSkeleton>
          <SectionSkeleton actions>
            <TableSkeleton columns={5} rows={5} />
          </SectionSkeleton>
        </div>
      </div>
    </PageSkeleton>
  );
}
