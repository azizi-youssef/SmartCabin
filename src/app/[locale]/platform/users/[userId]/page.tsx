import { ArrowLeft } from 'lucide-react';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { Link } from '@/i18n/navigation';
import { DEFAULT_TIME_ZONE, type Locale } from '@/i18n/routing';
import { BlockUserButton, MembershipActions } from '@/modules/platform/ui/user-actions';
import { loadPlatformUser, type UserMembership } from '@/modules/platform/users';
import { loadMemberships } from '@/modules/tenancy/workspace';
import { formatDateTime } from '@/shared/lib/format';
import { formatPhone } from '@/shared/lib/phone';
import { Badge, type BadgeTone } from '@/shared/ui/badge';
import { CellStack, DataTable, type Column } from '@/shared/ui/data-table';
import { DetailList, PageHeader, Section } from '@/shared/ui/layout';
import { EmptyState, ErrorState, InlineAlert, UnavailableState } from '@/shared/ui/states';

export async function generateMetadata() {
  const t = await getTranslations('platformUser');
  return { title: t('title') };
}

const MEMBER_TONE: Record<UserMembership['status'], BadgeTone> = { active: 'success', suspended: 'danger', removed: 'neutral' };

/**
 * Platform console, one staff account: who they are, their memberships (clinic, role, status) with the
 * actions the platform may take, and what the platform did before, with the reasons. Organization data
 * only. The clinic's own guarantees hold: its last owner cannot be demoted, suspended or removed, and a
 * removed member returns only through a new invitation.
 */
export default async function PlatformUserPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  if (!z.uuid().safeParse(userId).success) notFound();
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const [result, me] = await Promise.all([loadPlatformUser(userId), loadMemberships()]);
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
  const { user, memberships, history } = result.data;
  const myId = me.status === 'ok' ? me.session.userId : null;
  const isMe = user.id === myId;
  const name = user.fullName ?? user.email ?? t('platformUsers.noName');
  const when = (iso: string) => formatDateTime(locale, iso, DEFAULT_TIME_ZONE);

  const columns: Column<UserMembership>[] = [
    {
      id: 'clinic',
      header: t('columns.clinic'),
      cell: (m) => (
        <CellStack
          primary={<Link href={`/platform/clinics/${m.clinicId}`} className="focus-ring rounded-sm font-medium text-accent hover:underline">{m.clinicName}</Link>}
          secondary={<span>{t(`clinicStatus.${m.clinicStatus}`)}</span>}
        />
      ),
    },
    { id: 'role', header: t('platformUser.role'), className: 'w-40', cell: (m) => <Badge tone="neutral">{t(`roles.${m.role}`)}</Badge> },
    { id: 'status', header: t('platform.accountStatus'), className: 'w-40', cell: (m) => <Badge tone={MEMBER_TONE[m.status]} dot>{t(`platformUser.memberStatus.${m.status}`)}</Badge> },
    { id: 'since', header: t('platformUser.statusSince'), hideBelow: 'lg', className: 'w-36 whitespace-nowrap', cell: (m) => <span className="tabular">{when(m.statusChangedAt)}</span> },
    {
      id: 'actions',
      header: <span className="sr-only">{t('columns.actions')}</span>,
      align: 'end',
      className: 'w-72',
      cell: (m) => <MembershipActions memberId={m.memberId} clinicName={m.clinicName} status={m.status} role={m.role} closed={m.clinicStatus === 'closed'} self={isMe} />,
    },
  ];

  return (
    <>
      <Link href="/platform/users" className="focus-ring inline-flex w-fit items-center gap-1 rounded-sm text-small text-accent hover:underline">
        <ArrowLeft aria-hidden className="size-4 flip-rtl" />{t('platformUser.back')}
      </Link>
      <PageHeader
        title={<span dir="auto">{name}</span>}
        meta={user.email ? <span dir="ltr">{user.email}</span> : undefined}
        badge={
          <span className="flex flex-wrap gap-2">
            {user.isPlatformAdmin ? <Badge tone="accent">{t('roles.platform_admin')}</Badge> : null}
            {user.blocked ? <Badge tone="danger" dot>{t('platformUsers.status.blocked')}</Badge> : null}
          </span>
        }
        actions={user.isPlatformAdmin || isMe ? undefined : <BlockUserButton userId={user.id} name={name} blocked={user.blocked} />}
      />
      {user.blocked ? <InlineAlert tone="danger">{t('platformUser.blockedNotice')}</InlineAlert> : null}
      {user.isPlatformAdmin ? <InlineAlert tone="info">{t('platformUser.adminNotice')}</InlineAlert> : null}

      <Section id="account" title={t('platformUser.accountTitle')}>
        <div className="rounded-lg border border-line bg-surface p-4">
          <DetailList
            items={[
              { label: t('platformUser.phone'), value: user.phone ? <span dir="ltr">{formatPhone(user.phone)}</span> : '—' },
              { label: t('platformUser.emailLanguage'), value: user.locale ? t(`profile.languages.${user.locale === 'ar' ? 'ar' : 'fr'}`) : '—' },
              { label: t('platformUsers.lastSignIn'), value: user.lastSignInAt ? when(user.lastSignInAt) : t('platformUsers.never') },
              { label: t('platformUser.createdAt'), value: when(user.createdAt) },
            ]}
          />
        </div>
      </Section>

      <Section id="memberships" title={t('platformUser.membershipsTitle')} description={t('platformUser.membershipsHint')}>
        <DataTable
          caption={t('platformUser.membershipsTitle')}
          columns={columns}
          rows={memberships}
          getRowId={(m) => m.memberId}
          empty={<EmptyState title={t('platformUser.noMemberships')} />}
        />
      </Section>

      <Section id="history" title={t('platformUser.historyTitle')} description={t('platformUser.historyHint')}>
        {history.length === 0 ? (
          <div className="rounded-lg border border-line bg-surface"><EmptyState title={t('platformUser.noHistory')} /></div>
        ) : (
          <ol className="grid gap-2 rounded-lg border border-line bg-surface p-4 text-small">
            {history.map((h) => (
              <li key={h.id} className="grid gap-0.5 border-b border-line pb-2 last:border-b-0 last:pb-0">
                <span className="text-ink">
                  <span className="font-medium">{t(`platformUser.actions.${h.action.replace('user_accounts.', '')}`, { from: h.from ? t(`platformUser.values.${h.from}`) : '', to: h.to ? t(`platformUser.values.${h.to}`) : '' })}</span>
                  {h.clinicName ? <span className="text-ink-muted"> · {h.clinicName}</span> : null}
                </span>
                {h.reason ? <span className="text-ink-muted" dir="auto">{t('platformUser.reasonLabel')} : {h.reason}</span> : null}
                <span className="text-caption text-ink-muted">{h.actorName ?? '—'} · <time className="tabular" dateTime={h.at}>{when(h.at)}</time></span>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </>
  );
}
