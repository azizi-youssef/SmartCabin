import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { StatGridSkeleton } from '@/shared/ui/stat-card';
import { Skeleton } from '@/shared/ui/states';

/** Placeholder of the platform lists (users, audit) and of the monitoring figures, with the pages' own geometry. */
export function PlatformListLoading({ figures = false }: { figures?: boolean }) {
  const t = useTranslations('common');
  return (
    <div className="grid gap-6" aria-busy="true">
      <div className="grid gap-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-full max-w-lg" />
      </div>
      {figures ? (
        <>
          <StatGridSkeleton count={3} label={t('loading')} />
          <StatGridSkeleton count={3} label={t('loading')} />
        </>
      ) : (
        <>
          <div className="grid gap-3 rounded-xl border border-line bg-surface p-4 shadow-xs md:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="grid gap-1">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-9 rounded-md" />
              </div>
            ))}
          </div>
          <TableSkeleton columns={5} rows={8} label={t('loading')} />
        </>
      )}
    </div>
  );
}
