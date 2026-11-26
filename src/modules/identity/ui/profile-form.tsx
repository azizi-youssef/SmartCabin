'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

import { useRouter } from '@/i18n/navigation';
import { Button } from '@/shared/ui/button';
import { Field, FieldGrid } from '@/shared/ui/field';
import { Input, Select } from '@/shared/ui/form-controls';
import { InlineAlert } from '@/shared/ui/states';
import { useToast } from '@/shared/ui/toast';

import { PROFILE_LOCALES, PROFILE_NAME_MAX, profileSchema, type ProfileInput } from '../profile';
import { updateMyProfile } from '../profile-actions';

/** Name, phone and e-mail language of the signed-in person. The e-mail address is shown, not editable here. */
export function ProfileForm({ email, initial }: { email: string; initial: ProfileInput }) {
  const t = useTranslations('profile');
  const te = useTranslations('errors');
  const router = useRouter();
  const toast = useToast();
  const [values, setValues] = useState<ProfileInput>(initial);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const valid = profileSchema.safeParse(values).success;
  const changed = JSON.stringify(values) !== JSON.stringify(initial);

  return (
    <form
      className="grid gap-4 rounded-lg border border-line bg-surface p-4 sm:p-5"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await updateMyProfile(values);
          if (!result.ok) {
            setFields(result.fields ?? {});
            return setError(te(result.code));
          }
          setError(null);
          setFields({});
          toast({ tone: 'success', title: t('saved') });
          router.refresh();
        });
      }}
    >
      <FieldGrid>
        <Field id="profile-email" label={t('email')} hint={t('emailHint')}>
          <Input dir="ltr" value={email} readOnly disabled />
        </Field>
        <Field id="profile-name" label={t('name')} required error={fields['fullName'] ? t('nameInvalid') : undefined}>
          <Input value={values.fullName} maxLength={PROFILE_NAME_MAX} autoComplete="name" onChange={(e) => setValues({ ...values, fullName: e.target.value })} />
        </Field>
        <Field id="profile-phone" label={t('phone')} hint={t('phoneHint')} error={fields['phone'] ? t('phoneInvalid') : undefined}>
          <Input dir="ltr" inputMode="tel" autoComplete="tel" value={values.phone} maxLength={30} onChange={(e) => setValues({ ...values, phone: e.target.value })} />
        </Field>
        <Field id="profile-locale" label={t('emailLanguage')} hint={t('emailLanguageHint')}>
          <Select value={values.locale} onChange={(e) => setValues({ ...values, locale: e.target.value as ProfileInput['locale'] })}>
            {PROFILE_LOCALES.map((l) => <option key={l} value={l}>{t(`languages.${l}`)}</option>)}
          </Select>
        </Field>
      </FieldGrid>
      {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      <div>
        <Button type="submit" variant="primary" loading={pending} disabled={!valid || !changed}>{t('save')}</Button>
      </div>
    </form>
  );
}
