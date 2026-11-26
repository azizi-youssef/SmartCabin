import { ArrowLeft } from 'lucide-react';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { loadClinicThread } from '@/modules/support/queries';
import { STATUS_TONE } from '@/modules/support/tones';
import { ReplyForm } from '@/modules/support/ui/reply-form';
import { loadWorkspace } from '@/modules/tenancy/workspace';
import { cn } from '@/shared/lib/cn';
import { formatDateTime } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { PageHeader, Section } from '@/shared/ui/layout';
import { ErrorState, InlineAlert } from '@/shared/ui/states';

import { LoadFailure } from '../../_lib/page-state';

export async function generateMetadata() {
  const t = await getTranslations('support');
  return { title: t('title') };
}

/** One support conversation, as the clinic may see it: its messages and the SmartCabin team's answers. */
export default async function SupportTicketPage({ params }: { params: Promise<{ clinicSlug: string; ticketId: string }> }) {
  const { clinicSlug, ticketId } = await params;
  if (!z.uuid().safeParse(ticketId).success) notFound();
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const result = await loadWorkspace(clinicSlug);
  if (result.status !== 'ok') return null;
  const ws = result.workspace;
  if (ws.role !== 'clinic_owner' && ws.role !== 'clinic_admin') {
    return (
      <div className="rounded-lg border border-line bg-surface">
        <ErrorState title={t('states.forbiddenTitle')} description={t('states.forbiddenBody')} />
      </div>
    );
  }
  const thread = await loadClinicThread(ticketId);
  if (thread.status === 'error' && thread.code === 'NOT_FOUND') notFound();
  if (thread.status !== 'ok') return <LoadFailure outcome={thread} />;
  const { ticket, messages } = thread.data;
  const tz = ws.clinic.timezone;

  return (
    <>
      <Link href={`/w/${ws.clinic.slug}/support`} className="focus-ring inline-flex w-fit items-center gap-1 rounded-sm text-small text-accent hover:underline">
        <ArrowLeft aria-hidden className="size-4 flip-rtl" />{t('support.backToList')}
      </Link>
      <PageHeader
        title={ticket.subject}
        meta={<span>#{ticket.number} · {t(`support.categories.${ticket.category}`)} · {formatDateTime(locale, ticket.createdAt, tz)}</span>}
        badge={<Badge tone={STATUS_TONE[ticket.status]} dot>{t(`support.clinicStatus.${ticket.status}`)}</Badge>}
      />
      <Section id="thread" title={t('support.conversation')}>
        <ol className="grid gap-3">
          {messages.map((m) => (
            <li key={m.id} className={cn('grid gap-1 rounded-lg border p-4', m.side === 'platform' ? 'border-accent-line bg-accent-soft/40' : 'border-line bg-surface')}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-small">
                <span className="font-medium text-ink">{m.side === 'platform' ? t('support.team') : (m.authorName ?? t('support.yourClinic'))}</span>
                <time className="tabular text-ink-muted" dateTime={m.at}>{formatDateTime(locale, m.at, tz)}</time>
              </div>
              <p className="whitespace-pre-wrap break-words text-body text-ink" dir="auto">{m.body}</p>
            </li>
          ))}
        </ol>
      </Section>
      {ticket.status === 'closed' ? (
        <InlineAlert tone="info">{t('support.closedNotice')}</InlineAlert>
      ) : (
        <Section id="reply" title={ticket.status === 'resolved' ? t('support.reopen') : t('support.reply')}>
          {ticket.status === 'resolved' ? <InlineAlert tone="success">{t('support.resolvedNotice')}</InlineAlert> : null}
          <div className="rounded-lg border border-line bg-surface p-4"><ReplyForm ticketId={ticket.id} mode="clinic" /></div>
        </Section>
      )}
    </>
  );
}
