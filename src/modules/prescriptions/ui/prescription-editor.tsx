'use client';

import { FileSignature, Plus, Save, Trash2, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

import { useRouter } from '@/i18n/navigation';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { Field } from '@/shared/ui/field';
import { Input, Textarea } from '@/shared/ui/form-controls';
import { InlineAlert } from '@/shared/ui/states';
import { useToast } from '@/shared/ui/toast';

import { createPrescriptionDraft, signPrescription, updatePrescriptionDraft } from '../actions';
import {
  EMPTY_ITEM, FORM_SUGGESTIONS, hasUnsupportedText, LIMITS, MAX_ITEMS, missingForSigning, type DraftInput, type PrescriptionItemInput, type RequiredField,
} from '../domain';

/**
 * The prescription form: the doctor types every line. Nothing is suggested or completed (the list of
 * pharmaceutical forms is a convenience for typing, not a catalog of medications). "Enregistrer" keeps a
 * draft; "Signer" saves, then signs after a confirmation that states who is responsible.
 */
export function PrescriptionEditor({ slug, patientId, patientName, prescriptionId, version, initial }: {
  slug: string;
  patientId: string;
  patientName: string;
  /** Null: nothing is saved yet. */
  prescriptionId: string | null;
  version: number;
  initial: DraftInput;
}) {
  const t = useTranslations('prescriptions');
  const te = useTranslations('errors');
  const router = useRouter();
  const toast = useToast();
  const [items, setItems] = useState<PrescriptionItemInput[]>(initial.items.length > 0 ? initial.items : [{ ...EMPTY_ITEM }]);
  const [instructions, setInstructions] = useState(initial.instructions);
  const [error, setError] = useState<string | null>(null);
  const [showMissing, setShowMissing] = useState(false);
  const [pending, startTransition] = useTransition();

  const draft = (): DraftInput => ({ instructions, items });
  const missing = missingForSigning(items);
  const missingFor = (index: number): RequiredField[] => (showMissing ? (missing.lines.find((l) => l.index === index)?.fields ?? []) : []);
  const filledIndex = (i: number) => items.slice(0, i).filter((x) => x.name.trim() !== '').length;
  const lossy = hasUnsupportedText(draft());
  const base = `/w/${slug}/patients/${patientId}/prescriptions`;

  function setItem(index: number, patch: Partial<PrescriptionItemInput>) {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  /** Saves the current form, creating the draft the first time. Returns its id, or an error message. */
  async function save(): Promise<{ id: string } | { error: string }> {
    if (prescriptionId) {
      const result = await updatePrescriptionDraft(prescriptionId, draft());
      return result.ok ? { id: prescriptionId } : { error: te(result.code) };
    }
    const result = await createPrescriptionDraft(patientId, draft());
    return result.ok ? { id: result.data.id } : { error: te(result.code) };
  }

  return (
    <div className="grid gap-6">
      <InlineAlert tone="info" title={t('responsibilityTitle')}>{t('responsibility', { patient: patientName })}</InlineAlert>
      {version > 1 ? <InlineAlert tone="warning">{t('correctionNotice', { version })}</InlineAlert> : null}
      {lossy ? (
        <InlineAlert tone="warning" title={t('latinTitle')}>{t('latinBody')}</InlineAlert>
      ) : null}

      <ol className="grid gap-4" aria-label={t('itemsTitle')}>
        {items.map((item, index) => {
          const lineLacks = item.name.trim() === '' ? [] : missingFor(filledIndex(index));
          return (
            <li key={index} className="grid gap-3 rounded-lg border border-line bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-heading font-semibold text-ink">{t('itemLabel', { number: index + 1 })}</h3>
                {items.length > 1 ? (
                  <Button size="sm" variant="ghost" aria-label={t('removeItem', { number: index + 1 })} onClick={() => setItems((c) => c.filter((_, i) => i !== index))}>
                    <Trash2 aria-hidden />{t('remove')}
                  </Button>
                ) : null}
              </div>
              <div className="grid gap-3 md:grid-cols-6">
                <Field id={`rx-name-${index}`} label={t('name')} required className="md:col-span-3">
                  <Input value={item.name} maxLength={LIMITS.name} onChange={(e) => setItem(index, { name: e.target.value })} />
                </Field>
                <Field id={`rx-strength-${index}`} label={t('strength')} hint={t('strengthHint')} className="md:col-span-1">
                  <Input dir="ltr" value={item.strength} maxLength={LIMITS.strength} onChange={(e) => setItem(index, { strength: e.target.value })} />
                </Field>
                <Field id={`rx-form-${index}`} label={t('form')} className="md:col-span-2">
                  <Input list="rx-forms" value={item.form} maxLength={LIMITS.form} onChange={(e) => setItem(index, { form: e.target.value })} />
                </Field>
                <Field id={`rx-dosage-${index}`} label={t('dosage')} hint={t('dosageHint')} required error={lineLacks.includes('dosage') ? t('required') : undefined} className="md:col-span-2">
                  <Input value={item.dosage} maxLength={LIMITS.dosage} onChange={(e) => setItem(index, { dosage: e.target.value })} />
                </Field>
                <Field id={`rx-frequency-${index}`} label={t('frequency')} hint={t('frequencyHint')} required error={lineLacks.includes('frequency') ? t('required') : undefined} className="md:col-span-2">
                  <Input value={item.frequency} maxLength={LIMITS.frequency} onChange={(e) => setItem(index, { frequency: e.target.value })} />
                </Field>
                <Field id={`rx-duration-${index}`} label={t('duration')} hint={t('durationHint')} required error={lineLacks.includes('duration') ? t('required') : undefined} className="md:col-span-2">
                  <Input value={item.duration} maxLength={LIMITS.duration} onChange={(e) => setItem(index, { duration: e.target.value })} />
                </Field>
                <Field id={`rx-instructions-${index}`} label={t('itemInstructions')} className="md:col-span-6">
                  <Input value={item.instructions} maxLength={LIMITS.itemInstructions} onChange={(e) => setItem(index, { instructions: e.target.value })} />
                </Field>
              </div>
            </li>
          );
        })}
      </ol>
      <datalist id="rx-forms">{FORM_SUGGESTIONS.map((f) => <option key={f} value={f} />)}</datalist>
      <div>
        <Button variant="secondary" disabled={items.length >= MAX_ITEMS} onClick={() => setItems((c) => [...c, { ...EMPTY_ITEM }])}>
          <Plus aria-hidden />{t('addItem')}
        </Button>
      </div>

      <Field id="rx-instructions" label={t('instructions')} hint={t('instructionsHint')}>
        <Textarea rows={3} maxLength={LIMITS.instructions} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
      </Field>

      {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      {showMissing && (missing.empty || missing.lines.length > 0) ? (
        <InlineAlert tone="warning" title={t('incompleteTitle')}>{missing.empty ? t('needOneItem') : t('needFields')}</InlineAlert>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          loading={pending}
          onClick={() => startTransition(async () => {
            const saved = await save();
            if ('error' in saved) return setError(saved.error);
            setError(null);
            toast({ tone: 'success', title: t('draftSaved') });
            if (!prescriptionId) router.replace(`${base}/${saved.id}`);
            else router.refresh();
          })}
        >
          <Save aria-hidden />{t('saveDraft')}
        </Button>
        <ConfirmDialog
          trigger={
            <Button
              variant="primary"
              disabled={pending}
              onClick={(event) => {
                if (missing.empty || missing.lines.length > 0) {
                  // Show what is missing instead of opening the confirmation.
                  event.preventDefault();
                  event.stopPropagation();
                  setShowMissing(true);
                }
              }}
            >
              <FileSignature aria-hidden />{t('sign')}
            </Button>
          }
          title={t('signTitle')}
          description={t('signBody', { patient: patientName })}
          confirmLabel={t('signConfirm')}
          cancelLabel={t('review')}
          onConfirm={async () => {
            const saved = await save();
            if ('error' in saved) return saved.error;
            const signed = await signPrescription(saved.id);
            if (!signed.ok) return te(signed.code);
            toast({ tone: 'success', title: t('signed', { number: signed.data.number ?? '' }) });
            router.replace(`${base}/${saved.id}`);
          }}
        />
        {lossy ? <span className="flex items-center gap-1 text-caption text-warning"><TriangleAlert aria-hidden className="size-3.5" />{t('latinShort')}</span> : null}
      </div>
    </div>
  );
}
