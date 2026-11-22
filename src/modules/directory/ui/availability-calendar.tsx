import { CalendarX2 } from 'lucide-react';
import type { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { cn } from '@/shared/lib/cn';
import { formatLocalDay, formatTime, formatWeekdayName } from '@/shared/lib/format';
import { EmptyState } from '@/shared/ui/states';

import { bookingHref, profileHref } from '../domain';

type T = Awaited<ReturnType<typeof getTranslations>>;

interface Props {
  doctorId: string;
  clinicSlug: string;
  serviceId: string;
  timeZone: string;
  days: Array<{ day: string; slots: string[] }>;
  selectedDay: string | null;
  locale: Locale;
  t: T;
  /** Shown when no slot is free in the window (e.g. the clinic's phone). */
  noSlotHint?: string;
}

/**
 * Free online slots for the next 14 days, from the database (never computed here). Plain links,
 * no JavaScript: a day shows its slots; a slot opens the clinic's booking page with everything
 * chosen, where it is checked again before booking.
 */
export function AvailabilityCalendar({ doctorId, clinicSlug, serviceId, timeZone, days, selectedDay, locale, t, noSlotHint }: Props) {
  const total = days.reduce((sum, d) => sum + d.slots.length, 0);
  if (total === 0) {
    return (
      <div className="rounded-xl border border-line bg-surface shadow-xs">
        <EmptyState icon={CalendarX2} title={t('directory.profile.noSlotTitle')} description={noSlotHint ?? t('directory.profile.noSlotBody')} />
      </div>
    );
  }
  const selected = days.find((d) => d.day === selectedDay) ?? days[0]!;
  const dayLabel = (day: string) => formatLocalDay(locale, day);

  return (
    <div className="grid gap-3.5 rounded-xl border border-line bg-surface p-4 shadow-xs sm:p-5">
      <nav aria-label={t('directory.profile.daysLabel')} className="-mx-1 overflow-x-auto px-1 pb-1">
        <ul className="flex gap-2">
          {days.map((d) => {
            const [, , dd] = d.day.split('-');
            const isoWeekday = new Date(`${d.day}T12:00:00Z`).getUTCDay() || 7;
            const weekday = formatWeekdayName(locale, isoWeekday, 'short');
            const active = d.day === selected.day;
            const count = d.slots.length;
            const body = (
              <>
                <span className="text-caption text-current opacity-80">{weekday}</span>
                <span className="tabular text-heading font-semibold">{Number(dd)}</span>
                <span className="text-caption font-medium">{count > 0 ? t('directory.profile.slotCount', { count }) : '—'}</span>
              </>
            );
            const box = 'flex w-16 shrink-0 flex-col items-center gap-0.5 rounded-lg border px-1 py-2 text-center transition-all shadow-xs';
            return (
              <li key={d.day}>
                {count > 0 ? (
                  <Link
                    href={profileHref(doctorId, { serviceId, day: d.day })}
                    scroll={false}
                    aria-current={active ? 'date' : undefined}
                    aria-label={`${dayLabel(d.day)} — ${t('directory.profile.slotCount', { count })}`}
                    className={cn(box, 'focus-ring',
                      active ? 'border-primary bg-primary text-primary-fg shadow-sm scale-[1.02]' : 'border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-sunken')}
                  >
                    {body}
                  </Link>
                ) : (
                  <span className={cn(box, 'border-line/60 bg-surface-sunken/40 text-ink-subtle opacity-70')} aria-label={`${dayLabel(d.day)} — ${t('directory.profile.noSlotDay')}`}>
                    {body}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <section aria-labelledby="calendar-day" className="grid gap-2.5 pt-1">
        <h3 id="calendar-day" className="text-small font-semibold text-ink">
          {dayLabel(selected.day)}
          <span className="font-normal text-ink-muted"> · {t('directory.profile.slotCount', { count: selected.slots.length })}</span>
        </h3>
        {selected.slots.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line p-3 text-center text-small text-ink-muted">{t('directory.profile.noSlotDay')}</p>
        ) : (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
            {selected.slots.map((s) => (
              <li key={s}>
                <Link
                  href={bookingHref(clinicSlug, doctorId, serviceId, s)}
                  className="focus-ring flex h-9 items-center justify-center rounded-lg border border-accent-line bg-accent-soft text-small font-semibold text-accent-hover tabular transition-all hover:border-accent hover:bg-accent hover:text-primary-fg hover:shadow-xs active:scale-95"
                >
                  <time dateTime={s}>{formatTime(locale, s, timeZone)}</time>
                  <span className="sr-only"> — {t('directory.profile.bookThisSlot')}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="text-caption text-ink-subtle">{t('directory.profile.calendarNote', { count: total })}</p>
    </div>
  );
}
