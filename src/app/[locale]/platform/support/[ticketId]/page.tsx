import { ArrowLeft, EyeOff } from 'lucide-react';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { Link } from '@/i18n/navigation';
import { DEFAULT_TIME_ZONE, type Locale } from '@/i18n/routing';
import { loadPlatformAdmins, loadPlatformTicket, type TicketEvent } from '@/modules/support/queries';
import { PRIORITY_TONE, STATUS_TONE } from '@/modules/support/tones';
import { ReplyForm } from '@/modules/support/ui/reply-form';
import { TicketControls } from '@/modules/support/ui/ticket-controls';
import { loadMemberships } from '@/modules/tenancy/workspace';
import { cn } from '@/shared/lib/cn';
import { formatDateTime } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { DetailList, PageHeader, Section } from '@/shared/ui/layout';
import { ErrorState, InlineAlert, UnavailableState } from '@/shared/ui/states';

export async function generateMetadata() {
  const t = await getTranslations('platformSupport');
  return { title: t('ticketTitle') };
}

/**
 * Platform console, one ticket: the conversation with the clinic (internal notes marked, never shown
 * to it), the controls (status, priority, assignee) and the history of every change with who made it.
 */
export default async function PlatformTicketPage({ params }: { params: Promise<{ ticketId: string }> }) {
  const { ticketId } = await params;
  if (!z.uuid().safeParse(ticketId).success) notFound();
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const [result, admins, memberships] = await Promise.all([loadPlatformTicket(ticketId), loadPlatformAdmins(), loadMemberships()]);
  if (result.status === 'error' && result.code === 'NOT_FOUND') notFound();
  if (result.status === 'unavailable') {
    return <div className="rounded-xl border border-line bg-surface"><UnavailableState title={t('states.unavailableTitle')} description={t('states.unavailableBody')} /></div>;
  }
  if (result.status === 'error') {
    return (
      <div className="rounded-xl border border-line bg-surface">
        <ErrorState title={result.code === 'FORBIDDEN' ? t('states.forbiddenTitle') : t('states.errorTitle')} description={result.code === 'FORBIDDEN' ? t('platform.forbidden') : t(`errors.${result.code}`)} />
      </div>
    );
  }
  const { ticket, messages, events } = result.data;
  const adminList = admins.status === 'ok' ? admins.data : [];
  const me = memberships.status === 'ok' ? memberships.session.userId : null;
  const when = (iso: string) => formatDateTime(locale, iso, DEFAULT_TIME_ZONE);
  const adminName = (id: string | null) => (id ? (adminList.find((a) => a.id === id)?.name ?? t('support.formerAdmin')) : t('support.unassigned'));

  const eventText = (e: TicketEvent): string => {
    switch (e.kind) {
      case 'created':
        return t('support.events.created');
      case 'status':
        return t('support.events.status', { from: t(`support.status.${e.from ?? 'open'}`), to: t(`support.status.${e.to ?? 'open'}`) });
      case 'priority':
        return t('support.events.priority', { from: t(`support.priority.${e.from ?? 'normal'}`), to: t(`support.priority.${e.to ?? 'normal'}`) });
      case 'assignee':
        return t('support.events.assignee', { from: adminName(e.from), to: adminName(e.to) });
    }
  };

  return (
    <>
      <Link href="/platform/support" className="focus-ring inline-flex w-fit items-center gap-1 rounded-sm text-small text-accent hover:underline">
        <ArrowLeft aria-hidden className="size-4 flip-rtl" />{t('support.backToList')}
      </Link>
      <PageHeader
        title={ticket.subject}
        meta={<span>#{ticket.number} · {t(`support.categories.${ticket.category}`)} · {when(ticket.createdAt)}</span>}
        badge={<span className="flex flex-wrap gap-2"><Badge tone={STATUS_TONE[ticket.status]} dot>{t(`support.status.${ticket.status}`)}</Badge><Badge tone={PRIORITY_TONE[ticket.priority]}>{t(`support.priority.${ticket.priority}`)}</Badge></span>}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 content-start gap-6">
          <Section id="thread" title={t('support.conversation')}>
            <ol className="grid gap-3">
              {messages.map((m) => (
                <li
                  key={m.id}
                  className={cn('grid gap-1 rounded-lg border p-4', m.internal ? 'border-warning-line bg-warning-bg' : m.side === 'platform' ? 'border-accent-line bg-accent-soft/40' : 'border-line bg-surface')}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-small">
                    <span className="flex flex-wrap items-center gap-2 font-medium text-ink">
                      <span dir="auto">{m.authorName ?? t('support.unknownAuthor')}</span>
                      <span className="text-caption font-normal text-ink-muted">{m.side === 'platform' ? t('support.fromTeam') : t('support.fromClinic')}</span>
                      {m.internal ? <Badge tone="warning"><EyeOff aria-hidden className="size-3" />{t('support.internalBadge')}</Badge> : null}
                    </span>
                    <time className="tabular text-ink-muted" dateTime={m.at}>{when(m.at)}</time>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-body text-ink" dir="auto">{m.body}</p>
                </li>
              ))}
            </ol>
          </Section>

          {ticket.status === 'closed' ? (
            <InlineAlert tone="info">{t('support.closedFinal')}</InlineAlert>
          ) : (
            <Section id="reply" title={t('support.reply')}>
              <div className="rounded-lg border border-line bg-surface p-4"><ReplyForm ticketId={ticket.id} mode="platform" /></div>
            </Section>
          )}
        </div>

        <aside className="grid min-w-0 content-start gap-6" aria-label={t('platformSupport.sidebar')}>
          <Section id="controls" title={t('platformSupport.handling')}>
            <div className="rounded-lg border border-line bg-surface p-4">
              <TicketControls
                key={ticket.version}
                ticketId={ticket.id}
                version={ticket.version}
                status={ticket.status}
                priority={ticket.priority}
                assigneeId={ticket.assigneeId}
                admins={adminList}
                me={me}
              />
            </div>
          </Section>
          <Section id="details" title={t('platformSupport.details')}>
            <div className="rounded-lg border border-line bg-surface p-4">
              <DetailList
                items={[
                  { label: t('columns.clinic'), value: <Link href={`/platform/clinics/${ticket.clinicId}`} className="focus-ring rounded-sm text-accent hover:underline">{ticket.clinicName}</Link> },
                  { label: t('support.requester'), value: <span dir="auto">{ticket.requesterName ?? ticket.requesterEmail ?? '—'}</span> },
                  ...(ticket.requesterEmail ? [{ label: t('auth.email'), value: <a href={`mailto:${ticket.requesterEmail}`} dir="ltr" className="focus-ring rounded-sm text-accent hover:underline">{ticket.requesterEmail}</a> }] : []),
                  ...(ticket.resolvedAt ? [{ label: t('support.resolvedAt'), value: when(ticket.resolvedAt) }] : []),
                  ...(ticket.closedAt ? [{ label: t('support.closedAt'), value: when(ticket.closedAt) }] : []),
                ]}
              />
            </div>
          </Section>
          <Section id="history" title={t('support.history')}>
            <ol className="grid gap-2 rounded-lg border border-line bg-surface p-4 text-small">
              {events.map((e) => (
                <li key={e.id} className="grid gap-0.5 border-b border-line pb-2 last:border-b-0 last:pb-0">
                  <span className="text-ink">{eventText(e)}</span>
                  <span className="text-caption text-ink-muted">
                    {e.actorName ?? t('support.unknownAuthor')} · <time className="tabular" dateTime={e.at}>{when(e.at)}</time>
                  </span>
                </li>
              ))}
            </ol>
          </Section>
        </aside>
      </div>
    </>
  );
}
