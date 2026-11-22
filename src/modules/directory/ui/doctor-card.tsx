import { CalendarClock, CalendarSearch, CalendarX2, MapPin } from 'lucide-react';
import type { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { doctorDisplayName, localizedName } from '@/modules/catalog/names';
import { formatMoney, formatTime, formatWeekdayDay } from '@/shared/lib/format';
import { addDays, localDay, today } from '@/shared/lib/time';
import { Button } from '@/shared/ui/button';

import { bookingHref, doctorInitials, profileHref, relativeDay, type DirectoryDoctor } from '../domain';

type T = Awaited<ReturnType<typeof getTranslations>>;

/**
 * What the directory knows about the next free online slot. "Available" only when the
 * background check found one recently; otherwise it says so, or says nothing it cannot know.
 */
function Availability({ doctor, locale, t }: { doctor: DirectoryDoctor; locale: Locale; t: T }) {
  if (doctor.availability === 'available' && doctor.nextSlotAt) {
    const tz = doctor.clinicTimezone;
    const local = today(tz);
    const when = relativeDay(localDay(new Date(doctor.nextSlotAt), tz), local, addDays(local, 1));
    const time = formatTime(locale, doctor.nextSlotAt, tz);
    const label = when === 'today'
      ? t('directory.nextToday', { time })
      : when === 'tomorrow'
        ? t('directory.nextTomorrow', { time })
        : t('directory.nextOn', { date: formatWeekdayDay(locale, doctor.nextSlotAt, tz), time });
    return (
      <div className="rounded-lg border border-success-line/60 bg-success-bg/40 px-3 py-2 text-small">
        <p className="flex items-center gap-1.5 text-caption font-medium text-success">
          <CalendarClock aria-hidden className="size-3.5 shrink-0" />
          <span>{t('directory.nextLabel')}</span>
        </p>
        <time dateTime={doctor.nextSlotAt} className="mt-0.5 block font-semibold text-ink">
          {label}
        </time>
      </div>
    );
  }
  const none = doctor.availability === 'none';
  const Icon = none ? CalendarX2 : CalendarSearch;
  return (
    <div className="rounded-lg border border-line/60 bg-surface-sunken/40 px-3 py-2 text-small text-ink-muted">
      <p className="flex items-center gap-1.5 text-caption">
        <Icon aria-hidden className="size-3.5 shrink-0 text-ink-subtle" />
        <span>{none ? t('directory.noSlot') : t('directory.unknownSlot')}</span>
      </p>
    </div>
  );
}

/** One listed doctor: identity, specialty, clinic, price, availability, booking action. */
export function DoctorCard({ doctor, locale, t }: { doctor: DirectoryDoctor; locale: Locale; t: T }) {
  const name = doctorDisplayName(locale, doctor.name, doctor.nameAr);
  const specialty = doctor.specialtyCode ? localizedName(locale, doctor.specialtyFr, doctor.specialtyAr) : t('directory.otherSpecialty');
  const place = doctor.clinicAddress ? `${doctor.clinicAddress}, ${doctor.clinicCity}` : doctor.clinicCity;
  const available = doctor.availability === 'available';
  return (
    <article className="group flex h-full flex-col rounded-xl border border-line bg-surface p-4 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-md">
      {/* Header: Avatar + Doctor Name & Specialty */}
      <div className="flex items-start gap-3">
        <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-accent-soft text-small font-bold text-accent-hover ring-2 ring-accent/10">
          {doctorInitials(name)}
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h3 className="truncate text-heading font-semibold text-ink transition-colors group-hover:text-accent">
            {name}
          </h3>
          <p className="truncate text-small font-medium text-accent">
            {specialty}
          </p>
        </div>
      </div>

      {/* Clinic & Location */}
      <div className="mt-3 grid gap-0.5 border-t border-line/70 pt-2.5">
        <p className="truncate text-small font-medium text-ink">{doctor.clinicName}</p>
        <p className="flex items-center gap-1 text-caption text-ink-muted">
          <MapPin aria-hidden className="size-3.5 shrink-0 text-ink-subtle" />
          <span className="truncate">{place}</span>
        </p>
      </div>

      {/* Slot Availability Banner */}
      <div className="mt-3">
        <Availability doctor={doctor} locale={locale} t={t} />
      </div>

      {/* Footer: Price & Booking Actions */}
      <div className="mt-auto grid gap-2.5 border-t border-line/70 pt-3">
        {doctor.minPriceMad ? (
          <div className="flex items-baseline justify-between text-caption text-ink-muted">
            <span>{t('directory.priceFrom')}</span>
            <span className="tabular font-semibold text-ink">{formatMoney(locale, doctor.minPriceMad)}</span>
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <Button asChild variant="secondary" size="sm" className="w-full">
            <Link href={profileHref(doctor.id)}>
              {t('directory.viewProfile')}
              <span className="sr-only"> — {name}</span>
            </Link>
          </Button>
          <Button asChild variant={available ? 'primary' : 'secondary'} size="sm" className="w-full font-medium">
            <Link href={bookingHref(doctor.clinicSlug, doctor.id)}>
              {available ? t('directory.book') : t('directory.seeClinic')}
              <span className="sr-only"> — {name}</span>
            </Link>
          </Button>
        </div>
      </div>
    </article>
  );
}
