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
import { getSessionState } from '@/shared/lib/auth/session';
import { cn } from '@/shared/lib/cn';
import { formatNumber, formatTime } from '@/shared/lib/format';
import { Button } from '@/shared/ui/button';
import { EmptyState, ErrorState } from '@/shared/ui/states';

import { Brand } from '../_components/brand';
import { ServiceUnavailablePage } from '../_components/service-unavailable';
import { LocaleSwitcher } from '../_components/topbar';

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
  const [facets, results, session] = await Promise.all([loadDirectoryFacets(), searchDirectory(filters, locale), getSessionState()]);
  if (facets.status === 'unavailable' || results.status === 'unavailable') return <ServiceUnavailablePage />;
  const signedInWithPhone = session.status === 'signed_in' && Boolean(session.session.phone);

  const specialties = facets.status === 'ok' ? specialtyOptions(facets.data, locale, t('directory.otherSpecialty')) : [];
  const listedTotal = facets.status === 'ok' ? facets.data.total : null;
  const chip = (active: boolean) => cn(
    'focus-ring inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-small font-medium transition-colors',
    active ? 'border-primary bg-primary text-primary-fg' : 'border-line-strong bg-surface text-ink hover:bg-surface-sunken',
  );

  let body;
  if (results.status !== 'ok') {
    body = (
      <div className="rounded-lg border border-line bg-surface">
        <ErrorState title={t('directory.errorTitle')} description={t('directory.errorBody')} />
      </div>
    );
  } else if (listedTotal === 0) {
    body = (
      <div className="rounded-lg border border-line bg-surface">
        <EmptyState icon={Stethoscope} title={t('directory.emptyTitle')} description={t('directory.emptyBody')} />
      </div>
    );
  } else {
    const { doctors, total } = results.data;
    const pages = pageCount(total);
    const sections = sectionsOf(doctors, filters.sort, locale, t('directory.otherSpecialty'));
    const checked = lastChecked(doctors);
    body = (
      <section aria-labelledby="directory-results" className="grid gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="directory-results" className="text-heading text-ink" aria-live="polite">
            {t('directory.results', { count: total })}
          </h2>
          {checked && doctors[0] ? (
            <p className="text-caption text-ink-subtle">
              {t('directory.checkedAt', { time: formatTime(locale, checked, doctors[0].clinicTimezone) })}
            </p>
          ) : null}
        </div>

        {doctors.length === 0 ? (
          <div className="rounded-lg border border-line bg-surface">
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
              <section key={id ?? 'all'} aria-labelledby={id} aria-label={id ? undefined : t('directory.results', { count: total })} className="grid gap-3">
                {s.label ? <h3 id={id} className="text-heading text-ink">{s.label}</h3> : null}
                <ul className="grid gap-3 sm:grid-cols-2">
                  {s.doctors.map((d) => (
                    <li key={d.id}><DoctorCard doctor={d} locale={locale} t={t} /></li>
                  ))}
                </ul>
              </section>
            );
          })
        )}

        {pages > 1 ? (
          <nav aria-label={t('directory.pagination')} className="flex items-center justify-between gap-2 border-t border-line pt-3">
            {filters.page > 1 ? (
              <Button asChild variant="secondary">
                <Link href={directoryHref(filters, { page: filters.page - 1 })} rel="prev">
                  <ChevronLeft aria-hidden className="flip-rtl size-4" />{t('directory.previous')}
                </Link>
              </Button>
            ) : <span />}
            <p className="text-small text-ink-muted">{t('directory.pageOf', { page: filters.page, pages })}</p>
            {filters.page < pages ? (
              <Button asChild variant="secondary">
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
      <header className="sticky top-0 z-30 border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4">
          <Link href="/medecins" className="focus-ring rounded-md"><Brand /></Link>
          <div className="ms-auto flex items-center gap-1">
            <LocaleSwitcher />
            {signedInWithPhone ? (
              <Link href="/me" className="focus-ring rounded-sm px-2 text-small font-medium text-accent hover:underline">{t('booking.myAppointments')}</Link>
            ) : null}
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto grid max-w-5xl gap-5 px-4 py-6">
        <section aria-labelledby="directory-title" className="grid gap-1">
          <p className="text-small text-ink-muted">{t('directory.eyebrow')}</p>
          <h1 id="directory-title" className="text-title text-ink">{t('directory.title')}</h1>
          <p className="max-w-prose text-body text-ink-muted">{t('directory.subtitle')}</p>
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
