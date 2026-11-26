import { CalendarClock, ChevronLeft, MapPin, Phone } from 'lucide-react';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { doctorDisplayName, localizedName } from '@/modules/catalog/names';
import {
  bookingHref, CALENDAR_DAYS, calendarDays, doctorInitials, hoursByWeekday, parseProfileParams, pickDay, profileHref, relativeDay,
} from '@/modules/directory/domain';
import { loadDoctorProfile, loadDoctorSlots } from '@/modules/directory/queries';
import { AvailabilityCalendar } from '@/modules/directory/ui/availability-calendar';
import { cn } from '@/shared/lib/cn';
import { formatMoney, formatTime, formatWeekdayDay, formatWeekdayName } from '@/shared/lib/format';
import { formatPhone } from '@/shared/lib/phone';
import { addDays, localDay, today } from '@/shared/lib/time';
import { Button } from '@/shared/ui/button';
import { ErrorState } from '@/shared/ui/states';

import { ServiceUnavailablePage } from '../../_components/service-unavailable';
import { PublicContainer } from '../_components/public-container';
import { PublicHeader } from '../_components/public-header';

export async function generateMetadata({ params }: { params: Promise<{ doctorId: string }> }) {
  const { doctorId } = await params;
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations('directory');
  const profile = await loadDoctorProfile(doctorId);
  if (profile.status !== 'ok') return { title: t('title') };
  const p = profile.data;
  const specialty = p.specialtyCode ? localizedName(locale, p.specialtyFr, p.specialtyAr) : null;
  return {
    title: doctorDisplayName(locale, p.name, p.nameAr),
    description: [specialty, p.clinicName, p.clinicCity].filter(Boolean).join(' · '),
  };
}

/**
 * A listed doctor's public profile (migration 0034): identity, clinic, online prices, the hours
 * of the schedule that applies today, and the free online slots of the next 14 days, read live
 * from the database. Only what the directory and the clinic's booking page already show; a doctor
 * the directory may not list answers "not found".
 */
