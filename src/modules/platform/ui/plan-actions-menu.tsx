'use client';

import { Archive, ArchiveRestore, BarChart3, ListChecks, MoreHorizontal, Pencil } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Link, useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { SUBSCRIPTION_STATUSES, SUBSCRIPTION_TONE, type SubscriptionStatus } from '@/modules/subscriptions/domain';
import { formatMoney, formatNumber } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { Dialog, DialogContent } from '@/shared/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { InlineAlert } from '@/shared/ui/states';
import { useToast } from '@/shared/ui/toast';

import { setPlanActive } from '../actions';
import { PlanDialog, type PlanValues } from './plan-dialog';

/** Plan usage as the page loaded it (platform_plan_usage); null when it could not be loaded. */
export interface PlanUsageView {
  clinics: number;
  byStatus: Record<SubscriptionStatus, number>;
  paying: number;
  mrrMad: string;
  atDoctorLimit: number;
  atStaffLimit: number;
  atSmsQuota: number;
}

/**
 * Contextual menu of a plan: edit it, see the clinics on it, see its usage, retire or reactivate
 * it (confirmed; a plan is never deleted). The trial plan given to new clinics stays active.
 */
export function PlanActionsMenu({ plan, name, usage, isTrialPlan }: {
  plan: PlanValues & { id: string };
  name: string;
  usage: PlanUsageView | null;
  isTrialPlan: boolean;
}) {
  const t = useTranslations('platformPlans');
  const te = useTranslations('errors');
  const tc = useTranslations('common');
  const router = useRouter();
  const toast = useToast();
  const [dialog, setDialog] = useState<'edit' | 'toggle' | 'usage' | null>(null);
  const close = (next: boolean) => {
    if (!next) setDialog(null);
  };
  const subscribed = usage?.clinics ?? 0;

  return (
    <>
      {/* Not modal: a dialog opened from an item must get the pointer back once it closes. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="ghost" className="size-8 px-0" aria-label={t('menu.label', { name })}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-56">
          <DropdownMenuItem onSelect={() => setDialog('edit')}><Pencil aria-hidden />{t('menu.edit')}</DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/platform?formule=${plan.code}`}><ListChecks aria-hidden />{t('menu.subscriptions')}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog('usage')}><BarChart3 aria-hidden />{t('menu.usage')}</DropdownMenuItem>
          <DropdownMenuSeparator />
          {plan.isActive ? (
            <DropdownMenuItem tone="danger" disabled={isTrialPlan} onSelect={() => setDialog('toggle')}>
              <Archive aria-hidden />{t('menu.deactivate')}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => setDialog('toggle')}><ArchiveRestore aria-hidden />{t('menu.activate')}</DropdownMenuItem>
          )}
          {isTrialPlan && plan.isActive ? <DropdownMenuLabel className="max-w-60 pt-0">{t('trialPlanLocked')}</DropdownMenuLabel> : null}
        </DropdownMenuContent>
      </DropdownMenu>

      {dialog === 'edit' ? <PlanDialog plan={plan} open onOpenChange={close} /> : null}

      <ConfirmDialog
        open={dialog === 'toggle'}
        onOpenChange={close}
        tone={plan.isActive ? 'danger' : 'default'}
        title={plan.isActive ? t('confirm.deactivateTitle', { name }) : t('confirm.activateTitle', { name })}
        description={plan.isActive ? t('confirm.deactivateBody', { count: subscribed }) : t('confirm.activateBody', { public: String(plan.isPublic) })}
        confirmLabel={plan.isActive ? t('menu.deactivate') : t('menu.activate')}
        cancelLabel={t('confirm.keep')}
        onConfirm={async () => {
          const result = await setPlanActive(plan.id, !plan.isActive);
          if (!result.ok) return te(result.code);
          toast({ tone: 'success', title: plan.isActive ? t('deactivated') : t('activated') });
          router.refresh();
        }}
      />

      <Dialog open={dialog === 'usage'} onOpenChange={close}>
        <DialogContent title={t('usage.title', { name })} description={t('usage.hint')} closeLabel={tc('close')} size="sm">
          <div className="grid gap-5">
            {usage === null ? <InlineAlert tone="warning">{t('usage.unavailable')}</InlineAlert> : <UsageBody usage={usage} code={plan.code} />}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function UsageBody({ usage, code }: { usage: PlanUsageView; code: string }) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const n = (v: number) => formatNumber(locale, v);
  return (
    <>
      <dl className="grid grid-cols-2 gap-3">
        <div className="grid gap-0.5 rounded-lg border border-line p-3">
          <dt className="text-caption text-ink-muted">{t('platformPlans.usage.clinics')}</dt>
          <dd className="tabular text-heading text-ink">{n(usage.clinics)}</dd>
        </div>
        <div className="grid gap-0.5 rounded-lg border border-line p-3">
          <dt className="text-caption text-ink-muted">{t('platformPlans.usage.mrr')}</dt>
          <dd className="tabular text-heading text-ink">{formatMoney(locale, usage.mrrMad)}</dd>
          <dd className="text-caption text-ink-subtle">{t('platformPlans.usage.paying', { count: usage.paying })}</dd>
        </div>
      </dl>
      <div className="grid gap-2">
        <h3 className="text-small font-medium text-ink">{t('platformPlans.usage.byStatus')}</h3>
        <ul className="grid gap-1.5">
          {SUBSCRIPTION_STATUSES.map((st) => (
            <li key={st} className="flex items-center justify-between gap-3 text-small">
              <Badge tone={SUBSCRIPTION_TONE[st]}>{t(`subscription.status.${st}`)}</Badge>
              <span className="tabular text-ink">{n(usage.byStatus[st])}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid gap-2">
        <h3 className="text-small font-medium text-ink">{t('platformPlans.usage.limits')}</h3>
        <p className="text-caption text-ink-subtle">{t('platformPlans.usage.limitsHint')}</p>
        <ul className="grid gap-1.5 text-small">
          {([
            ['doctors', usage.atDoctorLimit],
            ['staff', usage.atStaffLimit],
            ['sms', usage.atSmsQuota],
          ] as const).map(([k, v]) => (
            <li key={k} className="flex items-center justify-between gap-3">
              <span className="text-ink-muted">{t(`platformPlans.usage.at.${k}`)}</span>
              <span className={v > 0 ? 'tabular font-medium text-warning' : 'tabular text-ink'}>{n(v)}</span>
            </li>
          ))}
        </ul>
      </div>
      <Button asChild variant="secondary" className="w-full sm:w-fit">
        <Link href={`/platform?formule=${code}`}>{t('platformPlans.usage.viewClinics')}</Link>
      </Button>
    </>
  );
}
