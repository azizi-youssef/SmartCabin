import {
  ArrowDown, ArrowUp, ArrowUpDown, Banknote, Building2, ChevronLeft, ChevronRight, CircleAlert, Hourglass, Landmark, Mail, Phone, Repeat2,
  Search, TimerReset, TrendingDown, UserPlus, Users, UserCheck,
} from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { Link } from '@/i18n/navigation';
import { DEFAULT_TIME_ZONE, type Locale } from '@/i18n/routing';
import { loadPlatformPlans } from '@/modules/platform';
import { loadPlatformSummary, searchPlatformClinics, type PlatformClinicRow } from '@/modules/platform/admin';
import { arrOf, churnRate, registrationTrend, trialConversionRate } from '@/modules/platform/kpis';
import { loadPlatformKpis } from '@/modules/platform/overview';
import type { PlatformKpiCounts } from '@/modules/platform/kpis';
import {
  activeFilterCount, ATTENTIONS, CLINIC_SORTS, CLINIC_STATUS_VALUES, daysLeft, daysSince, NO_FILTERS, nextSort, pageRange,
  parsePlatformFilters, platformHref, platformPageCount, type Attention, type ClinicSort, type PlatformFilters,
} from '@/modules/platform/domain';
import { ClinicActionsMenu, ClinicStatusActions } from '@/modules/platform/ui/clinic-status-actions';
import { SUBSCRIPTION_STATUSES, SUBSCRIPTION_TONE } from '@/modules/subscriptions/domain';
import type { ClinicStatus } from '@/modules/tenancy/workspace';
import { cn } from '@/shared/lib/cn';
import { formatMoney, formatNumber, formatPercent, formatShortDate } from '@/shared/lib/format';
import { formatPhone } from '@/shared/lib/phone';
import { Badge, type BadgeTone } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { CellStack, DataTable, TableFrame, type Column } from '@/shared/ui/data-table';
import { Input, Label, Select } from '@/shared/ui/form-controls';
import { PageHeader, Section } from '@/shared/ui/layout';
import { StatCard, StatGrid } from '@/shared/ui/stat-card';
import { EmptyState, ErrorState, UnavailableState } from '@/shared/ui/states';

export async function generateMetadata() {
  const t = await getTranslations('platform');
  return { title: t('title') };
}

const CLINIC_TONE: Record<ClinicStatus, BadgeTone> = {
  pending_approval: 'warning',
  active: 'success',
  suspended: 'danger',
  closed: 'neutral',
};

type Translator = Awaited<ReturnType<typeof getTranslations>>;

/**
 * Platform console, clinics: six key figures (each opens its list), the approval queue, then
 * every clinic with unified filters kept in the address bar, sortable columns, pages and a
 * contextual action menu per clinic. A table from `md` up, cards below (no horizontal scroll).
 * The database functions behind it return organization data and counts, never patient rows (MD-18).
 */
