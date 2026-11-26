import { CircleAlert, Clock3, Inbox, LifeBuoy, Search, UserRound, UserX } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import { DEFAULT_TIME_ZONE, type Locale } from '@/i18n/routing';
import { pageRange, platformPageCount } from '@/modules/platform/domain';
import {
  activeTicketFilterCount, ASSIGNEE_FILTERS, NO_TICKET_FILTERS, parseTicketFilters, STATUS_FILTERS, supportHref, TICKET_PRIORITIES,
} from '@/modules/support/domain';
import { loadSupportSummary, searchSupportTickets, type PlatformTicketRow } from '@/modules/support/queries';
import { PRIORITY_TONE, STATUS_TONE } from '@/modules/support/tones';
import { formatDateTime, formatNumber } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { CellStack, DataTable, type Column } from '@/shared/ui/data-table';
import { Input, Label, Select } from '@/shared/ui/form-controls';
import { PageHeader, Section } from '@/shared/ui/layout';
import { StatCard, StatGrid } from '@/shared/ui/stat-card';
import { EmptyState, ErrorState, UnavailableState } from '@/shared/ui/states';

import { Pager } from '../_components/pager';

export async function generateMetadata() {
  const t = await getTranslations('platformSupport');
  return { title: t('title') };
}

/**
 * Platform console, support: every clinic's tickets, active and urgent ones first, with the figures
 * that say where the queue stands. A ticket never carries patient data (the clinic's form says so);
 * the platform reads nothing else of the clinic here.
 */
