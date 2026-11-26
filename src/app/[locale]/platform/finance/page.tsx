import { CalendarRange, CircleAlert, Download, Landmark, Receipt, Search, Undo2, Wallet } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { pageRange, platformPageCount } from '@/modules/platform/domain';
import { loadFinanceSummary, loadRevenueByMonth, searchSubscriptionPayments, type RevenueMonth, type SubscriptionPaymentRow } from '@/modules/platform/finance';
import {
  activePaymentFilterCount, changeRatio, exportHref, financeHref, NO_PAYMENT_FILTERS, parsePaymentFilters, PAYMENT_KINDS, PAYMENT_METHODS,
} from '@/modules/platform/finance-filters';
import { searchPlatformClinics } from '@/modules/platform/admin';
import { NO_FILTERS } from '@/modules/platform/domain';
import { PaymentDialog } from '@/modules/platform/ui/payment-dialog';
import { RefundDialog } from '@/modules/platform/ui/refund-dialog';
import { formatLocalDay, formatMoney, formatNumber, formatPercent } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { CellStack, DataTable, type Column } from '@/shared/ui/data-table';
import { Input, Label, Select } from '@/shared/ui/form-controls';
import { PageHeader, Section } from '@/shared/ui/layout';
import { StatCard, StatGrid } from '@/shared/ui/stat-card';
import { EmptyState, ErrorState, UnavailableState } from '@/shared/ui/states';

import { Pager } from '../_components/pager';

export async function generateMetadata() {
  const t = await getTranslations('platformFinance');
  return { title: t('title') };
}

/**
 * Platform finance: what clinics paid SmartCabin for their subscription, refunds, month and year
 * comparisons, what is outstanding, and a CSV export of the filtered list. Organization data and
 * amounts only; a card or bank account number is never stored (a free reference only).
 */
