'use client';

import { Archive, FileDown, GitBranchPlus, Printer, Ban } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

import { Link, useRouter } from '@/i18n/navigation';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { Field } from '@/shared/ui/field';
import { Textarea } from '@/shared/ui/form-controls';
import { InlineAlert } from '@/shared/ui/states';
import { useToast } from '@/shared/ui/toast';

import { archivePrescription, cancelPrescription, correctPrescription, createDocumentLink } from '../actions';

/** Opens the PDF through a fresh signed link (valid two minutes, made for the signed-in person). */
export function DownloadButton({ prescriptionId }: { prescriptionId: string }) {
  const t = useTranslations('prescriptions');
  const te = useTranslations('errors');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <span className="grid gap-2">
      <Button
        variant="primary"
        loading={pending}
        onClick={() => startTransition(async () => {
          const link = await createDocumentLink(prescriptionId);
          if (!link.ok) return setError(te(link.code));
          setError(null);
          window.open(link.data.path, '_blank', 'noopener');
        })}
      >
        <FileDown aria-hidden />{t('downloadPdf')}
      </Button>
      {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
    </span>
  );
}

/** The browser's print page (every script, Arabic included), outside the workspace shell. */
export function PrintLink({ slug, prescriptionId }: { slug: string; prescriptionId: string }) {
  const t = useTranslations('prescriptions');
  return (
    <Button asChild variant="secondary">
      <Link href={`/print/${slug}/prescriptions/${prescriptionId}`} target="_blank"><Printer aria-hidden />{t('printPage')}</Link>
    </Button>
  );
}

export function CancelButton({ prescriptionId, signed }: { prescriptionId: string; signed: boolean }) {
  const t = useTranslations('prescriptions');
  const te = useTranslations('errors');
  const router = useRouter();
  const toast = useToast();
  const [reason, setReason] = useState('');
  return (
    <ConfirmDialog
      trigger={<Button variant="danger-outline"><Ban aria-hidden />{signed ? t('cancel') : t('discard')}</Button>}
      title={signed ? t('cancelTitle') : t('discardTitle')}
      description={signed ? t('cancelBody') : t('discardBody')}
      confirmLabel={signed ? t('cancel') : t('discard')}
      cancelLabel={t('keep')}
      tone="danger"
      confirmDisabled={reason.trim().length < 3}
      onOpenChange={(open) => { if (open) setReason(''); }}
      onConfirm={async () => {
        const result = await cancelPrescription(prescriptionId, reason);
        if (!result.ok) return te(result.code);
        toast({ tone: 'success', title: t('cancelled') });
        router.refresh();
      }}
    >
      <Field id={`cancel-${prescriptionId}`} label={t('cancelReason')} hint={t('cancelReasonHint')} required>
        <Textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </ConfirmDialog>
  );
}

/** Starts a correction: a new draft, next version; the signed prescription stays valid until the correction is signed. */
export function CorrectButton({ slug, patientId, prescriptionId }: { slug: string; patientId: string; prescriptionId: string }) {
  const t = useTranslations('prescriptions');
  const te = useTranslations('errors');
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <span className="grid gap-2">
      <Button
        variant="secondary"
        loading={pending}
        onClick={() => startTransition(async () => {
          const result = await correctPrescription(prescriptionId);
          if (!result.ok) return setError(te(result.code));
          router.push(`/w/${slug}/patients/${patientId}/prescriptions/${result.data.id}`);
        })}
      >
        <GitBranchPlus aria-hidden />{t('correct')}
      </Button>
      {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
    </span>
  );
}

export function ArchiveButton({ prescriptionId }: { prescriptionId: string }) {
  const t = useTranslations('prescriptions');
  const te = useTranslations('errors');
  const router = useRouter();
  const toast = useToast();
  return (
    <ConfirmDialog
      trigger={<Button variant="ghost"><Archive aria-hidden />{t('archive')}</Button>}
      title={t('archiveTitle')}
      description={t('archiveBody')}
      confirmLabel={t('archive')}
      cancelLabel={t('keep')}
      onConfirm={async () => {
        const result = await archivePrescription(prescriptionId);
        if (!result.ok) return te(result.code);
        toast({ tone: 'success', title: t('archived') });
        router.refresh();
      }}
    />
  );
}
