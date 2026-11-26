import { z } from 'zod';

import type { Locale } from '@/i18n/routing';
import { localizedName } from '@/modules/catalog/names';

/*
 * Public doctor directory (/medecins, BR-P-04): pure helpers shared by the page and its tests.
 * The database decides who is listed, what is available and in which order (migration 0033);
 * these only read the address bar, build links and lay out what it returns.
 */

/** What the directory may say about a doctor's next free online slot (never inferred from an active account). */
export type DirectoryAvailability = 'available' | 'none' | 'unknown';

export interface DirectoryDoctor {
  id: string;
  name: string;
  nameAr: string | null;
  /** Specialty code, or null when the clinic gave none. */
  specialtyCode: string | null;
  specialtyFr: string | null;
  specialtyAr: string | null;
  clinicSlug: string;
  clinicName: string;
  clinicCity: string;
  clinicAddress: string | null;
  clinicTimezone: string;
  /** Lowest online price (decimal string, MAD). */
  minPriceMad: string | null;
  availability: DirectoryAvailability;
  /** Next free online slot, only when availability is 'available'. */
  nextSlotAt: string | null;
  /** When the background job last checked this doctor, or null if it never did. */
  checkedAt: string | null;
}

export interface DirectoryFacets {
  specialties: Array<{ code: string; labelFr: string | null; labelAr: string | null; count: number }>;
  cities: Array<{ name: string; count: number }>;
  clinics: Array<{ slug: string; name: string; city: string; count: number }>;
  /** Doctors listed in the whole directory. */
  total: number;
}

export const DIRECTORY_PAGE_SIZE = 24;
/** Address-bar values of the sort (French, like the other parameters) and their database names. */
export const DIRECTORY_SORTS = { specialite: 'specialty', nom: 'name', dispo: 'next_slot' } as const;
export type DirectorySort = keyof typeof DIRECTORY_SORTS;
export const AVAILABILITY_WINDOWS = [1, 3, 7, 14] as const;
export type AvailabilityWindow = (typeof AVAILABILITY_WINDOWS)[number];
/** Price ceilings offered in the filter (MAD). */
export const PRICE_CEILINGS = [150, 200, 300, 400, 500] as const;

export interface DirectoryFilters {
  q: string | null;
  /** Specialty code, or 'autres' for doctors without one. */
  specialty: string | null;
  city: string | null;
  /** Clinic slug. */
  clinic: string | null;
  maxPrice: number | null;
  withinDays: AvailabilityWindow | null;
  sort: DirectorySort;
  page: number;
}

export const DEFAULT_FILTERS: DirectoryFilters = {
  q: null, specialty: null, city: null, clinic: null, maxPrice: null, withinDays: null, sort: 'specialite', page: 1,
};

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
/** Trimmed text with collapsed spaces, or null when empty or too long to be a real search. */
const text = (max: number) => z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(max));
const parsers = {
  q: text(80),
  specialite: z.string().regex(/^(autres|[a-z0-9_]{2,40})$/),
  ville: text(80),
  cabinet: z.string().regex(/^[a-z0-9][a-z0-9-]{1,80}$/),
  prix: z.coerce.number().int().refine((n) => (PRICE_CEILINGS as readonly number[]).includes(n)),
  dispo: z.coerce.number().int().refine((n) => (AVAILABILITY_WINDOWS as readonly number[]).includes(n)),
  tri: z.enum(Object.keys(DIRECTORY_SORTS) as [DirectorySort, ...DirectorySort[]]),
  page: z.coerce.number().int().min(1).max(400),
};

/** The filters in the address bar. An invalid value is ignored, never an error. */
export function parseDirectoryFilters(params: Params): DirectoryFilters {
  const read = <K extends keyof typeof parsers>(key: K): z.output<(typeof parsers)[K]> | null => {
    const value = first(params[key]);
    if (value === undefined) return null;
    const parsed = parsers[key].safeParse(value);
    return parsed.success ? (parsed.data as z.output<(typeof parsers)[K]>) : null;
  };
  return {
    q: read('q'),
    specialty: read('specialite'),
    city: read('ville'),
    clinic: read('cabinet'),
    maxPrice: read('prix'),
    withinDays: read('dispo') as AvailabilityWindow | null,
    sort: read('tri') ?? 'specialite',
    page: read('page') ?? 1,
  };
}

/** A filter is set (the sort and the page are not filters). */
export function hasActiveFilters(f: DirectoryFilters): boolean {
  return Boolean(f.q || f.specialty || f.city || f.clinic || f.maxPrice || f.withinDays);
}

