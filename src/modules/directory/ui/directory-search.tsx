'use client';

import { Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useTransition, type FormEvent } from 'react';

import { useRouter } from '@/i18n/navigation';
import { formatMoney } from '@/shared/lib/format';
import type { Locale } from '@/i18n/routing';
import { Button } from '@/shared/ui/button';
import { Input, Label, Select } from '@/shared/ui/form-controls';
import { Spinner } from '@/shared/ui/spinner';

import {
  AVAILABILITY_WINDOWS, DEFAULT_FILTERS, directoryHref, PRICE_CEILINGS, parseDirectoryFilters,
  type DirectoryFilters, type DirectorySort,
} from '../domain';

interface Props {
  filters: DirectoryFilters;
  cities: string[];
  clinics: Array<{ slug: string; name: string; city: string }>;
}

const SORTS: DirectorySort[] = ['specialite', 'nom', 'dispo'];

/**
 * Search box and filters. A plain GET form: it works without JavaScript; with it, empty fields
 * stay out of the address bar and the page updates in place. The specialty is chosen with the
 * links below it and kept here.
 */
export function DirectorySearch({ filters, cities, clinics }: Props) {
  const t = useTranslations('directory');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values: Record<string, string> = {};
    for (const [key, value] of new FormData(event.currentTarget)) if (typeof value === 'string' && value.trim()) values[key] = value;
    const next = parseDirectoryFilters(values);
    startTransition(() => router.push(directoryHref({ ...DEFAULT_FILTERS, ...next }, {})));
  }

  return (
    <form
      role="search"
      aria-label={t('searchLabel')}
      action={`/${locale}/medecins`}
      method="get"
      onSubmit={onSubmit}
      className="grid gap-3 rounded-lg border border-line bg-surface p-3 sm:p-4"
    >
      {filters.specialty ? <input type="hidden" name="specialite" value={filters.specialty} /> : null}
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-0 flex-1 basis-60">
          <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" />
          <Input
            type="search"
            name="q"
            defaultValue={filters.q ?? ''}
            maxLength={80}
            aria-label={t('searchLabel')}
            placeholder={t('searchPlaceholder')}
            className="ps-9"
          />
        </div>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? <Spinner /> : null}
          {t('searchSubmit')}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2 md:grid-cols-3 lg:grid-cols-5">
        <div className="grid gap-1">
          <Label htmlFor="directory-city">{t('filters.city')}</Label>
          <Select id="directory-city" name="ville" defaultValue={filters.city ?? ''}>
            <option value="">{t('filters.anyCity')}</option>
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="directory-clinic">{t('filters.clinic')}</Label>
          <Select id="directory-clinic" name="cabinet" defaultValue={filters.clinic ?? ''}>
            <option value="">{t('filters.anyClinic')}</option>
            {clinics.map((c) => <option key={c.slug} value={c.slug}>{`${c.name} (${c.city})`}</option>)}
          </Select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="directory-availability">{t('filters.availability')}</Label>
          <Select id="directory-availability" name="dispo" defaultValue={filters.withinDays ? String(filters.withinDays) : ''}>
            <option value="">{t('filters.anyTime')}</option>
            {AVAILABILITY_WINDOWS.map((d) => <option key={d} value={d}>{t('filters.within', { days: d })}</option>)}
          </Select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="directory-price">{t('filters.price')}</Label>
          <Select id="directory-price" name="prix" defaultValue={filters.maxPrice ? String(filters.maxPrice) : ''}>
            <option value="">{t('filters.anyPrice')}</option>
            {PRICE_CEILINGS.map((p) => <option key={p} value={p}>{t('filters.upTo', { price: formatMoney(locale, p) })}</option>)}
          </Select>
        </div>
        <div className="col-span-2 grid gap-1 md:col-span-1">
          <Label htmlFor="directory-sort">{t('filters.sort')}</Label>
          <Select id="directory-sort" name="tri" defaultValue={filters.sort}>
            {SORTS.map((s) => <option key={s} value={s}>{t(`filters.sorts.${s}`)}</option>)}
          </Select>
        </div>
      </div>
    </form>
  );
}
