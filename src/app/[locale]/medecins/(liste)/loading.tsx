import { Skeleton } from '@/shared/ui/states';

/** Directory placeholder with the page's own geometry, while the search runs. */
export default function DirectoryLoading() {
  return (
    <div className="min-h-dvh bg-canvas" aria-busy="true">
      <div className="h-14 border-b border-line bg-surface" />

      {/* Hero skeleton matching page.tsx */}
      <div className="border-b border-line bg-surface">
        <div className="mx-auto max-w-5xl px-4 py-8 sm:py-10">
          <Skeleton className="mb-2 h-4 w-28" />
          <Skeleton className="h-8 w-72 sm:w-96" />
          <Skeleton className="mt-2 h-4 w-full max-w-xl" />
          <Skeleton className="mt-3 h-6 w-36 rounded-full" />
        </div>
      </div>

      <div className="mx-auto grid max-w-5xl gap-6 px-4 py-6">
        {/* Search & filters skeleton */}
        <div className="grid gap-3.5 rounded-xl border border-line bg-surface p-4 shadow-xs sm:p-5">
          <div className="flex gap-2.5">
            <Skeleton className="h-10 flex-1 rounded-md" />
            <Skeleton className="h-10 w-28 rounded-md" />
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="grid gap-1">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-9 rounded-md" />
              </div>
            ))}
          </div>
        </div>

        {/* Specialty filter chips skeleton */}
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-24 rounded-full" />
          ))}
        </div>

        {/* Doctor cards grid skeleton */}
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="flex h-full flex-col rounded-xl border border-line bg-surface p-4 shadow-xs">
              <div className="flex items-start gap-3">
                <Skeleton className="size-12 shrink-0 rounded-full" />
                <div className="grid flex-1 gap-1.5">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-20" />
                </div>
              </div>
              <div className="mt-3 grid gap-1 border-t border-line/70 pt-2.5">
                <Skeleton className="h-3.5 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <div className="mt-3">
                <Skeleton className="h-12 w-full rounded-lg" />
              </div>
              <div className="mt-auto grid gap-2.5 border-t border-line/70 pt-3">
                <Skeleton className="h-3.5 w-24" />
                <div className="grid grid-cols-2 gap-2">
                  <Skeleton className="h-8 rounded-md" />
                  <Skeleton className="h-8 rounded-md" />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
