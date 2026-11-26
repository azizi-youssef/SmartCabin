import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { doctorDisplayName } from '@/modules/catalog/names';
import { loadPrescription } from '@/modules/prescriptions/queries';
import { STATUS_TONE } from '@/modules/prescriptions/tones';
import { ArchiveButton, CancelButton, CorrectButton, DownloadButton, PrintLink } from '@/modules/prescriptions/ui/prescription-actions';
import { PrescriptionEditor } from '@/modules/prescriptions/ui/prescription-editor';
import { can, loadWorkspace, needsMfa } from '@/modules/tenancy/workspace';
import { formatDateTime, formatLocalDay } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { DetailList, PageHeader, Section } from '@/shared/ui/layout';
import { ErrorState, InlineAlert } from '@/shared/ui/states';

import { LoadFailure } from '../../../../_lib/page-state';

export async function generateMetadata() {
  const t = await getTranslations('prescriptions');
  return { title: t('title') };
}

/**
 * One prescription. A draft by its author opens in the form; anything else is read-only: the content,
 * its status and dates, the integrity reference, the versions, and the actions that status allows
 * (document, print, correct, cancel, archive). Opening it is audited (prescription.viewed).
 */
export default async function PrescriptionPage({ params }: { params: Promise<{ clinicSlug: string; patientId: string; prescriptionId: string }> }) {
  const { clinicSlug, patientId, prescriptionId } = await params;
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const result = await loadWorkspace(clinicSlug);
  if (result.status !== 'ok') return null;
  const ws = result.workspace;
  if (!z.uuid().safeParse(prescriptionId).success || !z.uuid().safeParse(patientId).success) notFound();
  const base = `/w/${ws.clinic.slug}/patients/${patientId}/prescriptions`;

  if (needsMfa(ws, 'prescriptions.view')) {
    return (
      <InlineAlert tone="info" title={t('prescriptions.mfaTitle')}>
        <p>{t('prescriptions.mfaBody')}</p>
        <Button asChild variant="secondary" size="sm" className="mt-2"><Link href="/mfa"><ShieldCheck aria-hidden />{t('prescriptions.mfaAction')}</Link></Button>
      </InlineAlert>
    );
  }
  if (!can(ws, 'prescriptions.view')) {
    return <div className="rounded-lg border border-line bg-surface"><ErrorState title={t('states.forbiddenTitle')} description={t('states.forbiddenBody')} /></div>;
  }
  const loaded = await loadPrescription(prescriptionId);
  if (loaded.status === 'error' && loaded.code === 'NOT_FOUND') notFound();
  if (loaded.status !== 'ok') return <LoadFailure outcome={loaded} />;
  const file = loaded.data;
  // The URL's patient must be the prescription's patient.
  if (file.patient.id !== patientId) notFound();
  const rx = file.prescription;
  const tz = ws.clinic.timezone;
  const patientName = `${file.patient.first_name} ${file.patient.last_name}`;
  const doctorName = doctorDisplayName(locale, file.doctor.full_name, file.doctor.full_name_ar);
  const writable = can(ws, 'prescriptions.write') && ws.clinic.status !== 'suspended' && rx.is_mine;
  const when = (iso: string) => formatDateTime(locale, iso, tz);

  const back = (
    <Link href={base} className="focus-ring inline-flex w-fit items-center gap-1 rounded-sm text-small text-accent hover:underline">
      <ArrowLeft aria-hidden className="size-4 flip-rtl" />{t('prescriptions.backToList')}
    </Link>
  );

  if (rx.status === 'draft' && writable) {
    return (
      <>
        {back}
        <PageHeader
          title={rx.version > 1 ? t('prescriptions.draftVersion', { version: rx.version }) : t('prescriptions.draftTitle')}
          meta={<span>{patientName} · <span className="tabular">{file.patient.file_number}</span></span>}
          badge={<Badge tone={STATUS_TONE.draft} dot>{t('prescriptions.status.draft')}</Badge>}
          actions={<CancelButton prescriptionId={rx.id} signed={false} />}
        />
        <PrescriptionEditor
          slug={ws.clinic.slug}
          patientId={patientId}
          patientName={patientName}
          prescriptionId={rx.id}
          version={rx.version}
          initial={{
            instructions: rx.instructions ?? '',
            items: file.items.map((i) => ({
              name: i.name, strength: i.strength ?? '', form: i.form ?? '', dosage: i.dosage ?? '', frequency: i.frequency ?? '', duration: i.duration ?? '',
              instructions: i.instructions ?? '',
            })),
          }}
        />
      </>
    );
  }

  const issued = rx.status === 'signed' || rx.status === 'archived' || rx.status === 'cancelled';
  const hasNumber = rx.number !== null;
  return (
    <>
      {back}
      <PageHeader
        title={rx.number ?? t('prescriptions.draftTitle')}
        meta={<span>{patientName} · <span className="tabular">{file.patient.file_number}</span>{rx.version > 1 ? ` · ${t('prescriptions.versionN', { version: rx.version })}` : ''}</span>}
        badge={<Badge tone={STATUS_TONE[rx.status]} dot>{t(`prescriptions.status.${rx.status}`)}</Badge>}
        actions={
          <>
            {hasNumber && issued ? <DownloadButton prescriptionId={rx.id} /> : null}
            {hasNumber && issued ? <PrintLink slug={ws.clinic.slug} prescriptionId={rx.id} /> : null}
          </>
        }
      />
      {rx.status === 'cancelled' ? (
        <InlineAlert tone="danger" title={t('prescriptions.cancelledNotice')}>
          {rx.cancel_reason ? <span dir="auto">{rx.cancel_reason}</span> : null}{rx.cancelled_at ? ` · ${when(rx.cancelled_at)}` : ''}
          {rx.superseded_by ? (
            <> · <Link href={`${base}/${rx.superseded_by}`} className="text-accent underline">{t('prescriptions.seeReplacement')}</Link></>
          ) : null}
        </InlineAlert>
      ) : null}
      {rx.status === 'draft' ? <InlineAlert tone="info">{t('prescriptions.draftReadOnly')}</InlineAlert> : null}
      <InlineAlert tone="info">{t('prescriptions.notLegalSignature')}</InlineAlert>

      {writable && rx.status === 'signed' ? (
        <div className="flex flex-wrap gap-2">
          <CorrectButton slug={ws.clinic.slug} patientId={patientId} prescriptionId={rx.id} />
          <CancelButton prescriptionId={rx.id} signed />
          <ArchiveButton prescriptionId={rx.id} />
        </div>
      ) : null}
      {writable && rx.status === 'cancelled' ? <div className="flex flex-wrap gap-2"><ArchiveButton prescriptionId={rx.id} /></div> : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 content-start gap-6">
          <Section id="items" title={t('prescriptions.itemsTitle')}>
            {file.items.length === 0 ? (
              <div className="rounded-lg border border-line bg-surface p-4 text-ink-muted">{t('prescriptions.noItems')}</div>
            ) : (
              <ol className="grid gap-3">
                {file.items.map((i) => (
                  <li key={i.position} className="grid gap-1 rounded-lg border border-line bg-surface p-4">
                    <span className="text-heading font-semibold text-ink" dir="auto">{i.position}. {[i.name, i.strength, i.form].filter(Boolean).join(' · ')}</span>
                    <span className="text-body text-ink" dir="auto">{[i.dosage, i.frequency].filter(Boolean).join(', ')}{i.duration ? ` — ${t('prescriptions.durationOf', { duration: i.duration })}` : ''}</span>
                    {i.instructions ? <span className="text-small text-ink-muted" dir="auto">{i.instructions}</span> : null}
                  </li>
                ))}
              </ol>
            )}
          </Section>
          {rx.instructions ? (
            <Section id="instructions" title={t('prescriptions.instructions')}>
              <p className="whitespace-pre-wrap rounded-lg border border-line bg-surface p-4 text-body text-ink" dir="auto">{rx.instructions}</p>
            </Section>
          ) : null}
        </div>

        <aside className="grid min-w-0 content-start gap-6" aria-label={t('prescriptions.sidebar')}>
          <Section id="details" title={t('prescriptions.detailsTitle')}>
            <div className="rounded-lg border border-line bg-surface p-4">
              <DetailList
                items={[
                  { label: t('columns.doctor'), value: <span dir="auto">{doctorName}</span> },
                  { label: t('prescriptions.createdAt'), value: when(rx.created_at) },
                  ...(rx.signed_at ? [{ label: t('prescriptions.signedAt'), value: when(rx.signed_at) }] : []),
                  ...(rx.archived_at ? [{ label: t('prescriptions.archivedAt'), value: when(rx.archived_at) }] : []),
                  ...(file.patient.date_of_birth ? [{ label: t('patients.form.dateOfBirth'), value: formatLocalDay(locale, file.patient.date_of_birth) }] : []),
                  ...(rx.content_hash ? [{ label: t('prescriptions.integrity'), value: <code dir="ltr" className="break-all text-caption">{rx.content_hash.slice(0, 32)}…</code> }] : []),
                ]}
              />
            </div>
          </Section>
          {file.versions.length > 1 ? (
            <Section id="versions" title={t('prescriptions.versionsTitle')}>
              <ol className="grid gap-2 rounded-lg border border-line bg-surface p-4 text-small">
                {file.versions.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2">
                    {v.id === rx.id ? (
                      <span className="font-medium text-ink">{t('prescriptions.versionN', { version: v.version })} · {v.number ?? t('prescriptions.draftLabel')}</span>
                    ) : (
                      <Link href={`${base}/${v.id}`} className="focus-ring rounded-sm text-accent hover:underline">{t('prescriptions.versionN', { version: v.version })} · {v.number ?? t('prescriptions.draftLabel')}</Link>
                    )}
                    <Badge tone={STATUS_TONE[v.status]}>{t(`prescriptions.status.${v.status}`)}</Badge>
                  </li>
                ))}
              </ol>
            </Section>
          ) : null}
        </aside>
      </div>
    </>
  );
}
