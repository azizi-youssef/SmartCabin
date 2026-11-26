import { ArrowLeft, History, Mail, Phone } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { loadPlatformPlans } from '@/modules/platform';
import { loadClinicHistory, loadPlatformClinic, type ClinicHistoryEntry } from '@/modules/platform/admin';
import { usageOf } from '@/modules/platform/domain';
import { ClinicEditDialog } from '@/modules/platform/ui/clinic-edit-dialog';
import { ClinicStatusActions } from '@/modules/platform/ui/clinic-status-actions';
import { MarkPaidForm, SubscriptionForm } from '@/modules/platform/ui/subscription-form';
import { SUBSCRIPTION_TONE } from '@/modules/subscriptions/domain';
import type { ClinicStatus } from '@/modules/tenancy/workspace';
import { cn } from '@/shared/lib/cn';
import { formatDateTime, formatLongDate, formatMoney, formatNumber, formatShortDate } from '@/shared/lib/format';
import { formatPhone } from '@/shared/lib/phone';
import { today } from '@/shared/lib/time';
import { Badge, type BadgeTone } from '@/shared/ui/badge';
import { DetailList, MetricStrip, PageHeader, Section } from '@/shared/ui/layout';
import { EmptyState, ErrorState, InlineAlert, UnavailableState } from '@/shared/ui/states';

export async function generateMetadata() {
  const t = await getTranslations('platformClinic');
  return { title: t('title') };
}

const CLINIC_TONE: Record<ClinicStatus, BadgeTone> = { pending_approval: 'warning', active: 'success', suspended: 'danger', closed: 'neutral' };
const OPERATION_TONE: Record<ClinicHistoryEntry['operation'], BadgeTone> = { insert: 'success', update: 'info', delete: 'danger' };

/** "YYYY-MM-DD" of the last included day of a period that ends at the given instant. */
function lastDay(iso: string | null, timeZone: string): string {
  if (!iso) return '';
  return today(timeZone, new Date(new Date(iso).getTime() - 1));
}

