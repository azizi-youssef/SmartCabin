import { ChevronLeft, ChevronRight, SearchX } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { directoryHref, lastChecked, pageCount, sectionsOf, type DirectoryFilters } from '@/modules/directory/domain';
import { searchDirectory } from '@/modules/directory/queries';
import { DoctorCard } from '@/modules/directory/ui/doctor-card';
import { formatTime } from '@/shared/lib/format';
import { Button } from '@/shared/ui/button';
import { EmptyState, ErrorState } from '@/shared/ui/states';

/**
 * The results of one search: count, doctors in sections or one list, pages. It reads the database itself,
 * so the page can wrap it in a `Suspense` keyed by the search and show a placeholder here while the search
 * panel, the filters and their tags stay in place.
 *
 * States: error (with a retry link), no match (with the reset), a page beyond the last one, and the doctors.
 */
export async function DirectoryResults({ filters, locale }: { filters: DirectoryFilters; locale: Locale }) {
  const t = await getTranslations();
  const results = await searchDirectory(filters, locale);

  if (results.status !== 'ok') {
    return (
      <div className="rounded-lg border border-line bg-surface">
        <ErrorState
          title={t('directory.errorTitle')}
          description={t('directory.errorBody')}
          action={
            <Button asChild variant="secondary">
              <Link href={directoryHref(filters, { page: filters.page })}>{t('common.retry')}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const { doctors, total } = results.data;
  const pages = pageCount(total);
  const sections = sectionsOf(doctors, filters.sort, locale, t('directory.otherSpecialty'));
  const checked = lastChecked(doctors);

  return (
    <section aria-labelledby="directory-results" className="grid gap-5">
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
            <section key={id ?? 'all'} aria-labelledby={id} aria-label={id ? undefined : t('directory.results', { count: total })} className="grid gap-4">
              {s.label ? (
                <h3 id={id} className="flex items-center gap-2 text-heading text-ink">
                  <span className="size-2 rounded-full bg-accent" aria-hidden />
                  {s.label}
                </h3>
              ) : null}
              <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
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
            <Button asChild variant="secondary" size="lg">
              <Link href={directoryHref(filters, { page: filters.page - 1 })} rel="prev">
                <ChevronLeft aria-hidden className="flip-rtl size-4" />{t('directory.previous')}
              </Link>
            </Button>
          ) : <span />}
          <p className="text-small font-medium text-ink-muted">{t('directory.pageOf', { page: filters.page, pages })}</p>
          {filters.page < pages ? (
            <Button asChild variant="secondary" size="lg">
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
