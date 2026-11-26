'use client';

import { Undo2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { useRouter } from '@/i18n/navigation';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { Field } from '@/shared/ui/field';
import { Input, Textarea } from '@/shared/ui/form-controls';
import { useToast } from '@/shared/ui/toast';

import { refundSubscriptionPayment } from '../actions';

/**
 * Refund of a payment, whole or in part, with a reason. A refund is a new, separate line: the
 * payment itself is never changed. `refundable` is what the payment still allows (the database checks).
 */
export function RefundDialog({ paymentId, clinicName, refundable }: { paymentId: string; clinicName: string; refundable: string }) {
  const t = useTranslations();
  const router = useRouter();
  const toast = useToast();
  const [amount, setAmount] = useState(refundable);
  const [reason, setReason] = useState('');
  const valid = /^\d{1,7}([.,]\d{1,2})?$/.test(amount.trim()) && Number(amount.replace(',', '.')) > 0 && reason.trim().length >= 3;

  return (
    <ConfirmDialog
      trigger={
        <Button size="sm" variant="ghost" aria-label={t('platformFinance.refundOf', { name: clinicName })}>
          <Undo2 aria-hidden />
          {t('platformFinance.refund')}
        </Button>
      }
      title={t('platformFinance.refundTitle', { name: clinicName })}
      description={t('platformFinance.refundBody', { amount: refundable })}
      confirmLabel={t('platformFinance.refundConfirm')}
      cancelLabel={t('common.cancel')}
      tone="danger"
      confirmDisabled={!valid}
      onConfirm={async () => {
        const result = await refundSubscriptionPayment({ paymentId, amount: amount.trim(), reason });
        if (!result.ok) return t(`errors.${result.code}`);
        toast({ tone: 'success', title: t('platformFinance.refunded') });
        router.refresh();
      }}
    >
      <div className="grid gap-3">
        <Field id={`refund-amount-${paymentId}`} label={t('platformFinance.refundAmount')} required>
          <Input dir="ltr" inputMode="decimal" className="tabular" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field id={`refund-reason-${paymentId}`} label={t('platformFinance.refundReason')} hint={t('platformFinance.reasonHint')} required>
          <Textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </ConfirmDialog>
  );
}
