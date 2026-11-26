import { Activity, Banknote, Building2, Layers, TrendingUp } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { loadPlatformPlans, type PlatformPlan } from '@/modules/platform';
import { loadPlanUsage, loadPlatformSummary, searchPlatformClinics, type PlatformClinicRow, type PlanUsage } from '@/modules/platform/admin';
import { NO_FILTERS } from '@/modules/platform/domain';
import { SUBSCRIPTION_TONE } from '@/modules/subscriptions/domain';
import { cn } from '@/shared/lib/cn';
import { formatMoney, formatNumber } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { CellStack, DataTable, type Column } from '@/shared/ui/data-table';
import { PageHeader, Section } from '@/shared/ui/layout';
import { StatCard, StatGrid } from '@/shared/ui/stat-card';
import { EmptyState, ErrorState, UnavailableState } from '@/shared/ui/states';

export async function generateMetadata() {
  const t = await getTranslations('platformAnalytics');
  return { title: t('title') };
}

interface PlanRow {
  plan: PlatformPlan;
  usage: PlanUsage | null;
}

/**
 * Platform analytics (/platform/analytics): SaaS revenue KPIs (MRR, ARR, ARPU, activation rate),
 * clinic status breakdown, per-plan performance, and top active clinics over the last 30 days.
 * Organization counts only, never patient rows.
 */
