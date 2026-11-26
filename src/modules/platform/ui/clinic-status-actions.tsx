'use client';

import { Ban, CircleCheck, CreditCard, Eye, History, MoreHorizontal, Pencil, RotateCcw, XCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';

import { Link, useRouter } from '@/i18n/navigation';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Field } from '@/shared/ui/field';
import { Textarea } from '@/shared/ui/form-controls';
import { useToast } from '@/shared/ui/toast';

import { setClinicStatus } from '../actions';
import { MOVE_TARGET, statusMoves, type ClinicStatusValue, type StatusMove } from '../domain';

interface ClinicRef {
  id: string;
  name: string;
  status: ClinicStatusValue;
}

/**
 * Confirmation of one status change. States the consequence, asks for a reason when the change
 * needs one (suspension, refusal, closure: kept with the clinic and shown to the owner), and
 * stays open with the error if the database refuses it.
 */
export function StatusConfirm({ clinic, move, trigger, open, onOpenChange }: {
  clinic: ClinicRef;
  move: StatusMove;
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const t = useTranslations('platform');
  const te = useTranslations('errors');
  const router = useRouter();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const target = MOVE_TARGET[move];
  const copy = {
    approve: { title: t('confirm.approveTitle', { name: clinic.name }), body: t('confirm.approveBody'), action: t('actions.active') },
    reactivate: { title: t('confirm.reactivateTitle', { name: clinic.name }), body: t('confirm.reactivateBody'), action: t('actions.reactivate') },
    suspend: { title: t('confirm.suspendTitle', { name: clinic.name }), body: t('confirm.suspendBody'), action: t('actions.suspended') },
    reject: { title: t('confirm.rejectTitle', { name: clinic.name }), body: t('confirm.rejectBody'), action: t('actions.reject') },
    close: { title: t('confirm.closeTitle', { name: clinic.name }), body: t('confirm.closeBody'), action: t('actions.closed') },
  }[move];
  const reasonLabel = move === 'suspend' ? t('confirm.suspendReason') : move === 'reject' ? t('confirm.rejectReason') : t('confirm.closeReason');

  return (
    <ConfirmDialog
      trigger={trigger}
      open={open}
      tone={target.destructive ? 'danger' : 'default'}
      title={copy.title}
      description={copy.body}
      confirmLabel={copy.action}
      cancelLabel={t('confirm.keep')}
      confirmDisabled={target.reason && reason.trim().length < 3}
      onOpenChange={(next) => {
        if (!next) setReason('');
        onOpenChange?.(next);
      }}
      onConfirm={async () => {
        const result = await setClinicStatus({ clinicId: clinic.id, status: target.status, ...(target.reason ? { reason: reason.trim() } : {}) });
        if (!result.ok) return te(result.code);
        toast({ tone: 'success', title: t('done') });
        router.refresh();
      }}
    >
      {target.reason ? (
        <Field id={`${move}-reason-${clinic.id}`} label={reasonLabel} hint={t('confirm.reasonHint')} required>
          <Textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      ) : null}
    </ConfirmDialog>
  );
}

/** Status changes offered for one clinic, as buttons (approval queue, clinic page header). */
export function ClinicStatusActions({ clinic }: { clinic: ClinicRef }) {
  const t = useTranslations('platform');
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {statusMoves(clinic.status).map((move) => {
        const label = { approve: t('actions.active'), reactivate: t('actions.reactivate'), suspend: t('actions.suspended'), reject: t('actions.reject'), close: t('actions.closed') }[move];
        const trigger = move === 'approve' ? <Button size="sm" variant="primary">{label}</Button>
          : move === 'reactivate' ? <Button size="sm" variant="secondary">{label}</Button>
            : move === 'suspend' ? <Button size="sm" variant="ghost">{label}</Button>
              : <Button size="sm" variant="ghost" className="text-danger hover:bg-danger-bg hover:text-danger">{label}</Button>;
        return <StatusConfirm key={move} clinic={clinic} move={move} trigger={trigger} />;
      })}
    </div>
  );
}

const MOVE_ICON = { approve: CircleCheck, reactivate: RotateCcw, suspend: Ban, reject: XCircle, close: XCircle } as const;

/**
 * Contextual menu of a clinic row: open its page, edit its details, manage its subscription,
 * read its history, then the status changes (each one confirmed, destructive ones in red).
 */
export function ClinicActionsMenu({ clinic }: { clinic: ClinicRef }) {
  const t = useTranslations('platform');
  const [move, setMove] = useState<StatusMove | null>(null);
  const moves = statusMoves(clinic.status);
  const page = `/platform/clinics/${clinic.id}`;
  const label = (m: StatusMove) => ({ approve: t('actions.active'), reactivate: t('actions.reactivate'), suspend: t('actions.suspended'), reject: t('actions.reject'), close: t('actions.closed') }[m]);

  return (
    <>
      {/* Not modal: a dialog opened from an item must get the pointer back once it closes. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="ghost" className="size-8 px-0" aria-label={t('menu.label', { name: clinic.name })}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-56">
          <DropdownMenuItem asChild>
            <Link href={page}><Eye aria-hidden />{t('menu.view')}</Link>
          </DropdownMenuItem>
          {clinic.status !== 'closed' ? (
            <DropdownMenuItem asChild>
              <Link href={`${page}?modifier=1`}><Pencil aria-hidden />{t('menu.edit')}</Link>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem asChild>
            <Link href={`${page}#manage`}><CreditCard aria-hidden />{t('menu.subscription')}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`${page}#activity-history`}><History aria-hidden />{t('menu.history')}</Link>
          </DropdownMenuItem>
          {moves.length > 0 ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t('menu.statusGroup')}</DropdownMenuLabel>
              {moves.map((m) => {
                const Icon = MOVE_ICON[m];
                return (
                  <DropdownMenuItem key={m} tone={MOVE_TARGET[m].destructive && m !== 'suspend' ? 'danger' : 'default'} onSelect={() => setMove(m)}>
                    <Icon aria-hidden />{label(m)}
                  </DropdownMenuItem>
                );
              })}
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {moves.map((m) => (
        <StatusConfirm key={m} clinic={clinic} move={m} open={move === m} onOpenChange={(next) => { if (!next) setMove(null); }} />
      ))}
    </>
  );
}
