import { CalendarClock, CalendarSearch, CalendarX2, MapPin } from 'lucide-react';
import type { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { doctorDisplayName, localizedName } from '@/modules/catalog/names';
import { cn } from '@/shared/lib/cn';
import { formatMoney, formatTime, formatWeekdayDay } from '@/shared/lib/format';
import { addDays, localDay, today } from '@/shared/lib/time';
import { Button } from '@/shared/ui/button';

import { doctorInitials, relativeDay, type DirectoryDoctor } from '../domain';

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
      <p className="flex items-start gap-1.5 text-small text-ink">
        <CalendarClock aria-hidden className={cn('mt-0.5 size-4 shrink-0', when ? 'text-success' : 'text-accent')} />
        <span>
          <span className="text-ink-muted">{t('directory.nextLabel')}</span>{' '}
          <time dateTime={doctor.nextSlotAt} className="font-medium">{label}</time>
        </span>
      </p>
    );
  }
  const none = doctor.availability === 'none';
  const Icon = none ? CalendarX2 : CalendarSearch;
  return (
    <p className="flex items-start gap-1.5 text-small text-ink-muted">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-subtle" />
      <span>{none ? t('directory.noSlot') : t('directory.unknownSlot')}</span>
    </p>
  );
}

/** One listed doctor: identity, specialty, clinic, price, availability, booking action. */
export function DoctorCard({ doctor, locale, t }: { doctor: DirectoryDoctor; locale: Locale; t: T }) {
  const name = doctorDisplayName(locale, doctor.name, doctor.nameAr);
  const specialty = doctor.specialtyCode ? localizedName(locale, doctor.specialtyFr, doctor.specialtyAr) : t('directory.otherSpecialty');
  const place = doctor.clinicAddress ? `${doctor.clinicAddress}, ${doctor.clinicCity}` : doctor.clinicCity;
  const available = doctor.availability === 'available';
  return (
    <article className="flex h-full flex-col gap-3 rounded-lg border border-line bg-surface p-4">
      <div className="flex items-start gap-3">
        <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent-soft text-small font-semibold text-accent-hover">
          {doctorInitials(name)}
        </span>
        <div className="grid min-w-0 gap-0.5">
          <h3 className="text-heading text-ink">{name}</h3>
          <p className="text-small text-ink-muted">{specialty}</p>
        </div>
      </div>
      <div className="grid gap-0.5 border-t border-line pt-3">
        <p className="text-small font-medium text-ink">{doctor.clinicName}</p>
        <p className="flex items-start gap-1 text-small text-ink-muted">
          <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-subtle" />
          <span>{place}</span>
        </p>
      </div>
      <Availability doctor={doctor} locale={locale} t={t} />
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        {doctor.minPriceMad ? (
          <span className="text-small text-ink-muted">
            {t('directory.priceFrom')} <span className="tabular font-medium text-ink">{formatMoney(locale, doctor.minPriceMad)}</span>
          </span>
        ) : <span />}
        <Button asChild variant={available ? 'primary' : 'secondary'}>
          <Link href={`/c/${doctor.clinicSlug}?medecin=${doctor.id}`}>
            {available ? t('directory.book') : t('directory.seeClinic')}
            <span className="sr-only"> — {name}</span>
          </Link>
        </Button>
      </div>
    </article>
  );
}
