'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Pencil } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';

import { useRouter } from '@/i18n/navigation';
import type { ErrorCode } from '@/shared/lib/errors';
import { formatPhone } from '@/shared/lib/phone';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/shared/ui/dialog';
import { Field, FieldGrid } from '@/shared/ui/field';
import { Input } from '@/shared/ui/form-controls';
import { InlineAlert } from '@/shared/ui/states';
import { useToast } from '@/shared/ui/toast';

import { updateClinicDetails } from '../actions';
import { platformClinicSchema, type PlatformClinicInput } from '../domain';

export interface ClinicDetailsValues {
  displayName: string;
  legalName: string | null;
  ice: string | null;
  city: string;
  addressLine: string | null;
  phone: string | null;
  email: string | null;
}

/**
 * Platform correction of a clinic's organization details (platform_update_clinic, audited as
 * the platform). Same rules as the clinic's own settings; the slug, time zone and status are not
 * here. `defaultOpen` opens it from the list's action menu (?modifier=1), and closing it drops
 * that parameter so a refresh does not reopen it.
 */
export function ClinicEditDialog({ clinicId, values, defaultOpen = false, closeHref }: {
  clinicId: string;
  values: ClinicDetailsValues;
  defaultOpen?: boolean;
  closeHref: string;
}) {
  const t = useTranslations();
  const tf = useTranslations('forms.errors');
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(defaultOpen);
  const [error, setError] = useState<ErrorCode | null>(null);
  const defaults: PlatformClinicInput = {
    displayName: values.displayName,
    legalName: values.legalName ?? '',
    ice: values.ice ?? '',
    city: values.city,
    addressLine: values.addressLine ?? '',
    phone: values.phone ? formatPhone(values.phone) : '',
    email: values.email ?? '',
  };
  const form = useForm<PlatformClinicInput, unknown, z.output<typeof platformClinicSchema>>({
    resolver: zodResolver(platformClinicSchema), defaultValues: defaults, mode: 'onTouched',
  });
  const err = (name: keyof PlatformClinicInput) => {
    const message = form.formState.errors[name]?.message;
    return typeof message === 'string' ? tf(message) : undefined;
  };
  const pending = form.formState.isSubmitting;

  function change(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (next) {
      form.reset(defaults);
      setError(null);
    } else if (defaultOpen) {
      router.replace(closeHref, { scroll: false });
    }
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button size="sm" variant="secondary"><Pencil aria-hidden />{t('platformClinic.edit')}</Button>
      </DialogTrigger>
      <DialogContent
        title={t('platformClinic.editTitle')}
        description={t('platformClinic.editHint')}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" onClick={() => change(false)} disabled={pending}>{t('common.cancel')}</Button>
            <Button variant="primary" type="submit" form="platform-clinic-form" loading={pending} disabled={!form.formState.isDirty}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form
          id="platform-clinic-form"
          noValidate
          className="grid gap-4"
          onSubmit={form.handleSubmit(async (v) => {
            setError(null);
            const result = await updateClinicDetails(clinicId, v);
            if (!result.ok) return setError(result.code);
            toast({ tone: 'success', title: t('platformClinic.saved') });
            change(false);
            router.refresh();
          })}
        >
          <FieldGrid>
            <Field id="pc-name" label={t('settings.profile.displayName')} required error={err('displayName')}>
              <Input {...form.register('displayName')} maxLength={120} />
            </Field>
            <Field id="pc-legal" label={t('settings.profile.legalName')} optionalLabel={t('common.optional')} error={err('legalName')}>
              <Input {...form.register('legalName')} maxLength={200} />
            </Field>
            <Field id="pc-ice" label={t('settings.profile.ice')} hint={t('settings.profile.iceHint')} optionalLabel={t('common.optional')} error={err('ice')}>
              <Input dir="ltr" inputMode="numeric" className="text-start tabular" maxLength={15} {...form.register('ice')} />
            </Field>
            <Field id="pc-city" label={t('onboarding.city')} required error={err('city')}>
              <Input {...form.register('city')} maxLength={80} />
            </Field>
            <Field id="pc-address" label={t('settings.profile.address')} optionalLabel={t('common.optional')} error={err('addressLine')}>
              <Input {...form.register('addressLine')} maxLength={300} />
            </Field>
            <Field id="pc-phone" label={t('onboarding.phone')} optionalLabel={t('common.optional')} error={err('phone')}>
              <Input type="tel" dir="ltr" className="text-start" {...form.register('phone')} />
            </Field>
            <Field id="pc-email" label={t('auth.email')} optionalLabel={t('common.optional')} error={err('email')}>
              <Input type="email" dir="ltr" className="text-start" {...form.register('email')} />
            </Field>
          </FieldGrid>
          {error ? <InlineAlert tone="danger">{t(`errors.${error}`)}</InlineAlert> : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}
