'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

import { useRouter } from '@/i18n/navigation';
import { Button } from '@/shared/ui/button';
import { Field } from '@/shared/ui/field';
import { Select } from '@/shared/ui/form-controls';
import { InlineAlert } from '@/shared/ui/states';
import { useToast } from '@/shared/ui/toast';

import { updateSupportTicket } from '../actions';
import { statusMoves, TICKET_PRIORITIES, type TicketPriority, type TicketStatus } from '../domain';

/**
 * Status, priority and assignee of a ticket, saved in one call. The page's version travels with it:
 * if someone else changed the ticket meanwhile, nothing is overwritten and the page asks to reload.
 */
export function TicketControls({ ticketId, version, status, priority, assigneeId, admins, me }: {
  ticketId: string;
  version: number;
  status: TicketStatus;
  priority: TicketPriority;
  assigneeId: string | null;
  admins: Array<{ id: string; name: string }>;
  me: string | null;
}) {
  const t = useTranslations();
  const router = useRouter();
  const toast = useToast();
  const [nextStatus, setNextStatus] = useState<string>(status);
  const [nextPriority, setNextPriority] = useState<string>(priority);
  const [nextAssignee, setNextAssignee] = useState<string>(assigneeId ?? 'none');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const closed = status === 'closed';
  const changed = nextStatus !== status || nextPriority !== priority || nextAssignee !== (assigneeId ?? 'none');

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await updateSupportTicket({
            ticketId, version,
            status: nextStatus !== status ? nextStatus : null,
            priority: nextPriority !== priority ? nextPriority : null,
            assignee: nextAssignee !== (assigneeId ?? 'none') ? nextAssignee : null,
          });
          if (!result.ok) return setError(result.code === 'STALE_STATE' ? t('support.stale') : t(`errors.${result.code}`));
          setError(null);
          toast({ tone: 'success', title: t('support.updated') });
          router.refresh();
        });
      }}
    >
      <Field id={`status-${ticketId}`} label={t('support.statusLabel')}>
        <Select value={nextStatus} disabled={closed} onChange={(e) => setNextStatus(e.target.value)}>
          {[status, ...statusMoves(status)].map((s) => <option key={s} value={s}>{t(`support.status.${s}`)}</option>)}
        </Select>
      </Field>
      <Field id={`priority-${ticketId}`} label={t('support.priorityLabel')}>
        <Select value={nextPriority} disabled={closed} onChange={(e) => setNextPriority(e.target.value)}>
          {TICKET_PRIORITIES.map((p) => <option key={p} value={p}>{t(`support.priority.${p}`)}</option>)}
        </Select>
      </Field>
      <Field id={`assignee-${ticketId}`} label={t('support.assignee')}>
        <Select value={nextAssignee} disabled={closed} onChange={(e) => setNextAssignee(e.target.value)}>
          <option value="none">{t('support.unassigned')}</option>
          {admins.map((a) => <option key={a.id} value={a.id}>{a.name}{a.id === me ? ` (${t('support.me')})` : ''}</option>)}
        </Select>
      </Field>
      {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      {!closed ? (
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" loading={pending} disabled={!changed}>{t('common.save')}</Button>
          {me && assigneeId !== me ? (
            <Button type="button" variant="secondary" disabled={pending} onClick={() => setNextAssignee(me)}>{t('support.assignToMe')}</Button>
          ) : null}
        </div>
      ) : <p className="text-small text-ink-muted">{t('support.closedFinal')}</p>}
    </form>
  );
}
