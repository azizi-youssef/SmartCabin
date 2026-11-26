import { ArrowLeft } from 'lucide-react';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { Link, redirect } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { PrintButton } from '@/modules/billing/ui/invoice-actions';
import { doctorDisplayName } from '@/modules/catalog/names';
import { loadPrescription } from '@/modules/prescriptions/queries';
import { can, loadWorkspace } from '@/modules/tenancy/workspace';
import { formatDateTime, formatLocalDay } from '@/shared/lib/format';
import { formatPhone } from '@/shared/lib/phone';
import { ErrorState } from '@/shared/ui/states';

import { ServiceUnavailablePage } from '../../../../_components/service-unavailable';

export async function generateMetadata() {
  const t = await getTranslations('prescriptions');
  return { title: t('printTitle') };
}

/**
 * The printable prescription, in the reader's language and direction (Arabic included: the browser draws
 * every script, unlike the PDF's standard font). Outside the workspace shell so that only the document
 * prints. Same rules as the prescription page: prescriptions.view with MFA, the doctor's own patients,
 * issued prescriptions only (a draft has nothing to print), a cancelled one stamped as such.
 */
export default async function PrintPrescriptionPage({ params }: { params: Promise<{ clinicSlug: string; prescriptionId: string }> }) {
  const { clinicSlug, prescriptionId } = await params;
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const result = await loadWorkspace(clinicSlug);
  if (result.status === 'anonymous') redirect({ href: '/sign-in', locale });
  if (result.status === 'mfa_required') redirect({ href: '/mfa', locale });
  if (result.status === 'not_found') notFound();
  if (result.status !== 'ok') return <ServiceUnavailablePage />;
  const ws = result.workspace;
  const fail = (title: string, body: string) => (
    <main id="main" tabIndex={-1} className="mx-auto max-w-2xl p-6">
      <div className="rounded-lg border border-line bg-surface"><ErrorState title={title} description={body} /></div>
    </main>
  );
  if (!can(ws, 'prescriptions.view')) return fail(t('states.forbiddenTitle'), t('states.forbiddenBody'));
  if (!z.uuid().safeParse(prescriptionId).success) notFound();
  const loaded = await loadPrescription(prescriptionId);
  if (loaded.status === 'error' && loaded.code === 'NOT_FOUND') notFound();
  if (loaded.status !== 'ok') return fail(t('states.errorTitle'), t('states.unavailableBody'));
  const { prescription: rx, clinic: c, doctor: d, patient: p, items } = loaded.data;
  if (rx.status === 'draft' || !rx.number) return fail(t('prescriptions.printDraftTitle'), t('prescriptions.printDraftBody'));

  const tz = ws.clinic.timezone;
  const voided = rx.cancelled_at !== null;
  const back = `/w/${ws.clinic.slug}/patients/${p.id}/prescriptions/${rx.id}`;
  const patientName = locale === 'ar' && (p.first_name_ar || p.last_name_ar) ? `${p.first_name_ar ?? ''} ${p.last_name_ar ?? ''}`.trim() : `${p.first_name} ${p.last_name}`;

  return (
    <main id="main" tabIndex={-1} className="mx-auto grid max-w-3xl gap-6 bg-white p-6 text-black print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={back} className="focus-ring inline-flex items-center gap-1 rounded-sm text-small text-accent hover:underline">
          <ArrowLeft aria-hidden className="size-4 flip-rtl" />{t('prescriptions.backToPrescription')}
        </Link>
        <PrintButton label={t('prescriptions.print')} />
      </div>

      <article className="relative grid gap-6 border border-line p-8 print:border-0 print:p-0">
        {voided ? (
          <p aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center text-[7rem] font-bold uppercase tracking-widest text-danger/20 [transform:rotate(-30deg)]">
            {t('prescriptions.status.cancelled')}
          </p>
        ) : null}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
          <address className="grid gap-0.5 not-italic text-small text-ink-muted">
            <span className="text-heading font-semibold text-ink">{c.display_name}</span>
            {c.legal_name && c.legal_name !== c.display_name ? <span>{c.legal_name}</span> : null}
            {c.address_line ? <span>{c.address_line}</span> : null}
            <span>{c.city}</span>
            {c.phone ? <span dir="ltr" className="tabular">{formatPhone(c.phone)}</span> : null}
            {c.email ? <span dir="ltr">{c.email}</span> : null}
            {c.ice ? <span className="tabular">ICE {c.ice}</span> : null}
          </address>
          <div className="grid justify-items-end gap-0.5 text-end">
            <h1 className="text-title font-semibold uppercase tracking-wide text-accent">{t('prescriptions.documentTitle')}</h1>
            <span className="tabular font-medium text-ink">{t('prescriptions.numberLabel', { number: rx.number })}</span>
            {rx.version > 1 ? <span className="text-small text-ink-muted">{t('prescriptions.versionN', { version: rx.version })}</span> : null}
            <span className="text-small text-ink-muted">{rx.signed_at ? formatDateTime(locale, rx.signed_at, tz) : ''}</span>
          </div>
        </header>

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-0.5">
            <span className="text-caption font-semibold uppercase text-ink-muted">{t('prescriptions.prescriber')}</span>
            <span className="font-semibold text-ink" dir="auto">{t('prescriptions.doctorPrefix')} {doctorDisplayName(locale, d.full_name, d.full_name_ar)}</span>
            {(locale === 'ar' ? d.specialty_ar : d.specialty_fr) ? <span className="text-small text-ink-muted">{locale === 'ar' ? d.specialty_ar : d.specialty_fr}</span> : null}
            {d.inpe ? <span className="tabular text-small text-ink-muted">INPE {d.inpe}</span> : null}
          </div>
          <div className="grid gap-0.5">
            <span className="text-caption font-semibold uppercase text-ink-muted">{t('prescriptions.patient')}</span>
            <span className="font-semibold text-ink" dir="auto">{patientName}</span>
            {p.date_of_birth ? <span className="text-small text-ink-muted">{t('prescriptions.bornOn', { date: formatLocalDay(locale, p.date_of_birth) })}</span> : null}
            <span className="tabular text-small text-ink-muted">{t('patientDetail.file', { fileNumber: p.file_number })}</span>
          </div>
        </section>

        <ol className="grid gap-4">
          {items.map((i) => (
            <li key={i.position} className="grid gap-0.5 border-b border-line pb-3 last:border-b-0">
              <span className="text-heading font-semibold text-ink" dir="auto">{i.position}. {[i.name, i.strength, i.form].filter(Boolean).join(' · ')}</span>
              {i.dosage || i.frequency ? <span dir="auto">{t('prescriptions.posology')} : {[i.dosage, i.frequency].filter(Boolean).join(', ')}</span> : null}
              {i.duration ? <span dir="auto">{t('prescriptions.duration')} : {i.duration}</span> : null}
              {i.instructions ? <span className="text-small text-ink-muted" dir="auto">{i.instructions}</span> : null}
            </li>
          ))}
        </ol>

        {rx.instructions ? (
          <section className="grid gap-1 border-t border-line pt-3">
            <h2 className="text-caption font-semibold uppercase text-ink-muted">{t('prescriptions.instructions')}</h2>
            <p className="whitespace-pre-wrap" dir="auto">{rx.instructions}</p>
          </section>
        ) : null}

        <footer className="grid gap-3 pt-4">
          <div className="ms-auto grid h-24 w-64 content-start rounded border border-line p-2 text-caption font-semibold text-ink-muted">{t('prescriptions.signatureBox')}</div>
          <p className="text-caption text-ink-muted">{t('prescriptions.notLegalSignature')}</p>
          {rx.content_hash ? <p dir="ltr" className="break-all text-[0.65rem] text-ink-muted">SHA-256 · {rx.content_hash.slice(0, 32)}…</p> : null}
        </footer>
      </article>
    </main>
  );
}
