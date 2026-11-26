import { ArrowRight, Banknote, CircleAlert, Repeat2, TimerReset } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { loadPlatformSummary, searchPlatformClinics, type PlatformClinicRow } from '@/modules/platform/admin';
import { daysLeft, NO_FILTERS, platformHref } from '@/modules/platform/domain';
import { SUBSCRIPTION_TONE } from '@/modules/subscriptions/domain';
import { formatMoney, formatNumber } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { CellStack, DataTable, type Column } from '@/shared/ui/data-table';
import { PageHeader, Section } from '@/shared/ui/layout';
import { StatCard, StatGrid } from '@/shared/ui/stat-card';
import { EmptyState, ErrorState, UnavailableState } from '@/shared/ui/states';

export async function generateMetadata() {
  const t = await getTranslations('platformBilling');
  return { title: t('title') };
}

/**
 * Platform billing & subscriptions triage (/platform/billing): past-due accounts, open plan
 * change requests, and trials ending soon, each linking directly to the clinic management panel.
 */
export default async function PlatformBillingPage() {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const [summary, pastDue, requests, trials] = await Promise.all([
    loadPlatformSummary(),
    searchPlatformClinics({ ...NO_FILTERS, attention: 'past_due' }, 25),
    searchPlatformClinics({ ...NO_FILTERS, attention: 'requests' }, 25),
    searchPlatformClinics({ ...NO_FILTERS, attention: 'trial_ending' }, 25),
  ]);

  const header = <PageHeader title={t('platformBilling.title')} description={t('platformBilling.subtitle')} />;

  if (summary.status === 'unavailable') {
    return (
      <>
        {header}
        <div className="rounded-xl border border-line bg-surface">
          <UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} />
        </div>
      </>
    );
  }
  if (summary.status === 'error') {
    return (
      <>
        {header}
        <div className="rounded-xl border border-line bg-surface">
          <ErrorState
            title={summary.code === 'FORBIDDEN' ? t('states.forbiddenTitle') : t('states.errorTitle')}
            description={summary.code === 'FORBIDDEN' ? t('platform.forbidden') : t(`errors.${summary.code}`)}
          />
        </div>
      </>
    );
  }

  const s = summary.data;
  const planName = (fr: string | null, ar: string | null) => (locale === 'ar' ? ar : fr) ?? '—';

  const columns: Column<PlatformClinicRow>[] = [
    {
      id: 'clinic',
      header: t('columns.clinic'),
      cell: (c) => (
        <CellStack
          primary={
            <Link href={`/platform/clinics/${c.id}#manage`} className="focus-ring rounded-sm font-medium text-accent hover:underline">
              {c.displayName}
            </Link>
          }
          secondary={c.city}
        />
      ),
    },
    {
      id: 'owner',
      header: t('platform.owner'),
      hideBelow: 'md',
      cell: (c) => (
        <CellStack
          primary={c.ownerName ?? t('platform.noOwnerName')}
          secondary={c.ownerEmail ? <span dir="ltr">{c.ownerEmail}</span> : '—'}
        />
      ),
    },
    {
      id: 'subscription',
      header: t('platform.planAndSubscription'),
      cell: (c) => (
        <span className="grid justify-items-start gap-0.5">
          <span className="font-medium text-ink">{planName(c.planNameFr, c.planNameAr)}</span>
          {c.subscriptionStatus ? <Badge tone={SUBSCRIPTION_TONE[c.subscriptionStatus]}>{t(`subscription.status.${c.subscriptionStatus}`)}</Badge> : null}
          {c.subscriptionStatus === 'trialing' && c.trialEndsAt ? (
            <span className="text-caption text-ink-muted">{t('platform.trialEndsIn', { days: daysLeft(c.trialEndsAt) })}</span>
          ) : null}
          {c.openRequestPlanCode ? (
            <span className="text-caption font-medium text-warning">{t('platform.openRequest', { plan: c.openRequestPlanCode })}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: 'action',
      header: <span className="sr-only">{t('columns.actions')}</span>,
      align: 'end',
      className: 'w-28',
      cell: (c) => (
        <Button asChild variant="secondary" size="sm">
          <Link href={`/platform/clinics/${c.id}#manage`}>
            {t('platformBilling.manage')}
            <ArrowRight aria-hidden className="size-3.5 flip-rtl" />
          </Link>
        </Button>
      ),
    },
  ];

  const pastDueRows = pastDue.status === 'ok' ? pastDue.data.rows : [];
  const requestRows = requests.status === 'ok' ? requests.data.rows : [];
  const trialRows = trials.status === 'ok' ? trials.data.rows : [];

  return (
    <>
      {header}
      <StatGrid label={t('platformBilling.kpiLabel')}>
        <StatCard
          icon={Banknote}
          tone="accent"
          label={t('platform.mrr')}
          value={formatMoney(locale, s.mrrMad)}
          description={t('platform.mrrHint', { count: s.paying })}
          href="/platform/plans"
        />
        <StatCard
          icon={CircleAlert}
          tone={s.pastDue > 0 ? 'danger' : 'default'}
          label={t('platform.pastDue')}
          value={formatNumber(locale, s.pastDue)}
          description={s.pastDue > 0 ? t('platform.pastDueHint', { amount: formatMoney(locale, s.pastDueMad) }) : t('platform.pastDueNone')}
          href={platformHref(NO_FILTERS, { attention: 'past_due' })}
        />
        <StatCard
          icon={Repeat2}
          tone={s.openRequests > 0 ? 'warning' : 'default'}
          label={t('platform.requests')}
          value={formatNumber(locale, s.openRequests)}
          description={t('platform.requestsHint', { count: s.openRequests })}
          href={platformHref(NO_FILTERS, { attention: 'requests' })}
        />
        <StatCard
          icon={TimerReset}
          tone={s.trialsEnding > 0 ? 'warning' : 'default'}
          label={t('platform.trialsEnding')}
          value={formatNumber(locale, s.trialsEnding)}
          description={t('platform.trialsHint', { count: s.trialsEnding })}
          href={platformHref(NO_FILTERS, { attention: 'trial_ending' })}
        />
      </StatGrid>

      <Section id="past-due" title={t('platformBilling.pastDueTitle')} description={t('platformBilling.pastDueHint')}>
        <DataTable
          caption={t('platformBilling.pastDueTitle')}
          columns={columns}
          rows={pastDueRows}
          getRowId={(c) => c.id}
          empty={<EmptyState icon={CircleAlert} title={t('platformBilling.pastDueEmpty')} />}
        />
      </Section>

      <Section id="requests" title={t('platformBilling.requestsTitle')} description={t('platformBilling.requestsHint')}>
        <DataTable
          caption={t('platformBilling.requestsTitle')}
          columns={columns}
          rows={requestRows}
          getRowId={(c) => c.id}
          empty={<EmptyState icon={Repeat2} title={t('platformBilling.requestsEmpty')} />}
        />
      </Section>

      <Section id="trials" title={t('platformBilling.trialsTitle')} description={t('platformBilling.trialsHint')}>
        <DataTable
          caption={t('platformBilling.trialsTitle')}
          columns={columns}
          rows={trialRows}
          getRowId={(c) => c.id}
          empty={<EmptyState icon={TimerReset} title={t('platformBilling.trialsEmpty')} />}
        />
      </Section>
    </>
  );
}