export default async function PlatformPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const filters = parsePlatformFilters(await searchParams);
  const narrowed = activeFilterCount(filters);
  const showQueue = narrowed === 0 && filters.page === 1;
  const [summary, results, queue, plans, kpiResult] = await Promise.all([
    loadPlatformSummary(),
    searchPlatformClinics(filters),
    showQueue ? searchPlatformClinics({ ...NO_FILTERS, attention: 'pending' }, 10) : null,
    loadPlatformPlans(),
    loadPlatformKpis(),
  ]);
  const header = <PageHeader title={t('platform.title')} description={t('platform.subtitle')} />;

  if (results.status === 'unavailable' || summary.status === 'unavailable') {
    return (<>{header}<div className="rounded-xl border border-line bg-surface"><UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} /></div></>);
  }
  if (results.status === 'error' || summary.status === 'error') {
    const code = results.status === 'error' ? results.code : summary.status === 'error' ? summary.code : 'INTERNAL';
    return (
      <>
        {header}
        <div className="rounded-xl border border-line bg-surface">
          <ErrorState title={code === 'FORBIDDEN' ? t('states.forbiddenTitle') : t('states.errorTitle')} description={code === 'FORBIDDEN' ? t('platform.forbidden') : t(`errors.${code}`)} />
        </div>
      </>
    );
  }

  const s = summary.data;
  const { rows, total } = results.data;
  const pages = platformPageCount(total);
  const range = pageRange(filters.page, total);
  const waiting = queue?.status === 'ok' ? queue.data.rows : [];
  const attentionCount: Record<Attention, number> = {
    pending: s.pending, trial_ending: s.trialsEnding, past_due: s.pastDue, expired: s.expired, requests: s.openRequests,
  };
  const planName = (fr: string | null, ar: string | null) => (locale === 'ar' ? ar : fr) ?? '—';
  const created = (c: PlatformClinicRow) => formatShortDate(locale, c.createdAt, DEFAULT_TIME_ZONE);

  const statusCell = (c: PlatformClinicRow) => (
    <span className="grid justify-items-start gap-0.5">
      <Badge tone={CLINIC_TONE[c.status]} dot>{t(`clinicStatus.${c.status}`)}</Badge>
      {c.statusReason ? <span className="line-clamp-2 text-caption text-ink-muted">{c.statusReason}</span> : null}
    </span>
  );
  const subscriptionCell = (c: PlatformClinicRow) => (
    <span className="grid justify-items-start gap-0.5">
      <span className="font-medium text-ink">{planName(c.planNameFr, c.planNameAr)}</span>
      {c.subscriptionStatus ? <Badge tone={SUBSCRIPTION_TONE[c.subscriptionStatus]}>{t(`subscription.status.${c.subscriptionStatus}`)}</Badge> : null}
      {c.subscriptionStatus === 'trialing' && c.trialEndsAt ? (
        <span className="text-caption text-ink-muted">{t('platform.trialEndsIn', { days: daysLeft(c.trialEndsAt) })}</span>
      ) : null}
      {c.openRequestPlanCode ? <span className="text-caption font-medium text-warning">{t('platform.openRequest', { plan: c.openRequestPlanCode })}</span> : null}
    </span>
  );
  const ownerCell = (c: PlatformClinicRow) => (c.ownerEmail ? (
    <span className="grid min-w-0 gap-0.5 leading-tight">
      <span className="truncate font-medium text-ink">{c.ownerName ?? t('platform.noOwnerName')}</span>
      <a href={`mailto:${c.ownerEmail}`} dir="ltr" className="focus-ring w-fit max-w-full truncate rounded-sm text-small text-accent hover:underline">{c.ownerEmail}</a>
      {c.ownerPhone ? <a href={`tel:${c.ownerPhone}`} dir="ltr" className="focus-ring w-fit rounded-sm text-small text-ink-muted hover:text-ink">{formatPhone(c.ownerPhone)}</a> : null}
    </span>
  ) : <span className="text-small text-ink-subtle">{t('platform.noOwner')}</span>);
  const teamCell = (c: PlatformClinicRow) => (
    <CellStack primary={<span className="tabular">{t('platform.teamMembers', { count: c.activeMembers })}</span>} secondary={t('platform.teamDoctors', { count: c.activeDoctors })} />
  );

  const columns: Column<PlatformClinicRow>[] = [
    {
      id: 'clinic',
      header: <SortHeader t={t} filters={filters} column="name" label={t('columns.clinic')} />,
      sort: filters.sort === 'name' ? 'ascending' : 'none',
      cell: (c) => (
        <CellStack
          primary={<Link href={`/platform/clinics/${c.id}`} className="focus-ring rounded-sm font-medium text-accent hover:underline">{c.displayName}</Link>}
          secondary={<span><span dir="ltr">{c.slug}</span> · {c.city}</span>}
        />
      ),
    },
    { id: 'owner', header: t('platform.owner'), hideBelow: 'xl', className: 'w-56 max-w-56', cell: ownerCell },
    { id: 'status', header: t('platform.accountStatus'), className: 'w-40', cell: statusCell },
    { id: 'subscription', header: t('platform.planAndSubscription'), className: 'w-44', cell: subscriptionCell },
    { id: 'team', header: t('platform.teamColumn'), hideBelow: 'lg', className: 'w-28', cell: teamCell },
    {
      id: 'activity',
      header: <SortHeader t={t} filters={filters} column="activity" label={t('platform.appointments30d')} align="end" />,
      sort: filters.sort === 'activity' ? 'descending' : 'none',
      align: 'end',
      className: 'w-24',
      cell: (c) => <span className="tabular">{formatNumber(locale, c.appointments30d)}</span>,
    },
    {
      id: 'created',
      header: <SortHeader t={t} filters={filters} column="created" label={t('columns.createdAt')} />,
      sort: filters.sort === 'newest' ? 'descending' : filters.sort === 'oldest' ? 'ascending' : 'none',
      hideBelow: 'lg',
      className: 'w-28 whitespace-nowrap',
      cell: created,
    },
    {
      id: 'actions',
      header: <span className="sr-only">{t('columns.actions')}</span>,
      align: 'end',
      className: 'w-12',
      cell: (c) => <ClinicActionsMenu clinic={{ id: c.id, name: c.displayName, status: c.status }} />,
    },
  ];

  const empty = (
    <EmptyState
      icon={Building2}
      title={narrowed > 0 ? t('platform.noMatch') : t('platform.empty')}
      description={narrowed > 0 ? t('platform.noMatchHint') : undefined}
      action={narrowed > 0 ? <Button asChild variant="secondary" size="sm"><Link href="/platform">{t('platform.filters.clearAll')}</Link></Button> : undefined}
    />
  );

  const pagination = pages > 1 ? (
    <nav aria-label={t('platform.pagination')} className="flex w-full items-center justify-between gap-2">
      {filters.page > 1 ? (
        <Button asChild variant="ghost" size="sm">
          <Link href={platformHref(filters, { page: filters.page - 1 })} rel="prev"><ChevronLeft aria-hidden className="size-4 flip-rtl" />{t('platform.previous')}</Link>
        </Button>
      ) : <span />}
      <span className="tabular">{t('platform.pageOf', { page: filters.page, pages })}</span>
      {filters.page < pages ? (
        <Button asChild variant="ghost" size="sm">
          <Link href={platformHref(filters, { page: filters.page + 1 })} rel="next">{t('platform.next')}<ChevronRight aria-hidden className="size-4 flip-rtl" /></Link>
        </Button>
      ) : <span />}
    </nav>
  ) : undefined;

  const toolbar = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2 text-small text-ink-muted" aria-live="polite">
      <span>
        <span className="font-medium text-ink">{t('platform.results', { count: total })}</span>
        {total > 0 ? <span className="tabular"> · {t('platform.range', { from: range.from, to: range.to, total })}</span> : null}
      </span>
      <span>{t('platform.sortedBy', { sort: t(`platform.sort.${filters.sort}`) })}</span>
    </div>
  );

  return (
    <>
      {header}
      <StatGrid label={t('platform.metricsLabel')}>
        <StatCard icon={Building2} label={t('platform.total')} value={formatNumber(locale, s.total)}
          description={t('platform.totalHint', { active: s.active, suspended: s.suspended })} href="/platform" />
        <StatCard icon={Hourglass} tone={s.pending > 0 ? 'warning' : 'default'} label={t('platform.toReview')} value={formatNumber(locale, s.pending)}
          description={t('platform.pendingHint', { count: s.pending })} href={platformHref(NO_FILTERS, { attention: 'pending' })} />
        <StatCard icon={TimerReset} tone={s.trialsEnding > 0 ? 'warning' : 'default'} label={t('platform.trialsEnding')} value={formatNumber(locale, s.trialsEnding)}
          description={t('platform.trialsHint', { count: s.trialsEnding })} href={platformHref(NO_FILTERS, { attention: 'trial_ending' })} />
        <StatCard icon={CircleAlert} tone={s.pastDue > 0 ? 'danger' : 'default'} label={t('platform.pastDue')} value={formatNumber(locale, s.pastDue)}
          description={s.pastDue > 0 ? t('platform.pastDueHint', { amount: formatMoney(locale, s.pastDueMad) }) : t('platform.pastDueNone')}
          href={platformHref(NO_FILTERS, { attention: 'past_due' })} />
        <StatCard icon={Banknote} tone="accent" label={t('platform.mrr')} value={formatMoney(locale, s.mrrMad)}
          description={t('platform.mrrHint', { count: s.paying })} href="/platform/plans" />
        <StatCard icon={Repeat2} tone={s.openRequests > 0 ? 'warning' : 'default'} label={t('platform.requests')} value={formatNumber(locale, s.openRequests)}
          description={t('platform.requestsHint', { count: s.openRequests })} href={platformHref(NO_FILTERS, { attention: 'requests' })} />
      </StatGrid>

      {kpiResult.status === 'ok' ? <GrowthFigures k={kpiResult.data} locale={locale} t={t} /> : null}

      {waiting.length > 0 ? (
        <Section id="queue" title={t('platform.queueTitle')} description={t('platform.queueHint')}>
          <ul className="grid overflow-hidden rounded-xl border border-warning-line bg-surface shadow-xs">
            {waiting.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3 last:border-b-0">
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <Link href={`/platform/clinics/${c.id}`} className="focus-ring w-fit rounded-sm font-medium text-accent hover:underline">{c.displayName}</Link>
                  <span className="text-small text-ink-muted">
                    {c.city} · {t('platform.waitingSince', { date: created(c), days: daysSince(c.createdAt) })}
                  </span>
                </div>
                <div className="grid min-w-0 gap-0.5 text-small">
                  <span className="text-ink">{c.ownerName ?? t('platform.noOwnerName')}</span>
                  {c.ownerEmail ? (
                    <a href={`mailto:${c.ownerEmail}`} className="focus-ring inline-flex items-center gap-1 rounded-sm text-accent hover:underline" dir="ltr">
                      <Mail aria-hidden className="size-3.5" />{c.ownerEmail}
                    </a>
                  ) : <span className="text-ink-subtle">—</span>}
                  {c.ownerPhone ? (
                    <a href={`tel:${c.ownerPhone}`} className="focus-ring inline-flex items-center gap-1 rounded-sm text-ink-muted hover:text-ink" dir="ltr">
                      <Phone aria-hidden className="size-3.5" />{formatPhone(c.ownerPhone)}
                    </a>
                  ) : null}
                </div>
                <ClinicStatusActions clinic={{ id: c.id, name: c.displayName, status: c.status }} />
              </li>
            ))}
          </ul>
          {s.pending > waiting.length ? (
            <Link href={platformHref(NO_FILTERS, { attention: 'pending' })} className="focus-ring w-fit rounded-sm text-small font-medium text-accent hover:underline">
              {t('platform.queueMore', { count: s.pending - waiting.length })}
            </Link>
          ) : null}
        </Section>
      ) : null}

      <Section id="clinics" title={t('platform.listTitle')}>
        <div className="grid gap-4 rounded-xl border border-line bg-surface p-4 shadow-xs">
          <nav aria-label={t('platform.followUps')}>
            <ul className="flex flex-wrap gap-2">
              <li><FollowUpChip href={platformHref(filters, { attention: null })} active={filters.attention === null}>{t('platform.attention.all')}</FollowUpChip></li>
              {ATTENTIONS.map((a) => (
                <li key={a}>
                  <FollowUpChip href={platformHref(filters, { attention: a })} active={filters.attention === a}>
                    {t(`platform.attention.${a}`)}
                    <span className="tabular opacity-80">{formatNumber(locale, attentionCount[a])}</span>
                  </FollowUpChip>
                </li>
              ))}
            </ul>
          </nav>

          <form role="search" aria-label={t('platform.searchLabel')} method="get" className="grid gap-3 border-t border-line pt-4">
            {filters.attention ? <input type="hidden" name="suivi" value={filters.attention} /> : null}
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
              <div className="grid gap-1 md:col-span-2 xl:col-span-1">
                <Label htmlFor="platform-q">{t('platform.searchLabel')}</Label>
                <div className="relative">
                  <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" />
                  <Input id="platform-q" type="search" name="q" defaultValue={filters.q ?? ''} maxLength={80} placeholder={t('platform.searchPlaceholder')} className="ps-9" />
                </div>
              </div>
              <FilterSelect id="platform-status" name="statut" label={t('platform.accountStatus')} value={filters.status}
                options={[{ value: '', label: t('platform.anyStatus') }, ...CLINIC_STATUS_VALUES.map((v) => ({ value: v, label: t(`clinicStatus.${v}`) }))]} />
              <FilterSelect id="platform-subscription" name="abonnement" label={t('platform.subscription')} value={filters.subscription}
                options={[{ value: '', label: t('platform.filters.anySubscription') }, ...SUBSCRIPTION_STATUSES.map((v) => ({ value: v, label: t(`subscription.status.${v}`) }))]} />
              <FilterSelect id="platform-plan" name="formule" label={t('subscription.plan')} value={filters.plan}
                options={[{ value: '', label: t('platform.anyPlan') }, ...(plans.status === 'ok' ? plans.data.map((p) => ({ value: p.code, label: planName(p.nameFr, p.nameAr) })) : [])]} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[repeat(3,minmax(0,1fr))_auto] xl:items-end">
              <div className="grid gap-1">
                <Label htmlFor="platform-from">{t('platform.filters.createdFrom')}</Label>
                <Input id="platform-from" type="date" name="du" dir="ltr" defaultValue={filters.from ?? ''} max={filters.to ?? undefined} className="tabular" />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="platform-to">{t('platform.filters.createdTo')}</Label>
                <Input id="platform-to" type="date" name="au" dir="ltr" defaultValue={filters.to ?? ''} min={filters.from ?? undefined} className="tabular" />
              </div>
              <FilterSelect id="platform-sort" name="tri" label={t('platform.filters.sort')} value={filters.sort === 'priority' ? null : filters.sort}
                options={CLINIC_SORTS.map((v) => ({ value: v === 'priority' ? '' : v, label: t(`platform.sort.${v}`) }))} />
              <div className="flex flex-wrap items-center gap-2 sm:col-span-2 xl:col-span-1">
                <Button type="submit" variant="primary" className="flex-1 xl:flex-none">{t('platform.filters.apply')}</Button>
                {narrowed > 0 || filters.sort !== 'priority' ? (
                  <Button asChild variant="ghost" className="flex-1 xl:flex-none"><Link href="/platform">{t('platform.filters.clearAll')}</Link></Button>
                ) : null}
              </div>
            </div>
            {narrowed > 0 ? <p className="text-caption text-ink-subtle">{t('platform.filters.active', { count: narrowed })}</p> : null}
          </form>
        </div>

        {/* md and up: table. Below: cards, so nothing scrolls sideways on a phone. */}
        <div className="hidden md:block">
          <DataTable
            caption={t('platform.listTitle')}
            columns={columns}
            rows={rows}
            getRowId={(c) => c.id}
            rowClassName={(c) => cn('transition-colors', c.status === 'closed' ? 'text-ink-muted' : undefined)}
            toolbar={toolbar}
            footer={pagination}
            empty={empty}
          />
        </div>
        <div className="md:hidden">
          <TableFrame toolbar={toolbar} footer={pagination}>
            {rows.length === 0 ? empty : (
              <ul className="divide-y divide-line" aria-label={t('platform.listTitle')}>
                {rows.map((c) => (
                  <li key={c.id} className={cn('grid gap-3 px-4 py-3', c.status === 'closed' && 'text-ink-muted')}>
                    <div className="flex items-start justify-between gap-2">
                      <CellStack
                        primary={<Link href={`/platform/clinics/${c.id}`} className="focus-ring rounded-sm font-medium text-accent hover:underline">{c.displayName}</Link>}
                        secondary={<span><span dir="ltr">{c.slug}</span> · {c.city}</span>}
                      />
                      <ClinicActionsMenu clinic={{ id: c.id, name: c.displayName, status: c.status }} />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <MobileField label={t('platform.accountStatus')}>{statusCell(c)}</MobileField>
                      <MobileField label={t('platform.planAndSubscription')}>{subscriptionCell(c)}</MobileField>
                      <MobileField label={t('platform.owner')} className="col-span-2">{ownerCell(c)}</MobileField>
                      <MobileField label={t('platform.teamColumn')}>{teamCell(c)}</MobileField>
                      <MobileField label={t('platform.appointments30d')}><span className="tabular">{formatNumber(locale, c.appointments30d)}</span></MobileField>
                      <MobileField label={t('columns.createdAt')}>{created(c)}</MobileField>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </TableFrame>
        </div>
      </Section>
    </>
  );
}

/**
 * Growth and revenue figures, from platform_kpis (migration 0040). The formulas are in
 * src/modules/platform/kpis.ts; a ratio without a base shows "—", never 0 %.
 */
function GrowthFigures({ k, locale, t }: { k: PlatformKpiCounts; locale: Locale; t: Translator }) {
  const churn = churnRate(k);
  const conversion = trialConversionRate(k);
  const trend = registrationTrend(k);
  const dash = '—';
  return (
    <StatGrid label={t('platform.kpis.label')}>
      <StatCard icon={Landmark} tone="accent" label={t('platform.kpis.arr')} value={formatMoney(locale, arrOf(k.mrrMad))} description={t('platform.kpis.arrHint')} />
      <StatCard icon={UserCheck} label={t('platform.kpis.activeSubscriptions')} value={formatNumber(locale, k.activeSubscriptions)}
        description={t('platform.kpis.activeSubscriptionsHint')} href={platformHref(NO_FILTERS, { subscription: 'active' })} />
      <StatCard icon={TrendingDown} tone={churn !== null && churn > 0 ? 'warning' : 'default'} label={t('platform.kpis.churn')}
        value={churn === null ? dash : formatPercent(locale, churn)}
        description={churn === null ? t('platform.kpis.noBase') : t('platform.kpis.churnHint', { churned: k.churned30d, base: k.churnBase })} />
      <StatCard icon={Repeat2} label={t('platform.kpis.conversion')} value={conversion === null ? dash : formatPercent(locale, conversion)}
        description={conversion === null ? t('platform.kpis.noBase') : t('platform.kpis.conversionHint', { converted: k.trialConverted, cohort: k.trialCohort })} />
      <StatCard icon={UserPlus} label={t('platform.kpis.registrations')} value={formatNumber(locale, k.newClinics30d)}
        description={trend === null ? t('platform.kpis.registrationsHint', { previous: k.newClinicsPrev30d })
          : t('platform.kpis.registrationsTrend', { percent: `${trend > 0 ? '+' : ''}${formatPercent(locale, trend)}`, previous: k.newClinicsPrev30d })} />
      <StatCard icon={Users} label={t('platform.kpis.users')} value={formatNumber(locale, k.usersTotal)} description={t('platform.kpis.usersHint')} href="/platform/users" />
    </StatGrid>
  );
}

function FollowUpChip({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'focus-ring inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-small font-medium transition-colors',
        active ? 'border-primary bg-primary text-primary-fg' : 'border-line-strong bg-surface text-ink hover:bg-surface-sunken',
      )}
    >
      {children}
    </Link>
  );
}

function FilterSelect({ id, name, label, value, options }: {
  id: string; name: string; label: string; value: string | null; options: Array<{ value: string; label: string }>;
}) {
  return (
    <div className="grid gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Select id={id} name={name} defaultValue={value ?? ''}>
        {options.map((o) => <option key={o.value || 'any'} value={o.value}>{o.label}</option>)}
      </Select>
    </div>
  );
}

function MobileField({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('grid min-w-0 content-start gap-1', className)}>
      <span className="text-caption text-ink-subtle">{label}</span>
      <div className="min-w-0 text-small">{children}</div>
    </div>
  );
}

/** Sortable column header: a link to the next order of the column (kept in the address bar). */
function SortHeader({ t, filters, column, label, align = 'start' }: {
  t: Translator; filters: PlatformFilters; column: 'name' | 'created' | 'activity'; label: string; align?: 'start' | 'end';
}) {
  const active: Record<typeof column, ClinicSort[]> = { name: ['name'], activity: ['activity'], created: ['newest', 'oldest'] };
  const current = active[column].includes(filters.sort) ? filters.sort : null;
  const Icon = current === null ? ArrowUpDown : current === 'name' || current === 'oldest' ? ArrowUp : ArrowDown;
  return (
    <Link
      href={platformHref(filters, { sort: nextSort(filters.sort, column) })}
      className={cn('focus-ring -mx-1 inline-flex items-center gap-1 rounded-sm px-1 hover:text-ink', current && 'text-ink', align === 'end' && 'flex-row-reverse')}
      aria-label={t('platform.sortBy', { column: label })}
    >
      {label}
      <Icon aria-hidden className={cn('size-3.5', current === null && 'opacity-50')} />
    </Link>
  );
}
