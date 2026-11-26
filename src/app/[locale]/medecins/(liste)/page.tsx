import { Stethoscope, X } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import {
  activeFilterTags, directoryHref, hasActiveFilters, parseDirectoryFilters, specialtyOptions, type FilterTag,
} from '@/modules/directory/domain';
import { loadDirectoryFacets } from '@/modules/directory/queries';
import { DirectorySearch } from '@/modules/directory/ui/directory-search';
import { cn } from '@/shared/lib/cn';
import { formatMoney, formatNumber } from '@/shared/lib/format';
import { EmptyState } from '@/shared/ui/states';

import { ServiceUnavailablePage } from '../../_components/service-unavailable';
import { DirectoryResults } from '../_components/directory-results';
import { PublicContainer } from '../_components/public-container';
import { PublicHeader } from '../_components/public-header';
import { ResultsSkeleton } from '../_components/results-skeleton';

export async function generateMetadata() {
  const t = await getTranslations('directory');
  return { title: t('title'), description: t('subtitle') };
}

/**
 * Public doctor directory (BR-P-04): the doctors of the clinics that agreed to be listed, with
 * search, filters, sorting and pages computed by the database (migration 0033). Availability
 * comes from a background check, never from the doctor's account being active; the booking page
 * always re-reads the real slots. Public profile data only.
 *
 * Layout: header, hero and content share `PublicContainer` (1280 px at most). The doctors are in a
 * grid of 1, 2 then 3 columns.
 */
