import { ArrowRight, CalendarDays, CalendarPlus, ReceiptText, Stethoscope, Users } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { summarizeDay } from '@/modules/analytics/day-summary';
import { ACTIVE_STATUSES } from '@/modules/appointments/domain/status';
import { loadCheckinGrace, loadDayAppointments, loadUpcomingAppointments } from '@/modules/appointments/queries';
import { AppointmentStatusBadge } from '@/modules/appointments/ui/status-badge';
import { centsToDecimal, decimalToCents } from '@/modules/billing/money';
import { loadRevenue } from '@/modules/billing/queries';
import { doctorDisplayName, localizedName } from '@/modules/catalog/names';
import { loadCatalog } from '@/modules/catalog/queries';
import { dayAction } from '@/modules/dashboard/day-action';
import { DayActionButton } from '@/modules/dashboard/ui/day-action-button';
import { DayProgress, dayProgress } from '@/modules/dashboard/ui/day-progress';
import { AttentionPanel, PanelSkeleton, QueuePanel, ScopeBadge, WeekPanel, type DashboardScope } from '@/modules/dashboard/ui/panels';
import { loadDayQueue } from '@/modules/reception/queries';
import { can, loadWorkspace } from '@/modules/tenancy/workspace';
import { formatLongDate, formatMoney, formatNumber, formatTime, formatWeekdayDay } from '@/shared/lib/format';
import { requestNow, today } from '@/shared/lib/time';
import { cn } from '@/shared/lib/cn';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { CellStack, DataTable, type Column } from '@/shared/ui/data-table';
import { MetricStrip, PageHeader, Section, type Metric } from '@/shared/ui/layout';
import { EmptyState } from '@/shared/ui/states';

import { LoadFailure } from '../_lib/page-state';

export async function generateMetadata() {
  const t = await getTranslations('dashboard');
  return { title: t('title') };
}

/**
 * Clinic dashboard, by role: today's figures, what needs action ("À traiter"), the queues, the
 * last 7 days against the 7 before, and for finance roles the day's money. Everything is counted
 * from records under the caller's RLS; each panel loads on its own behind a placeholder.
 *
 * The date and the clinic are in the top bar: the header only repeats the date below `md`, where the
 * top bar hides it. For a doctor the main action is the doctor's day ("Ouvrir ma journée").
 */
