import { LifeBuoy } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { STATUS_TONE } from '@/modules/support/tones';
import { loadClinicTickets, type ClinicTicketRow } from '@/modules/support/queries';
import { NewTicketDialog } from '@/modules/support/ui/new-ticket-dialog';
import { loadWorkspace } from '@/modules/tenancy/workspace';
import { formatDateTime } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { CellStack, DataTable, type Column } from '@/shared/ui/data-table';
import { PageHeader } from '@/shared/ui/layout';
import { EmptyState, ErrorState } from '@/shared/ui/states';

import { LoadFailure } from '../_lib/page-state';

export async function generateMetadata() {
  const t = await getTranslations('support');
  return { title: t('title') };
}

/**
 * Support: the clinic's owner and admin write to the SmartCabin team and follow their requests.
 * Available even when the clinic is suspended or its subscription expired. No patient data belongs in
 * a ticket, and the page says so.
 */
export default async function SupportPage({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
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
  const tickets = await loadClinicTickets(ws.clinic.id);
  const header = <PageHeader title={t('support.title')} description={t('support.subtitle')} actions={<NewTicketDialog clinicSlug={ws.clinic.slug} />} />;
  if (tickets.status !== 'ok') return (<>{header}<LoadFailure outcome={tickets} /></>);

  const columns: Column<ClinicTicketRow>[] = [
    {
      id: 'ticket',
      header: t('support.subject'),
      cell: (r) => (
        <CellStack
          primary={<Link href={`/w/${ws.clinic.slug}/support/${r.id}`} className="focus-ring rounded-sm font-medium text-accent hover:underline">{r.subject}</Link>}
          secondary={<span>#{r.number} · {t(`support.categories.${r.category}`)}</span>}
        />
      ),
    },
    { id: 'status', header: t('support.statusLabel'), className: 'w-44', cell: (r) => <Badge tone={STATUS_TONE[r.status]} dot>{t(`support.clinicStatus.${r.status}`)}</Badge> },
    { id: 'messages', header: t('support.messages'), hideBelow: 'md', align: 'end', className: 'w-24', cell: (r) => <span className="tabular">{r.messages}</span> },
    { id: 'updated', header: t('support.updatedAt'), hideBelow: 'sm', className: 'w-40 whitespace-nowrap', cell: (r) => formatDateTime(locale, r.updatedAt, ws.clinic.timezone) },
  ];

  return (
    <>
      {header}
      <DataTable
        caption={t('support.title')}
        columns={columns}
        rows={tickets.data}
        getRowId={(r) => r.id}
        empty={<EmptyState icon={LifeBuoy} title={t('support.empty')} description={t('support.emptyHint')} />}
      />
    </>
  );
}
