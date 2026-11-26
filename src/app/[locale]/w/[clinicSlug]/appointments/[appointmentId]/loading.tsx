import { useTranslations } from 'next-intl';

import { DetailsSkeleton, HeaderSkeleton, ListPanelSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';

/** Appointment file placeholder: details on the start side, history on the end side. */
export default function AppointmentLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton meta actions={2} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <SectionSkeleton>
          <DetailsSkeleton rows={7} />
        </SectionSkeleton>
        <SectionSkeleton description>
          <ListPanelSkeleton rows={4} />
        </SectionSkeleton>
      </div>
    </PageSkeleton>
  );
}