export default async function DashboardPage({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const result = await loadWorkspace(clinicSlug);
  if (result.status !== 'ok') return null; // the layout renders the state
  const ws = result.workspace;
  const tz = ws.clinic.timezone;
  const day = today(tz);
  const base = `/w/${ws.clinic.slug}`;
  const writable = ws.readOnlyReason === null;

  const seesAppointments = can(ws, 'appointments.view');
  const seesRevenue = can(ws, 'billing.reports');
  const seesQueue = can(ws, 'queue.view');
  const [catalog, appointments, grace, revenue, queue] = await Promise.all([
    loadCatalog(ws.clinic.id),
    seesAppointments ? loadDayAppointments({ clinicId: ws.clinic.id, day, timeZone: tz }) : null,
    seesAppointments ? loadCheckinGrace(ws.clinic.id) : null,
    seesRevenue ? loadRevenue(ws.clinic.id, `${day.slice(0, 7)}-01`, day) : null,
    seesQueue ? loadDayQueue(ws.clinic.id, day) : null,
  ]);
  const doctorNames = new Map(catalog.status === 'ok' ? catalog.data.doctors.map((d) => [d.id, doctorDisplayName(locale, d.fullName, d.fullNameAr)]) : []);
  const myDoctorIds = catalog.status === 'ok' ? catalog.data.doctors.filter((d) => d.userId === ws.session.userId).map((d) => d.id) : [];
  // The doctor's own day: opened, paused, closed, or not started (no session yet today).
  const isDoctor = ws.role === 'doctor' && ws.isPractitioner;
  const scope: DashboardScope = { clinicId: ws.clinic.id, slug: ws.clinic.slug, timezone: tz, today: day, can: (p) => can(ws, p), doctorNames, myDoctorIds, practitionerOnly: isDoctor };
  const mySession = queue?.status === 'ok' ? queue.data.sessions.find((s) => myDoctorIds.includes(s.doctorId)) : undefined;
  // Not started or paused: the button runs the console's command (open, resume) and leads there. Otherwise it only leads there.
  const myDay = isDoctor ? dayAction(mySession, myDoctorIds[0]) : null;
  const canRunDay = writable && can(ws, 'queue.manage_session');

  const actions = (
    <>
      {isDoctor ? (
        myDay && myDay.kind !== 'view' && canRunDay ? (
          <DayActionButton kind={myDay.kind} id={myDay.id} href={`${base}/doctor`}>
            {myDay.kind === 'open' ? t('dashboard.actions.openDay') : t('dashboard.actions.resumeDay')}
          </DayActionButton>
        ) : (
          <Button asChild variant="primary">
            <Link href={`${base}/doctor`}><Stethoscope aria-hidden />{t('nav.doctor')}</Link>
          </Button>
        )
      ) : null}
      {writable && can(ws, 'appointments.book') ? (
        <Button asChild variant={isDoctor ? 'secondary' : 'primary'}>
          <Link href={`${base}/reception`}><CalendarPlus aria-hidden />{t('dashboard.actions.book')}</Link>
        </Button>
      ) : null}
      {can(ws, 'patients.view') ? (
        <Button asChild variant="secondary">
          <Link href={`${base}/patients`}><Users aria-hidden />{t('dashboard.actions.patients')}</Link>
        </Button>
      ) : null}
      {can(ws, 'invoices.view') ? (
        <Button asChild variant="secondary">
          <Link href={`${base}/billing`}><ReceiptText aria-hidden />{t('dashboard.actions.billing')}</Link>
        </Button>
      ) : null}
    </>
  );
  const practitionerOnly = ws.role === 'doctor';
  const header = (
    <PageHeader
      title={t('dashboard.title')}
      // The top bar shows the date from `md`; here only below it, so the date is on screen once.
      meta={<span>{formatLongDate(locale, new Date(), tz)}</span>}
      metaClassName="md:hidden"
      badge={practitionerOnly ? <ScopeBadge /> : undefined}
      actions={actions}
    />
  );

  // The day's money (K7, billing's definition): today, and net since the 1st of the month.
  const todayRevenue = revenue?.status === 'ok' ? revenue.data.find((d) => d.day === day) : undefined;
  const monthNet = revenue?.status === 'ok' ? centsToDecimal(revenue.data.reduce((sum, d) => sum + decimalToCents(d.netMad), 0)) : null;
  const moneyMetrics: Metric[] = revenue?.status === 'ok'
    ? [
        { id: 'collected', label: t('dashboard.collectedToday'), value: formatMoney(locale, todayRevenue?.netMad ?? '0'), hint: t('dashboard.invoicedToday', { amount: formatMoney(locale, todayRevenue?.invoicedMad ?? '0') }) },
        ...(seesAppointments ? [] : [{ id: 'month', label: t('dashboard.netMonth'), value: formatMoney(locale, monthNet ?? '0') }]),
      ]
    : [];

  const attentionPanel = (unresolvedToday: number | null) => (
    <Suspense fallback={<PanelSkeleton title={t('dashboard.attention.title')} rows={3} />}>
      <AttentionPanel scope={scope} unresolvedToday={unresolvedToday} />
    </Suspense>
  );
  const weekPanel = can(ws, 'analytics.operational') ? (
    <Suspense fallback={<PanelSkeleton title={t('dashboard.week.title')} rows={4} />}>
      <WeekPanel scope={scope} />
    </Suspense>
  ) : null;

  // Roles without appointments (accountant): the day's money and what needs action.
  if (!seesAppointments || !appointments) {
    return (
      <>
        {header}
        {moneyMetrics.length > 0 ? <MetricStrip dense label={t('dashboard.financeLabel')} metrics={moneyMetrics} /> : null}
        {revenue && revenue.status !== 'ok' ? <LoadFailure outcome={revenue} /> : null}
        <div className="grid gap-6 xl:grid-cols-2 xl:items-start">
          {attentionPanel(null)}
          {weekPanel}
          {moneyMetrics.length === 0 ? (
            <div className="rounded-lg border border-line bg-surface">
              <EmptyState title={t('dashboard.noAppointmentsAccess')} description={t('dashboard.noAppointmentsAccessHint')} />
            </div>
          ) : null}
        </div>
      </>
    );
  }
  if (appointments.status !== 'ok') return (<>{header}<LoadFailure outcome={appointments} /></>);

  const summary = summarizeDay(appointments.data);
  const services = new Map(catalog.status === 'ok' ? catalog.data.services.map((s) => [s.id, localizedName(locale, s.nameFr, s.nameAr)]) : []);
  const now = requestNow().getTime();
  const remaining = appointments.data
    .filter((a) => (ACTIVE_STATUSES as readonly string[]).includes(a.status) && new Date(a.endsAt).getTime() > now);
  // Nothing left today: the list shows what comes next in the agenda (a few appointments of the following days).
  const nothingLeft = remaining.length === 0;
  const ahead = nothingLeft ? await loadUpcomingAppointments({ clinicId: ws.clinic.id, afterDay: day, timeZone: tz, limit: 5 }) : null;
  const comingDays = ahead?.status === 'ok' ? ahead.data : [];
  const next = nothingLeft ? comingDays : remaining.slice(0, 8);
  const later = nothingLeft ? 0 : remaining.length - next.length;
  // The next patient expected today (not one already in the clinic): the accent marks them (palette: "next patient").
  // Not in the list of later days, where the first row is only the first of the following days.
  const nextUpId = nothingLeft ? undefined : next.find((a) => a.status === 'pending' || a.status === 'confirmed')?.id;
  const progress = dayProgress(summary);
  // The full day: the doctor's console for a practitioner-only member, otherwise reception.
  const dayHref = isDoctor ? `${base}/doctor` : `${base}/reception`;
  const canBook = writable && can(ws, 'appointments.book');
  const canViewPatient = can(ws, 'patients.view');
  // Confirmed, past the check-in grace, never checked in: to settle at reception (MD-09).
  const unresolvedToday = appointments.data.filter(
    (a) => a.status === 'confirmed' && new Date(a.startsAt).getTime() + (grace ?? 15) * 60_000 < now,
  ).length;

  type Row = (typeof next)[number];
  const columns: Column<Row>[] = [
    {
      id: 'time',
      header: t('columns.time'),
      className: 'w-32',
      cell: (a) => (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {nothingLeft ? <span className="w-full text-caption text-ink-muted">{formatWeekdayDay(locale, a.startsAt, tz)}</span> : null}
          <Link href={`${base}/appointments/${a.id}`} className="focus-ring rounded-sm font-medium text-accent hover:underline">
            <time dateTime={a.startsAt} className="tabular">{formatTime(locale, a.startsAt, tz)}</time>
            <span className="sr-only"> — {t('appointment.open')}</span>
          </Link>
          {a.id === nextUpId ? <Badge tone="accent">{t('dashboard.nextBadge')}</Badge> : null}
        </span>
      ),
    },
    {
      id: 'patient',
      header: t('columns.patient'),
      cell: (a) => (a.patient ? (
        <CellStack
          primary={
            canViewPatient ? (
              <Link href={`${base}/patients/${a.patient.id}`} className="focus-ring rounded-sm font-medium text-ink hover:text-accent hover:underline">
                {`${a.patient.firstName} ${a.patient.lastName}`}
              </Link>
            ) : (
              `${a.patient.firstName} ${a.patient.lastName}`
            )
          }
          secondary={a.patient.fileNumber}
        />
      ) : <span className="text-ink-muted">{t('reception.hiddenPatient')}</span>),
    },
    // A doctor sees their own agenda only: their name on every row would say nothing.
    ...(isDoctor ? [] : [{ id: 'doctor', header: t('columns.doctor'), hideBelow: 'md' as const, cell: (a: Row) => doctorNames.get(a.doctorId) ?? '—' }]),
    { id: 'service', header: t('columns.service'), hideBelow: 'lg', cell: (a) => services.get(a.serviceId) ?? '—' },
    { id: 'status', header: t('columns.status'), className: 'w-36', cell: (a) => <AppointmentStatusBadge status={a.status} /> },
  ];

  return (
    <>
      {header}
      {/* Five figures of the day (the no-show rate is a measure over days: it lives in "7 derniers jours").
          "Rendez-vous du jour" counts what is still part of the day; cancelled ones have their own figure.
          A zero recedes, so what is not zero is what the eye finds. */}
      <MetricStrip
        dense
        label={t('dashboard.metricsLabel')}
        metrics={[
          {
            id: 'total',
            label: t('dashboard.total'),
            value: formatNumber(locale, summary.active),
            quiet: summary.active === 0,
            href: dayHref,
            extra: progress.expected > 0
              ? <DayProgress {...progress} label={t('dashboard.dayProgress', { done: progress.done, expected: progress.expected })} className="mt-1" />
              : undefined,
          },
          { id: 'upcoming', label: t('dashboard.upcoming'), value: formatNumber(locale, summary.upcoming), quiet: summary.upcoming === 0, href: dayHref },
          { id: 'in-clinic', label: t('dashboard.inClinic'), value: formatNumber(locale, summary.inClinic), quiet: summary.inClinic === 0, href: `${base}/reception` },
          { id: 'completed', label: t('dashboard.completed'), value: formatNumber(locale, summary.completed), quiet: summary.completed === 0, tone: summary.completed > 0 ? 'success' : 'default', href: dayHref },
          { id: 'cancelled', label: t('dashboard.cancelled'), value: formatNumber(locale, summary.cancelled), quiet: summary.cancelled === 0, href: dayHref },
          ...moneyMetrics.map((m) => ({ ...m, href: `${base}/billing` })),
        ]}
      />
      {/* One column below xl (what needs action first, then the day, the queues, the week). From xl, two:
          "À traiter", the day and the queues on the start side, the week on the end side, so neither
          column ends far before the other. Without a week panel the day takes the whole width. */}
      <div className={cn('grid gap-6 xl:items-start', weekPanel && 'xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]')}>
        <div className="grid content-start gap-6">
          {attentionPanel(unresolvedToday)}
          <Section
            id="next"
            title={t('dashboard.nextTitle')}
            description={nothingLeft && comingDays.length > 0 ? t('dashboard.nextLater') : undefined}
            actions={
              nothingLeft && summary.active === 0 ? undefined : (
                <Link href={dayHref} className="focus-ring inline-flex items-center gap-1 rounded-sm text-small font-medium text-accent hover:underline">
                  {t('dashboard.seeDay')}
                  <ArrowRight aria-hidden className="size-3.5 flip-rtl" />
                </Link>
              )
            }
          >
            <DataTable
              caption={t('dashboard.nextTitle')}
              columns={columns}
              rows={next}
              getRowId={(a) => a.id}
              rowClassName={(a) => (a.id === nextUpId ? 'bg-accent-soft/60' : undefined)}
              footer={later > 0 ? (
                <Link href={dayHref} className="focus-ring rounded-sm hover:text-accent hover:underline">
                  {t('dashboard.moreToday', { count: later })}
                </Link>
              ) : undefined}
              empty={
                // No button here: "Prendre un rendez-vous" is already the header's action.
                <EmptyState
                  icon={CalendarDays}
                  title={nothingLeft && ahead?.status === 'ok' ? t('dashboard.nextEmptyAll') : t('dashboard.nextEmpty')}
                  description={canBook ? t('dashboard.nextEmptyHint') : undefined}
                />
              }
            />
          </Section>
          {queue ? <QueuePanel scope={scope} queue={queue} /> : null}
        </div>
        {weekPanel ? <div>{weekPanel}</div> : null}
      </div>
    </>
  );
}
