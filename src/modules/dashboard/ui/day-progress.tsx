import { cn } from '@/shared/lib/cn';

/**
 * How far the day has gone: completed appointments out of those still expected today
 * (cancelled ones excluded). A single-series meter: teal fill on a lighter teal track
 * (3.5:1 between them), fully rounded, 8px; the sentence carries the figures, so the bar is
 * decorative for assistive technology and only repeats them as a tooltip.
 */
export function DayProgress({ done, expected, label, className }: { done: number; expected: number; label: string; className?: string }) {
  if (expected <= 0) return null;
  const share = Math.min(1, Math.max(0, done / expected));
  return (
    <div className={cn('grid gap-1.5', className)}>
      <div aria-hidden title={label} className="h-2.5 w-full overflow-hidden rounded-full bg-accent-line/60">
        {share > 0 ? (
          <div
            className="h-full rounded-full bg-gradient-to-r from-teal-500 to-accent transition-[width] duration-700 ease-out motion-reduce:transition-none"
            style={{ width: `${share * 100}%` }}
          />
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-caption text-ink-muted">{label}</span>
        <span className="text-caption tabular text-ink-subtle">{done}/{expected}</span>
      </div>
    </div>
  );
}

/** Completed out of expected today: everything except cancellations (those will not happen). */
export function dayProgress(summary: { total: number; completed: number; cancelled: number }): { done: number; expected: number } {
  return { done: summary.completed, expected: Math.max(0, summary.total - summary.cancelled) };
}
