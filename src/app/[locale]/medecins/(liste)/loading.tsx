import { Skeleton } from '@/shared/ui/states';

import { Brand } from '../../_components/brand';
import { PublicContainer } from '../_components/public-container';
import { ResultsSkeleton } from '../_components/results-skeleton';

/**
 * Directory placeholder with the page's own geometry (header, hero, search panel, specialty row, a
 * grid of cards of the real cards' shape), so the results replace it without moving anything.
 */
export default function DirectoryLoading() {
  return (
    <div className="min-h-dvh bg-canvas" aria-busy="true">
      <div className="border-b border-line bg-surface">
        <PublicContainer className="flex h-14 items-center gap-3 lg:h-16">
          <Brand />
          <Skeleton className="ms-auto h-9 w-28 rounded-md" />
        </PublicContainer>
      </div>

      <div className="border-b border-line bg-linear-to-b from-accent-soft/50 to-surface">
        <PublicContainer className="grid gap-6 py-8 sm:py-10 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-16 lg:py-14">
          <div className="grid max-w-2xl content-start gap-3">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-8 w-72 max-w-full lg:h-10 lg:w-96" />
            <Skeleton className="h-4 w-full max-w-xl" />
            <Skeleton className="h-4 w-2/3 max-w-md" />
          </div>
          <Skeleton className="h-[5.5rem] w-full rounded-lg lg:w-72" />
        </PublicContainer>
      </div>

      <PublicContainer className="grid grid-cols-1 gap-5 py-6 lg:gap-6 lg:py-8">
        <div className="grid gap-4 rounded-lg border border-line bg-surface p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Skeleton className="h-11 flex-1 rounded-md" />
            <Skeleton className="h-11 rounded-md sm:w-36" />
          </div>
          <Skeleton className="h-10 rounded-md md:hidden" />
          <div className="hidden gap-4 border-t border-line pt-4 md:grid md:grid-cols-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="grid gap-1.5">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-10 rounded-md" />
              </div>
            ))}
          </div>
        </div>

        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-28 shrink-0 rounded-md" />
          ))}
        </div>

        <ResultsSkeleton />
      </PublicContainer>
    </div>
  );
}
