import { AlertTriangle, Bell, CheckCircle2, Clock, Mail, MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import {
  loadNotificationLog,
  loadNotificationRules,
  loadNotificationStats,
  loadNotificationTemplates,
  type NotificationRule,
  type NotificationTemplate,
} from '@/modules/notifications/dashboard';
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_STATUSES,
  type MessageLogEntry,
  type NotificationStatus,
} from '@/modules/notifications/queries';
import { can, loadWorkspace } from '@/modules/tenancy/workspace';
import { cn } from '@/shared/lib/cn';
import { formatNumber, formatShortDate, formatTime } from '@/shared/lib/format';
import { Badge, type BadgeTone } from '@/shared/ui/badge';
import { CellStack, DataTable, type Column } from '@/shared/ui/data-table';
import { PageHeader, Section } from '@/shared/ui/layout';
import { StatCard, StatGrid } from '@/shared/ui/stat-card';
import { EmptyState, ErrorState, UnavailableState } from '@/shared/ui/states';

export async function generateMetadata() {
  const t = await getTranslations('notificationDashboard');
  return { title: t('title') };
}

const STATUS_TONE: Record<NotificationStatus, BadgeTone> = {
  scheduled: 'info',
  processing: 'accent',
  sent: 'success',
  delivered: 'success',
  failed: 'danger',
  cancelled: 'neutral',
  skipped: 'warning',
};

