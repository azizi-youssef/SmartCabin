import { FilePlus2, ShieldCheck } from 'lucide-react';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { doctorDisplayName } from '@/modules/catalog/names';
import { loadPatient } from '@/modules/patients/queries';
import { PatientTabs } from '@/modules/patients/ui/patient-tabs';
import { loadPrescriptions, type PrescriptionRow } from '@/modules/prescriptions/queries';
import { STATUS_TONE } from '@/modules/prescriptions/tones';
import { can, loadWorkspace, needsMfa } from '@/modules/tenancy/workspace';
import { formatDateTime } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { CellStack, DataTable, type Column } from '@/shared/ui/data-table';
import { PageHeader } from '@/shared/ui/layout';
import { EmptyState, ErrorState, InlineAlert } from '@/shared/ui/states';

import { LoadFailure } from '../../../_lib/page-state';

export async function generateMetadata() {
  const t = await getTranslations('prescriptions');
  return { title: t('title') };
}

/**
 * The "Ordonnances" tab of a patient's file: the history with status, date and prescriber, and the
 * entry to create a new one. Opening it is audited (patient.prescriptions_viewed). A doctor sees their
 * own patients; the prescriptions need a two-step sign-in, like the medical record.
 */
export default async function PatientPrescriptionsPage({ params }: { params: Promise<{ clinicSlug: string; patientId: string }> }) {
  const { clinicSlug, patientId } = await params;
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const result = await loadWorkspace(clinicSlug);
  if (result.status !== 'ok') return null;
  const ws = result.workspace;
  if (!/^[0-9a-f-]{36}$/.test(patientId)) notFound();
  const tz = ws.clinic.timezone;

  const patient = await loadPatient(patientId);
  if (patient.status === 'error' && patient.code === 'NOT_FOUND') notFound();
  if (patient.status !== 'ok') return <LoadFailure outcome={patient} />;
  const p = patient.data;
  const name = `${p.firstName} ${p.lastName}`;
  const base = `/w/${ws.clinic.slug}/patients/${p.id}`;
  const header = <PageHeader title={name} meta={<span className="tabular">{t('patientDetail.file', { fileNumber: p.fileNumber })}</span>} />;
  const tabs = <PatientTabs slug={ws.clinic.slug} patientId={p.id} active="prescriptions" showPrescriptions />;

  if (needsMfa(ws, 'prescriptions.view')) {
    return (
      <>
        {header}{tabs}
        <InlineAlert tone="info" title={t('prescriptions.mfaTitle')}>
          <p>{t('prescriptions.mfaBody')}</p>
          <Button asChild variant="secondary" size="sm" className="mt-2"><Link href="/mfa"><ShieldCheck aria-hidden />{t('prescriptions.mfaAction')}</Link></Button>
        </InlineAlert>
      </>
    );
  }
  if (!can(ws, 'prescriptions.view')) {
    return (<>{header}<div className="rounded-lg border border-line bg-surface"><ErrorState title={t('states.forbiddenTitle')} description={t('states.forbiddenBody')} /></div></>);
  }

  const list = await loadPrescriptions(p.id);
  const canWrite = can(ws, 'prescriptions.write') && ws.clinic.status !== 'suspended' && p.status === 'active';
  if (list.status !== 'ok') return (<>{header}{tabs}<LoadFailure outcome={list} /></>);

  const columns: Column<PrescriptionRow>[] = [
    {
      id: 'number',
      header: t('prescriptions.number'),
      className: 'w-52',
      cell: (r) => (
        <CellStack
          primary={<Link href={`${base}/prescriptions/${r.id}`} className="focus-ring rounded-sm font-medium text-accent hover:underline">{r.number ?? t('prescriptions.draftLabel')}</Link>}
          secondary={r.version > 1 ? <span>{t('prescriptions.versionN', { version: r.version })}</span> : undefined}
        />
      ),
    },
    { id: 'status', header: t('columns.status'), className: 'w-36', cell: (r) => <Badge tone={STATUS_TONE[r.status]} dot>{t(`prescriptions.status.${r.status}`)}</Badge> },
    { id: 'doctor', header: t('columns.doctor'), hideBelow: 'md', cell: (r) => <span dir="auto">{doctorDisplayName(locale, r.doctorName, r.doctorNameAr)}</span> },
    { id: 'items', header: t('prescriptions.items'), hideBelow: 'sm', align: 'end', className: 'w-24', cell: (r) => <span className="tabular">{r.items}</span> },
    { id: 'date', header: t('prescriptions.date'), className: 'w-44 whitespace-nowrap', cell: (r) => <span className="tabular">{formatDateTime(locale, r.signedAt ?? r.createdAt, tz)}</span> },
    { id: 'document', header: t('prescriptions.document'), hideBelow: 'lg', className: 'w-28', cell: (r) => (r.hasDocument ? <Badge tone="neutral">PDF</Badge> : <span className="text-ink-subtle">—</span>) },
  ];

  return (
    <>
      <PageHeader
        title={name}
        meta={<span className="tabular">{t('patientDetail.file', { fileNumber: p.fileNumber })}</span>}
        actions={canWrite ? <Button asChild variant="primary"><Link href={`${base}/prescriptions/new`}><FilePlus2 aria-hidden />{t('prescriptions.new')}</Link></Button> : undefined}
      />
      {tabs}
      <DataTable
        caption={t('prescriptions.title')}
        columns={columns}
        rows={list.data}
        getRowId={(r) => r.id}
        empty={<EmptyState title={t('prescriptions.empty')} description={canWrite ? t('prescriptions.emptyHint') : undefined} />}
      />
    </>
  );
}
