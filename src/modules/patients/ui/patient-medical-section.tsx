'use client';

import { AlertOctagon, FileText, Heart, Plus, Stethoscope, User } from 'lucide-react';
import { useLocale } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import type { BloodGroup, ConsultationNoteInput, MedicalHistoryInput, PatientMedicalFile } from '../medical-schemas';
import { addPatientConsultationNote, savePatientMedicalHistory } from '../actions';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent } from '@/shared/ui/dialog';
import { Field } from '@/shared/ui/field';
import { Input, Select, Textarea } from '@/shared/ui/form-controls';
import { InlineAlert } from '@/shared/ui/states';

interface MedicalSectionProps {
  clinicSlug: string;
  patientId: string;
  medicalFile: PatientMedicalFile;
  canEdit: boolean;
  doctors: Array<{ id: string; name: string }>;
}

export function PatientMedicalSection({ clinicSlug, patientId, medicalFile, canEdit, doctors }: MedicalSectionProps) {
  const locale = useLocale();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [consultationOpen, setConsultationOpen] = useState(false);

  const history = medicalFile.history;
  const consultations = medicalFile.consultations;

  const hasAllergies = Boolean(history?.allergies?.trim());

  return (
    <div className="grid gap-6">
      {/* Alert Banner for Allergies & Critical Conditions */}
      <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <div className="flex items-center gap-2">
            <Heart className="size-5 text-accent" />
            <h3 className="text-body font-semibold text-ink">
              {locale === 'ar' ? 'السجل الطبي والملاحظات السريرية' : 'Dossier Médical & Antécédents'}
            </h3>
          </div>
          {canEdit ? (
            <Button size="sm" variant="secondary" onClick={() => setHistoryOpen(true)}>
              {locale === 'ar' ? 'تعديل السجل' : 'Modifier les antécédents'}
            </Button>
          ) : null}
        </div>

        {/* Quick Medical Badges */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-line/60 bg-surface-muted/40 p-3">
            <span className="text-caption text-ink-muted">{locale === 'ar' ? 'فصيلة الدم' : 'Groupe sanguin'}</span>
            <p className="mt-1 font-semibold text-ink tabular">{history?.blood_group && history.blood_group !== 'unknown' ? history.blood_group : '—'}</p>
          </div>

          <div className="rounded-lg border border-line/60 bg-surface-muted/40 p-3">
            <div className="flex items-center gap-1.5 text-caption text-ink-muted">
              {hasAllergies ? <AlertOctagon className="size-3.5 text-danger" /> : null}
              <span>{locale === 'ar' ? 'الحساسية' : 'Allergies'}</span>
            </div>
            <p className={`mt-1 text-small font-medium ${hasAllergies ? 'text-danger font-semibold' : 'text-ink'}`}>
              {history?.allergies || (locale === 'ar' ? 'لا توجد' : 'Aucune signalée')}
            </p>
          </div>

          <div className="rounded-lg border border-line/60 bg-surface-muted/40 p-3">
            <span className="text-caption text-ink-muted">{locale === 'ar' ? 'الأمراض المزمنة' : 'Maladies chroniques'}</span>
            <p className="mt-1 text-small text-ink">{history?.chronic_conditions || '—'}</p>
          </div>

          <div className="rounded-lg border border-line/60 bg-surface-muted/40 p-3">
            <span className="text-caption text-ink-muted">{locale === 'ar' ? 'العلاج الحالي' : 'Traitements en cours'}</span>
            <p className="mt-1 text-small text-ink">{history?.current_medication || '—'}</p>
          </div>
        </div>

        {/* Additional History Details */}
        {(history?.surgical_history || history?.family_history) ? (
          <div className="mt-4 grid gap-3 border-t border-line/50 pt-3 text-small sm:grid-cols-2">
            {history.surgical_history ? (
              <div>
                <span className="font-medium text-ink-muted">{locale === 'ar' ? 'سوابق جراحية: ' : 'Antécédents chirurgicaux : '}</span>
                <span className="text-ink">{history.surgical_history}</span>
              </div>
            ) : null}
            {history.family_history ? (
              <div>
                <span className="font-medium text-ink-muted">{locale === 'ar' ? 'سوابق عائلية: ' : 'Antécédents familiaux : '}</span>
                <span className="text-ink">{history.family_history}</span>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Consultations History Timeline */}
      <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <div className="flex items-center gap-2">
            <Stethoscope className="size-5 text-accent" />
            <h3 className="text-body font-semibold text-ink">
              {locale === 'ar' ? 'سجل الاستشارات الطبية' : 'Historique des Consultations'}
            </h3>
            <Badge tone="neutral" className="tabular">{consultations.length}</Badge>
          </div>
          {canEdit && doctors.length > 0 ? (
            <Button size="sm" variant="primary" onClick={() => setConsultationOpen(true)}>
              <Plus className="me-1.5 size-3.5" />
              {locale === 'ar' ? 'إضافة استشارة' : 'Nouvelle consultation'}
            </Button>
          ) : null}
        </div>

        {consultations.length === 0 ? (
          <p className="py-8 text-center text-small text-ink-muted">
            {locale === 'ar' ? 'لم يتم تسجيل أي استشارة طبية بعد.' : 'Aucune consultation enregistrée pour ce patient.'}
          </p>
        ) : (
          <div className="mt-4 divide-y divide-line/60">
            {consultations.map((c) => (
              <div key={c.id} className="py-4 first:pt-1 last:pb-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-ink">{c.chief_complaint}</span>
                    <Badge tone="success">
                      <User className="me-1 size-3" />
                      {locale === 'ar' && c.doctor_name_ar ? c.doctor_name_ar : c.doctor_name}
                    </Badge>
                  </div>
                  <span className="text-caption text-ink-muted tabular">
                    {new Date(c.consultation_date).toLocaleDateString(locale === 'ar' ? 'ar-MA' : 'fr-FR', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                {c.clinical_examination ? (
                  <p className="mt-2 text-small text-ink-muted">
                    <strong className="text-ink font-medium">{locale === 'ar' ? 'الفحص السريري: ' : 'Examen clinique : '}</strong>
                    {c.clinical_examination}
                  </p>
                ) : null}

                {c.diagnosis ? (
                  <p className="mt-1.5 text-small text-ink-muted">
                    <strong className="text-ink font-medium">{locale === 'ar' ? 'التشخيص: ' : 'Diagnostic : '}</strong>
                    <span className="font-semibold text-ink">{c.diagnosis}</span>
                  </p>
                ) : null}

                {c.prescription ? (
                  <div className="mt-2.5 rounded-lg border border-accent/20 bg-accent/5 p-3 text-small">
                    <div className="flex items-center gap-1.5 font-semibold text-accent">
                      <FileText className="size-4" />
                      <span>{locale === 'ar' ? 'الوصفة الطبية / العلاج:' : 'Ordonnance / Traitement prescrit :'}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap font-mono text-caption text-ink">{c.prescription}</p>
                  </div>
                ) : null}

                {c.recommendations ? (
                  <p className="mt-2 text-caption text-ink-muted italic">
                    <strong>{locale === 'ar' ? 'توجيهات ومتابعة: ' : 'Recommandations & Suivi : '}</strong>
                    {c.recommendations}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit History Dialog */}
      <EditHistoryModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        clinicSlug={clinicSlug}
        patientId={patientId}
        initialData={history}
        locale={locale}
      />

      {/* Add Consultation Dialog */}
      <AddConsultationModal
        open={consultationOpen}
        onClose={() => setConsultationOpen(false)}
        clinicSlug={clinicSlug}
        patientId={patientId}
        doctors={doctors}
        locale={locale}
      />
    </div>
  );
}

function EditHistoryModal({
  open,
  onClose,
  clinicSlug,
  patientId,
  initialData,
  locale,
}: {
  open: boolean;
  onClose: () => void;
  clinicSlug: string;
  patientId: string;
  initialData: PatientMedicalFile['history'];
  locale: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<MedicalHistoryInput>({
    bloodGroup: initialData?.blood_group || 'unknown',
    allergies: initialData?.allergies || '',
    chronicConditions: initialData?.chronic_conditions || '',
    surgicalHistory: initialData?.surgical_history || '',
    familyHistory: initialData?.family_history || '',
    currentMedication: initialData?.current_medication || '',
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await savePatientMedicalHistory(clinicSlug, patientId, form);
      if (res.ok) {
        onClose();
        router.refresh();
      } else {
        setError(res.code);
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        title={locale === 'ar' ? 'تعديل السجل الطبي' : 'Modifier les antécédents médicaux'}
        closeLabel={locale === 'ar' ? 'إغلاق' : 'Fermer'}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>{locale === 'ar' ? 'إلغاء' : 'Annuler'}</Button>
            <Button variant="primary" type="submit" form="medical-history-form" loading={pending}>{locale === 'ar' ? 'حفظ' : 'Enregistrer'}</Button>
          </div>
        }
      >
        <form id="medical-history-form" onSubmit={handleSubmit} className="grid gap-4">
          {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}

          <Field id="bloodGroup" label={locale === 'ar' ? 'فصيلة الدم' : 'Groupe sanguin'}>
            <Select
              id="bloodGroup"
              value={form.bloodGroup}
              onChange={(e) => setForm((prev) => ({ ...prev, bloodGroup: e.target.value as BloodGroup }))}
            >
              <option value="unknown">{locale === 'ar' ? 'غير محدد' : 'Non déterminé'}</option>
              <option value="A+">A+</option>
              <option value="A-">A-</option>
              <option value="B+">B+</option>
              <option value="B-">B-</option>
              <option value="AB+">AB+</option>
              <option value="AB-">AB-</option>
              <option value="O+">O+</option>
              <option value="O-">O-</option>
            </Select>
          </Field>

          <Field id="allergies" label={locale === 'ar' ? 'الحساسية (أدوية، أطعمة...)' : 'Allergies connues'}>
            <Input
              id="allergies"
              placeholder={locale === 'ar' ? 'بنسلين، أسبيرين...' : 'Ex: Pénicilline, AINS, Pollen...'}
              value={form.allergies}
              onChange={(e) => setForm((prev) => ({ ...prev, allergies: e.target.value }))}
            />
          </Field>

          <Field id="chronicConditions" label={locale === 'ar' ? 'الأمراض المزمنة' : 'Maladies chroniques'}>
            <Input
              id="chronicConditions"
              placeholder={locale === 'ar' ? 'سكري، ضغط دم مرتفع...' : 'Ex: HTA, Diabète type 2, Asthme...'}
              value={form.chronicConditions}
              onChange={(e) => setForm((prev) => ({ ...prev, chronicConditions: e.target.value }))}
            />
          </Field>

          <Field id="currentMedication" label={locale === 'ar' ? 'العلاج الدائم' : 'Traitements actuels'}>
            <Input
              id="currentMedication"
              value={form.currentMedication}
              onChange={(e) => setForm((prev) => ({ ...prev, currentMedication: e.target.value }))}
            />
          </Field>

          <Field id="surgicalHistory" label={locale === 'ar' ? 'سوابق جراحية' : 'Antécédents chirurgicaux'}>
            <Textarea
              id="surgicalHistory"
              rows={2}
              value={form.surgicalHistory}
              onChange={(e) => setForm((prev) => ({ ...prev, surgicalHistory: e.target.value }))}
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddConsultationModal({
  open,
  onClose,
  clinicSlug,
  patientId,
  doctors,
  locale,
}: {
  open: boolean;
  onClose: () => void;
  clinicSlug: string;
  patientId: string;
  doctors: Array<{ id: string; name: string }>;
  locale: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<ConsultationNoteInput>({
    doctorId: doctors[0]?.id || '',
    chiefComplaint: '',
    clinicalExamination: '',
    diagnosis: '',
    prescription: '',
    recommendations: '',
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.chiefComplaint.trim() || !form.doctorId) return;
    setError(null);
    startTransition(async () => {
      const res = await addPatientConsultationNote(clinicSlug, patientId, form);
      if (res.ok) {
        onClose();
        router.refresh();
      } else {
        setError(res.code);
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        title={locale === 'ar' ? 'إضافة استشارة طبية جديدة' : 'Nouvelle note de consultation'}
        closeLabel={locale === 'ar' ? 'إغلاق' : 'Fermer'}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>{locale === 'ar' ? 'إلغاء' : 'Annuler'}</Button>
            <Button variant="primary" type="submit" form="new-consultation-form" loading={pending}>{locale === 'ar' ? 'إضافة' : 'Enregistrer la consultation'}</Button>
          </div>
        }
      >
        <form id="new-consultation-form" onSubmit={handleSubmit} className="grid gap-4">
          {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}

          <Field id="doctorId" label={locale === 'ar' ? 'الطبيب المعالج' : 'Médecin traitant'} required>
            <Select
              id="doctorId"
              value={form.doctorId}
              onChange={(e) => setForm((prev) => ({ ...prev, doctorId: e.target.value }))}
            >
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </Select>
          </Field>

          <Field id="chiefComplaint" label={locale === 'ar' ? 'سبب الاستشارة / الأعراض' : 'Motif de consultation'} required>
            <Input
              id="chiefComplaint"
              placeholder={locale === 'ar' ? 'حمى، آلام بالرأس...' : 'Ex: Céphalées persistantes, fièvre...'}
              value={form.chiefComplaint}
              onChange={(e) => setForm((prev) => ({ ...prev, chiefComplaint: e.target.value }))}
            />
          </Field>

          <Field id="clinicalExamination" label={locale === 'ar' ? 'الفحص السريري والملاحظات' : 'Examen clinique & Constantes'}>
            <Textarea
              id="clinicalExamination"
              rows={2}
              placeholder={locale === 'ar' ? 'ضغط الدم: 12/8، النبض...' : 'Ex: TA: 120/80 mmHg, Auscultation pulmonaire normale...'}
              value={form.clinicalExamination}
              onChange={(e) => setForm((prev) => ({ ...prev, clinicalExamination: e.target.value }))}
            />
          </Field>

          <Field id="diagnosis" label={locale === 'ar' ? 'التشخيص الطبي' : 'Diagnostic'}>
            <Input
              id="diagnosis"
              value={form.diagnosis}
              onChange={(e) => setForm((prev) => ({ ...prev, diagnosis: e.target.value }))}
            />
          </Field>

          <Field id="prescription" label={locale === 'ar' ? 'الوصفة الطبية (الأدوية والجرعات)' : 'Prescription / Ordonnance'}>
            <Textarea
              id="prescription"
              rows={3}
              placeholder={locale === 'ar' ? '1. باراسيتامول 1غ (قرص 3 مرات يوميا)...' : '1. Paracétamol 1g : 1 cp 3x/jour pendant 5 jours\n2. ...'}
              value={form.prescription}
              onChange={(e) => setForm((prev) => ({ ...prev, prescription: e.target.value }))}
            />
          </Field>

          <Field id="recommendations" label={locale === 'ar' ? 'إرشادات ومتابعة' : 'Consignes & Suivi'}>
            <Input
              id="recommendations"
              placeholder={locale === 'ar' ? 'مراقبة بعد 7 أيام...' : 'Ex: Contrôle dans 7 jours si persistance...'}
              value={form.recommendations}
              onChange={(e) => setForm((prev) => ({ ...prev, recommendations: e.target.value }))}
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
