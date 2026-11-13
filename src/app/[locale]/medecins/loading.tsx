import { Skeleton } from '@/shared/ui/states';

/** Directory placeholder with the page's own geometry, while the search runs. */
export default function DirectoryLoading() {
  return (
    <div className="min-h-dvh bg-canvas" aria-busy="true">
      <div className="h-14 border-b border-line bg-surface" />
      <div className="mx-auto grid max-w-5xl gap-5 px-4 py-6">
        <div className="grid gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-full max-w-prose" />
        </div>
        <div className="grid gap-3 rounded-lg border border-line bg-surface p-4">
          <Skeleton className="h-9 w-full" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-14" />)}
          </div>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="grid gap-3 rounded-lg border border-line bg-surface p-4">
              <div className="flex items-center gap-3">
                <Skeleton className="size-11 rounded-full" />
                <div className="grid flex-1 gap-1.5">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-9 w-full" />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
