import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { StatGridSkeleton } from '@/shared/ui/stat-card';
import { Skeleton } from '@/shared/ui/states';

/** Plans placeholder: three figures, then the commercial and internal lists. */
export default function PlatformPlansLoading() {
  const t = useTranslations('common');
  return (
    <div className="grid gap-6" aria-busy="true">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-2">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-9 w-40 rounded-md" />
      </div>
      <StatGridSkeleton count={3} label={t('loading')} />
      {[0, 1].map((i) => (
        <div key={i} className="grid gap-3">
          <Skeleton className="h-5 w-48" />
          <TableSkeleton columns={6} rows={i === 0 ? 3 : 2} label={t('loading')} />
        </div>
      ))}
    </div>
  );
}
