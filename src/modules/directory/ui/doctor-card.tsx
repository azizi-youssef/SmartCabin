import { Building2, CalendarClock, CalendarSearch, CalendarX2, MapPin } from 'lucide-react';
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
      <div className="rounded-md border border-success-line bg-success-bg px-3 py-2 text-small">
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
    <div className="rounded-md border border-line bg-surface-muted px-3 py-2 text-small text-ink-muted">
      <p className="flex items-center gap-1.5 text-caption">
        <Icon aria-hidden className="size-3.5 shrink-0 text-ink-subtle" />
        <span>{none ? t('directory.noSlot') : t('directory.unknownSlot')}</span>
      </p>
    </div>
  );
}

/**
 * One listed doctor, top to bottom: initials (no photo is stored), name, specialty; what the directory
 * knows about the next free slot; the clinic and where it is; the lowest online price; the two actions.
 * Nothing that is not in the data (no rating, no review). A resting card is a bordered surface; hover
 * only darkens the border and adds a light shadow.
 */
export function DoctorCard({ doctor, locale, t }: { doctor: DirectoryDoctor; locale: Locale; t: T }) {
  const name = doctorDisplayName(locale, doctor.name, doctor.nameAr);
  const specialty = doctor.specialtyCode ? localizedName(locale, doctor.specialtyFr, doctor.specialtyAr) : t('directory.otherSpecialty');
  const place = doctor.clinicAddress ? `${doctor.clinicAddress}, ${doctor.clinicCity}` : doctor.clinicCity;
  const available = doctor.availability === 'available';
  return (
    <article className="flex h-full flex-col gap-4 rounded-lg border border-line bg-surface p-4 transition-[border-color,box-shadow] duration-150 hover:border-line-strong hover:shadow-sm motion-reduce:transition-none sm:p-5">
      <div className="flex items-start gap-3.5">
        <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-accent-soft text-body font-semibold text-accent-hover">
          {doctorInitials(name)}
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h3 className="break-words text-heading text-ink">{name}</h3>
          <p className="text-small font-medium text-accent">{specialty}</p>
        </div>
      </div>

      <Availability doctor={doctor} locale={locale} t={t} />

      <div className="grid gap-1.5 text-small">
        <p className="flex items-start gap-2 font-medium text-ink">
          <Building2 aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-subtle" />
          <span className="min-w-0 break-words">{doctor.clinicName}</span>
        </p>
        <p className="flex items-start gap-2 text-ink-muted">
          <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-subtle" />
          <span className="min-w-0 break-words">{place}</span>
        </p>
      </div>

      <div className="mt-auto grid gap-3 border-t border-line pt-4">
        {doctor.minPriceMad ? (
          <p className="flex items-baseline justify-between gap-3">
            <span className="text-small text-ink-muted">{t('directory.priceFrom')}</span>
            <span className="tabular text-heading text-ink">{formatMoney(locale, doctor.minPriceMad)}</span>
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-2.5">
          <Button asChild variant="secondary" size="lg" className="w-full">
            <Link href={profileHref(doctor.id)}>
              {t('directory.viewProfile')}
              <span className="sr-only"> — {name}</span>
            </Link>
          </Button>
          <Button asChild variant={available ? 'primary' : 'secondary'} size="lg" className="w-full">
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
