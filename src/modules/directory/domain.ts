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
