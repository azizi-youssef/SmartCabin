import { Banknote, Building2, Layers, Lock, Store } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { loadPlatformPlans, type PlatformPlan } from '@/modules/platform';
import { loadPlanUsage, loadPlatformSummary, type PlanUsage } from '@/modules/platform/admin';
import { TRIAL_PLAN_CODE } from '@/modules/platform/domain';
import { PlanActionsMenu } from '@/modules/platform/ui/plan-actions-menu';
import { PlanDialog } from '@/modules/platform/ui/plan-dialog';
import { cn } from '@/shared/lib/cn';
import { formatMoney, formatNumber } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { CellStack, DataTable, TableFrame, type Column } from '@/shared/ui/data-table';
import { PageHeader, Section } from '@/shared/ui/layout';
import { StatCard, StatGrid } from '@/shared/ui/stat-card';
import { EmptyState, ErrorState, InlineAlert, UnavailableState } from '@/shared/ui/states';

export async function generateMetadata() {
  const t = await getTranslations('platformPlans');
  return { title: t('title') };
}

/**
 * Plans and their limits (BR-T-08), split into commercial plans (offered to clinics, which can
 * request them) and internal ones (assigned by the platform only). A plan is retired, never
 * deleted: its subscriptions stay, and the database refuses deleting a plan in use. Prices and
 * limits are commercial decisions; the seeded "pilot" plan is neutral (0 MAD, no limit).
 */
