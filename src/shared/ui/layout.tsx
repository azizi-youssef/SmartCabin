import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';

// Locale-aware link: a bare next/link to "/w/…" would go through the locale redirect on every click.
import { Link } from '@/i18n/navigation';
import { cn } from '@/shared/lib/cn';

import { denseSpan } from './metric-grid';

/** Page title row: title + context on the start side, page actions on the end side. */
export function PageHeader({
  title,
  description,
  meta,
  metaClassName,
  badge,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  /** Extra classes of the meta line (e.g. to show it only on small screens). */
  metaClassName?: string;
  /** A discreet label next to the title, outside the heading (e.g. the scope of the page). */
  badge?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-6 gap-y-3', className)}>
      <div className="grid min-w-0 gap-1">
        {meta ? <div className={cn('text-small text-ink-muted', metaClassName)}>{meta}</div> : null}
        {badge ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-title text-ink">{title}</h1>
            {badge}
          </div>
        ) : (
          <h1 className="text-title text-ink">{title}</h1>
        )}
        {description ? <p className="max-w-prose text-body text-ink-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/**
 * Flat content section (title + optional actions), separated by space rather than cards.
 * Use one bordered surface per data region (table, list), not per heading.
 */
export function Section({
  title,
  description,
  actions,
  children,
  className,
  id,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section aria-labelledby={headingId} className={cn('grid gap-3', className)}>
      {title || actions ? (
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="grid gap-0.5">
            {title ? (
              <h2 id={headingId} className="text-heading text-ink">
                {title}
              </h2>
            ) : null}
            {description ? <p className="text-small text-ink-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export interface Metric {
  id: string;
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  /** A small figure under the value (e.g. a progress meter); it must repeat nothing the value says. */
  extra?: ReactNode;
  tone?: 'default' | 'success' | 'warning' | 'danger';
  /** Nothing to show in this figure (a zero): it recedes, so the figures that matter stand out. Dense strips only. */
  quiet?: boolean;
  /** Optional destination link to navigate to the filtered module view */
  href?: string;
}

const metricTone = {
  default: 'text-ink',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
} as const;

/**
 * Key figures as one segmented strip (not a grid of cards). Values come from the database;
 * a metric with no data shows "—", never an invented number. `dense` is the dashboard's strip: a
 * smaller frame (8px, no shadow, like the other surfaces of the page) and a figure that recedes at zero.
 */
export function MetricStrip({ metrics, label, dense = false }: { metrics: Metric[]; label: string; dense?: boolean }) {
  return (
    <dl
      aria-label={label}
      className={cn(
        'grid grid-cols-2 overflow-hidden border border-line bg-surface xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none',
        dense ? 'rounded-lg sm:grid-cols-6' : 'rounded-xl shadow-xs sm:grid-cols-3',
      )}
    >
      {metrics.map((m, index) => {
        const figure = (
          <>
            <dd className={cn('tabular', dense ? 'text-metric' : 'text-display font-semibold', dense && m.quiet && (m.tone ?? 'default') === 'default' ? 'font-medium text-ink-subtle' : metricTone[m.tone ?? 'default'])}>{m.value}</dd>
            {m.extra ? <dd>{m.extra}</dd> : null}
            {dense ? (
              // The line under the figure is always there, so every card has the same height.
              <dd className="min-h-4 text-caption text-ink-muted">{m.hint}</dd>
            ) : m.hint ? (
              <dd className="text-caption text-ink-subtle">{m.hint}</dd>
            ) : null}
          </>
        );
        // Each cell draws its bottom and end borders; the 1px overhang is clipped at the frame,
        // so wrapped rows never produce double lines.
        const cell = cn('relative -mb-px -me-px grid content-start gap-1 border-b border-e border-line px-4', dense ? ['py-3', denseSpan(index, metrics.length)] : 'py-3.5');

        if (m.href) {
          // A list of definitions holds only dt/dd groups (no link around them): the link sits in the term and
          // is stretched over the whole cell, with its focus ring drawn on that stretched area.
          return (
            <div key={m.id} className={cn(cell, 'transition-colors hover:bg-surface-sunken/60')}>
              <dt className="text-small text-ink-muted">
                <Link
                  href={m.href}
                  className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:z-10 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-accent"
                >
                  {m.label}
                  {/* Discreet arrow hinting the cell is clickable */}
                  <ArrowUpRight aria-hidden className="ms-1 inline size-3 text-accent/50" />
                </Link>
              </dt>
              {figure}
            </div>
          );
        }

        return (
          <div key={m.id} className={cell}>
            <dt className="text-small text-ink-muted">{m.label}</dt>
            {figure}
          </div>
        );
      })}
    </dl>
  );
}

/** Two-line definition list for detail panels. */
export function DetailList({ items }: { items: Array<{ label: ReactNode; value: ReactNode }> }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[minmax(8rem,auto)_1fr]">
      {items.map((item, i) => (
        <div key={i} className="contents">
          <dt className="text-small text-ink-muted">{item.label}</dt>
          <dd className="text-body text-ink">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('');
  return (
    <span
      aria-hidden
      className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-caption font-semibold text-accent-hover', className)}
    >
      {letters}
    </span>
  );
}