function addDays(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * One clinic for the platform (platform_get_clinic, migration 0037; history 0038): status and its
 * reason, contacts and owners (editable), the subscription with the plan's limits and the clinic's
 * usage, subscription history, activity history, the open plan request, activity counts.
 * Organization data and counts only (RBAC §4).
 */
export default async function PlatformClinicPage({ params, searchParams }: {
  params: Promise<{ clinicId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { clinicId } = await params;
  const editRequested = (await searchParams)['modifier'] === '1';
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const [clinic, plans, history] = await Promise.all([loadPlatformClinic(clinicId), loadPlatformPlans(), loadClinicHistory(clinicId)]);
  if (clinic.status === 'unavailable' || plans.status === 'unavailable') {
    return <div className="rounded-xl border border-line bg-surface"><UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} /></div>;
  }
  if (clinic.status === 'error') {
    const notFound = clinic.code === 'NOT_FOUND';
    return (
      <div className="rounded-xl border border-line bg-surface">
        <ErrorState title={notFound ? t('states.notFoundTitle') : t('states.errorTitle')} description={notFound ? t('states.notFoundBody') : t('platform.forbidden')} />
      </div>
    );
  }
  const c = clinic.data;
  const tz = c.timezone;
  const sub = c.subscription;
  const todayLocal = today(tz);
  const name = (fr: string | null, ar: string | null) => (locale === 'ar' ? ar : fr) ?? '—';
  const planOptions = plans.status === 'ok'
    ? plans.data.filter((p) => p.isActive || p.code === sub?.planCode).map((p) => ({ code: p.code, label: `${name(p.nameFr, p.nameAr)} (${p.code})` }))
    : [];
  const reason = c.suspendedReason ?? c.closureReason;

  const subscriptionDetails = [
    { label: t('subscription.plan'), value: sub ? `${name(sub.planNameFr, sub.planNameAr)} · ${formatMoney(locale, sub.monthlyPriceMad)}` : '—' },
    { label: t('subscription.statusLabel'), value: sub ? <Badge tone={SUBSCRIPTION_TONE[sub.status]} dot>{t(`subscription.status.${sub.status}`)}</Badge> : '—' },
    ...(sub?.periodEnd ? [{ label: t('platformClinic.paidThrough'), value: formatLongDate(locale, new Date(new Date(sub.periodEnd).getTime() - 1), tz) }] : []),
    ...(sub?.status === 'trialing'
      ? [{ label: t('subscription.trialEnds'), value: sub.trialEndsAt ? formatLongDate(locale, new Date(new Date(sub.trialEndsAt).getTime() - 1), tz) : t('subscription.noTrialEnd') }]
      : []),
    ...(sub?.notes ? [{ label: t('platformClinic.notes'), value: sub.notes }] : []),
  ];
  const contactDetails = [
    ...(c.legalName ? [{ label: t('platformClinic.legalName'), value: c.legalName }] : []),
    ...(c.ice ? [{ label: t('platformClinic.ice'), value: <span className="tabular">{c.ice}</span> }] : []),
    { label: t('platformClinic.address'), value: c.addressLine ? `${c.addressLine}, ${c.city}` : c.city },
    { label: t('platformClinic.phone'), value: c.phone ? <a href={`tel:${c.phone}`} className="focus-ring rounded-sm text-accent hover:underline" dir="ltr">{formatPhone(c.phone)}</a> : '—' },
    { label: t('platformClinic.email'), value: c.email ? <a href={`mailto:${c.email}`} className="focus-ring rounded-sm text-accent hover:underline" dir="ltr">{c.email}</a> : '—' },
    { label: t('columns.createdAt'), value: formatLongDate(locale, c.createdAt, tz) },
    ...(c.approvedAt ? [{ label: t('platformClinic.approvedOn'), value: formatLongDate(locale, c.approvedAt, tz) }] : []),
  ];
  const usage = [
    { id: 'doctors', label: t('platformClinic.doctorsUsage'), ...usageOf(c.usage.doctors, c.limits.maxDoctors) },
    { id: 'staff', label: t('platformClinic.staffUsage'), ...usageOf(c.usage.staff, c.limits.maxStaff) },
    { id: 'sms', label: t('platformClinic.smsThisMonth'), ...usageOf(c.usage.smsThisMonth, c.limits.monthlySmsQuota) },
  ];

  return (
    <>
      <PageHeader
        title={c.displayName}
        description={<span className="flex flex-wrap items-center gap-2"><span dir="ltr">{c.slug}</span><Badge tone={CLINIC_TONE[c.status]} dot>{t(`clinicStatus.${c.status}`)}</Badge></span>}
        meta={
          <Link href="/platform" className="focus-ring inline-flex items-center gap-1 rounded-sm text-small text-ink-muted hover:text-ink">
            <ArrowLeft aria-hidden className="size-4 flip-rtl" />
            {t('platformClinic.back')}
          </Link>
        }
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {c.status !== 'closed' ? (
              <ClinicEditDialog
                clinicId={c.id}
                defaultOpen={editRequested}
                closeHref={`/platform/clinics/${c.id}`}
                values={{ displayName: c.displayName, legalName: c.legalName, ice: c.ice, city: c.city, addressLine: c.addressLine, phone: c.phone, email: c.email }}
              />
            ) : null}
            <ClinicStatusActions clinic={{ id: c.id, name: c.displayName, status: c.status }} />
          </div>
        }
      />
      {reason ? (
        <InlineAlert tone={c.status === 'closed' ? 'info' : 'danger'} title={t(c.status === 'closed' ? 'platformClinic.closureReason' : 'platformClinic.suspensionReason')}>
          {reason}
        </InlineAlert>
      ) : null}
      {c.openRequest ? (
        <InlineAlert tone="warning" title={t('platformClinic.openRequest', { plan: name(c.openRequest.planNameFr, c.openRequest.planNameAr) })}>
          {t('platformClinic.requestedOn', { date: formatShortDate(locale, c.openRequest.createdAt, tz) })}
          {c.openRequest.note ? <> · {t('platformClinic.requestNote', { note: c.openRequest.note })}</> : null}
        </InlineAlert>
      ) : null}

      <MetricStrip
        label={t('platformClinic.activity')}
        metrics={[
          { id: 'appointments', label: t('platform.appointments30d'), value: formatNumber(locale, c.activity.appointments30d) },
          { id: 'completed', label: t('platformClinic.completed30d'), value: formatNumber(locale, c.activity.completed30d) },
          { id: 'online', label: t('platformClinic.online30d'), value: formatNumber(locale, c.activity.onlineBookings30d) },
          { id: 'patients', label: t('platformClinic.patients'), value: formatNumber(locale, c.activity.patientsTotal) },
        ]}
      />
      <p className="text-caption text-ink-subtle">{t('platformClinic.countsOnly')}</p>

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <Section id="contacts" title={t('platformClinic.contactTitle')}>
          <div className="grid gap-4 rounded-xl border border-line bg-surface p-4 shadow-xs">
            <DetailList items={contactDetails} />
            <div className="grid gap-2 border-t border-line pt-3">
              <h3 className="text-small font-medium text-ink">{t('platformClinic.owners')}</h3>
              {c.owners.length === 0 ? (
                <p className="text-small text-ink-muted">{t('platformClinic.noOwner')}</p>
              ) : (
                <ul className="grid gap-2">
                  {c.owners.map((o) => (
                    <li key={o.email} className="grid gap-0.5 text-small">
                      <span className="text-ink">{o.name ?? '—'} <span className="text-ink-subtle">· {t('platformClinic.ownerSince', { date: formatShortDate(locale, o.since, tz) })}</span></span>
                      <span className="flex flex-wrap gap-x-3">
                        <a href={`mailto:${o.email}`} className="focus-ring inline-flex items-center gap-1 rounded-sm text-accent hover:underline" dir="ltr"><Mail aria-hidden className="size-3.5" />{o.email}</a>
                        {o.phone ? <a href={`tel:${o.phone}`} className="focus-ring inline-flex items-center gap-1 rounded-sm text-accent hover:underline" dir="ltr"><Phone aria-hidden className="size-3.5" />{formatPhone(o.phone)}</a> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Section>

        <Section id="subscription" title={t('platformClinic.subscription')}>
          <div className="grid gap-4 rounded-xl border border-line bg-surface p-4 shadow-xs">
            <DetailList items={subscriptionDetails} />
            <div className="grid gap-2 border-t border-line pt-3">
              <h3 className="text-small font-medium text-ink">{t('platformClinic.usageTitle')}</h3>
              <dl className="grid gap-3">
                {usage.map((u) => {
                  const pct = u.limit !== null && u.limit > 0 ? Math.min(100, Math.round((u.used / u.limit) * 100)) : u.over ? 100 : 0;
                  const nearLimit = u.limit !== null && !u.over && pct >= 80;
                  const barTone = u.over || pct >= 100 ? 'bg-danger' : nearLimit ? 'bg-warning' : 'bg-accent';
                  return (
                    <div key={u.id} className="grid gap-1.5">
                      <div className="flex items-baseline justify-between gap-3 text-small">
                        <dt className="text-ink-muted">{u.label}</dt>
                        <dd className={cn('tabular', u.over ? 'font-medium text-danger' : nearLimit ? 'font-medium text-warning' : 'text-ink')}>
                          {u.limit === null
                            ? `${formatNumber(locale, u.used)} · ${t('platformClinic.unlimited')}`
                            : `${formatNumber(locale, u.used)} / ${formatNumber(locale, u.limit)}`}
                          {u.over ? <span className="ms-1">({t('platformClinic.overLimit')})</span> : null}
                        </dd>
                      </div>
                      {u.limit !== null ? (
                        <div
                          role="progressbar"
                          aria-label={u.label}
                          aria-valuenow={u.used}
                          aria-valuemin={0}
                          aria-valuemax={u.limit}
                          className="h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken"
                        >
                          <div className={cn('h-full rounded-full transition-all', barTone)} style={{ width: `${pct}%` }} />
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </dl>
            </div>
          </div>
        </Section>
      </div>

      <Section id="manage" title={t('platformClinic.manage')} description={t('platformClinic.manageHint')}>
        <div className="grid gap-6 rounded-xl border border-line bg-surface p-4 shadow-xs lg:grid-cols-2">
          <SubscriptionForm
            clinicId={c.id}
            plans={planOptions}
            current={{
              planCode: sub?.planCode ?? null,
              status: sub?.status ?? null,
              // The current period's first day when there is one, so changing only the plan keeps the period.
              periodStart: sub?.periodStart ? today(tz, new Date(sub.periodStart)) : todayLocal,
              periodEnd: lastDay(sub?.periodEnd ?? null, tz) || addDays(todayLocal, 29),
              trialEndsOn: lastDay(sub?.trialEndsAt ?? null, tz),
            }}
          />
          <div className="grid content-start gap-2 rounded-lg border border-line bg-surface-muted p-4">
            <h3 className="text-heading text-ink">{t('platformClinic.payment')}</h3>
            <p className="text-small text-ink-muted">{t('platformClinic.paymentHint')}</p>
            <MarkPaidForm clinicId={c.id} defaultUntil={addDays(lastDay(sub?.periodEnd ?? null, tz) || todayLocal, 30)} />
          </div>
        </div>
      </Section>

      <Section id="history" title={t('platformClinic.historyTitle')}>
        <div className="overflow-x-auto rounded-xl border border-line bg-surface shadow-xs">
          <table className="w-full border-collapse text-body">
            <caption className="sr-only">{t('platformClinic.historyTitle')}</caption>
            <thead className="bg-surface-muted text-caption text-ink-muted">
              <tr className="border-b border-line">
                <th scope="col" className="h-9 px-3 text-start font-medium">{t('platformClinic.historyStarted')}</th>
                <th scope="col" className="h-9 px-3 text-start font-medium">{t('subscription.plan')}</th>
                <th scope="col" className="h-9 px-3 text-start font-medium">{t('subscription.statusLabel')}</th>
                <th scope="col" className="h-9 px-3 text-start font-medium">{t('platformClinic.historyPeriod')}</th>
                <th scope="col" className="hidden h-9 px-3 text-start font-medium md:table-cell">{t('platformClinic.notes')}</th>
              </tr>
            </thead>
            <tbody>
              {c.history.map((h) => (
                <tr key={h.startedAt} className="border-b border-line last:border-b-0">
                  <td className="h-10 px-3 tabular">{formatShortDate(locale, h.startedAt, tz)}</td>
                  <td className="h-10 px-3" dir="ltr">{h.planCode}</td>
                  <td className="h-10 px-3"><Badge tone={SUBSCRIPTION_TONE[h.status]}>{t(`subscription.status.${h.status}`)}</Badge></td>
                  <td className="h-10 px-3 tabular text-small text-ink-muted">
                    {h.periodStart && h.periodEnd
                      ? `${formatShortDate(locale, h.periodStart, tz)} – ${formatShortDate(locale, new Date(new Date(h.periodEnd).getTime() - 1), tz)}`
                      : h.trialEndsAt ? t('platformClinic.trialUntil', { date: formatShortDate(locale, new Date(new Date(h.trialEndsAt).getTime() - 1), tz) }) : '—'}
                  </td>
                  <td className="hidden h-10 px-3 text-small text-ink-muted md:table-cell">{h.notes ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="activity-history" title={t('platformClinic.activityHistory')} description={t('platformClinic.activityHistoryHint')}>
        <div className="rounded-xl border border-line bg-surface shadow-xs">
          {history.status !== 'ok' ? (
            <ErrorState title={t('states.errorTitle')} description={history.status === 'error' ? t(`errors.${history.code}`) : t('states.unavailableBody')} />
          ) : history.data.length === 0 ? (
            <EmptyState icon={History} title={t('platformClinic.historyEmpty')} />
          ) : (
            <ol className="divide-y divide-line">
              {history.data.map((h, i) => (
                <li key={`${h.occurredAt}-${i}`} className="grid gap-1 px-4 py-3 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,12rem)] sm:items-baseline sm:gap-4">
                  <time dateTime={h.occurredAt} className="tabular text-small text-ink-muted">{formatDateTime(locale, h.occurredAt, tz)}</time>
                  <span className="grid min-w-0 gap-1">
                    <Badge tone={OPERATION_TONE[h.operation]} dot className="w-fit">
                      {t(`platformClinic.operation.${h.operation}`, { entity: t(`platformClinic.entity.${h.entity}`) })}
                    </Badge>
                    {h.changedFields.length > 0 ? (
                      <span className="text-caption text-ink-subtle" dir="ltr">{t('platformClinic.fields', { fields: h.changedFields.join(', ') })}</span>
                    ) : null}
                  </span>
                  <span className="min-w-0 truncate text-small text-ink-muted">{actorLabel(h, t)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </Section>
    </>
  );
}

function actorLabel(h: ClinicHistoryEntry, t: Awaited<ReturnType<typeof getTranslations>>): string {
  const role = t(`platformClinic.actor.${h.actorType}`);
  return h.actorName ? `${role} · ${h.actorName}` : role;
}
