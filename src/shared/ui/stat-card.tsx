import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Link } from '@/i18n/navigation';
import { cn } from '@/shared/lib/cn';

import { Skeleton } from './states';

export type StatTone = 'default' | 'accent' | 'warning' | 'danger' | 'success';

const iconTone: Record<StatTone, string> = {
  default: 'bg-surface-sunken text-ink-muted',
  accent: 'bg-accent-soft text-accent-hover',
  success: 'bg-success-bg text-success',
  warning: 'bg-warning-bg text-warning',
  danger: 'bg-danger-bg text-danger',
};

export interface StatCardProps {
  label: ReactNode;
  value: ReactNode;
  /** One line under the value saying what the figure counts, or what to do about it. */
  description: ReactNode;
  icon: LucideIcon;
  /** Colors the icon tile only: the value stays ink and the description says why. */
  tone?: StatTone;
  /** Opens the list behind the figure. */
  href?: string;
  /** Accessible name of the link when the visible text is not enough. */
  linkLabel?: string;
}

/**
 * One key figure as an independent card: icon tile, label, value, description. Used where a
 * page needs separate, actionable figures (platform console, UI_UX_GUIDELINES §5.6b); elsewhere
 * a MetricStrip remains the default. Values come from the database, "—" when there is none.
 */
export function StatCard({ label, value, description, icon: Icon, tone = 'default', href, linkLabel }: StatCardProps) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="text-small font-medium text-ink-muted">{label}</span>
        <span aria-hidden className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4', iconTone[tone])}>
          <Icon />
        </span>
      </div>
      <span className="tabular text-display font-semibold leading-none text-ink">{value}</span>
      <span className="text-caption text-ink-subtle">{description}</span>
    </>
  );
  const frame = 'grid h-full content-start gap-2 rounded-xl border border-line bg-surface p-4 shadow-xs';
  if (!href) return <div className={frame}>{body}</div>;
  return (
    <Link
      href={href}
      aria-label={linkLabel}
      className={cn(frame, 'focus-ring transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-px hover:border-line-strong hover:shadow-sm motion-reduce:transition-none motion-reduce:hover:translate-y-0')}
    >
      {body}
    </Link>
  );
}

/** Responsive grid of stat cards: 1 column on small phones, 2, then 3, then all on one row from 2xl. */
export function StatGrid({ label, children, columns = 6 }: { label: string; children: ReactNode; columns?: 3 | 6 }) {
  return (
    <section aria-label={label}>
      <ul className={cn('grid grid-cols-1 gap-3 min-[420px]:grid-cols-2', columns === 6 ? 'lg:grid-cols-3 2xl:grid-cols-6' : 'lg:grid-cols-3')}>
        {Array.isArray(children) ? children.map((c, i) => <li key={i} className="min-w-0">{c}</li>) : <li className="min-w-0">{children}</li>}
      </ul>
    </section>
  );
}

/** Placeholder with the geometry of a StatGrid. */
export function StatGridSkeleton({ count = 6, label }: { count?: number; label: string }) {
  return (
    <div role="status" aria-label={label} className={cn('grid grid-cols-1 gap-3 min-[420px]:grid-cols-2', count === 6 ? 'lg:grid-cols-3 2xl:grid-cols-6' : 'lg:grid-cols-3')}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="grid gap-2 rounded-xl border border-line bg-surface p-4 shadow-xs">
          <div className="flex items-start justify-between">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="size-8 rounded-lg" />
          </div>
          <Skeleton className="h-7 w-16" />
          <Skeleton className="h-3 w-32" />
        </div>
      ))}
    </div>
  );
}