export default async function PlatformAnalyticsPage() {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const [summary, plans, usage, topClinics] = await Promise.all([
    loadPlatformSummary(),
    loadPlatformPlans(),
    loadPlanUsage(),
    searchPlatformClinics({ ...NO_FILTERS, sort: 'activity' }, 10),
  ]);

  const header = <PageHeader title={t('platformAnalytics.title')} description={t('platformAnalytics.subtitle')} />;

  if (summary.status === 'unavailable' || plans.status === 'unavailable') {
    return (
      <>
        {header}
        <div className="rounded-xl border border-line bg-surface">
          <UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} />
        </div>
      </>
    );
  }
  if (summary.status === 'error' || plans.status === 'error') {
    const code = summary.status === 'error' ? summary.code : plans.status === 'error' ? plans.code : 'INTERNAL';
    return (
      <>
        {header}
        <div className="rounded-xl border border-line bg-surface">
          <ErrorState
            title={code === 'FORBIDDEN' ? t('states.forbiddenTitle') : t('states.errorTitle')}
            description={code === 'FORBIDDEN' ? t('platform.forbidden') : t(`errors.${code}`)}
          />
        </div>
      </>
    );
  }

  const s = summary.data;
  const mrr = Number(s.mrrMad);
  const arr = (mrr * 12).toFixed(2);
  const arpu = (s.paying > 0 ? mrr / s.paying : 0).toFixed(2);
  const activationPct = s.total > 0 ? Math.round((s.active / s.total) * 100) : 0;

  const statusSegments = [
    { key: 'active', count: s.active, label: t('clinicStatus.active'), barClass: 'bg-success', dotClass: 'bg-success' },
    { key: 'pending_approval', count: s.pending, label: t('clinicStatus.pending_approval'), barClass: 'bg-warning', dotClass: 'bg-warning' },
    { key: 'suspended', count: s.suspended, label: t('clinicStatus.suspended'), barClass: 'bg-danger', dotClass: 'bg-danger' },
    { key: 'closed', count: s.closed, label: t('clinicStatus.closed'), barClass: 'bg-ink-subtle', dotClass: 'bg-ink-subtle' },
  ] as const;

  const planName = (p: PlatformPlan) => (locale === 'ar' ? p.nameAr : p.nameFr);
  const planRows: PlanRow[] = plans.data.map((plan) => ({
    plan,
    usage: usage.status === 'ok' ? usage.data.get(plan.id) ?? null : null,
  }));

  const planColumns: Column<PlanRow>[] = [
    {
      id: 'plan',
      header: t('subscription.plan'),
      cell: (r) => <CellStack primary={planName(r.plan)} secondary={<span dir="ltr">{r.plan.code}</span>} />,
    },
    {
      id: 'clinics',
      header: t('platformPlans.subscriptions'),
      align: 'end',
      className: 'w-28',
      cell: (r) => <span className="tabular font-medium text-ink">{formatNumber(locale, r.usage?.clinics ?? r.plan.liveSubscriptions)}</span>,
    },
    {
      id: 'paying',
      header: t('subscription.status.active'),
      align: 'end',
      hideBelow: 'sm',
      className: 'w-24',
      cell: (r) => <span className="tabular">{r.usage ? formatNumber(locale, r.usage.paying) : '—'}</span>,
    },
    {
      id: 'mrr',
      header: t('platform.mrr'),
      align: 'end',
      className: 'w-32 whitespace-nowrap',
      cell: (r) => <span className="tabular font-medium text-ink">{r.usage ? formatMoney(locale, r.usage.mrrMad) : '—'}</span>,
    },
    {
      id: 'limits',
      header: t('platformAnalytics.atLimits'),
      hideBelow: 'lg',
      cell: (r) =>
        r.usage ? (
          <span className="tabular text-small text-ink-muted">
            {t('platformAnalytics.atLimitsValue', {
              doctors: r.usage.atDoctorLimit,
              staff: r.usage.atStaffLimit,
              sms: r.usage.atSmsQuota,
            })}
          </span>
        ) : (
          '—'
        ),
    },
  ];

  const clinicRows = topClinics.status === 'ok' ? topClinics.data.rows : [];
  const clinicColumns: Column<PlatformClinicRow>[] = [
    {
      id: 'clinic',
      header: t('columns.clinic'),
      cell: (c) => (
        <CellStack
          primary={
            <Link href={`/platform/clinics/${c.id}`} className="focus-ring rounded-sm font-medium text-accent hover:underline">
              {c.displayName}
            </Link>
          }
          secondary={c.city}
        />
      ),
    },
    {
      id: 'plan',
      header: t('subscription.plan'),
      hideBelow: 'sm',
      className: 'w-40',
      cell: (c) => (
        <span className="grid justify-items-start gap-0.5">
          <span className="text-small font-medium text-ink">{(locale === 'ar' ? c.planNameAr : c.planNameFr) ?? '—'}</span>
          {c.subscriptionStatus ? <Badge tone={SUBSCRIPTION_TONE[c.subscriptionStatus]}>{t(`subscription.status.${c.subscriptionStatus}`)}</Badge> : null}
        </span>
      ),
    },
    {
      id: 'team',
      header: t('platform.teamColumn'),
      hideBelow: 'md',
      className: 'w-32',
      cell: (c) => (
        <CellStack
          primary={<span className="tabular">{t('platform.teamMembers', { count: c.activeMembers })}</span>}
          secondary={t('platform.teamDoctors', { count: c.activeDoctors })}
        />
      ),
    },
    {
      id: 'appointments',
      header: t('platform.appointments30d'),
      align: 'end',
      className: 'w-28',
      cell: (c) => <span className="tabular font-semibold text-ink">{formatNumber(locale, c.appointments30d)}</span>,
    },
  ];

  return (
    <>
      {header}
      <StatGrid label={t('platformAnalytics.kpiLabel')}>
        <StatCard
          icon={Banknote}
          tone="accent"
          label={t('platform.mrr')}
          value={formatMoney(locale, s.mrrMad)}
          description={t('platform.mrrHint', { count: s.paying })}
          href="/platform/billing"
        />
        <StatCard
          icon={TrendingUp}
          tone="success"
          label={t('platformAnalytics.arr')}
          value={formatMoney(locale, arr)}
          description={t('platformAnalytics.arrHint')}
        />
        <StatCard
          icon={Layers}
          label={t('platformAnalytics.arpu')}
          value={formatMoney(locale, arpu)}
          description={t('platformAnalytics.arpuHint', { count: s.paying })}
        />
        <StatCard
          icon={Activity}
          label={t('platformAnalytics.activationRate')}
          value={`${activationPct}%`}
          description={t('platformAnalytics.activationHint', { active: s.active, total: s.total })}
          href="/platform"
        />
      </StatGrid>

      <Section id="status-breakdown" title={t('platformAnalytics.statusTitle')} description={t('platformAnalytics.statusHint', { total: s.total })}>
        <div className="grid gap-4 rounded-xl border border-line bg-surface p-4 shadow-xs">
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-sunken" role="img" aria-label={t('platformAnalytics.statusTitle')}>
            {statusSegments.map((seg) => {
              const width = s.total > 0 ? (seg.count / s.total) * 100 : 0;
              if (width <= 0) return null;
              return <div key={seg.key} className={cn('h-full transition-all', seg.barClass)} style={{ width: `${width}%` }} />;
            })}
          </div>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {statusSegments.map((seg) => {
              const pct = s.total > 0 ? Math.round((seg.count / s.total) * 100) : 0;
              return (
                <div key={seg.key} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 text-small">
                  <dt className="flex items-center gap-2 text-ink-muted">
                    <span aria-hidden className={cn('size-2.5 rounded-full', seg.dotClass)} />
                    {seg.label}
                  </dt>
                  <dd className="tabular font-semibold text-ink">
                    {formatNumber(locale, seg.count)} <span className="font-normal text-ink-subtle">({pct}%)</span>
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      </Section>

      <Section id="plan-performance" title={t('platformAnalytics.plansTitle')} description={t('platformAnalytics.plansHint')}>
        <DataTable
          caption={t('platformAnalytics.plansTitle')}
          columns={planColumns}
          rows={planRows}
          getRowId={(r) => r.plan.id}
          rowClassName={(r) => (r.plan.isActive ? undefined : 'text-ink-muted')}
          empty={<EmptyState icon={Layers} title={t('platformAnalytics.emptyPlans')} />}
        />
      </Section>

      <Section id="top-clinics" title={t('platformAnalytics.topClinicsTitle')} description={t('platformAnalytics.topClinicsHint')}>
        <DataTable
          caption={t('platformAnalytics.topClinicsTitle')}
          columns={clinicColumns}
          rows={clinicRows}
          getRowId={(c) => c.id}
          empty={<EmptyState icon={Building2} title={t('platformAnalytics.emptyClinics')} />}
        />
      </Section>
    </>
  );
}
