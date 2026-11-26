'use client';

import { Ban, RotateCcw, ShieldCheck, UserCog, UserMinus, UserX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';

import { useRouter } from '@/i18n/navigation';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { Field } from '@/shared/ui/field';
import { Select, Textarea } from '@/shared/ui/form-controls';
import { useToast } from '@/shared/ui/toast';

import { setMemberRole, setMemberStatus, setUserBlocked } from '../actions';
import { CLINIC_ROLES, type MemberStatus } from '../user-values';

const REASON_MIN = 3;

function ReasonField({ id, value, onChange, label, hint }: { id: string; value: string; onChange: (v: string) => void; label: string; hint: string }) {
  return (
    <Field id={id} label={label} hint={hint} required>
      <Textarea rows={2} maxLength={300} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/** Blocks (or allows again) the account's sign-in in every clinic. A reason is needed and is kept in the history. */
export function BlockUserButton({ userId, name, blocked }: { userId: string; name: string; blocked: boolean }) {
  const t = useTranslations('platformUser');
  const te = useTranslations('errors');
  const router = useRouter();
  const toast = useToast();
  const [why, setWhy] = useState('');
  return (
    <ConfirmDialog
      trigger={
        <Button variant={blocked ? 'secondary' : 'danger'}>
          {blocked ? <ShieldCheck aria-hidden /> : <Ban aria-hidden />}
          {blocked ? t('unblock') : t('block')}
        </Button>
      }
      title={blocked ? t('unblockTitle', { name }) : t('blockTitle', { name })}
      description={blocked ? t('unblockBody') : t('blockBody')}
      confirmLabel={blocked ? t('unblock') : t('block')}
      cancelLabel={t('keep')}
      tone={blocked ? 'default' : 'danger'}
      confirmDisabled={why.trim().length < REASON_MIN}
      onOpenChange={(open) => { if (open) setWhy(''); }}
      onConfirm={async () => {
        const result = await setUserBlocked(userId, !blocked, why);
        if (!result.ok) return te(result.code);
        toast({ tone: 'success', title: blocked ? t('unblocked') : t('blocked') });
        router.refresh();
      }}
    >
      <ReasonField id={`block-${userId}`} value={why} onChange={setWhy} label={t('reason')} hint={t('reasonHint')} />
    </ConfirmDialog>
  );
}

/** Actions on one membership: suspend, reactivate, remove, change the role. Each asks for a reason. */
export function MembershipActions({ memberId, clinicName, status, role, closed, self }: {
  memberId: string;
  clinicName: string;
  status: MemberStatus;
  role: string;
  closed: boolean;
  self: boolean;
}) {
  if (status === 'removed' || closed || self) return null;
  return (
    <span className="flex flex-wrap justify-end gap-1">
      {status === 'active' ? (
        <>
          <RoleDialog memberId={memberId} clinicName={clinicName} role={role} />
          <StatusDialog memberId={memberId} clinicName={clinicName} to="suspended" icon={<UserX aria-hidden />} />
        </>
      ) : (
        <StatusDialog memberId={memberId} clinicName={clinicName} to="active" icon={<RotateCcw aria-hidden />} />
      )}
      <StatusDialog memberId={memberId} clinicName={clinicName} to="removed" icon={<UserMinus aria-hidden />} />
    </span>
  );
}

function StatusDialog({ memberId, clinicName, to, icon }: { memberId: string; clinicName: string; to: MemberStatus; icon: ReactNode }) {
  const t = useTranslations('platformUser');
  const te = useTranslations('errors');
  const router = useRouter();
  const toast = useToast();
  const [why, setWhy] = useState('');
  return (
    <ConfirmDialog
      trigger={<Button size="sm" variant="ghost" aria-label={t(`member.${to}Of`, { clinic: clinicName })}>{icon}{t(`member.${to}`)}</Button>}
      title={t(`member.${to}Title`, { clinic: clinicName })}
      description={t(`member.${to}Body`)}
      confirmLabel={t(`member.${to}`)}
      cancelLabel={t('keep')}
      tone={to === 'active' ? 'default' : 'danger'}
      confirmDisabled={why.trim().length < REASON_MIN}
      onOpenChange={(open) => { if (open) setWhy(''); }}
      onConfirm={async () => {
        const result = await setMemberStatus(memberId, to, why);
        if (!result.ok) return te(result.code);
        toast({ tone: 'success', title: t('member.done') });
        router.refresh();
      }}
    >
      <ReasonField id={`status-${memberId}-${to}`} value={why} onChange={setWhy} label={t('reason')} hint={t('reasonHint')} />
    </ConfirmDialog>
  );
}

function RoleDialog({ memberId, clinicName, role }: { memberId: string; clinicName: string; role: string }) {
  const t = useTranslations();
  const router = useRouter();
  const toast = useToast();
  const [next, setNext] = useState(role);
  const [why, setWhy] = useState('');
  return (
    <ConfirmDialog
      trigger={<Button size="sm" variant="ghost" aria-label={t('platformUser.member.roleOf', { clinic: clinicName })}><UserCog aria-hidden />{t('platformUser.member.changeRole')}</Button>}
      title={t('platformUser.member.roleTitle', { clinic: clinicName })}
      description={t('platformUser.member.roleBody')}
      confirmLabel={t('platformUser.member.changeRole')}
      cancelLabel={t('platformUser.keep')}
      confirmDisabled={next === role || why.trim().length < REASON_MIN}
      onOpenChange={(open) => { if (open) { setNext(role); setWhy(''); } }}
      onConfirm={async () => {
        const result = await setMemberRole(memberId, next, why);
        if (!result.ok) return t(`errors.${result.code}`);
        toast({ tone: 'success', title: t('platformUser.member.done') });
        router.refresh();
      }}
    >
      <div className="grid gap-3">
        <Field id={`role-${memberId}`} label={t('platformUser.member.newRole')} required>
          <Select value={next} onChange={(e) => setNext(e.target.value)}>
            {CLINIC_ROLES.map((r) => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
          </Select>
        </Field>
        <ReasonField id={`role-why-${memberId}`} value={why} onChange={setWhy} label={t('platformUser.reason')} hint={t('platformUser.reasonHint')} />
      </div>
    </ConfirmDialog>
  );
}
