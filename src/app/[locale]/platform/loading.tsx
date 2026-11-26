import { useTranslations } from 'next-intl';

import { TableSkeleton } from '@/shared/ui/data-table';
import { StatGridSkeleton } from '@/shared/ui/stat-card';
import { Skeleton } from '@/shared/ui/states';

/** Clinics console placeholder with the page's own geometry (figures, filters, table). */
export default function PlatformLoading() {
  const t = useTranslations('common');
  return (
    <div className="grid gap-6" aria-busy="true">
      <div className="grid gap-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-full max-w-lg" />
      </div>
      <StatGridSkeleton label={t('loading')} />
      <div className="grid gap-4 rounded-xl border border-line bg-surface p-4 shadow-xs">
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-8 w-24 rounded-md" />)}
        </div>
        <div className="grid gap-3 border-t border-line pt-4 md:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="grid gap-1">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-9 rounded-md" />
            </div>
          ))}
        </div>
      </div>
      <TableSkeleton columns={6} rows={8} label={t('loading')} />
    </div>
  );
}