function buildHref(base: string, status: string | null, channel: string | null): string {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (channel) params.set('channel', channel);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

/**
 * Clinic-level Notification & Reminder Automation Dashboard:
 * - 30-day delivery overview KPIs & channel breakdown
 * - Recent failed notifications (when any)
 * - Filterable notification log (status, channel)
 * - Automation rules & active message templates
 */
export default async function NotificationsDashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ clinicSlug: string }>;
  searchParams: Promise<{ status?: string; channel?: string }>;
}) {
  const [{ clinicSlug }, query] = await Promise.all([params, searchParams]);
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const wsResult = await loadWorkspace(clinicSlug);
  if (wsResult.status !== 'ok') return null;
  const ws = wsResult.workspace;

  if (!can(ws, 'notifications.view_log')) {
    return (
      <div className="rounded-xl border border-line bg-surface">
        <ErrorState title={t('states.forbiddenTitle')} description={t('states.forbiddenBody')} />
      </div>
    );
  }

  const activeStatus = (NOTIFICATION_STATUSES as readonly string[]).includes(query.status ?? '')
    ? (query.status as NotificationStatus)
    : null;
  const activeChannel = (NOTIFICATION_CHANNELS as readonly string[]).includes(query.channel ?? '')
    ? (query.channel as (typeof NOTIFICATION_CHANNELS)[number])
    : null;

  const [statsRes, logRes, failedRes, rulesRes, templatesRes] = await Promise.all([
    loadNotificationStats(ws.clinic.id, 30),
    loadNotificationLog(ws.clinic.id, { status: activeStatus, channel: activeChannel, limit: 50 }),
    loadNotificationLog(ws.clinic.id, { status: 'failed', limit: 15 }),
    loadNotificationRules(ws.clinic.id),
    loadNotificationTemplates(ws.clinic.id),
  ]);

  const header = (
    <PageHeader
      title={t('notificationDashboard.title')}
      description={t('notificationDashboard.subtitle')}
      meta={t('notificationDashboard.last30Days')}
    />
  );

  if (statsRes.status === 'unavailable') {
    return (
      <>
        {header}
        <div className="rounded-xl border border-line bg-surface">
          <UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} />
        </div>
      </>
    );
  }

  if (statsRes.status === 'error') {
    return (
      <>
        {header}
        <div className="rounded-xl border border-line bg-surface">
          <ErrorState title={t('states.errorTitle')} description={t(`errors.${statsRes.code}`)} />
        </div>
      </>
    );
  }

  const stats = statsRes.data;
  const tz = ws.clinic.timezone;
  const base = `/w/${ws.clinic.slug}/notifications`;

  const channelBreakdown = [
    { key: 'sms' as const, count: stats.smsCount, icon: MessageSquare, barClass: 'bg-accent' },
    { key: 'whatsapp' as const, count: stats.whatsappCount, icon: Send, barClass: 'bg-success' },
    { key: 'email' as const, count: stats.emailCount, icon: Mail, barClass: 'bg-info' },
    { key: 'push' as const, count: stats.pushCount, icon: Bell, barClass: 'bg-warning' },
  ];
  const channelTotal = Math.max(
    channelBreakdown.reduce((acc, c) => acc + c.count, 0),
    1,
  );

  const logColumns: Column<MessageLogEntry>[] = [
    {
      id: 'event',
      header: t('notificationDashboard.columns.event'),
      cell: (r) => (
        <CellStack
          primary={t(`notifications.event.${r.eventType}`)}
          secondary={r.skipReason ? t(`notifications.skipReason.${r.skipReason}`) : undefined}
        />
      ),
    },
    {
      id: 'channel',
      header: t('notificationDashboard.columns.channel'),
      cell: (r) => <span className="text-small text-ink">{t(`notifications.channel.${r.channel}`)}</span>,
    },
    {
      id: 'recipient',
      header: t('notificationDashboard.columns.recipient'),
      cell: (r) => (
        <span dir="ltr" className="font-mono text-caption text-ink-muted [unicode-bidi:plaintext]">
          {r.recipientMasked ?? t('common.notProvided')}
        </span>
      ),
    },
    {
      id: 'status',
      header: t('notificationDashboard.columns.status'),
      cell: (r) => (
        <Badge tone={STATUS_TONE[r.status]} dot>
          {t(`notifications.status.${r.status}`)}
        </Badge>
      ),
    },
    {
      id: 'scheduledFor',
      header: t('notificationDashboard.columns.scheduledFor'),
      cell: (r) => {
        const ts = r.sentAt ?? r.failedAt ?? r.scheduledFor;
        return (
          <CellStack
            primary={formatShortDate(locale, ts, tz)}
            secondary={formatTime(locale, ts, tz)}
          />
        );
      },
    },
    {
      id: 'attempts',
      header: t('notificationDashboard.columns.attempts'),
      align: 'end',
      className: 'w-28',
      cell: (r) => (
        <span className="tabular text-small text-ink-muted">
          {formatNumber(locale, r.attemptCount)}
        </span>
      ),
    },
  ];

  const formatOffsets = (offsets: number[]) => {
    if (offsets.length === 0) return t('notificationDashboard.rules.immediate');
    return offsets
      .map((m) => {
        if (m === 0) return t('notificationDashboard.rules.immediate');
        if (m >= 60 && m % 60 === 0) return t('notificationDashboard.rules.beforeHours', { hours: m / 60 });
        return t('notificationDashboard.rules.beforeMinutes', { minutes: m });
      })
      .join(' · ');
  };

  const ruleColumns: Column<NotificationRule>[] = [
    {
      id: 'event',
      header: t('notificationDashboard.columns.event'),
      cell: (r) => <span className="font-medium text-ink">{t(`notifications.event.${r.eventType}`)}</span>,
    },
    {
      id: 'channel',
      header: t('notificationDashboard.columns.channel'),
      cell: (r) => <span className="text-small text-ink">{t(`notifications.channel.${r.channel}`)}</span>,
    },
    {
      id: 'offsets',
      header: t('notificationDashboard.rules.offsets'),
      cell: (r) => <span className="text-small text-ink-muted">{formatOffsets(r.offsetsMinutes)}</span>,
    },
    {
      id: 'hours',
      header: t('notificationDashboard.rules.activeHours'),
      cell: (r) => (
        <span className="text-small text-ink-muted">
          {r.activeFromHour !== null && r.activeToHour !== null
            ? t('notificationDashboard.rules.hoursRange', { from: r.activeFromHour, to: r.activeToHour })
            : t('notificationDashboard.rules.alwaysActive')}
        </span>
      ),
    },
    {
      id: 'scope',
      header: t('notificationDashboard.columns.scope'),
      cell: (r) => (
        <Badge tone={r.clinicId ? 'accent' : 'neutral'}>
          {r.clinicId ? t('notificationDashboard.rules.clinicOverride') : t('notificationDashboard.rules.platformDefault')}
        </Badge>
      ),
    },
    {
      id: 'status',
      header: t('notificationDashboard.columns.status'),
      align: 'end',
      cell: (r) => (
        <Badge tone={r.isEnabled ? 'success' : 'neutral'} dot>
          {r.isEnabled ? t('notificationDashboard.rules.enabled') : t('notificationDashboard.rules.disabled')}
        </Badge>
      ),
    },
  ];

  const templateColumns: Column<NotificationTemplate>[] = [
    {
      id: 'event',
      header: t('notificationDashboard.columns.event'),
      cell: (r) => (
        <CellStack
          primary={t(`notifications.event.${r.eventType}`)}
          secondary={r.subject ?? undefined}
        />
      ),
    },
    {
      id: 'channel',
      header: t('notificationDashboard.columns.channel'),
      cell: (r) => <span className="text-small text-ink">{t(`notifications.channel.${r.channel}`)}</span>,
    },
    {
      id: 'locale',
      header: t('notificationDashboard.templates.locale'),
      className: 'w-20',
      cell: (r) => <span className="uppercase text-caption font-medium text-ink-muted">{r.locale}</span>,
    },
    {
      id: 'preview',
      header: t('notificationDashboard.templates.preview'),
      cell: (r) => <p className="max-w-md truncate text-small text-ink-muted">{r.body}</p>,
    },
    {
      id: 'scope',
      header: t('notificationDashboard.columns.scope'),
      cell: (r) => (
        <Badge tone={r.clinicId ? 'accent' : 'neutral'}>
          {r.clinicId ? t('notificationDashboard.rules.clinicOverride') : t('notificationDashboard.rules.platformDefault')}
        </Badge>
      ),
    },
    {
      id: 'status',
      header: t('notificationDashboard.columns.status'),
      align: 'end',
      cell: (r) => (
        <Badge tone={r.isActive ? 'success' : 'neutral'} dot>
          {r.isActive ? t('notificationDashboard.templates.active') : t('notificationDashboard.templates.inactive')}
        </Badge>
      ),
    },
  ];

  const pillClass = (active: boolean) =>
    cn(
      'rounded-md border px-2.5 py-1 text-caption font-medium transition-colors',
      active
        ? 'border-accent bg-accent-soft text-accent-hover'
        : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink',
    );

  return (
    <div className="grid gap-6">
      {header}

      <StatGrid label={t('notificationDashboard.title')}>
        <StatCard
          label={t('notificationDashboard.kpi.scheduled')}
          value={formatNumber(locale, stats.scheduledCount)}
          description={t('notificationDashboard.last30Days')}
          icon={Clock}
          tone="accent"
        />
        <StatCard
          label={t('notificationDashboard.kpi.delivered')}
          value={formatNumber(locale, stats.sentCount + stats.deliveredCount)}
          description={t('notificationDashboard.last30Days')}
          icon={CheckCircle2}
          tone="success"
        />
        <StatCard
          label={t('notificationDashboard.kpi.failed')}
          value={formatNumber(locale, stats.failedCount)}
          description={t('notificationDashboard.last30Days')}
          icon={AlertTriangle}
          tone={stats.failedCount > 0 ? 'danger' : 'default'}
        />
        <StatCard
          label={t('notificationDashboard.kpi.skipped')}
          value={formatNumber(locale, stats.skippedCount)}
          description={t('notificationDashboard.last30Days')}
          icon={ShieldAlert}
          tone={stats.skippedCount > 0 ? 'warning' : 'default'}
        />
      </StatGrid>

      <Section title={t('notificationDashboard.channels.title')} description={t('notificationDashboard.channels.subtitle')}>
        <div className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4">
          {channelBreakdown.map((ch) => {
            const Icon = ch.icon;
            const pct = Math.round((ch.count / channelTotal) * 100);
            return (
              <div key={ch.key} className="grid gap-2 rounded-lg border border-line bg-surface-muted/50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-small font-medium text-ink">
                    <Icon className="size-4 text-ink-muted" />
                    {t(`notifications.channel.${ch.key}`)}
                  </span>
                  <span className="tabular text-small font-semibold text-ink">{formatNumber(locale, ch.count)}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken">
                  <div className={cn('h-full rounded-full transition-all', ch.barClass)} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      {failedRes.status === 'ok' && failedRes.data.length > 0 ? (
        <Section title={t('notificationDashboard.failed.title')} description={t('notificationDashboard.failed.subtitle')}>
          <DataTable
            columns={logColumns}
            rows={failedRes.data}
            getRowId={(r) => r.id}
            caption={t('notificationDashboard.failed.title')}
            empty={<EmptyState title={t('notificationDashboard.log.empty')} />}
          />
        </Section>
      ) : null}

      <Section
        title={t('notificationDashboard.log.title')}
        description={t('notificationDashboard.log.subtitle')}
      >
        <div className="mb-3 flex flex-wrap items-center gap-4">
          <nav aria-label={t('notificationDashboard.log.filterStatus')} className="flex flex-wrap items-center gap-1.5">
            <Link href={buildHref(base, null, activeChannel)} className={pillClass(!activeStatus)}>
              {t('notificationDashboard.log.allStatuses')}
            </Link>
            {(['scheduled', 'sent', 'delivered', 'failed', 'skipped', 'cancelled'] as const).map((st) => (
              <Link key={st} href={buildHref(base, st, activeChannel)} className={pillClass(activeStatus === st)}>
                {t(`notifications.status.${st}`)}
              </Link>
            ))}
          </nav>
          <nav aria-label={t('notificationDashboard.log.filterChannel')} className="flex flex-wrap items-center gap-1.5">
            <Link href={buildHref(base, activeStatus, null)} className={pillClass(!activeChannel)}>
              {t('notificationDashboard.log.allChannels')}
            </Link>
            {NOTIFICATION_CHANNELS.map((ch) => (
              <Link key={ch} href={buildHref(base, activeStatus, ch)} className={pillClass(activeChannel === ch)}>
                {t(`notifications.channel.${ch}`)}
              </Link>
            ))}
          </nav>
        </div>

        {logRes.status === 'ok' ? (
          <DataTable
            columns={logColumns}
            rows={logRes.data}
            getRowId={(r) => r.id}
            caption={t('notificationDashboard.log.title')}
            empty={<EmptyState title={t('notificationDashboard.log.empty')} />}
          />
        ) : (
          <div className="rounded-xl border border-line bg-surface">
            <UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} />
          </div>
        )}
      </Section>

      <Section title={t('notificationDashboard.rules.title')} description={t('notificationDashboard.rules.subtitle')}>
        {rulesRes.status === 'ok' ? (
          <DataTable
            columns={ruleColumns}
            rows={rulesRes.data}
            getRowId={(r) => r.id}
            caption={t('notificationDashboard.rules.title')}
            empty={<EmptyState title={t('notificationDashboard.rules.empty')} />}
          />
        ) : (
          <div className="rounded-xl border border-line bg-surface">
            <UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} />
          </div>
        )}
      </Section>

      <Section title={t('notificationDashboard.templates.title')} description={t('notificationDashboard.templates.subtitle')}>
        {templatesRes.status === 'ok' ? (
          <DataTable
            columns={templateColumns}
            rows={templatesRes.data}
            getRowId={(r) => r.id}
            caption={t('notificationDashboard.templates.title')}
            empty={<EmptyState title={t('notificationDashboard.templates.empty')} />}
          />
        ) : (
          <div className="rounded-xl border border-line bg-surface">
            <UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} />
          </div>
        )}
      </Section>
    </div>
  );
}
