import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { denseSpan } from './metric-grid';
import { Skeleton } from './states';

/*
 * Route placeholders (`loading.tsx`). Each part has the geometry of the component it stands for
 * (PageHeader, Section, MetricStrip, bordered panels, form panels), so a navigation shows the next
 * page's frame at once and the content then replaces it without moving (UI_UX_GUIDELINES §5.4).
 * The page placeholder is the only status region; the parts inside are decorative.
 */

export function PageSkeleton({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="grid gap-6">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** PageHeader: optional context line, title, description; actions on the end side. */
export function HeaderSkeleton({
  meta = false,
  description = true,
  actions = 0,
}: {
  meta?: boolean;
  description?: boolean;
  actions?: number;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="grid min-w-0 gap-1">
        {meta ? <Skeleton className="my-0.5 h-3.5 w-28" /> : null}
        <Skeleton className="my-0.5 h-6 w-48 max-w-full" />
        {description ? <Skeleton className="my-0.5 h-4 w-80 max-w-full" /> : null}
      </div>
      {actions > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {Array.from({ length: actions }, (_, i) => (
            <Skeleton key={i} className="h-9 w-32 rounded-md" />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A row of controls (day navigation, filters) outside a table frame. */
export function ToolbarSkeleton({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {items.map((width, i) => (
        <Skeleton key={i} className={cn('h-9 rounded-md', width)} />
      ))}
    </div>
  );
}

/** A row of filter links (small pills, e.g. invoice statuses). */
export function ChipsSkeleton({ count }: { count: number }) {
  return (
    <div className="flex flex-wrap gap-1">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-7.5 w-20 rounded-md" />
      ))}
    </div>
  );
}

/** MetricStrip: one segmented strip of key figures (`dense`: the dashboard's strip, same frame and rows as the strip). */
export function MetricStripSkeleton({ count = 4, dense = false }: { count?: number; dense?: boolean }) {
  return (
    <div
      className={cn(
        'grid grid-cols-2 overflow-hidden border border-line bg-surface xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none',
        dense ? 'rounded-lg sm:grid-cols-6' : 'rounded-xl shadow-xs sm:grid-cols-3',
      )}
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={cn('-mb-px -me-px grid content-start gap-1 border-b border-e border-line px-4', dense ? ['py-3', denseSpan(i, count)] : 'py-3.5')}>
          <Skeleton className="my-0.5 h-3.5 w-24" />
          <Skeleton className={cn('my-1 w-14', dense ? 'h-7' : 'h-6')} />
          {dense ? <div className="h-4" /> : null}
        </div>
      ))}
    </div>
  );
}

/** Section: heading (and description) with optional actions, then its content. */
export function SectionSkeleton({
  description = false,
  actions = false,
  children,
  className,
}: {
  description?: boolean;
  actions?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('grid gap-3', className)}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="grid gap-0.5">
          <Skeleton className="my-1 h-4 w-40" />
          {description ? <Skeleton className="my-0.5 h-3.5 w-64 max-w-full" /> : null}
        </div>
        {actions ? <Skeleton className="h-8 w-28 rounded-md" /> : null}
      </div>
      {children}
    </div>
  );
}

/** A bordered list panel (queue, attention items, timeline). */
export function ListPanelSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-line px-4 py-3.5 last:border-b-0">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="grid flex-1 gap-1.5">
            <Skeleton className="h-3.5 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A detail panel: label and value pairs (DetailList inside a bordered surface). */
export function DetailsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="grid gap-x-6 gap-y-3 rounded-lg border border-line bg-surface p-4 sm:grid-cols-[minmax(8rem,auto)_1fr]">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="contents">
          <Skeleton className="my-0.5 h-3.5 w-24" />
          <Skeleton className="my-0.5 h-4 w-48 max-w-full" />
        </div>
      ))}
    </div>
  );
}

/** A form panel: labelled fields and the submit button. */
export function FormSkeleton({ fields = 4, columns = 2 }: { fields?: number; columns?: 1 | 2 }) {
  return (
    <div className="grid gap-4 rounded-lg border border-line bg-surface p-4">
      <div className={cn('grid gap-4', columns === 2 && 'sm:grid-cols-2')}>
        {Array.from({ length: fields }, (_, i) => (
          <div key={i} className="grid gap-1.5">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-9 rounded-md" />
          </div>
        ))}
      </div>
      <Skeleton className="h-9 w-32 rounded-md" />
    </div>
  );
}

/** A grid of small cards (waiting-room tickets, doctors' queues). */
export function CardGridSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="grid gap-3 rounded-lg border border-line bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-5 w-14 rounded-full" />
          </div>
          <Skeleton className="h-3.5 w-3/4" />
          <Skeleton className="h-3.5 w-1/2" />
        </div>
      ))}
    </div>
  );
}