export default async function PlatformFinancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const filters = parsePaymentFilters(await searchParams);
  const narrowed = activePaymentFilterCount(filters);
  const [summary, months, list, clinics] = await Promise.all([
    loadFinanceSummary(),
    loadRevenueByMonth(12),
    searchSubscriptionPayments(filters),
    searchPlatformClinics({ ...NO_FILTERS, sort: 'name' }, 100),
  ]);
  const header = (
    <PageHeader
      title={t('platformFinance.title')}
      description={t('platformFinance.subtitle')}
      actions={clinics.status === 'ok' ? (
        <PaymentDialog clinics={clinics.data.rows.filter((c) => c.status === 'active' || c.status === 'suspended').map((c) => ({ id: c.id, name: c.displayName, city: c.city }))} />
      ) : undefined}
    />
  );

  if (summary.status === 'unavailable' || list.status === 'unavailable' || months.status === 'unavailable') {
    return (<>{header}<div className="rounded-xl border border-line bg-surface"><UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} /></div></>);
  }
  if (summary.status === 'error' || list.status === 'error' || months.status === 'error') {
    const code = summary.status === 'error' ? summary.code : list.status === 'error' ? list.code : months.status === 'error' ? months.code : 'INTERNAL';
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
  const monthChange = changeRatio(s.netThisMonth, s.netPrevMonth);
  const yearChange = changeRatio(s.netYtd, s.netPrevYtd);
  const signed = (r: number | null) => (r === null ? null : `${r > 0 ? '+' : ''}${formatPercent(locale, r)}`);

  const columns: Column<SubscriptionPaymentRow>[] = [
    { id: 'date', header: t('columns.when'), className: 'w-32 whitespace-nowrap', cell: (p) => <span className="tabular">{formatLocalDay(locale, p.paidOn, 'short')}</span> },
    {
      id: 'clinic',
      header: t('columns.clinic'),
      cell: (p) => (
        <CellStack
          primary={<Link href={`/platform/clinics/${p.clinicId}`} className="focus-ring rounded-sm font-medium text-accent hover:underline">{p.clinicName}</Link>}
          secondary={<span dir="ltr">{p.planCode}</span>}
        />
      ),
    },
    {
      id: 'kind',
      header: t('platformFinance.kind'),
      className: 'w-36',
      cell: (p) => (
        <span className="grid justify-items-start gap-1">
          <Badge tone={p.kind === 'refund' ? 'warning' : 'success'} dot>{t(`platformFinance.kinds.${p.kind}`)}</Badge>
          <span className="text-caption text-ink-muted">{t(`platformFinance.methods.${p.method}`)}</span>
        </span>
      ),
    },
    {
      id: 'amount',
      header: t('platformFinance.amount'),
      align: 'end',
      className: 'w-40',
      cell: (p) => (
        <CellStack
          primary={<span className={p.kind === 'refund' ? 'tabular text-warning' : 'tabular'}>{p.kind === 'refund' ? '−' : ''}{formatMoney(locale, p.amountMad)}</span>}
          secondary={p.kind === 'payment' && Number(p.refundedMad) > 0 ? <span className="tabular">{t('platformFinance.refundedOf', { amount: formatMoney(locale, p.refundedMad ?? '0') })}</span> : undefined}
        />
      ),
    },
    {
      id: 'details',
      header: t('platformFinance.details'),
      hideBelow: 'lg',
      cell: (p) => (
        <CellStack
          primary={p.reference ? <code dir="ltr" className="text-small">{p.reference}</code> : <span className="text-ink-subtle">—</span>}
          secondary={p.note ? <span className="line-clamp-2">{p.note}</span> : undefined}
        />
      ),
    },
    { id: 'by', header: t('platformFinance.recordedBy'), hideBelow: 'xl', className: 'w-44', cell: (p) => <span className="truncate" dir="auto">{p.recordedBy ?? '—'}</span> },
    {
      id: 'actions',
      header: <span className="sr-only">{t('columns.actions')}</span>,
      align: 'end',
      className: 'w-28',
      cell: (p) => {
        const left = Number(p.amountMad) - Number(p.refundedMad ?? 0);
        return p.kind === 'payment' && left > 0 ? <RefundDialog paymentId={p.id} clinicName={p.clinicName} refundable={left.toFixed(2)} /> : null;
      },
    },
  ];

  return (
    <>
      {header}
      <StatGrid label={t('platformFinance.figures')}>
        <StatCard icon={Landmark} tone="accent" label={t('platformFinance.netMonth')} value={formatMoney(locale, s.netThisMonth)}
          description={signed(monthChange) ? t('platformFinance.vsPrevMonth', { change: signed(monthChange) ?? '', previous: formatMoney(locale, s.netPrevMonth) }) : t('platformFinance.noPrevMonth')} />
        <StatCard icon={CalendarRange} label={t('platformFinance.netYear')} value={formatMoney(locale, s.netYtd)}
          description={signed(yearChange) ? t('platformFinance.vsPrevYear', { change: signed(yearChange) ?? '', previous: formatMoney(locale, s.netPrevYtd) }) : t('platformFinance.noPrevYear')} />
        <StatCard icon={Receipt} label={t('platformFinance.paymentsMonth')} value={formatNumber(locale, s.paymentsThisMonth)} description={t('platformFinance.paymentsMonthHint')} />
        <StatCard icon={Undo2} tone={Number(s.refundsThisMonth) > 0 ? 'warning' : 'default'} label={t('platformFinance.refundsMonth')} value={formatMoney(locale, s.refundsThisMonth)}
          description={t('platformFinance.refundsMonthHint')} />
        <StatCard icon={CircleAlert} tone={s.outstandingClinics > 0 ? 'danger' : 'default'} label={t('platformFinance.outstanding')} value={formatMoney(locale, s.outstandingMad)}
          description={t('platformFinance.outstandingHint', { count: s.outstandingClinics })} href={`/platform?${new URLSearchParams({ suivi: 'past_due' }).toString()}`} />
        <StatCard icon={Wallet} label={t('platformFinance.entries')} value={formatNumber(locale, total)} description={t('platformFinance.entriesHint')} />
      </StatGrid>

      <Section id="months" title={t('platformFinance.monthsTitle')} description={t('platformFinance.monthsHint')}>
        <MonthBars months={months.data} locale={locale} caption={t('platformFinance.monthsTitle')} />
      </Section>

      <Section id="payments" title={t('platformFinance.listTitle')}>
        <div className="grid gap-4 rounded-xl border border-line bg-surface p-4 shadow-xs">
          <form role="search" aria-label={t('platformFinance.filtersLabel')} method="get" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_auto] xl:items-end">
            <div className="grid gap-1 sm:col-span-2 xl:col-span-1">
              <Label htmlFor="fin-q">{t('platformFinance.searchLabel')}</Label>
              <div className="relative">
                <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" />
                <Input id="fin-q" type="search" name="q" defaultValue={filters.q ?? ''} maxLength={80} placeholder={t('platformFinance.searchPlaceholder')} className="ps-9" />
              </div>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="fin-kind">{t('platformFinance.kind')}</Label>
              <Select id="fin-kind" name="type" defaultValue={filters.kind ?? ''}>
                <option value="">{t('platformFinance.anyKind')}</option>
                {PAYMENT_KINDS.map((k) => <option key={k} value={k}>{t(`platformFinance.kinds.${k}`)}</option>)}
              </Select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="fin-method">{t('platformFinance.method')}</Label>
              <Select id="fin-method" name="mode" defaultValue={filters.method ?? ''}>
                <option value="">{t('platformFinance.anyMethod')}</option>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{t(`platformFinance.methods.${m}`)}</option>)}
              </Select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="fin-from">{t('platformFinance.from')}</Label>
              <Input id="fin-from" type="date" name="du" dir="ltr" defaultValue={filters.from ?? ''} max={filters.to ?? undefined} className="tabular" />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="fin-to">{t('platformFinance.to')}</Label>
              <Input id="fin-to" type="date" name="au" dir="ltr" defaultValue={filters.to ?? ''} min={filters.from ?? undefined} className="tabular" />
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2 xl:col-span-1">
              <Button type="submit" variant="primary">{t('platform.filters.apply')}</Button>
              {narrowed > 0 ? <Button asChild variant="ghost"><Link href={financeHref(NO_PAYMENT_FILTERS)}>{t('platform.filters.clearAll')}</Link></Button> : null}
            </div>
          </form>
        </div>

        <DataTable
          caption={t('platformFinance.listTitle')}
          columns={columns}
          rows={rows}
          getRowId={(p) => p.id}
          toolbar={(
            <div className="flex w-full flex-wrap items-center justify-between gap-2 text-small text-ink-muted" aria-live="polite">
              <span>
                <span className="font-medium text-ink">{t('platformFinance.results', { count: total })}</span>
                {total > 0 ? <span className="tabular"> · {t('platform.range', { from: range.from, to: range.to, total })}</span> : null}
              </span>
              {/* A plain link to the route handler: the browser downloads the file; nothing to prefetch. */}
              <a href={exportHref(filters)} download className="focus-ring inline-flex items-center gap-1.5 rounded-sm font-medium text-accent hover:underline">
                <Download aria-hidden className="size-4" />{t('platformFinance.exportCsv')}
              </a>
            </div>
          )}
          footer={await Pager({ page: filters.page, pages, hrefFor: (p) => financeHref(filters, { page: p }) })}
          empty={<EmptyState icon={Wallet} title={narrowed > 0 ? t('platform.noMatch') : t('platformFinance.empty')} description={narrowed > 0 ? t('platform.noMatchHint') : t('platformFinance.emptyHint')} />}
        />
      </Section>
    </>
  );
}

/** Net revenue of the last 12 months as bars; the figures are text, the bars only decorate. */
function MonthBars({ months, locale, caption }: { months: RevenueMonth[]; locale: Locale; caption: string }) {
  const max = Math.max(1, ...months.map((m) => Math.max(0, Number(m.net))));
  return (
    <ol aria-label={caption} className="grid gap-1.5 rounded-xl border border-line bg-surface p-4 shadow-xs">
      {months.map((m) => {
        const width = Math.round((Math.max(0, Number(m.net)) / max) * 100);
        return (
          <li key={m.month} className="grid grid-cols-[5.5rem_minmax(0,1fr)_7.5rem] items-center gap-3 text-small">
            <span className="text-ink-muted">{formatLocalDay(locale, m.month, 'short').replace(/^\d+\s/, '')}</span>
            <span aria-hidden className="h-3 overflow-hidden rounded-full bg-surface-sunken">
              <span className="block h-full rounded-full bg-accent" style={{ width: `${width}%` }} />
            </span>
            <span className="tabular text-end font-medium text-ink">{formatMoney(locale, m.net)}</span>
          </li>
        );
      })}
    </ol>
  );
}
