import { ChevronLeft, ChevronRight, SearchX, Stethoscope } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import {
  directoryHref, hasActiveFilters, lastChecked, pageCount, parseDirectoryFilters, sectionsOf, specialtyOptions,
} from '@/modules/directory/domain';
import { loadDirectoryFacets, searchDirectory } from '@/modules/directory/queries';
import { DoctorCard } from '@/modules/directory/ui/doctor-card';
import { DirectorySearch } from '@/modules/directory/ui/directory-search';
import { cn } from '@/shared/lib/cn';
import { formatNumber, formatTime } from '@/shared/lib/format';
import { Button } from '@/shared/ui/button';
import { EmptyState, ErrorState } from '@/shared/ui/states';

import { ServiceUnavailablePage } from '../../_components/service-unavailable';
import { PublicHeader } from '../_components/public-header';

export async function generateMetadata() {
  const t = await getTranslations('directory');
  return { title: t('title'), description: t('subtitle') };
}

/**
 * Public doctor directory (BR-P-04): the doctors of the clinics that agreed to be listed, with
 * search, filters, sorting and pages computed by the database (migration 0033). Availability
 * comes from a background check, never from the doctor's account being active; the booking page
 * always re-reads the real slots. Public profile data only.
 */
export default async function DirectoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const filters = parseDirectoryFilters(await searchParams);
  const [facets, results] = await Promise.all([loadDirectoryFacets(), searchDirectory(filters, locale)]);
  if (facets.status === 'unavailable' || results.status === 'unavailable') return <ServiceUnavailablePage />;

  const specialties = facets.status === 'ok' ? specialtyOptions(facets.data, locale, t('directory.otherSpecialty')) : [];
  const listedTotal = facets.status === 'ok' ? facets.data.total : null;
  const chip = (active: boolean) => cn(
    'focus-ring inline-flex h-8 sm:h-9 items-center gap-1.5 rounded-full border px-3 sm:px-3.5 text-small font-medium transition-all shadow-xs',
    active
      ? 'border-primary bg-primary text-primary-fg shadow-sm'
      : 'border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-sunken',
  );

  let body;
  if (results.status !== 'ok') {
    body = (
      <div className="rounded-xl border border-line bg-surface shadow-xs">
        <ErrorState title={t('directory.errorTitle')} description={t('directory.errorBody')} />
      </div>
    );
  } else if (listedTotal === 0) {
    body = (
      <div className="rounded-xl border border-line bg-surface shadow-xs">
        <EmptyState icon={Stethoscope} title={t('directory.emptyTitle')} description={t('directory.emptyBody')} />
      </div>
    );
  } else {
    const { doctors, total } = results.data;
    const pages = pageCount(total);
    const sections = sectionsOf(doctors, filters.sort, locale, t('directory.otherSpecialty'));
    const checked = lastChecked(doctors);
    body = (
      <section aria-labelledby="directory-results" className="grid gap-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="directory-results" className="text-heading font-semibold text-ink" aria-live="polite">
            {t('directory.results', { count: total })}
          </h2>
          {checked && doctors[0] ? (
            <p className="text-caption text-ink-subtle">
              {t('directory.checkedAt', { time: formatTime(locale, checked, doctors[0].clinicTimezone) })}
            </p>
          ) : null}
        </div>

        {doctors.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface shadow-xs">
            <EmptyState
              icon={SearchX}
              title={filters.page > 1 && total > 0 ? t('directory.pageEmptyTitle') : t('directory.noMatchTitle')}
              description={t('directory.noMatchBody')}
              action={
                <Button asChild variant="secondary">
                  <Link href={filters.page > 1 && total > 0 ? directoryHref(filters, { page: 1 }) : '/medecins'}>
                    {filters.page > 1 && total > 0 ? t('directory.firstPage') : t('directory.clearFilters')}
                  </Link>
                </Button>
              }
            />
          </div>
        ) : (
          sections.map((s, i) => {
            const id = s.code ? `specialty-${s.code}-${i}` : undefined;
            return (
              <section key={id ?? 'all'} aria-labelledby={id} aria-label={id ? undefined : t('directory.results', { count: total })} className="grid gap-3.5">
                {s.label ? (
                  <h3 id={id} className="flex items-center gap-2 text-heading font-semibold text-ink">
                    <span className="size-2 rounded-full bg-accent" aria-hidden />
                    {s.label}
                  </h3>
                ) : null}
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {s.doctors.map((d) => (
                    <li key={d.id} className="h-full">
                      <DoctorCard doctor={d} locale={locale} t={t} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}

        {pages > 1 ? (
          <nav aria-label={t('directory.pagination')} className="flex items-center justify-between gap-2 border-t border-line pt-4">
            {filters.page > 1 ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={directoryHref(filters, { page: filters.page - 1 })} rel="prev">
                  <ChevronLeft aria-hidden className="flip-rtl size-4" />{t('directory.previous')}
                </Link>
              </Button>
            ) : <span />}
            <p className="text-small font-medium text-ink-muted">{t('directory.pageOf', { page: filters.page, pages })}</p>
            {filters.page < pages ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={directoryHref(filters, { page: filters.page + 1 })} rel="next">
                  {t('directory.next')}<ChevronRight aria-hidden className="flip-rtl size-4" />
                </Link>
              </Button>
            ) : <span />}
          </nav>
        ) : null}
      </section>
    );
  }

  return (
    <div className="min-h-dvh bg-canvas">
      <PublicHeader />

      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <div className="border-b border-line bg-surface">
        <div className="mx-auto max-w-5xl px-4 py-8 sm:py-10">
          <p className="mb-1 text-small font-semibold uppercase tracking-wider text-accent">{t('directory.eyebrow')}</p>
          <h1 id="directory-title" className="text-title font-semibold tracking-tight text-ink sm:text-display">
            {t('directory.title')}
          </h1>
          <p className="mt-2 max-w-xl text-body text-ink-muted">{t('directory.subtitle')}</p>
          {listedTotal !== null && listedTotal > 0 ? (
            <p className="mt-3.5 inline-flex items-center gap-1.5 rounded-full border border-accent-line/60 bg-accent-soft px-3 py-0.5 text-small font-medium text-accent">
              <span aria-hidden className="size-1.5 rounded-full bg-accent" />
              {t('directory.results', { count: listedTotal })}
            </p>
          ) : null}
        </div>
      </div>

      <main id="main" tabIndex={-1} className="mx-auto grid max-w-5xl gap-6 px-4 py-6">
        <section aria-labelledby="directory-title" className="sr-only">
          <h1>{t('directory.title')}</h1>
        </section>

        {listedTotal !== 0 ? (
          <>
            <DirectorySearch
              key={directoryHref(filters)}
              filters={filters}
              cities={facets.status === 'ok' ? facets.data.cities.map((c) => c.name) : []}
              clinics={facets.status === 'ok' ? facets.data.clinics : []}
            />
            {specialties.length > 0 ? (
              <nav aria-label={t('directory.filterLabel')}>
                <ul className="flex flex-wrap gap-2">
                  <li>
                    <Link href={directoryHref(filters, { specialty: null })} className={chip(filters.specialty === null)} aria-current={filters.specialty === null ? 'page' : undefined}>
                      {t('directory.all')}
                      {listedTotal !== null ? <span className="tabular opacity-80">{formatNumber(locale, listedTotal)}</span> : null}
                    </Link>
                  </li>
                  {specialties.map((s) => (
                    <li key={s.code}>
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
              <p>
                <Link href="/medecins" className="focus-ring rounded-sm text-small font-medium text-accent hover:underline">{t('directory.clearFilters')}</Link>
              </p>
            ) : null}
          </>
        ) : null}

        {body}
        <p className="text-caption text-ink-subtle">{t('directory.note')}</p>
      </main>
    </div>
  );
}