export default async function PlatformPlansPage() {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const [plans, usage, summary] = await Promise.all([loadPlatformPlans(), loadPlanUsage(), loadPlatformSummary()]);
  const header = <PageHeader title={t('platformPlans.title')} description={t('platformPlans.subtitle')} actions={<PlanDialog />} />;
  if (plans.status === 'unavailable') {
    return (<>{header}<div className="rounded-xl border border-line bg-surface"><UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} /></div></>);
  }
  if (plans.status === 'error') {
    return (<>{header}<div className="rounded-xl border border-line bg-surface"><ErrorState title={t('states.errorTitle')} description={t('platform.forbidden')} /></div></>);
  }

  const usageOf = (p: PlatformPlan): PlanUsage | null => (usage.status === 'ok' ? usage.data.get(p.id) ?? null : null);
  const name = (p: PlatformPlan) => (locale === 'ar' ? p.nameAr : p.nameFr);
  const limit = (v: number | null) => (v === null ? t('subscription.unlimited') : formatNumber(locale, v));
  const subscribed = (p: PlatformPlan) => usageOf(p)?.clinics ?? p.liveSubscriptions;

  const active = plans.data.filter((p) => p.isActive);
  const totalSubscribed = usage.status === 'ok' ? [...usage.data.values()].reduce((sum, u) => sum + u.clinics, 0) : null;
  const paying = usage.status === 'ok' ? [...usage.data.values()].reduce((sum, u) => sum + u.paying, 0) : null;
  const commercial = plans.data.filter((p) => p.isPublic);
  const internal = plans.data.filter((p) => !p.isPublic);

  const columns: Column<PlatformPlan>[] = [
    {
      id: 'plan',
      header: t('subscription.plan'),
      cell: (p) => (
        <span className="grid min-w-0 gap-1">
          <CellStack primary={name(p)} secondary={<span dir="ltr">{p.code}</span>} />
          {p.code === TRIAL_PLAN_CODE ? <Badge tone="info" className="w-fit">{t('platformPlans.trialPlan')}</Badge> : null}
        </span>
      ),
    },
    { id: 'price', header: t('platformPlans.priceShort'), align: 'end', className: 'w-32 whitespace-nowrap', cell: (p) => <span className="tabular font-medium text-ink">{formatMoney(locale, p.monthlyPriceMad)}</span> },
    { id: 'doctors', header: t('platformPlans.doctors'), align: 'end', hideBelow: 'xl', className: 'w-24', cell: (p) => <span className="tabular">{limit(p.limits.max_doctors)}</span> },
    { id: 'staff', header: t('platformPlans.team'), align: 'end', hideBelow: 'xl', className: 'w-24', cell: (p) => <span className="tabular">{limit(p.limits.max_staff)}</span> },
    { id: 'sms', header: t('platformPlans.sms'), align: 'end', hideBelow: 'xl', className: 'w-24', cell: (p) => <span className="tabular">{limit(p.limits.monthly_sms_quota)}</span> },
    {
      // md–xl: the three limits in one column, so the table never scrolls sideways.
      id: 'limits',
      header: t('platformPlans.limits'),
      className: 'w-44 xl:hidden',
      cell: (p) => <LimitsList t={t} limit={limit} plan={p} />,
    },
    { id: 'grace', header: t('platformPlans.grace'), align: 'end', hideBelow: 'lg', className: 'w-24 whitespace-nowrap', cell: (p) => <span className="tabular">{t('platformPlans.graceValue', { days: p.graceDays })}</span> },
    {
      id: 'subs',
      header: t('platformPlans.subscriptions'),
      align: 'end',
      className: 'w-28',
      cell: (p) => <SubscriptionsLink t={t} locale={locale} plan={p} count={subscribed(p)} />,
    },
    { id: 'state', header: t('columns.status'), className: 'w-28', cell: (p) => <PlanState t={t} plan={p} /> },
    {
      id: 'actions',
      header: <span className="sr-only">{t('columns.actions')}</span>,
      align: 'end',
      className: 'w-12',
      cell: (p) => <Menu plan={p} name={name(p)} usage={usageOf(p)} />,
    },
  ];

  const list = (rows: PlatformPlan[], emptyTitle: string) => (
    <>
      <div className="hidden md:block">
        <DataTable
          caption={t('platformPlans.title')}
          columns={columns}
          rows={rows}
          getRowId={(p) => p.id}
          rowClassName={(p) => (p.isActive ? undefined : 'text-ink-muted')}
          empty={<EmptyState icon={Layers} title={emptyTitle} />}
        />
      </div>
      <div className="md:hidden">
        <TableFrame>
          {rows.length === 0 ? <EmptyState icon={Layers} title={emptyTitle} /> : (
            <ul className="divide-y divide-line">
              {rows.map((p) => (
                <li key={p.id} className={cn('grid gap-3 px-4 py-3', !p.isActive && 'text-ink-muted')}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="grid min-w-0 gap-1">
                      <CellStack primary={name(p)} secondary={<span dir="ltr">{p.code}</span>} />
                      <span className="flex flex-wrap gap-1">
                        <PlanState t={t} plan={p} />
                        {p.code === TRIAL_PLAN_CODE ? <Badge tone="info">{t('platformPlans.trialPlan')}</Badge> : null}
                      </span>
                    </span>
                    <Menu plan={p} name={name(p)} usage={usageOf(p)} />
                  </div>
                  <dl className="grid grid-cols-2 gap-3 text-small">
                    <MobileStat label={t('platformPlans.priceShort')}><span className="tabular font-medium text-ink">{formatMoney(locale, p.monthlyPriceMad)}</span></MobileStat>
                    <MobileStat label={t('platformPlans.subscriptions')}><SubscriptionsLink t={t} locale={locale} plan={p} count={subscribed(p)} /></MobileStat>
                    <MobileStat label={t('platformPlans.limits')}><LimitsList t={t} limit={limit} plan={p} /></MobileStat>
                    <MobileStat label={t('platformPlans.grace')}><span className="tabular">{t('platformPlans.graceValue', { days: p.graceDays })}</span></MobileStat>
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </TableFrame>
      </div>
    </>
  );

  return (
    <>
      {header}
      <StatGrid label={t('platformPlans.kpi.label')} columns={3}>
        <StatCard icon={Layers} tone="accent" label={t('platformPlans.kpi.activePlans')} value={formatNumber(locale, active.length)}
          description={t('platformPlans.kpi.activePlansHint', { retired: plans.data.length - active.length })} />
        <StatCard icon={Building2} label={t('platformPlans.kpi.subscribed')} value={totalSubscribed === null ? '—' : formatNumber(locale, totalSubscribed)}
          description={paying === null ? t('platformPlans.usage.unavailable') : t('platformPlans.kpi.subscribedHint', { count: paying })} href="/platform" />
        <StatCard icon={Banknote} tone="success" label={t('platform.mrr')} value={summary.status === 'ok' ? formatMoney(locale, summary.data.mrrMad) : '—'}
          description={t('platformPlans.kpi.mrrHint')} />
      </StatGrid>
      {usage.status !== 'ok' ? <InlineAlert tone="warning">{t('platformPlans.usage.unavailable')}</InlineAlert> : null}

      <Section id="commercial" title={<SectionTitle icon={<Store aria-hidden className="size-4" />}>{t('platformPlans.commercialTitle')}</SectionTitle>} description={t('platformPlans.commercialHint')}>
        {list(commercial, t('platformPlans.emptyCommercial'))}
      </Section>
      <Section id="internal" title={<SectionTitle icon={<Lock aria-hidden className="size-4" />}>{t('platformPlans.internalTitle')}</SectionTitle>} description={t('platformPlans.internalHint')}>
        {list(internal, t('platformPlans.emptyInternal'))}
      </Section>
    </>
  );
}

type Translator = Awaited<ReturnType<typeof getTranslations>>;

function Menu({ plan, name, usage }: { plan: PlatformPlan; name: string; usage: PlanUsage | null }) {
  return (
    <PlanActionsMenu
      name={name}
      isTrialPlan={plan.code === TRIAL_PLAN_CODE}
      plan={{ id: plan.id, code: plan.code, nameFr: plan.nameFr, nameAr: plan.nameAr, monthlyPriceMad: plan.monthlyPriceMad, graceDays: plan.graceDays, isPublic: plan.isPublic, isActive: plan.isActive, limits: plan.limits }}
      usage={usage ? { clinics: usage.clinics, byStatus: usage.byStatus, paying: usage.paying, mrrMad: usage.mrrMad, atDoctorLimit: usage.atDoctorLimit, atStaffLimit: usage.atStaffLimit, atSmsQuota: usage.atSmsQuota } : null}
    />
  );
}

function SectionTitle({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <span className="inline-flex items-center gap-2"><span className="text-ink-subtle">{icon}</span>{children}</span>;
}

function PlanState({ t, plan }: { t: Translator; plan: PlatformPlan }) {
  return <Badge tone={plan.isActive ? 'success' : 'neutral'} dot>{plan.isActive ? t('platformPlans.active') : t('platformPlans.retired')}</Badge>;
}

function LimitsList({ t, limit, plan }: { t: Translator; limit: (v: number | null) => string; plan: PlatformPlan }) {
  return (
    <span className="grid gap-0.5 text-small">
      <span>{t('platformPlans.limitDoctors', { value: limit(plan.limits.max_doctors) })}</span>
      <span>{t('platformPlans.limitTeam', { value: limit(plan.limits.max_staff) })}</span>
      <span>{t('platformPlans.limitSms', { value: limit(plan.limits.monthly_sms_quota) })}</span>
    </span>
  );
}

function SubscriptionsLink({ t, locale, plan, count }: { t: Translator; locale: Locale; plan: PlatformPlan; count: number }) {
  if (count === 0) return <span className="tabular text-ink-subtle">{formatNumber(locale, 0)}</span>;
  return (
    <Link href={`/platform?formule=${plan.code}`} className="focus-ring tabular rounded-sm font-medium text-accent hover:underline"
      aria-label={t('platformPlans.subscriptionsOf', { count, name: plan.code })}>
      {formatNumber(locale, count)}
    </Link>
  );
}

function MobileStat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <dt className="text-caption text-ink-subtle">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}
