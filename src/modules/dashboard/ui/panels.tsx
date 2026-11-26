import {
  AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, CheckCircle2, CircleAlert, Info, Minus, PlugZap, Users, type LucideIcon,
} from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { periodRange, ratio } from '@/modules/analytics/kpi';
import { loadKpis, type KpiRow } from '@/modules/analytics/queries';
import type { loadDayQueue } from '@/modules/reception/queries';
import { waitingOrder } from '@/modules/reception/queue';
import { FlowButton } from '@/modules/reception/ui/queue-controls';
import { loadMySubscription } from '@/modules/subscriptions/queries';
import { loadBookingPolicy, loadDpaStatus } from '@/modules/tenancy/queries';
import { cn } from '@/shared/lib/cn';
import { formatDateTime, formatLocalDay, formatMoney, formatNumber, formatPercent, formatWeekdayName } from '@/shared/lib/format';
import { Badge, type BadgeTone } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/states';
import { Tooltip } from '@/shared/ui/tooltip';

import { attentionItems, daysUntil, type AttentionTone } from '../attention';
import { loadMoneyDue, loadPendingRequests } from '../queries';
import { describeDelta, formatDelta, isFavourable, rateChange, type Delta, type Direction } from '../trend';
import { weekBars } from '../week-chart';

/*
 * Dashboard panels (server components). Each loads its own data, so the page streams them in
 * behind placeholders of the same shape; each loads only what the caller's role may see.
 * Secondary text uses `text-ink-muted` (6.6:1 on the page background); `ink-subtle` is 4.3:1 there.
 */

/** The part of the workspace the panels need (no Supabase client, no session token). */
export interface DashboardScope {
  clinicId: string;
  slug: string;
  timezone: string;
  today: string;
  can: (permission: string) => boolean;
  doctorNames: ReadonlyMap<string, string>;
  /** The caller's own doctor records in this clinic (empty for roles that are not practitioners). */
  myDoctorIds: readonly string[];
  /** A doctor-role member: their own day is the doctor's console, and the page's main button leads there. */
  practitionerOnly: boolean;
}

function PanelFrame({ title, action, children, labelledBy }: { title: string; action?: ReactNode; children: ReactNode; labelledBy: string }) {
  return (
    <section aria-labelledby={labelledBy} className="grid content-start gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id={labelledBy} className="text-heading font-semibold text-ink tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A note in a panel's frame (empty or unavailable), with an action when there is one to offer. */
function PanelNote({ icon: Icon = Info, children, action }: { icon?: LucideIcon; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-lg border border-line bg-surface-muted/50 px-4 py-3">
      <p className="flex min-w-0 flex-1 items-start gap-2 text-small text-ink-muted">
        <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-subtle" />
        <span>{children}</span>
      </p>
      {action}
    </div>
  );
}

function PanelLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="focus-ring inline-flex items-center gap-1 rounded-sm text-small font-semibold text-accent transition-colors hover:text-accent-hover hover:underline">
      {children}
      <ArrowRight aria-hidden className="size-3.5 flip-rtl" />
    </Link>
  );
}