export default async function PlatformSupportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const filters = parseTicketFilters(await searchParams);
  const narrowed = activeTicketFilterCount(filters);
  const [summary, list] = await Promise.all([loadSupportSummary(), searchSupportTickets(filters)]);
  const header = <PageHeader title={t('platformSupport.title')} description={t('platformSupport.subtitle')} />;

  if (summary.status === 'unavailable' || list.status === 'unavailable') {
    return (<>{header}<div className="rounded-xl border border-line bg-surface"><UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} /></div></>);
  }
  if (summary.status === 'error' || list.status === 'error') {
    const code = summary.status === 'error' ? summary.code : list.status === 'error' ? list.code : 'INTERNAL';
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
  const { rows, total } = list.data;
  const pages = platformPageCount(total);
  const range = pageRange(filters.page, total);

  const columns: Column<PlatformTicketRow>[] = [
    {
      id: 'ticket',
      header: t('support.subject'),
      cell: (r) => (
        <CellStack
          primary={<Link href={`/platform/support/${r.id}`} className="focus-ring rounded-sm font-medium text-accent hover:underline">{r.subject}</Link>}
          secondary={<span>#{r.number} · {r.clinicName} · {t(`support.categories.${r.category}`)}</span>}
        />
      ),
    },
    { id: 'priority', header: t('support.priorityLabel'), className: 'w-28', cell: (r) => <Badge tone={PRIORITY_TONE[r.priority]}>{t(`support.priority.${r.priority}`)}</Badge> },
    { id: 'status', header: t('support.statusLabel'), className: 'w-44', cell: (r) => <Badge tone={STATUS_TONE[r.status]} dot>{t(`support.status.${r.status}`)}</Badge> },
    { id: 'assignee', header: t('support.assignee'), hideBelow: 'lg', className: 'w-44', cell: (r) => (r.assigneeName ? <span className="truncate" dir="auto">{r.assigneeName}</span> : <span className="text-ink-subtle">{t('support.unassigned')}</span>) },
    { id: 'messages', header: t('support.messages'), hideBelow: 'xl', align: 'end', className: 'w-24', cell: (r) => <span className="tabular">{r.messages}</span> },
    { id: 'updated', header: t('support.updatedAt'), hideBelow: 'md', className: 'w-40 whitespace-nowrap', cell: (r) => <span className="tabular">{formatDateTime(locale, r.updatedAt, DEFAULT_TIME_ZONE)}</span> },
  ];

  return (
    <>
      {header}
      <StatGrid label={t('platformSupport.figures')}>
        <StatCard icon={Inbox} label={t('platformSupport.active')} value={formatNumber(locale, s.active)} description={t('platformSupport.activeHint')} href={supportHref(NO_TICKET_FILTERS)} />
        <StatCard icon={UserX} tone={s.unassigned > 0 ? 'warning' : 'default'} label={t('platformSupport.unassigned')} value={formatNumber(locale, s.unassigned)}
          description={t('platformSupport.unassignedHint')} href={supportHref(NO_TICKET_FILTERS, { assignee: 'unassigned' })} />
        <StatCard icon={CircleAlert} tone={s.urgent > 0 ? 'danger' : 'default'} label={t('platformSupport.urgent')} value={formatNumber(locale, s.urgent)}
          description={t('platformSupport.urgentHint')} href={supportHref(NO_TICKET_FILTERS, { priority: 'urgent' })} />
        <StatCard icon={UserRound} label={t('platformSupport.mine')} value={formatNumber(locale, s.mine)} description={t('platformSupport.mineHint')} href={supportHref(NO_TICKET_FILTERS, { assignee: 'me' })} />
        <StatCard icon={Clock3} label={t('platformSupport.waiting')} value={formatNumber(locale, s.waitingClinic)} description={t('platformSupport.waitingHint')}
          href={supportHref(NO_TICKET_FILTERS, { status: 'waiting_clinic' })} />
        <StatCard icon={LifeBuoy} tone="accent" label={t('platformSupport.resolved')} value={formatNumber(locale, s.resolved30d)}
          description={s.avgResolutionHours === null ? t('platformSupport.noAverage') : t('platformSupport.average', { hours: formatNumber(locale, s.avgResolutionHours) })} />
      </StatGrid>

      <Section id="tickets" title={t('platformSupport.listTitle')}>
        <div className="grid gap-4 rounded-xl border border-line bg-surface p-4 shadow-xs">
          <form role="search" aria-label={t('platformSupport.filtersLabel')} method="get" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto] xl:items-end">
            <div className="grid gap-1 sm:col-span-2 xl:col-span-1">
              <Label htmlFor="sup-q">{t('platformSupport.searchLabel')}</Label>
              <div className="relative">
                <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" />
                <Input id="sup-q" type="search" name="q" defaultValue={filters.q ?? ''} maxLength={80} placeholder={t('platformSupport.searchPlaceholder')} className="ps-9" />
              </div>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="sup-status">{t('support.statusLabel')}</Label>
              <Select id="sup-status" name="statut" defaultValue={filters.status ?? 'tous'}>
                {STATUS_FILTERS.map((v) => <option key={v} value={v}>{v === 'active' ? t('platformSupport.activeOnly') : t(`support.status.${v}`)}</option>)}
                <option value="tous">{t('platformSupport.anyStatus')}</option>
              </Select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="sup-priority">{t('support.priorityLabel')}</Label>
              <Select id="sup-priority" name="priorite" defaultValue={filters.priority ?? ''}>
                <option value="">{t('platformSupport.anyPriority')}</option>
                {TICKET_PRIORITIES.map((p) => <option key={p} value={p}>{t(`support.priority.${p}`)}</option>)}
              </Select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="sup-assignee">{t('support.assignee')}</Label>
              <Select id="sup-assignee" name="assigne" defaultValue={filters.assignee ?? ''}>
                <option value="">{t('platformSupport.anyAssignee')}</option>
                {ASSIGNEE_FILTERS.map((a) => <option key={a} value={a}>{a === 'me' ? t('platformSupport.assignedToMe') : t('support.unassigned')}</option>)}
              </Select>
            </div>
            <div className="flex items-center gap-2 sm:col-span-2 xl:col-span-1">
              <Button type="submit" variant="primary">{t('platform.filters.apply')}</Button>
              {narrowed > 0 ? <Button asChild variant="ghost"><Link href={supportHref(NO_TICKET_FILTERS)}>{t('platform.filters.clearAll')}</Link></Button> : null}
            </div>
          </form>
        </div>

        <DataTable
          caption={t('platformSupport.listTitle')}
          columns={columns}
          rows={rows}
          getRowId={(r) => r.id}
          toolbar={(
            <div className="flex w-full flex-wrap items-center justify-between gap-2 text-small text-ink-muted" aria-live="polite">
              <span className="font-medium text-ink">{t('platformSupport.results', { count: total })}</span>
              {total > 0 ? <span className="tabular">{t('platform.range', { from: range.from, to: range.to, total })}</span> : null}
            </div>
          )}
          footer={await Pager({ page: filters.page, pages, hrefFor: (p) => supportHref(filters, { page: p }) })}
          empty={<EmptyState icon={LifeBuoy} title={narrowed > 0 ? t('platform.noMatch') : t('platformSupport.empty')} description={narrowed > 0 ? t('platform.noMatchHint') : undefined} />}
        />
      </Section>
    </>
  );
}
