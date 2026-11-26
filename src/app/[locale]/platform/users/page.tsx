import { Search, Users } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import { DEFAULT_TIME_ZONE, type Locale } from '@/i18n/routing';
import {
  activeUserFilterCount, NO_USER_FILTERS, parseUserFilters, usersHref, USER_ROLES, USER_STATUSES,
} from '@/modules/platform/console-filters';
import { pageRange, platformPageCount } from '@/modules/platform/domain';
import { searchPlatformUsers, type PlatformUserRow } from '@/modules/platform/overview';
import { formatDateTime, formatNumber } from '@/shared/lib/format';
import { Badge, type BadgeTone } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { CellStack, DataTable, type Column } from '@/shared/ui/data-table';
import { Input, Label, Select } from '@/shared/ui/form-controls';
import { PageHeader, Section } from '@/shared/ui/layout';
import { EmptyState, ErrorState, UnavailableState } from '@/shared/ui/states';

import { Pager } from '../_components/pager';

export async function generateMetadata() {
  const t = await getTranslations('platformUsers');
  return { title: t('title') };
}

const STATUS_TONE: Record<PlatformUserRow['status'], BadgeTone> = { active: 'success', suspended: 'danger', inactive: 'neutral', blocked: 'danger' };

/**
 * Platform console, staff accounts: who can sign in to a clinic workspace, with their roles and
 * last sign-in. Names, e-mails and counts only; patient portal accounts are never listed.
 * Roles and suspensions are managed by each clinic's owner (tenant boundary), not here.
 */
export default async function PlatformUsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const filters = parseUserFilters(await searchParams);
  const narrowed = activeUserFilterCount(filters);
  const result = await searchPlatformUsers(filters);
  const header = <PageHeader title={t('platformUsers.title')} description={t('platformUsers.subtitle')} />;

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
  const roleLabel = (r: string) => t(`roles.${r}`);

  const columns: Column<PlatformUserRow>[] = [
    {
      id: 'user',
      header: t('platformUsers.account'),
      cell: (u) => (
        <CellStack
          primary={<Link href={`/platform/users/${u.id}`} className="focus-ring rounded-sm font-medium text-accent hover:underline">{u.fullName ?? u.email ?? t('platformUsers.noName')}</Link>}
          secondary={u.email ? <span dir="ltr">{u.email}</span> : undefined}
        />
      ),
    },
    {
      id: 'roles',
      header: t('platformUsers.roles'),
      className: 'w-64',
      cell: (u) => (
        <span className="flex flex-wrap gap-1">
          {u.isPlatformAdmin ? <Badge tone="accent">{roleLabel('platform_admin')}</Badge> : null}
          {u.roles.map((r) => <Badge key={r} tone="neutral">{roleLabel(r)}</Badge>)}
          {!u.isPlatformAdmin && u.roles.length === 0 ? <span className="text-ink-subtle">—</span> : null}
        </span>
      ),
    },
    { id: 'clinics', header: t('platformUsers.clinics'), hideBelow: 'md', align: 'end', className: 'w-24', cell: (u) => <span className="tabular">{formatNumber(locale, u.clinics)}</span> },
    { id: 'status', header: t('platform.accountStatus'), className: 'w-36', cell: (u) => <Badge tone={STATUS_TONE[u.status]} dot>{t(`platformUsers.status.${u.status}`)}</Badge> },
    {
      id: 'lastSignIn',
      header: t('platformUsers.lastSignIn'),
      hideBelow: 'lg',
      className: 'w-44 whitespace-nowrap',
      cell: (u) => (u.lastSignInAt ? formatDateTime(locale, u.lastSignInAt, DEFAULT_TIME_ZONE) : <span className="text-ink-subtle">{t('platformUsers.never')}</span>),
    },
  ];

  return (
    <>
      {header}
      <Section id="users" title={t('platformUsers.listTitle')}>
        <div className="grid gap-4 rounded-xl border border-line bg-surface p-4 shadow-xs">
          <form role="search" aria-label={t('platformUsers.searchLabel')} method="get" className="grid gap-3 md:grid-cols-[minmax(0,2fr)_repeat(2,minmax(0,1fr))_auto] md:items-end">
            <div className="grid gap-1">
              <Label htmlFor="users-q">{t('platformUsers.searchLabel')}</Label>
              <div className="relative">
                <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" />
                <Input id="users-q" type="search" name="q" defaultValue={filters.q ?? ''} maxLength={80} placeholder={t('platformUsers.searchPlaceholder')} className="ps-9" />
              </div>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="users-role">{t('platformUsers.role')}</Label>
              <Select id="users-role" name="role" defaultValue={filters.role ?? ''}>
                <option value="">{t('platformUsers.anyRole')}</option>
                {USER_ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
              </Select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="users-status">{t('platform.accountStatus')}</Label>
              <Select id="users-status" name="statut" defaultValue={filters.status ?? ''}>
                <option value="">{t('platform.anyStatus')}</option>
                {USER_STATUSES.map((s) => <option key={s} value={s}>{t(`platformUsers.status.${s}`)}</option>)}
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Button type="submit" variant="primary">{t('platform.filters.apply')}</Button>
              {narrowed > 0 ? <Button asChild variant="ghost"><Link href={usersHref(NO_USER_FILTERS)}>{t('platform.filters.clearAll')}</Link></Button> : null}
            </div>
          </form>
        </div>

        <DataTable
          caption={t('platformUsers.listTitle')}
          columns={columns}
          rows={rows}
          getRowId={(u) => u.id}
          toolbar={(
            <div className="flex w-full flex-wrap items-center justify-between gap-2 text-small text-ink-muted" aria-live="polite">
              <span className="font-medium text-ink">{t('platformUsers.results', { count: total })}</span>
              {total > 0 ? <span className="tabular">{t('platform.range', { from: range.from, to: range.to, total })}</span> : null}
            </div>
          )}
          footer={await Pager({ page: filters.page, pages, hrefFor: (p) => usersHref(filters, { page: p }) })}
          empty={<EmptyState icon={Users} title={narrowed > 0 ? t('platform.noMatch') : t('platformUsers.empty')} description={narrowed > 0 ? t('platform.noMatchHint') : undefined} />}
        />
      </Section>
    </>
  );
}