/**
 * Link to the directory with some filters changed. Changing anything but the page goes back to
 * page 1. Default values stay out of the address bar.
 */
export function directoryHref(current: DirectoryFilters, change: Partial<DirectoryFilters> = {}): string {
  const next: DirectoryFilters = { ...current, ...change };
  if (!('page' in change)) next.page = 1;
  const params = new URLSearchParams();
  if (next.q) params.set('q', next.q);
  if (next.specialty) params.set('specialite', next.specialty);
  if (next.city) params.set('ville', next.city);
  if (next.clinic) params.set('cabinet', next.clinic);
  if (next.maxPrice) params.set('prix', String(next.maxPrice));
  if (next.withinDays) params.set('dispo', String(next.withinDays));
  if (next.sort !== 'specialite') params.set('tri', next.sort);
  if (next.page > 1) params.set('page', String(next.page));
  const query = params.toString();
  return query ? `/medecins?${query}` : '/medecins';
}

/** What the page shows as a removable tag for each filter that is set. */
export type FilterTagKind = 'q' | 'specialty' | 'city' | 'clinic' | 'availability' | 'price';

export interface FilterTag {
  kind: FilterTagKind;
  /** The raw value: the text, the specialty code, the city, the clinic slug, the days, the ceiling. */
  value: string;
  /** The directory without this one filter (the others, and the sort, are kept; back to page 1). */
  removeHref: string;
}

/** The filters that are set, as tags, in reading order. The sort and the page are not filters. */
export function activeFilterTags(f: DirectoryFilters): FilterTag[] {
  const tags: FilterTag[] = [];
  if (f.q) tags.push({ kind: 'q', value: f.q, removeHref: directoryHref(f, { q: null }) });
  if (f.specialty) tags.push({ kind: 'specialty', value: f.specialty, removeHref: directoryHref(f, { specialty: null }) });
  if (f.city) tags.push({ kind: 'city', value: f.city, removeHref: directoryHref(f, { city: null }) });
  if (f.clinic) tags.push({ kind: 'clinic', value: f.clinic, removeHref: directoryHref(f, { clinic: null }) });
  if (f.withinDays) tags.push({ kind: 'availability', value: String(f.withinDays), removeHref: directoryHref(f, { withinDays: null }) });
  if (f.maxPrice) tags.push({ kind: 'price', value: String(f.maxPrice), removeHref: directoryHref(f, { maxPrice: null }) });
  return tags;
}

export function pageCount(total: number, size = DIRECTORY_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}

export interface DoctorSection {
  /** Specialty code ('autres' for none), or null when the list is not grouped. */
  code: string | null;
  label: string | null;
  doctors: DirectoryDoctor[];
}

/**
 * Sections of one page. Sorted by specialty, consecutive doctors of one specialty form a section
 * (the database already ordered them); any other sort gives one unlabelled section.
 */
export function sectionsOf(doctors: readonly DirectoryDoctor[], sort: DirectorySort, locale: Locale, otherLabel: string): DoctorSection[] {
  if (sort !== 'specialite') return doctors.length ? [{ code: null, label: null, doctors: [...doctors] }] : [];
  const sections: DoctorSection[] = [];
  for (const d of doctors) {
    const code = d.specialtyCode ?? 'autres';
    const last = sections.at(-1);
    if (last && last.code === code) last.doctors.push(d);
    else sections.push({ code, label: d.specialtyCode ? localizedName(locale, d.specialtyFr, d.specialtyAr) : otherLabel, doctors: [d] });
  }
  return sections;
}

/** Specialty filter entries in the reader's alphabetical order, "no specialty" last. */
export function specialtyOptions(facets: DirectoryFacets, locale: Locale, otherLabel: string): Array<{ code: string; label: string; count: number }> {
  const collator = new Intl.Collator(locale === 'ar' ? 'ar' : 'fr', { sensitivity: 'base' });
  return facets.specialties
    .map((s) => ({ code: s.code, label: s.code === 'autres' ? otherLabel : localizedName(locale, s.labelFr, s.labelAr), count: s.count }))
    .sort((a, b) => (a.code === 'autres' ? 1 : b.code === 'autres' ? -1 : collator.compare(a.label, b.label)));
}

/** Initials for the avatar, without a title such as "Dr" or "د.". */
export function doctorInitials(name: string): string {
  const words = name.replace(/^\s*(dr\.?|docteur|pr\.?|د\.?|الدكتور(?:ة)?)\s+/i, '').trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w.charAt(0).toLocaleUpperCase()).join('');
}

