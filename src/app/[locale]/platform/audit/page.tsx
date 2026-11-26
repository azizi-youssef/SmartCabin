import { ScrollText } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import { DEFAULT_TIME_ZONE, type Locale } from '@/i18n/routing';
import {
  activeAuditFilterCount, AUDIT_ACTORS, AUDIT_ENTITIES, auditHref, NO_AUDIT_FILTERS, parseAuditFilters,
} from '@/modules/platform/console-filters';
import { pageRange, platformPageCount } from '@/modules/platform/domain';
import { searchPlatformAudit, type PlatformAuditRow } from '@/modules/platform/overview';
import { formatDateTime } from '@/shared/lib/format';
import { Badge, type BadgeTone } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { CellStack, DataTable, type Column } from '@/shared/ui/data-table';
import { Input, Label, Select } from '@/shared/ui/form-controls';
import { PageHeader, Section } from '@/shared/ui/layout';
import { EmptyState, ErrorState, UnavailableState } from '@/shared/ui/states';

import { Pager } from '../_components/pager';

export async function generateMetadata() {
  const t = await getTranslations('platformAudit');
  return { title: t('title') };
}

const ACTOR_TONE: Record<PlatformAuditRow['actorType'], BadgeTone> = { platform_admin: 'accent', user: 'neutral', system: 'neutral', patient: 'neutral' };

/**
 * Platform console, audit trail: who did what, to which organization resource, and when. Read
 * only: the table is append-only for every role (trigger and grants). Organization entities only,
 * field names only (never values), no metadata: patients, appointments, billing and medical
 * records are never listed. Only successful changes are recorded here; refused attempts are in
 * the server's structured logs.
 */
export default async function PlatformAuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const filters = parseAuditFilters(await searchParams);
  const narrowed = activeAuditFilterCount(filters);
  const result = await searchPlatformAudit(filters);
  const header = <PageHeader title={t('platformAudit.title')} description={t('platformAudit.subtitle')} />;

  if (result.status === 'unavailable') {
    return (<>{header}<div className="rounded-xl border border-line bg-surface"><UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} /></div></>);
  }
  if (result.status === 'error') {
    return (
      <>
        {header}
        <div className="rounded-xl border border-line bg-surface">
          <ErrorState title={result.code === 'FORBIDDEN' ? t('states.forbiddenTitle') : t('states.errorTitle')} description={result.code === 'FORBIDDEN' ? t('platform.forbidden') : t(`errors.${result.code}`)} />
        </div>
      </>
    );
  }

  const { rows, total } = result.data;
  const pages = platformPageCount(total);
  const range = pageRange(filters.page, total);

  const columns: Column<PlatformAuditRow>[] = [
    { id: 'when', header: t('columns.when'), className: 'w-44 whitespace-nowrap', cell: (l) => <span className="tabular">{formatDateTime(locale, l.occurredAt, DEFAULT_TIME_ZONE)}</span> },
    {
      id: 'actor',
      header: t('platformAudit.actor'),
      className: 'w-56',
      cell: (l) => (
        <CellStack
          primary={<span className="truncate font-medium text-ink" dir="auto">{l.actorName ?? t('platformAudit.unnamed')}</span>}
          secondary={<Badge tone={ACTOR_TONE[l.actorType]}>{t(`platformAudit.actors.${l.actorType}`)}</Badge>}
        />
      ),
    },
    {
      id: 'action',
      header: t('platformAudit.action'),
      cell: (l) => (
        <CellStack
          primary={<code dir="ltr" className="text-small text-ink">{l.action}</code>}
          secondary={l.changedFields.length > 0 ? <span dir="ltr">{l.changedFields.join(', ')}</span> : undefined}
        />
      ),
    },
    {
      id: 'clinic',
      header: t('columns.clinic'),
      hideBelow: 'lg',
      className: 'w-48',
      cell: (l) => (l.clinicId && l.clinicName
        ? <Link href={`/platform/clinics/${l.clinicId}`} className="focus-ring rounded-sm text-accent hover:underline">{l.clinicName}</Link>
        : <span className="text-ink-subtle">—</span>),
    },
    { id: 'request', header: t('platformAudit.requestId'), hideBelow: 'xl', className: 'w-40', cell: (l) => (l.requestId ? <code dir="ltr" className="text-caption text-ink-muted">{l.requestId.slice(0, 12)}</code> : <span className="text-ink-subtle">—</span>) },
  ];

  return (
    <>
      {header}
      <Section id="audit" title={t('platformAudit.listTitle')}>
        <div className="grid gap-4 rounded-xl border border-line bg-surface p-4 shadow-xs">
          <form role="search" aria-label={t('platformAudit.filtersLabel')} method="get" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[repeat(5,minmax(0,1fr))_auto] xl:items-end">
            <div className="grid gap-1">
              <Label htmlFor="audit-actor">{t('platformAudit.actor')}</Label>
              <Select id="audit-actor" name="acteur" defaultValue={filters.actor ?? ''}>
                <option value="">{t('platformAudit.anyActor')}</option>
                {AUDIT_ACTORS.map((a) => <option key={a} value={a}>{t(`platformAudit.actors.${a}`)}</option>)}
              </Select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="audit-entity">{t('platformAudit.resource')}</Label>
              <Select id="audit-entity" name="entite" defaultValue={filters.entity ?? ''}>
                <option value="">{t('platformAudit.anyResource')}</option>
                {AUDIT_ENTITIES.map((e) => <option key={e} value={e}>{e}</option>)}
              </Select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="audit-action">{t('platformAudit.action')}</Label>
              <Input id="audit-action" name="action" dir="ltr" defaultValue={filters.action ?? ''} maxLength={60} placeholder="clinics.update" />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="audit-from">{t('platform.filters.createdFrom')}</Label>
              <Input id="audit-from" type="date" name="du" dir="ltr" defaultValue={filters.from ?? ''} max={filters.to ?? undefined} className="tabular" />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="audit-to">{t('platform.filters.createdTo')}</Label>
              <Input id="audit-to" type="date" name="au" dir="ltr" defaultValue={filters.to ?? ''} min={filters.from ?? undefined} className="tabular" />
            </div>
            <div className="flex items-center gap-2 sm:col-span-2 xl:col-span-1">
              <Button type="submit" variant="primary">{t('platform.filters.apply')}</Button>
              {narrowed > 0 ? <Button asChild variant="ghost"><Link href={auditHref(NO_AUDIT_FILTERS)}>{t('platform.filters.clearAll')}</Link></Button> : null}
            </div>
          </form>
        </div>

        <DataTable
          caption={t('platformAudit.listTitle')}
          columns={columns}
          rows={rows}
          getRowId={(l) => String(l.id)}
          toolbar={(
            <div className="flex w-full flex-wrap items-center justify-between gap-2 text-small text-ink-muted" aria-live="polite">
              <span className="font-medium text-ink">{t('platformAudit.results', { count: total })}</span>
              {total > 0 ? <span className="tabular">{t('platform.range', { from: range.from, to: range.to, total })}</span> : null}
            </div>
          )}
          footer={await Pager({ page: filters.page, pages, hrefFor: (p) => auditHref(filters, { page: p }) })}
          empty={<EmptyState icon={ScrollText} title={narrowed > 0 ? t('platform.noMatch') : t('platformAudit.empty')} description={narrowed > 0 ? t('platform.noMatchHint') : undefined} />}
        />
      </Section>
    </>
  );
}
