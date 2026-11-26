import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import { loadPatient } from '@/modules/patients/queries';
import { EMPTY_ITEM } from '@/modules/prescriptions/domain';
import { PrescriptionEditor } from '@/modules/prescriptions/ui/prescription-editor';
import { can, loadWorkspace, needsMfa } from '@/modules/tenancy/workspace';
import { Button } from '@/shared/ui/button';
import { PageHeader } from '@/shared/ui/layout';
import { ErrorState, InlineAlert } from '@/shared/ui/states';

import { LoadFailure } from '../../../../_lib/page-state';

export async function generateMetadata() {
  const t = await getTranslations('prescriptions');
  return { title: t('newTitle') };
}

/** A new prescription for a patient: an empty form. The draft is created on the first save. */
export default async function NewPrescriptionPage({ params }: { params: Promise<{ clinicSlug: string; patientId: string }> }) {
  const { clinicSlug, patientId } = await params;
  const t = await getTranslations();
  const result = await loadWorkspace(clinicSlug);
  if (result.status !== 'ok') return null;
  const ws = result.workspace;
  if (!/^[0-9a-f-]{36}$/.test(patientId)) notFound();
  const base = `/w/${ws.clinic.slug}/patients/${patientId}/prescriptions`;

  if (needsMfa(ws, 'prescriptions.write')) {
    return (
      <InlineAlert tone="info" title={t('prescriptions.mfaTitle')}>
        <p>{t('prescriptions.mfaBody')}</p>
        <Button asChild variant="secondary" size="sm" className="mt-2"><Link href="/mfa"><ShieldCheck aria-hidden />{t('prescriptions.mfaAction')}</Link></Button>
      </InlineAlert>
    );
  }
  if (!can(ws, 'prescriptions.write') || ws.clinic.status === 'suspended') {
    return <div className="rounded-lg border border-line bg-surface"><ErrorState title={t('states.forbiddenTitle')} description={t('states.forbiddenBody')} /></div>;
  }
  const patient = await loadPatient(patientId);
  if (patient.status === 'error' && patient.code === 'NOT_FOUND') notFound();
  if (patient.status !== 'ok') return <LoadFailure outcome={patient} />;
  const p = patient.data;
  if (p.status !== 'active') {
    return <div className="rounded-lg border border-line bg-surface"><ErrorState title={t('prescriptions.patientInactive')} description={t('prescriptions.patientInactiveBody')} /></div>;
  }
  const name = `${p.firstName} ${p.lastName}`;

  return (
    <>
      <Link href={base} className="focus-ring inline-flex w-fit items-center gap-1 rounded-sm text-small text-accent hover:underline">
        <ArrowLeft aria-hidden className="size-4 flip-rtl" />{t('prescriptions.backToList')}
      </Link>
      <PageHeader title={t('prescriptions.newTitle')} meta={<span>{name} · <span className="tabular">{p.fileNumber}</span></span>} />
      <PrescriptionEditor
        slug={ws.clinic.slug}
        patientId={p.id}
        patientName={name}
        prescriptionId={null}
        version={1}
        initial={{ instructions: '', items: [{ ...EMPTY_ITEM }] }}
      />
    </>
  );
}