/** "today", "tomorrow" or null, for the clinic's local calendar. */
export function relativeDay(slotDay: string, today: string, tomorrow: string): 'today' | 'tomorrow' | null {
  if (slotDay === today) return 'today';
  if (slotDay === tomorrow) return 'tomorrow';
  return null;
}

/** The most recent availability check on a page, for "updated at" (null when none was checked). */
export function lastChecked(doctors: readonly DirectoryDoctor[]): string | null {
  let latest: string | null = null;
  for (const d of doctors) if (d.checkedAt && (!latest || d.checkedAt > latest)) latest = d.checkedAt;
  return latest;
}

/* ---------------------------------------------------------------------------
 * Doctor profile (/medecins/<id>, migration 0034) and its availability calendar.
 * ------------------------------------------------------------------------- */

export interface ProfileService {
  id: string;
  nameFr: string;
  nameAr: string | null;
  durationMinutes: number;
  /** Decimal string, MAD. */
  priceMad: string;
}

export interface DoctorProfile {
  id: string;
  name: string;
  nameAr: string | null;
  specialtyCode: string | null;
  specialtyFr: string | null;
  specialtyAr: string | null;
  clinicSlug: string;
  clinicName: string;
  clinicCity: string;
  clinicAddress: string | null;
  clinicPhone: string | null;
  clinicTimezone: string;
  /** Services open to online booking, cheapest first. */
  services: ProfileService[];
  /** Windows of the schedule that applies today; ISO weekdays (1 = Monday). */
  weeklyHours: Array<{ weekday: number; start: string; end: string }>;
}

/** The calendar covers what the booking page may offer: today and the 13 days after. */
export const CALENDAR_DAYS = 14;

/** Every day of the window, in order, with its free slots (an empty list when there are none). */
export function calendarDays(
  slots: readonly string[],
  timeZone: string,
  from: string,
  count = CALENDAR_DAYS,
): Array<{ day: string; slots: string[] }> {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const byDay = new Map<string, string[]>();
  for (const s of [...slots].sort((a, b) => new Date(a).getTime() - new Date(b).getTime())) {
    const day = fmt.format(new Date(s));
    byDay.set(day, [...(byDay.get(day) ?? []), s]);
  }
  return Array.from({ length: count }, (_, i) => {
    const day = shiftLocalDay(from, i);
    return { day, slots: byDay.get(day) ?? [] };
  });
}

/** The day to show: the one asked for when it is in the window, otherwise the first day with a free slot. */
export function pickDay(days: ReadonlyArray<{ day: string; slots: readonly string[] }>, wanted: string | null): string | null {
  if (wanted && days.some((d) => d.day === wanted)) return wanted;
  return days.find((d) => d.slots.length > 0)?.day ?? days[0]?.day ?? null;
}

/** All seven weekdays from Monday, each with its windows (none = not working that day). */
export function hoursByWeekday(hours: DoctorProfile['weeklyHours']): Array<{ weekday: number; windows: Array<{ start: string; end: string }> }> {
  return [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
    weekday,
    windows: hours.filter((h) => h.weekday === weekday).map(({ start, end }) => ({ start, end })),
  }));
}

/** The profile's address-bar choices: a service the doctor offers online, and a day (YYYY-MM-DD). */
export function parseProfileParams(
  params: Record<string, string | string[] | undefined>,
  services: readonly ProfileService[],
): { serviceId: string | null; day: string | null } {
  const service = first(params['service']);
  const day = first(params['jour']);
  return {
    serviceId: services.find((s) => s.id === service)?.id ?? services[0]?.id ?? null,
    day: day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null,
  };
}

/** The clinic's booking page with the doctor, and optionally the service and the slot, chosen. */
export function bookingHref(clinicSlug: string, doctorId: string, serviceId?: string | null, slot?: string | null): string {
  const params = new URLSearchParams({ medecin: doctorId });
  if (serviceId) params.set('service', serviceId);
  if (slot) params.set('creneau', slot);
  return `/c/${clinicSlug}?${params.toString()}`;
}

/** Link to a doctor's profile, keeping the chosen service and day. */
export function profileHref(doctorId: string, change: { serviceId?: string | null; day?: string | null } = {}): string {
  const params = new URLSearchParams();
  if (change.serviceId) params.set('service', change.serviceId);
  if (change.day) params.set('jour', change.day);
  const query = params.toString();
  return query ? `/medecins/${doctorId}?${query}` : `/medecins/${doctorId}`;
}

function shiftLocalDay(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
