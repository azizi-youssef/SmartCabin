'use client';

import { ChevronDown, Search, SlidersHorizontal } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';

import { useRouter } from '@/i18n/navigation';
import { cn } from '@/shared/lib/cn';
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
 * Search box and filters, in one panel. A plain GET form: with JavaScript, empty fields stay out of the
 * address bar and the page updates in place; without it, the form still submits. The specialty is chosen
 * with the links below and kept here.
 *
 * From `md` the five filters are always visible, in one balanced row. Below `md` they sit behind a
 * "Filtres" button, with the number of filters set on it; the tags under the panel (rendered by the page)
 * show them either way. That button needs JavaScript: without it, only the text search and the specialty
 * links are available on a phone.
 */
export function DirectorySearch({ filters, cities, clinics }: Props) {
  const t = useTranslations('directory');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const setCount = [filters.city, filters.clinic, filters.withinDays, filters.maxPrice].filter(Boolean).length;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values: Record<string, string> = {};
    for (const [key, value] of new FormData(event.currentTarget)) if (typeof value === 'string' && value.trim()) values[key] = value;
    const next = parseDirectoryFilters(values);
    startTransition(() => router.push(directoryHref({ ...DEFAULT_FILTERS, ...next }, {})));
  }

  const field = 'grid content-start gap-1.5';
  const label = 'text-caption font-medium text-ink-muted';

  return (
    <form
      role="search"
      aria-label={t('searchLabel')}
      action={`/${locale}/medecins`}
      method="get"
      onSubmit={onSubmit}
      className="grid gap-4 rounded-lg border border-line bg-surface p-4 sm:p-5"
    >
      {filters.specialty ? <input type="hidden" name="specialite" value={filters.specialty} /> : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 size-4.5 -translate-y-1/2 text-ink-subtle" />
          <Input
            type="search"
            name="q"
            defaultValue={filters.q ?? ''}
            maxLength={80}
            aria-label={t('searchLabel')}
            placeholder={t('searchPlaceholder')}
            className="h-11 ps-11 text-body"
          />
        </div>
        <Button type="submit" variant="primary" className="h-11 px-6 sm:min-w-36" disabled={pending}>
          {pending ? <Spinner /> : <Search aria-hidden className="sm:hidden" />}
          {t('searchSubmit')}
        </Button>
      </div>

      <Button
        type="button"
        variant="secondary"
        size="lg"
        aria-expanded={open}
        aria-controls="directory-filters"
        onClick={() => setOpen((v) => !v)}
        className="w-full justify-between md:hidden"
      >
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal aria-hidden />
          {t('filtersToggle')}
          {setCount > 0 ? (
            <span className="tabular rounded-sm bg-primary px-1.5 text-caption font-semibold text-primary-fg">{setCount}</span>
          ) : null}
        </span>
        <ChevronDown aria-hidden className={cn('transition-transform duration-150', open && 'rotate-180')} />
      </Button>

      <div
        id="directory-filters"
        className={cn(
          'grid grid-cols-1 gap-x-3 gap-y-3 border-t border-line pt-4 min-[480px]:grid-cols-2 md:grid-cols-3',
          'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_repeat(3,minmax(0,1fr))] lg:gap-x-4',
          !open && 'max-md:hidden',
        )}
      >
        <div className={field}>
          <Label htmlFor="directory-city" className={label}>{t('filters.city')}</Label>
          <Select id="directory-city" name="ville" defaultValue={filters.city ?? ''} className="h-10 text-body">
            <option value="">{t('filters.anyCity')}</option>
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </div>
        <div className={field}>
          <Label htmlFor="directory-clinic" className={label}>{t('filters.clinic')}</Label>
          <Select id="directory-clinic" name="cabinet" defaultValue={filters.clinic ?? ''} className="h-10 text-body">
            <option value="">{t('filters.anyClinic')}</option>
            {clinics.map((c) => <option key={c.slug} value={c.slug}>{`${c.name} (${c.city})`}</option>)}
          </Select>
        </div>
        <div className={field}>
          <Label htmlFor="directory-availability" className={label}>{t('filters.availability')}</Label>
          <Select id="directory-availability" name="dispo" defaultValue={filters.withinDays ? String(filters.withinDays) : ''} className="h-10 text-body">
            <option value="">{t('filters.anyTime')}</option>
            {AVAILABILITY_WINDOWS.map((d) => <option key={d} value={d}>{t('filters.within', { days: d })}</option>)}
          </Select>
        </div>
        <div className={field}>
          <Label htmlFor="directory-price" className={label}>{t('filters.price')}</Label>
          <Select id="directory-price" name="prix" defaultValue={filters.maxPrice ? String(filters.maxPrice) : ''} className="h-10 text-body">
            <option value="">{t('filters.anyPrice')}</option>
            {PRICE_CEILINGS.map((p) => <option key={p} value={p}>{t('filters.upTo', { price: formatMoney(locale, p) })}</option>)}
          </Select>
        </div>
        <div className={cn(field, 'min-[480px]:col-span-2 md:col-span-1')}>
          <Label htmlFor="directory-sort" className={label}>{t('filters.sort')}</Label>
          <Select id="directory-sort" name="tri" defaultValue={filters.sort} className="h-10 text-body">
            {SORTS.map((s) => <option key={s} value={s}>{t(`filters.sorts.${s}`)}</option>)}
          </Select>
        </div>
      </div>
    </form>
  );
}
