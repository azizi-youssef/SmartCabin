import { useTranslations } from 'next-intl';

import { Skeleton } from '@/shared/ui/states';

/**
 * Placeholder of the results area (count line and a grid of cards of the real cards' shape). Shown by
 * `loading.tsx` while the page loads, and by the `Suspense` around the results while a search runs, so the
 * search panel and the filters stay where they are.
 */
export function ResultsSkeleton({ count = 6 }: { count?: number }) {
  const t = useTranslations('common');
  return (
    <div role="status" aria-busy="true" aria-label={t('loading')} className="grid gap-5">
      <Skeleton className="h-6 w-32" />
      <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
        {Array.from({ length: count }, (_, i) => (
          <li key={i} className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-4 sm:p-5">
            <div className="flex items-start gap-3.5">
              <Skeleton className="size-12 shrink-0 rounded-full" />
              <div className="grid flex-1 gap-2 pt-1">
                <Skeleton className="h-4 w-40 max-w-full" />
                <Skeleton className="h-3.5 w-24" />
              </div>
            </div>
            <Skeleton className="h-14 w-full rounded-md" />
            <div className="grid gap-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3.5 w-1/2" />
            </div>
            <div className="mt-auto grid gap-3 border-t border-line pt-4">
              <Skeleton className="h-5 w-full" />
              <div className="grid grid-cols-2 gap-2.5">
                <Skeleton className="h-10 rounded-md" />
                <Skeleton className="h-10 rounded-md" />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
