import { useTranslations } from 'next-intl';

import { HeaderSkeleton, PageSkeleton, SectionSkeleton } from '@/shared/ui/page-skeleton';
import { Skeleton } from '@/shared/ui/states';

/** One support conversation: header, then the messages. */
export default function SupportTicketLoading() {
  const t = useTranslations('common');
  return (
    <PageSkeleton label={t('loading')}>
      <HeaderSkeleton meta />
      <SectionSkeleton>
        <div className="grid gap-3">
          {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24 rounded-lg" />)}
        </div>
      </SectionSkeleton>
    </PageSkeleton>
  );
}