export default async function DoctorProfilePage({ params, searchParams }: {
  params: Promise<{ doctorId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { doctorId } = await params;
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const profile = await loadDoctorProfile(doctorId);
  if (profile.status === 'unavailable') return <ServiceUnavailablePage />;
  if (profile.status === 'error') {
    if (profile.code === 'NOT_FOUND') notFound();
    return <ServiceUnavailablePage />;
  }
  const p = profile.data;
  const tz = p.clinicTimezone;
  const { serviceId, day } = parseProfileParams(await searchParams, p.services);
  const from = today(tz);
  const slots = serviceId
    ? await loadDoctorSlots({ clinicSlug: p.clinicSlug, doctorId: p.id, serviceId, from, to: addDays(from, CALENDAR_DAYS - 1) })
    : null;
  const days = slots?.status === 'ok' ? calendarDays(slots.data, tz, from) : null;
  const nextSlot = days?.find((d) => d.slots.length > 0)?.slots[0] ?? null;

  const name = doctorDisplayName(locale, p.name, p.nameAr);
  const specialty = p.specialtyCode ? localizedName(locale, p.specialtyFr, p.specialtyAr) : t('directory.otherSpecialty');
  const place = p.clinicAddress ? `${p.clinicAddress}, ${p.clinicCity}` : p.clinicCity;
  const service = p.services.find((s) => s.id === serviceId) ?? null;
  const noSlotHint = p.clinicPhone ? t('directory.profile.noSlotPhone', { phone: formatPhone(p.clinicPhone) }) : undefined;

  let nextLabel: string | null = null;
  if (nextSlot) {
    const local = today(tz);
    const when = relativeDay(localDay(new Date(nextSlot), tz), local, addDays(local, 1));
    const time = formatTime(locale, nextSlot, tz);
    nextLabel = when === 'today'
      ? t('directory.nextToday', { time })
      : when === 'tomorrow' ? t('directory.nextTomorrow', { time }) : t('directory.nextOn', { date: formatWeekdayDay(locale, nextSlot, tz), time });
  }

  return (
    <div className="min-h-dvh bg-canvas">
      <PublicHeader />
      <PublicContainer as="main" id="main" tabIndex={-1} className="grid gap-5 py-6 outline-none lg:py-8">
        <Link href="/medecins" className="focus-ring inline-flex w-fit items-center gap-1 rounded-sm text-small font-medium text-accent hover:underline">
          <ChevronLeft aria-hidden className="size-4 flip-rtl" />{t('directory.profile.back')}
        </Link>

        <section aria-labelledby="doctor-name" className="grid gap-4 rounded-xl border border-line bg-surface p-5 shadow-xs sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-start sm:p-6">
          <span aria-hidden className="flex size-16 items-center justify-center rounded-full bg-accent-soft text-title font-bold text-accent-hover ring-4 ring-accent/10">
            {doctorInitials(name)}
          </span>
          <div className="grid min-w-0 gap-1">
            <h1 id="doctor-name" className="text-title font-semibold tracking-tight text-ink sm:text-display">{name}</h1>
            <p className="text-body font-medium text-accent">{specialty}</p>
            <p className="mt-1 text-body font-semibold text-ink">{p.clinicName}</p>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-ink-muted">
              <span className="inline-flex items-center gap-1.5"><MapPin aria-hidden className="size-4 shrink-0 text-ink-subtle" />{place}</span>
              {p.clinicPhone ? (
                <a href={`tel:${p.clinicPhone}`} className="focus-ring inline-flex items-center gap-1.5 rounded-sm hover:text-ink" dir="ltr">
                  <Phone aria-hidden className="size-4 text-ink-subtle" />{formatPhone(p.clinicPhone)}
                </a>
              ) : null}
            </p>
            {days ? (
              <p className={cn('mt-2 inline-flex items-center gap-2 rounded-lg px-2.5 py-1 text-small', nextSlot ? 'bg-success-bg/60 text-ink' : 'bg-surface-sunken/40 text-ink-muted')}>
                <CalendarClock aria-hidden className={cn('size-4 shrink-0', nextSlot ? 'text-success' : 'text-ink-subtle')} />
                {nextSlot && nextLabel ? (
                  <span>
                    <span className="text-ink-muted">{t('directory.nextLabel')}</span>{' '}
                    <time dateTime={nextSlot} className="font-semibold text-ink">{nextLabel}</time>
                    {service && p.services.length > 1 ? <span className="text-ink-muted"> · {localizedName(locale, service.nameFr, service.nameAr)}</span> : null}
                  </span>
                ) : (
                  <span>{t('directory.noSlot')}</span>
                )}
              </p>
            ) : null}
          </div>
          <Button asChild variant="primary" size="lg" className="shadow-xs sm:self-center font-semibold">
            <Link href={bookingHref(p.clinicSlug, p.id, serviceId)}>{t('directory.book')}</Link>
          </Button>
        </section>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
          <section aria-labelledby="availability-title" className="grid gap-3">
            <h2 id="availability-title" className="text-heading font-semibold text-ink">{t('directory.profile.availabilityTitle')}</h2>
            {p.services.length > 1 ? (
              <nav aria-label={t('directory.profile.servicesLabel')}>
                <ul className="flex flex-wrap gap-2">
                  {p.services.map((s) => {
                    const active = s.id === serviceId;
                    return (
                      <li key={s.id}>
                        <Link
                          href={profileHref(p.id, { serviceId: s.id })}
                          scroll={false}
                          aria-current={active ? 'true' : undefined}
                          className={cn('focus-ring inline-flex h-8 sm:h-9 items-center gap-1.5 rounded-full border px-3 sm:px-3.5 text-small font-medium transition-all shadow-xs',
                            active ? 'border-primary bg-primary text-primary-fg shadow-sm' : 'border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-sunken')}
                        >
                          {localizedName(locale, s.nameFr, s.nameAr)}
                          <span className="opacity-80">{t('booking.minutes', { minutes: s.durationMinutes })}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </nav>
            ) : null}
            {!serviceId ? (
              <div className="rounded-xl border border-line bg-surface shadow-xs">
                <ErrorState title={t('directory.profile.noServiceTitle')} description={noSlotHint ?? t('directory.profile.noSlotBody')} />
              </div>
            ) : days === null ? (
              <div className="rounded-xl border border-line bg-surface shadow-xs">
                <ErrorState
                  title={t('directory.profile.slotsErrorTitle')}
                  description={t('directory.profile.slotsErrorBody')}
                  action={<Button asChild variant="secondary" size="sm"><Link href={bookingHref(p.clinicSlug, p.id, serviceId)}>{t('directory.seeClinic')}</Link></Button>}
                />
              </div>
            ) : (
              <AvailabilityCalendar
                doctorId={p.id}
                clinicSlug={p.clinicSlug}
                serviceId={serviceId}
                timeZone={tz}
                days={days}
                selectedDay={pickDay(days, day)}
                locale={locale}
                t={t}
                noSlotHint={noSlotHint}
              />
            )}
          </section>

          <div className="grid content-start gap-6">
            <section aria-labelledby="prices-title" className="grid gap-3">
              <h2 id="prices-title" className="text-heading font-semibold text-ink">{t('directory.profile.pricesTitle')}</h2>
              <ul className="grid overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
                {p.services.map((s) => (
                  <li key={s.id} className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0 hover:bg-surface-sunken/40 transition-colors">
                    <span className="grid gap-0.5">
                      <span className="text-body font-medium text-ink">{localizedName(locale, s.nameFr, s.nameAr)}</span>
                      <span className="text-caption text-ink-muted">{t('booking.minutes', { minutes: s.durationMinutes })}</span>
                    </span>
                    <span className="tabular text-body font-semibold text-accent">{formatMoney(locale, s.priceMad)}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section aria-labelledby="hours-title" className="grid gap-3">
              <h2 id="hours-title" className="text-heading font-semibold text-ink">{t('directory.profile.hoursTitle')}</h2>
              {p.weeklyHours.length === 0 ? (
                <p className="rounded-xl border border-line bg-surface px-4 py-3 text-small text-ink-muted shadow-xs">{t('directory.profile.hoursUnknown')}</p>
              ) : (
                <dl className="grid overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
                  {hoursByWeekday(p.weeklyHours).map((d) => (
                    <div key={d.weekday} className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-2.5 last:border-b-0 hover:bg-surface-sunken/30 transition-colors">
                      <dt className="text-small text-ink-muted first-letter:uppercase">{formatWeekdayName(locale, d.weekday)}</dt>
                      <dd className={cn('text-small font-medium tabular', d.windows.length ? 'text-ink' : 'text-ink-subtle')} dir={d.windows.length ? 'ltr' : undefined}>
                        {d.windows.length ? d.windows.map((w) => `${w.start}–${w.end}`).join(', ') : t('directory.profile.dayOff')}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className="text-caption text-ink-subtle">{t('directory.profile.hoursNote')}</p>
            </section>
          </div>
        </div>
        <p className="text-caption text-ink-subtle">{t('directory.profile.note')}</p>
      </PublicContainer>
    </div>
  );
}