export default async function DirectoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const filters = parseDirectoryFilters(await searchParams);
  // The facets (counts, cities, clinics) frame the page; the results load apart, behind their own placeholder.
  const facets = await loadDirectoryFacets();
  if (facets.status === 'unavailable') return <ServiceUnavailablePage />;

  const specialties = facets.status === 'ok' ? specialtyOptions(facets.data, locale, t('directory.otherSpecialty')) : [];
  const clinics = facets.status === 'ok' ? facets.data.clinics : [];
  const cities = facets.status === 'ok' ? facets.data.cities : [];
  const listedTotal = facets.status === 'ok' ? facets.data.total : null;

  // Specialty filters are links, so they work without JavaScript; a rounded rectangle, not a pill.
  const chip = (active: boolean) => cn(
    'focus-ring inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-3 text-small font-medium transition-colors',
    active
      ? 'border-primary bg-primary text-primary-fg'
      : 'border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-sunken',
  );

  /** "Ville : Nador": the filter's name and its value, each from the dictionary or the data. */
  const tagText = (tag: FilterTag): string => {
    const pair = (label: string, value: string) => t('directory.tag', { label, value });
    switch (tag.kind) {
      case 'q': return pair(t('directory.filters.query'), tag.value);
      case 'specialty': return pair(t('directory.filters.specialty'), specialties.find((s) => s.code === tag.value)?.label ?? tag.value);
      case 'city': return pair(t('directory.filters.city'), tag.value);
      case 'clinic': return pair(t('directory.filters.clinic'), clinics.find((c) => c.slug === tag.value)?.name ?? tag.value);
      case 'availability': return pair(t('directory.filters.availability'), t('directory.filters.within', { days: Number(tag.value) }));
      case 'price': return pair(t('directory.filters.price'), t('directory.filters.upTo', { price: formatMoney(locale, Number(tag.value)) }));
    }
  };
  const tags = activeFilterTags(filters);

  // Keyed by the whole search (filters and page): a new search shows the results placeholder, not the old results.
  const body = listedTotal === 0 ? (
    <div className="rounded-lg border border-line bg-surface">
      <EmptyState icon={Stethoscope} title={t('directory.emptyTitle')} description={t('directory.emptyBody')} />
    </div>
  ) : (
    <Suspense key={directoryHref(filters, { page: filters.page })} fallback={<ResultsSkeleton />}>
      <DirectoryResults filters={filters} locale={locale} />
    </Suspense>
  );

  return (
    <div className="min-h-dvh bg-canvas">
      <PublicHeader />

      <main id="main" tabIndex={-1} className="outline-none">
        {/* ── Hero: what this page is, and how many doctors it lists ─────────────────────── */}
        <section aria-labelledby="directory-title" className="border-b border-line bg-linear-to-b from-accent-soft/50 to-surface">
          <PublicContainer className="grid gap-6 py-8 sm:py-10 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-16 lg:py-14">
            <div className="grid max-w-2xl content-start gap-3">
              <p className="text-caption font-semibold uppercase tracking-wider text-accent [:lang(ar)_&]:normal-case [:lang(ar)_&]:tracking-normal">
                {t('directory.eyebrow')}
              </p>
              <h1 id="directory-title" className="text-display text-ink lg:text-hero">
                {t('directory.title')}
              </h1>
              <p className="max-w-xl text-body text-ink-muted">{t('directory.subtitle')}</p>
            </div>
            {listedTotal !== null && listedTotal > 0 ? (
              <div className="flex items-center gap-4 rounded-lg border border-line bg-surface px-5 py-4 lg:min-w-72">
                <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
                  <Stethoscope className="size-5" />
                </span>
                <div className="grid gap-0.5">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <span className="tabular text-hero text-ink">{formatNumber(locale, listedTotal)}</span>
                    <span className="text-body font-medium text-ink">{t('directory.hero.doctors', { count: listedTotal })}</span>
                  </p>
                  {clinics.length > 0 && cities.length > 0 ? (
                    <p className="text-small text-ink-muted">
                      {t('directory.hero.clinics', { count: clinics.length })} · {t('directory.hero.cities', { count: cities.length })}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </PublicContainer>
        </section>

        {/* ── Search, filters, results ──────────────────────────────────────────────────────── */}
        {/* grid-cols-1 is minmax(0, 1fr): the scrollable specialty row must not widen the page on a phone. */}
        <PublicContainer className="grid grid-cols-1 gap-5 py-6 lg:gap-6 lg:py-8">
          {listedTotal !== 0 ? (
            <>
              <DirectorySearch
                key={directoryHref(filters)}
                filters={filters}
                cities={cities.map((c) => c.name)}
                clinics={clinics}
              />
              {specialties.length > 0 ? (
                <nav aria-label={t('directory.filterLabel')} className="-mx-4 sm:-mx-6 lg:mx-0">
                  <ul className="flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:px-6 lg:flex-wrap lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden">
                    <li className="shrink-0">
                      <Link href={directoryHref(filters, { specialty: null })} className={chip(filters.specialty === null)} aria-current={filters.specialty === null ? 'page' : undefined}>
                        {t('directory.all')}
                        {listedTotal !== null ? <span className="tabular opacity-80">{formatNumber(locale, listedTotal)}</span> : null}
                      </Link>
                    </li>
                    {specialties.map((s) => (
                      <li key={s.code} className="shrink-0">
                        <Link href={directoryHref(filters, { specialty: s.code })} className={chip(filters.specialty === s.code)} aria-current={filters.specialty === s.code ? 'page' : undefined}>
                          {s.label}
                          <span className="tabular opacity-80">{formatNumber(locale, s.count)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              ) : null}
              {hasActiveFilters(filters) ? (
                <div role="group" aria-label={t('directory.activeFilters')} className="flex flex-wrap items-center gap-2">
                  {tags.map((tag) => (
                    <Link
                      key={tag.kind}
                      href={tag.removeHref}
                      aria-label={t('directory.removeFilter', { label: tagText(tag) })}
                      className="focus-ring inline-flex h-8 max-w-full items-center gap-1.5 rounded-md border border-accent-line bg-accent-soft ps-3 pe-2 text-small font-medium text-accent-hover transition-colors hover:bg-accent-soft/60"
                    >
                      <span className="truncate">{tagText(tag)}</span>
                      <X aria-hidden className="size-3.5 shrink-0" />
                    </Link>
                  ))}
                  <Link href="/medecins" className="focus-ring rounded-sm px-1 text-small font-medium text-accent hover:underline">
                    {t('directory.clearFilters')}
                  </Link>
                </div>
              ) : null}
            </>
          ) : null}

          {body}
          <p className="max-w-3xl text-caption text-ink-subtle">{t('directory.note')}</p>
        </PublicContainer>
      </main>
    </div>
  );
}