/** Placeholder with the geometry of a panel (no layout jump when it arrives). */
export function PanelSkeleton({ rows = 3, title }: { rows?: number; title: string }) {
  return (
    <div className="grid content-start gap-3" aria-busy="true" aria-label={title}>
      <Skeleton className="h-5 w-36" />
      <div className="grid gap-0 overflow-hidden rounded-lg border border-line bg-surface">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="border-b border-line px-4 py-3.5 last:border-b-0">
            <Skeleton className="h-4 w-3/4" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * "Périmètre : mes rendez-vous": a discreet label by the title for a practitioner-only member, with the
 * full sentence in a tooltip (hover and keyboard focus) and, for screen readers, after the label.
 */
export async function ScopeBadge() {
  const t = await getTranslations('dashboard');
  return (
    <Tooltip content={t('scopeOwn')}>
      <span tabIndex={0} className="focus-ring inline-flex cursor-help items-center gap-1.5 rounded-sm border border-line bg-surface px-2 py-0.5 text-caption font-medium text-ink-muted">
        <Info aria-hidden className="size-3.5 shrink-0" />
        {t('scopeBadge')}
        <span className="sr-only">. {t('scopeOwn')}</span>
      </span>
    </Tooltip>
  );
}

const TONE_ICON: Record<AttentionTone, typeof CircleAlert> = { danger: CircleAlert, warning: AlertTriangle, info: Info };
const TONE_CLASS: Record<AttentionTone, string> = { danger: 'text-danger', warning: 'text-warning', info: 'text-info' };

/** "À traiter": the actions waiting for someone, most urgent first. */
export async function AttentionPanel({ scope, unresolvedToday }: { scope: DashboardScope; unresolvedToday: number | null }) {
  const t = await getTranslations();
  const locale = (await getLocale()) as Locale;
  const base = `/w/${scope.slug}`;
  const [pending, money, subscription, dpa, policy] = await Promise.all([
    scope.can('appointments.view') ? loadPendingRequests(scope.clinicId) : null,
    scope.can('invoices.view') ? loadMoneyDue(scope.clinicId) : null,
    scope.can('subscription.view') ? loadMySubscription(scope.clinicId) : null,
    scope.can('legal.accept_clinic_dpa') ? loadDpaStatus(scope.clinicId) : null,
    scope.can('clinic.settings.update') ? loadBookingPolicy(scope.clinicId) : null,
  ]);
  const sub = subscription?.status === 'ok' ? subscription.data : null;
  const items = attentionItems({
    base,
    subscription: sub ? { status: sub.status, trialEndsInDays: daysUntil(sub.trialEndsAt, new Date()) } : null,
    dpaPending: dpa?.status === 'ok' && dpa.data !== null && dpa.data.acceptedAt === null,
    pendingRequests: pending?.status === 'ok' ? pending.data.total : 0,
    unresolvedToday: unresolvedToday ?? 0,
    unpaid: money?.status === 'ok' ? { count: money.data.unpaidCount, balance: money.data.balanceMad } : null,
    drafts: money?.status === 'ok' ? money.data.draftCount : 0,
    onlineBookingOff: policy?.status === 'ok' && policy.data !== null && !policy.data.onlineBookingEnabled,
  });
  const failed = [pending, money, subscription, dpa, policy].some((r) => r !== null && r.status !== 'ok');

  return (
    <PanelFrame title={t('dashboard.attention.title')} labelledBy="attention-title">
      {items.length === 0 ? (
        // Nothing to do is not an event: one quiet line, not a box.
        <p className="flex items-center gap-2 text-small text-ink-muted">
          <CheckCircle2 aria-hidden className="size-4 shrink-0 text-success" />
          {failed ? t('dashboard.attention.partial') : t('dashboard.attention.none')}
        </p>
      ) : (
        <ul className="grid overflow-hidden rounded-lg border border-line bg-surface">
          {items.map((item) => {
            const Icon = TONE_ICON[item.tone];
            const values = 'amount' in item.values ? { ...item.values, amount: formatMoney(locale, String(item.values['amount'])) } : item.values;
            return (
              <li key={item.id} className="border-b border-line last:border-b-0">
                <Link href={item.href} className="focus-ring flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-surface-sunken">
                  <Icon aria-hidden className={cn('mt-0.5 size-4 shrink-0', TONE_CLASS[item.tone])} />
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="text-body font-semibold text-ink">{t(`dashboard.attention.${item.id}.title`, values)}</span>
                    <span className="text-small text-ink-muted">{t(`dashboard.attention.${item.id}.body`, values)}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-caption font-medium text-ink shadow-xs">
                    {t('dashboard.attention.handle')}
                    <ArrowRight aria-hidden="true" className="size-3 text-ink-muted flip-rtl" />
                  </span>
                </Link>
                {item.id === 'pendingRequests' && pending?.status === 'ok' ? (
                  <ul className="grid gap-1 px-4 pb-3 ps-11">
                    {pending.data.next.map((p) => (
                      <li key={p.id}>
                        <Link href={`${base}/appointments/${p.id}`} className="focus-ring flex flex-wrap gap-x-2 rounded-sm text-small text-accent hover:underline">
                          <time dateTime={p.startsAt} className="tabular">{formatDateTime(locale, p.startsAt, scope.timezone)}</time>
                          <span className="text-ink-muted">{[p.patientName, scope.doctorNames.get(p.doctorId)].filter(Boolean).join(' · ')}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </PanelFrame>
  );
}

const SESSION_TONE: Record<string, BadgeTone> = { planned: 'neutral', open: 'success', paused: 'warning', closed: 'neutral' };

/**
 * "Files d'attente": each doctor's day right now (queue.view; a doctor sees their own). The queue is
 * loaded by the page (it also decides the doctor's "Ouvrir ma journée" button), so it is passed in.
 * When no day is open, the card offers to open one, except for a doctor-role member, whose page already
 * has that button in its header (the same command twice on one screen would be noise): for an owner who
 * is also a practitioner it is the console's command (`FlowButton` openDay); for anyone else it leads to
 * reception, where those controls are.
 */
export async function QueuePanel({ scope, queue }: { scope: DashboardScope; queue: Awaited<ReturnType<typeof loadDayQueue>> }) {
  const t = await getTranslations();
  const base = `/w/${scope.slug}`;
  // A doctor's own queue is their console, not the front desk.
  const action = scope.can('appointments.book') && !scope.practitionerOnly ? <PanelLink href={`${base}/reception`}>{t('dashboard.openReception')}</PanelLink> : null;
  if (queue.status !== 'ok') {
    return (
      <PanelFrame title={t('dashboard.queue.title')} labelledBy="queue-title" action={action}>
        <PanelNote icon={PlugZap}>{t('dashboard.panelUnavailable')}</PanelNote>
      </PanelFrame>
    );
  }
  const rows = queue.data.sessions.map((s) => {
    const entries = queue.data.entries.filter((e) => e.sessionId === s.id);
    return {
      session: s,
      waiting: waitingOrder(entries).length,
      inConsultation: entries.find((e) => e.state === 'in_consultation')?.ticketNumber ?? null,
    };
  });

  const myDoctorId = scope.myDoctorIds[0];
  const openDay =
    scope.practitionerOnly ? null
    : scope.can('queue.manage_session') && myDoctorId ? (
      <FlowButton kind="openDay" id={myDoctorId} variant="secondary" size="sm">{t('dashboard.queue.emptyAction')}</FlowButton>
    ) : scope.can('appointments.view') ? (
      <Button asChild variant="secondary" size="sm">
        <Link href={`${base}/reception`}>{t('dashboard.queue.emptyAction')}</Link>
      </Button>
    ) : null;

  return (
    <PanelFrame title={t('dashboard.queue.title')} labelledBy="queue-title" action={action}>
      {rows.length === 0 ? (
        <PanelNote icon={Users} action={openDay}>{t('dashboard.queue.empty')}</PanelNote>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full border-collapse text-body">
            <caption className="sr-only">{t('dashboard.queue.title')}</caption>
            <thead className="bg-surface-muted text-caption text-ink-muted">
              <tr className="border-b border-line">
                <th scope="col" className="h-9 px-3 text-start font-medium">{t('columns.doctor')}</th>
                <th scope="col" className="h-9 px-3 text-start font-medium">{t('dashboard.queue.day')}</th>
                <th scope="col" className="h-9 px-3 text-end font-medium">{t('dashboard.queue.waiting')}</th>
                <th scope="col" className="hidden h-9 px-3 text-end font-medium sm:table-cell">{t('dashboard.queue.inConsultation')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.session.id} className="border-b border-line last:border-b-0">
                  <td className="h-10 px-3">{scope.doctorNames.get(r.session.doctorId) ?? '—'}</td>
                  <td className="h-10 px-3">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={SESSION_TONE[r.session.status] ?? 'neutral'} dot>{t(`queue.session.${r.session.status}`)}</Badge>
                      {r.session.announcedDelayMinutes > 0 ? (
                        <span className="text-caption text-warning">{t('dashboard.queue.delay', { minutes: r.session.announcedDelayMinutes })}</span>
                      ) : null}
                    </span>
                  </td>
                  <td className="h-10 px-3 text-end tabular">{r.waiting}</td>
                  <td className="hidden h-10 px-3 text-end tabular sm:table-cell">{r.inConsultation === null ? '—' : t('reception.ticket', { ticket: r.inConsultation })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PanelFrame>
  );
}

/** What one row of "7 derniers jours" says under its figure, or nothing when there is nothing to say. */
interface ChangeLine {
  direction: Direction;
  /** Good news, bad news, or neither (null). */
  good: boolean | null;
  text: string;
}

function ChangeText({ line }: { line: ChangeLine }) {
  const Icon = line.direction === 'up' ? ArrowUpRight : line.direction === 'down' ? ArrowDownRight : Minus;
  return (
    <span className={cn('inline-flex items-center gap-1 text-caption tabular', line.good === null ? 'text-ink-muted' : line.good ? 'text-success' : 'text-danger')}>
      <Icon aria-hidden className="size-3.5" />
      {line.text}
    </span>
  );
}

/**
 * The week's appointments: the total and its change on top (the same figure as a row of the list under
 * it, so it is not repeated there), then one bar per day (today in the accent colour) for the shape of the
 * week. The bars are decorative; each day is a list item with a sentence for assistive technology.
 */
function WeekChart({
  bars, locale, label, total, line, describe,
}: {
  bars: ReturnType<typeof weekBars>;
  locale: Locale;
  label: string;
  total: string;
  line: ChangeLine | null;
  describe: (date: string, count: number) => string;
}) {
  return (
    <figure className="grid gap-3 rounded-lg border border-line bg-surface px-4 py-3">
      <figcaption className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
        <span className="grid min-w-0 gap-0.5">
          <span className="text-small text-ink-muted">{label}</span>
          {line ? <ChangeText line={line} /> : null}
        </span>
        <span className="text-end text-heading tabular text-ink">{total}</span>
      </figcaption>
      <ol className="grid grid-cols-7 gap-1.5">
        {bars.map((b) => (
          <li key={b.day} className="grid min-w-0 justify-items-center gap-1">
            <span aria-hidden className={cn('text-caption tabular', b.isToday ? 'font-semibold text-ink' : 'text-ink-muted')}>{formatNumber(locale, b.count)}</span>
            <span aria-hidden className="flex h-14 w-full max-w-7 items-end rounded-sm bg-surface-sunken/60">
              {b.percent > 0 ? <span className={cn('w-full rounded-sm', b.isToday ? 'bg-accent' : 'bg-nav-active/60')} style={{ height: `${b.percent}%` }} /> : null}
            </span>
            <span aria-hidden className={cn('max-w-full truncate text-caption', b.isToday ? 'font-semibold text-ink' : 'text-ink-muted')}>{formatWeekdayName(locale, b.weekday, 'short')}</span>
            <span className="sr-only">{describe(formatLocalDay(locale, b.day, 'long'), b.count)}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

/** "7 derniers jours": the main indicators against the 7 days before (analytics.operational). */
export async function WeekPanel({ scope }: { scope: DashboardScope }) {
  const t = await getTranslations();
  const locale = (await getLocale()) as Locale;
  const current = periodRange('7d', scope.today);
  // The 7 days that end the day before the current window.
  const before = periodRange('7d', shiftDay(current.from, -1));
  const [now, prev, days] = await Promise.all([
    loadKpis({ clinicId: scope.clinicId, from: current.from, to: current.to, group: 'total' }),
    loadKpis({ clinicId: scope.clinicId, from: before.from, to: before.to, group: 'total' }),
    loadKpis({ clinicId: scope.clinicId, from: current.from, to: current.to, group: 'day' }),
  ]);
  const action = <PanelLink href={`/w/${scope.slug}/analytics?period=7d`}>{t('dashboard.week.details')}</PanelLink>;
  const a = now.status === 'ok' ? now.data[0] : undefined;
  const b = prev.status === 'ok' ? prev.data[0] : undefined;
  if (!a) {
    return (
      <PanelFrame title={t('dashboard.week.title')} labelledBy="week-title" action={action}>
        <PanelNote icon={PlugZap}>{t('dashboard.panelUnavailable')}</PanelNote>
      </PanelFrame>
    );
  }

  const sign = (n: number) => (n > 0 ? '+' : '−');
  const minutes = (n: number) => t('dashboard.week.minutes', { value: formatNumber(locale, n) });
  /** A count against the same count a week earlier: formatDelta decides what is said, describeDelta words it. */
  const countLine = (delta: Delta, higherIsBetter: boolean, unit?: (n: number) => string): ChangeLine | null => {
    const words = describeDelta(delta, higherIsBetter, {
      number: (n) => (unit ? unit(n) : formatNumber(locale, n)),
      percent: (n) => formatPercent(locale, n),
    });
    return words ? { direction: words.direction, good: words.good, text: t(`dashboard.week.${words.key}`, { value: words.value }) } : null;
  };
  /** A rate against the same rate a week earlier, in points. */
  const rateLine = (current: number | null, previous: number | null, higherIsBetter: boolean): ChangeLine | null => {
    const change = rateChange(current, previous);
    if (!change) return null;
    if (change.direction === 'flat') return { direction: 'flat', good: null, text: t('dashboard.week.flat') };
    const points = `${sign(change.amount)}${formatNumber(locale, Math.round(Math.abs(change.amount) * 10) / 10)}`;
    return { direction: change.direction, good: isFavourable(change, higherIsBetter), text: t(`dashboard.week.${change.direction}`, { value: t('dashboard.week.points', { value: points }) }) };
  };

  const noShow = (r?: KpiRow) => (r ? ratio(r.noShow, r.noShowDenominator) : null);
  const occupancy = (r?: KpiRow) => (r ? ratio(r.bookedMinutes, r.availableMinutes) : null);
  const wait = (r?: KpiRow) => (r && r.waitMeanMinutes !== null ? Math.round(r.waitMeanMinutes) : null);
  const waitNow = wait(a);
  const waitBefore = wait(b);

  const appointmentsLine = countLine(formatDelta(a.appointments, b ? b.appointments : null), true);
  const rows: Array<{ id: string; label: string; value: string; line: ChangeLine | null }> = [
    { id: 'completed', label: t('analytics.k2'), value: formatNumber(locale, a.completed), line: countLine(formatDelta(a.completed, b ? b.completed : null), true) },
    { id: 'no-show', label: t('analytics.k4'), value: noShow(a) === null ? '—' : formatPercent(locale, noShow(a) ?? 0), line: rateLine(noShow(a), noShow(b), false) },
    { id: 'occupancy', label: t('analytics.k6'), value: occupancy(a) === null ? '—' : formatPercent(locale, occupancy(a) ?? 0), line: rateLine(occupancy(a), occupancy(b), true) },
    {
      id: 'wait-time',
      label: t('dashboard.week.wait'),
      value: waitNow === null ? '—' : minutes(waitNow),
      line: waitNow !== null && waitBefore !== null ? countLine(formatDelta(waitNow, waitBefore), false, minutes) : null,
    },
  ];
  // The chart carries the appointments row; when the per-day figures are not available, the row comes back.
  if (days.status !== 'ok') rows.unshift({ id: 'appointments', label: t('analytics.k1'), value: formatNumber(locale, a.appointments), line: appointmentsLine });

  return (
    <PanelFrame title={t('dashboard.week.title')} labelledBy="week-title" action={action}>
      {days.status === 'ok' ? (
        <WeekChart
          bars={weekBars(days.data, current.from, current.to, scope.today)}
          locale={locale}
          label={t('analytics.k1')}
          total={formatNumber(locale, a.appointments)}
          line={appointmentsLine}
          describe={(date, count) => t('dashboard.week.chartDay', { date, count })}
        />
      ) : null}
      <dl className="grid overflow-hidden rounded-lg border border-line bg-surface">
        {rows.map((r) => (
          // dt and dd are direct children of the row (a list of definitions allows nothing in between): the label
          // and its change on the start side, the figure on the end side. A row with no change to say is not a row
          // with a hole in it: the label is centred.
          <div key={r.id} className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-3 border-b border-line px-4 py-2 transition-colors last:border-b-0 hover:bg-surface-sunken/40">
            <dt className="col-start-1 text-small text-ink-muted">{r.label}</dt>
            <dd className="col-start-2 row-span-2 row-start-1 text-end text-heading tabular text-ink">{r.value}</dd>
            {r.line ? <dd className="col-start-1 row-start-2"><ChangeText line={r.line} /></dd> : null}
          </div>
        ))}
      </dl>
      {/* Said once for the whole panel, only when the previous period has no data at all. */}
      {b === undefined ? <p className="text-caption text-ink-muted">{t('dashboard.week.noBase')}</p> : null}
      <p className="text-caption text-ink-muted">{t('dashboard.week.note')}</p>
    </PanelFrame>
  );
}

function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
