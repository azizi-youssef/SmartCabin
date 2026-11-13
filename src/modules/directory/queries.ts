import 'server-only';

import { unstable_cache } from 'next/cache';
import { z } from 'zod';

import type { Locale } from '@/i18n/routing';
import { toErrorCode } from '@/shared/lib/errors';
import type { Loaded } from '@/shared/lib/result';
import { getPublicSupabase } from '@/shared/lib/supabase/public';

import { DIRECTORY_PAGE_SIZE, DIRECTORY_SORTS, type DirectoryDoctor, type DirectoryFacets, type DirectoryFilters } from './domain';

/*
 * Public directory reads (migration 0033). Both functions read precomputed availability, so an
 * anonymous request costs a few small queries. Searches are not cached here: their keys are free
 * text, and a cache keyed by visitor input would grow without bound. The filter values, the same
 * for everyone, are cached for a minute.
 */

const money = z.union([z.number(), z.string()]).nullable().transform((v) => (v === null ? null : Number(v).toFixed(2)));

const row = z.object({
  doctor_id: z.uuid(),
  doctor_name: z.string(),
  doctor_name_ar: z.string().nullable(),
  specialty_code: z.string().nullable(),
  specialty_name_fr: z.string().nullable(),
  specialty_name_ar: z.string().nullable(),
  clinic_slug: z.string(),
  clinic_name: z.string(),
  clinic_city: z.string(),
  clinic_address: z.string().nullable(),
  clinic_timezone: z.string(),
  min_price_mad: money,
  availability: z.enum(['available', 'none', 'unknown']),
  next_slot_at: z.string().nullable(),
  checked_at: z.string().nullable(),
  total_count: z.number().int(),
});

function failed(error: unknown): Loaded<never> {
  const code = toErrorCode(error);
  return code === 'UNAVAILABLE' ? { status: 'unavailable' } : { status: 'error', code };
}

export interface DirectoryPage {
  doctors: DirectoryDoctor[];
  /** Doctors matching the filters, over every page. */
  total: number;
}

/** One page of listed doctors matching the filters, in the database's order. */
export async function searchDirectory(filters: DirectoryFilters, locale: Locale): Promise<Loaded<DirectoryPage>> {
  const supabase = getPublicSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('public_search_directory', {
    p_query: filters.q,
    p_specialty: filters.specialty,
    p_city: filters.city,
    p_clinic: filters.clinic,
    p_max_price: filters.maxPrice,
    p_within_days: filters.withinDays,
    p_sort: DIRECTORY_SORTS[filters.sort],
    p_locale: locale,
    p_limit: DIRECTORY_PAGE_SIZE,
    p_offset: (filters.page - 1) * DIRECTORY_PAGE_SIZE,
  });
  if (error) return failed(error);
  const parsed = z.array(row).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: {
      total: parsed.data[0]?.total_count ?? 0,
      doctors: parsed.data.map((r) => ({
        id: r.doctor_id,
        name: r.doctor_name,
        nameAr: r.doctor_name_ar,
        specialtyCode: r.specialty_code,
        specialtyFr: r.specialty_name_fr,
        specialtyAr: r.specialty_name_ar,
        clinicSlug: r.clinic_slug,
        clinicName: r.clinic_name,
        clinicCity: r.clinic_city,
        clinicAddress: r.clinic_address,
        clinicTimezone: r.clinic_timezone,
        minPriceMad: r.min_price_mad,
        availability: r.availability,
        nextSlotAt: r.next_slot_at,
        checkedAt: r.checked_at,
      })),
    },
  };
}

const facetRow = z.object({
  kind: z.enum(['specialty', 'city', 'clinic']),
  code: z.string(),
  label_fr: z.string().nullable(),
  label_ar: z.string().nullable(),
  detail: z.string().nullable(),
  doctors: z.number().int(),
});

class FacetsReadError extends Error {
  constructor(readonly outcome: Loaded<never>) {
    super('directory facets read failed');
  }
}

const readFacets = unstable_cache(
  async (): Promise<DirectoryFacets> => {
    const supabase = getPublicSupabase();
    if (!supabase) throw new FacetsReadError({ status: 'unavailable' });
    const { data, error } = await supabase.rpc('public_directory_facets');
    if (error) throw new FacetsReadError(failed(error));
    const parsed = z.array(facetRow).safeParse(data);
    if (!parsed.success) throw new FacetsReadError({ status: 'error', code: 'INTERNAL' });
    const rows = parsed.data;
    const specialties = rows.filter((r) => r.kind === 'specialty')
      .map((r) => ({ code: r.code, labelFr: r.label_fr, labelAr: r.label_ar, count: r.doctors }));
    return {
      specialties,
      cities: rows.filter((r) => r.kind === 'city').map((r) => ({ name: r.code, count: r.doctors }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
      clinics: rows.filter((r) => r.kind === 'clinic').map((r) => ({ slug: r.code, name: r.label_fr ?? r.code, city: r.detail ?? '', count: r.doctors }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
      total: specialties.reduce((sum, s) => sum + s.count, 0),
    };
  },
  ['public-directory-facets-v1'],
  { revalidate: 60 },
);

/** Filter values (specialties, cities, clinics) with their number of listed doctors. Failures are not cached. */
export async function loadDirectoryFacets(): Promise<Loaded<DirectoryFacets>> {
  try {
    return { status: 'ok', data: await readFacets() };
  } catch (e) {
    if (e instanceof FacetsReadError) return e.outcome;
    return { status: 'unavailable' };
  }
}
