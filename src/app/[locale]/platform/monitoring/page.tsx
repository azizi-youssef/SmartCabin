import { Activity, BellRing, Clock3, Database, LogIn, MailWarning, Repeat2, Send } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { DEFAULT_TIME_ZONE, type Locale } from '@/i18n/routing';
import { loadPlatformMonitoring } from '@/modules/platform/overview';
import { formatDateTime, formatNumber } from '@/shared/lib/format';
import { PageHeader } from '@/shared/ui/layout';
import { StatCard, StatGrid } from '@/shared/ui/stat-card';
import { ErrorState, UnavailableState } from '@/shared/ui/states';

export async function generateMetadata() {
  const t = await getTranslations('platformMonitoring');
  return { title: t('title') };
}

function megabytes(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10;
}

/**
 * Platform console, monitoring: database size and connections, the notification worker's health
 * (sent, failed, late, retrying) and sign-ins over 24 hours. Counts and ages only: no log line,
 * secret, address or patient datum. Application errors and API latency are in the host's log
 * drain (structured lines with a request id), not duplicated here.
 */
export default async function PlatformMonitoringPage() {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const result = await loadPlatformMonitoring();
  const header = <PageHeader title={t('platformMonitoring.title')} description={t('platformMonitoring.subtitle')} />;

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

  const m = result.data;
  const healthy = m.notificationsLate === 0 && m.notificationsFailed24h === 0;
  return (
    <>
      {header}
      <p role="status" className="flex items-center gap-2 text-small text-ink-muted">
        <Activity aria-hidden className="size-4" />
        {healthy ? t('platformMonitoring.healthy') : t('platformMonitoring.attention')}
        <span className="tabular">· {t('platformMonitoring.checkedAt', { time: formatDateTime(locale, m.checkedAt, DEFAULT_TIME_ZONE) })}</span>
      </p>

      <StatGrid label={t('platformMonitoring.databaseTitle')} columns={3}>
        <StatCard icon={Database} label={t('platformMonitoring.dbSize')} value={`${formatNumber(locale, megabytes(m.dbSizeBytes))} ${t('platformMonitoring.mb')}`} description={t('platformMonitoring.dbSizeHint')} />
        <StatCard icon={Repeat2} label={t('platformMonitoring.connections')} value={formatNumber(locale, m.dbConnections)} description={t('platformMonitoring.connectionsHint')} />
        <StatCard icon={LogIn} label={t('platformMonitoring.signIns')} value={formatNumber(locale, m.signIns24h)} description={t('platformMonitoring.signInsHint')} />
      </StatGrid>

      <StatGrid label={t('platformMonitoring.workerTitle')} columns={3}>
        <StatCard icon={Send} tone="accent" label={t('platformMonitoring.sent')} value={formatNumber(locale, m.notificationsSent24h)}
          description={m.lastNotificationSentAt ? t('platformMonitoring.lastSent', { time: formatDateTime(locale, m.lastNotificationSentAt, DEFAULT_TIME_ZONE) }) : t('platformMonitoring.neverSent')} />
        <StatCard icon={MailWarning} tone={m.notificationsFailed24h > 0 ? 'danger' : 'default'} label={t('platformMonitoring.failed')} value={formatNumber(locale, m.notificationsFailed24h)}
          description={t('platformMonitoring.failedHint')} />
        <StatCard icon={Clock3} tone={m.notificationsLate > 0 ? 'warning' : 'default'} label={t('platformMonitoring.late')} value={formatNumber(locale, m.notificationsLate)}
          description={m.notificationsLate > 0 ? t('platformMonitoring.lateHint', { minutes: m.oldestLateMinutes }) : t('platformMonitoring.lateNone')} />
        <StatCard icon={BellRing} tone={m.notificationsRetrying > 0 ? 'warning' : 'default'} label={t('platformMonitoring.retrying')} value={formatNumber(locale, m.notificationsRetrying)}
          description={t('platformMonitoring.retryingHint')} />
      </StatGrid>
    </>
  );
}
