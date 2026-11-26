'use client';

import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

import { useRouter } from '@/i18n/navigation';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/shared/ui/dialog';
import { Field } from '@/shared/ui/field';
import { Input, Select, Textarea } from '@/shared/ui/form-controls';
import { InlineAlert } from '@/shared/ui/states';
import { useToast } from '@/shared/ui/toast';

import { recordSubscriptionPayment } from '../actions';
import { PAYMENT_METHODS } from '../finance-filters';

export interface PaymentClinicOption {
  id: string;
  name: string;
  city: string;
}

/** Local date (Africa/Casablanca) as YYYY-MM-DD: the default of "paid on". */
function todayInCasablanca(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca' }).format(new Date());
}

/**
 * Records a payment received from a clinic. "Paid until" is optional: given, the subscription is
 * active until that date (included) in the same database call. Nothing here stores a card or a
 * bank account number, only a free reference (transfer number, cheque number).
 */
export function PaymentDialog({ clinics }: { clinics: PaymentClinicOption[] }) {
  const t = useTranslations();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [clinicId, setClinicId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<string>('bank_transfer');
  const [paidOn, setPaidOn] = useState(todayInCasablanca);
  const [paidUntil, setPaidUntil] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const invalid = clinicId === '' || !/^\d{1,7}([.,]\d{1,2})?$/.test(amount.trim()) || Number(amount.replace(',', '.')) <= 0 || paidOn === '';

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (next) {
          setClinicId(''); setAmount(''); setMethod('bank_transfer'); setPaidOn(todayInCasablanca()); setPaidUntil(''); setReference(''); setNote(''); setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="primary"><Plus aria-hidden />{t('platformFinance.record')}</Button>
      </DialogTrigger>
      <DialogContent
        title={t('platformFinance.recordTitle')}
        description={t('platformFinance.recordHint')}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>{t('common.cancel')}</Button>
            <Button
              variant="primary"
              loading={pending}
              disabled={invalid}
              onClick={() => startTransition(async () => {
                const result = await recordSubscriptionPayment({ clinicId, amount: amount.trim(), method, paidOn, reference, note, paidUntil });
                if (!result.ok) return setError(result.code === 'DUPLICATE' ? t('platformFinance.duplicateReference') : t(`errors.${result.code}`));
                toast({ tone: 'success', title: t('platformFinance.recorded') });
                setOpen(false);
                router.refresh();
              })}
            >
              {t('platformFinance.recordConfirm')}
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="pay-clinic" label={t('columns.clinic')} required className="sm:col-span-2">
            <Select value={clinicId} onChange={(e) => setClinicId(e.target.value)}>
              <option value="">{t('platformFinance.chooseClinic')}</option>
              {clinics.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.city}</option>)}
            </Select>
          </Field>
          <Field id="pay-amount" label={t('platformFinance.amount')} required>
            <Input dir="ltr" inputMode="decimal" className="tabular" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field id="pay-method" label={t('platformFinance.method')} required>
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{t(`platformFinance.methods.${m}`)}</option>)}
            </Select>
          </Field>
          <Field id="pay-date" label={t('platformFinance.paidOn')} required>
            <Input type="date" dir="ltr" className="tabular" value={paidOn} max={todayInCasablanca()} onChange={(e) => setPaidOn(e.target.value)} />
          </Field>
          <Field id="pay-until" label={t('platformFinance.paidUntil')} hint={t('platformFinance.paidUntilHint')}>
            <Input type="date" dir="ltr" className="tabular" value={paidUntil} min={paidOn || undefined} onChange={(e) => setPaidUntil(e.target.value)} />
          </Field>
          <Field id="pay-ref" label={t('platformFinance.reference')} hint={t('platformFinance.referenceHint')} className="sm:col-span-2">
            <Input dir="ltr" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <Field id="pay-note" label={t('platformFinance.note')} className="sm:col-span-2">
            <Textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      </DialogContent>
    </Dialog>
  );
}
