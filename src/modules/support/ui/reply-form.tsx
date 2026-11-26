'use client';

import { Send } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

import { useRouter } from '@/i18n/navigation';
import { Button } from '@/shared/ui/button';
import { Checkbox, Label, Textarea } from '@/shared/ui/form-controls';
import { InlineAlert } from '@/shared/ui/states';
import { useToast } from '@/shared/ui/toast';

import { platformSupportReply, replyToSupportTicket } from '../actions';
import { BODY_MAX } from '../domain';

/**
 * Answer on a ticket. The clinic's form is a plain reply; the platform's offers "internal note",
 * which the clinic never sees (the database enforces it, this only chooses).
 */
export function ReplyForm({ ticketId, mode }: { ticketId: string; mode: 'clinic' | 'platform' }) {
  const t = useTranslations('support');
  const te = useTranslations('errors');
  const router = useRouter();
  const toast = useToast();
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const id = `reply-${ticketId}`;

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = mode === 'clinic' ? await replyToSupportTicket(ticketId, body) : await platformSupportReply(ticketId, body, internal);
          if (!result.ok) return setError(te(result.code));
          setBody('');
          setError(null);
          toast({ tone: 'success', title: internal ? t('noteAdded') : t('replySent') });
          router.refresh();
        });
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor={id}>{mode === 'platform' && internal ? t('internalNote') : t('yourReply')}</Label>
        <Textarea id={id} rows={4} maxLength={BODY_MAX} value={body} onChange={(e) => setBody(e.target.value)} aria-describedby={`${id}-hint`} />
        <p id={`${id}-hint`} className="text-caption text-ink-subtle">{mode === 'clinic' ? t('noPatientData') : internal ? t('internalHint') : t('publicHint')}</p>
      </div>
      {mode === 'platform' ? (
        <Checkbox checked={internal} onChange={(e) => setInternal(e.target.checked)} label={t('markInternal')} />
      ) : null}
      {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      <div>
        <Button type="submit" variant="primary" loading={pending} disabled={body.trim().length === 0}>
          <Send aria-hidden />
          {mode === 'platform' && internal ? t('addNote') : t('send')}
        </Button>
      </div>
    </form>
  );
}
