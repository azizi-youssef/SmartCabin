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

import { openSupportTicket } from '../actions';
import { BODY_MAX, SUBJECT_MAX, SUBJECT_MIN, TICKET_CATEGORIES } from '../domain';

/** Opens a ticket to the SmartCabin team. The form says, before anything is typed, that no patient data belongs here. */
export function NewTicketDialog({ clinicSlug }: { clinicSlug: string }) {
  const t = useTranslations();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<string>('technical');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const invalid = subject.trim().length < SUBJECT_MIN || body.trim().length === 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (next) {
          setSubject(''); setCategory('technical'); setBody(''); setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="primary"><Plus aria-hidden />{t('support.newTicket')}</Button>
      </DialogTrigger>
      <DialogContent
        title={t('support.newTicket')}
        description={t('support.newTicketHint')}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>{t('common.cancel')}</Button>
            <Button
              variant="primary"
              loading={pending}
              disabled={invalid}
              onClick={() => startTransition(async () => {
                const result = await openSupportTicket(clinicSlug, { subject, category: category as (typeof TICKET_CATEGORIES)[number], body });
                if (!result.ok) return setError(t(`errors.${result.code}`));
                toast({ tone: 'success', title: t('support.opened') });
                setOpen(false);
                router.push(`/w/${clinicSlug}/support/${result.data.id}`);
              })}
            >
              {t('support.send')}
            </Button>
          </>
        }
      >
        <InlineAlert tone="warning">{t('support.noPatientData')}</InlineAlert>
        <div className="grid gap-3">
          <Field id="ticket-subject" label={t('support.subject')} required>
            <Input value={subject} maxLength={SUBJECT_MAX} onChange={(e) => setSubject(e.target.value)} />
          </Field>
          <Field id="ticket-category" label={t('support.category')} required>
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              {TICKET_CATEGORIES.map((c) => <option key={c} value={c}>{t(`support.categories.${c}`)}</option>)}
            </Select>
          </Field>
          <Field id="ticket-body" label={t('support.message')} required>
            <Textarea rows={5} maxLength={BODY_MAX} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
        </div>
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      </DialogContent>
    </Dialog>
  );
}
