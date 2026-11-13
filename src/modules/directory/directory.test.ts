import { describe, expect, it } from 'vitest';

import {
  DEFAULT_FILTERS, directoryHref, doctorInitials, hasActiveFilters, lastChecked, pageCount, parseDirectoryFilters,
  relativeDay, sectionsOf, specialtyOptions, type DirectoryDoctor, type DirectoryFacets,
} from './domain';

function doctor(id: string, over: Partial<DirectoryDoctor> = {}): DirectoryDoctor {
  return {
    id,
    name: `Dr ${id}`,
    nameAr: null,
    specialtyCode: null,
    specialtyFr: null,
    specialtyAr: null,
    clinicSlug: 'cabinet',
    clinicName: 'Cabinet',
    clinicCity: 'Nador',
    clinicAddress: null,
    clinicTimezone: 'Africa/Casablanca',
    minPriceMad: '200.00',
    availability: 'unknown',
    nextSlotAt: null,
    checkedAt: null,
    ...over,
  };
}

const cardio = { specialtyCode: 'cardiology', specialtyFr: 'Cardiologie', specialtyAr: 'أمراض القلب' };
const peds = { specialtyCode: 'pediatrics', specialtyFr: 'Pédiatrie', specialtyAr: 'طب الأطفال' };

describe('directory filters in the address bar', () => {
  it('reads every filter and ignores invalid or unknown values instead of failing', () => {
    expect(parseDirectoryFilters({
      q: '  Karim   Benali ', specialite: 'cardiology', ville: 'Nador', cabinet: 'cabinet-amal', prix: '300', dispo: '7', tri: 'dispo', page: '3',
    })).toEqual({ q: 'Karim Benali', specialty: 'cardiology', city: 'Nador', clinic: 'cabinet-amal', maxPrice: 300, withinDays: 7, sort: 'dispo', page: 3 });

    expect(parseDirectoryFilters({
      q: '   ', specialite: '<script>', ville: 'x'.repeat(81), cabinet: 'Not a slug!', prix: '250', dispo: '5', tri: 'prix', page: '0',
    })).toEqual(DEFAULT_FILTERS);
    expect(parseDirectoryFilters({ q: 'a'.repeat(81) }).q).toBeNull();
    expect(parseDirectoryFilters({ specialite: ['autres', 'cardiology'], page: '401' })).toMatchObject({ specialty: 'autres', page: 1 });
    expect(parseDirectoryFilters({})).toEqual(DEFAULT_FILTERS);
  });

  it('builds links that keep the other filters, go back to page 1 and leave defaults out', () => {
    const current = parseDirectoryFilters({ q: 'karim', ville: 'Nador', tri: 'nom', page: '2' });
    expect(directoryHref(current)).toBe('/medecins?q=karim&ville=Nador&tri=nom');
    expect(directoryHref(current, { specialty: 'pediatrics' })).toBe('/medecins?q=karim&specialite=pediatrics&ville=Nador&tri=nom');
    expect(directoryHref(current, { page: 3 })).toBe('/medecins?q=karim&ville=Nador&tri=nom&page=3');
    expect(directoryHref(current, { q: null, city: null, sort: 'specialite' })).toBe('/medecins');
    expect(directoryHref(DEFAULT_FILTERS, { q: 'é & ?' })).toBe('/medecins?q=%C3%A9+%26+%3F');
    // A link reads back as the same filters.
    const params = Object.fromEntries(new URLSearchParams(directoryHref(current, { page: 3 }).split('?')[1]));
    expect(parseDirectoryFilters(params)).toEqual({ ...current, page: 3 });
  });

  it('tells filters apart from the sort and the page', () => {
    expect(hasActiveFilters(DEFAULT_FILTERS)).toBe(false);
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, sort: 'nom', page: 4 })).toBe(false);
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, withinDays: 3 })).toBe(true);
  });

  it('counts pages, at least one', () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(24)).toBe(1);
    expect(pageCount(25)).toBe(2);
  });
});

describe('directory layout', () => {
  it('groups consecutive doctors of one specialty when sorted by specialty, in the database order', () => {
    const page = [doctor('A', cardio), doctor('B', cardio), doctor('C', peds), doctor('D')];
    expect(sectionsOf(page, 'specialite', 'fr', 'Autres').map((s) => [s.code, s.label, s.doctors.map((d) => d.id)])).toEqual([
      ['cardiology', 'Cardiologie', ['A', 'B']],
      ['pediatrics', 'Pédiatrie', ['C']],
      ['autres', 'Autres', ['D']],
    ]);
    expect(sectionsOf(page, 'specialite', 'ar', 'أخرى')[0]!.label).toBe('أمراض القلب');
    expect(sectionsOf(page, 'dispo', 'fr', 'Autres')).toEqual([{ code: null, label: null, doctors: page }]);
    expect(sectionsOf([], 'nom', 'fr', 'Autres')).toEqual([]);
  });

  it('orders specialty filters for the reader, "no specialty" last', () => {
    const facets: DirectoryFacets = {
      specialties: [
        { code: 'autres', labelFr: null, labelAr: null, count: 2 },
        { code: 'pediatrics', labelFr: 'Pédiatrie', labelAr: 'طب الأطفال', count: 1 },
        { code: 'cardiology', labelFr: 'Cardiologie', labelAr: 'أمراض القلب', count: 3 },
      ],
      cities: [],
      clinics: [],
      total: 6,
    };
    expect(specialtyOptions(facets, 'fr', 'Autres').map((s) => s.label)).toEqual(['Cardiologie', 'Pédiatrie', 'Autres']);
    expect(specialtyOptions(facets, 'ar', 'أخرى').at(-1)).toEqual({ code: 'autres', label: 'أخرى', count: 2 });
  });

  it('shows initials without the title', () => {
    expect(doctorInitials('Dr Karim Benali')).toBe('KB');
    expect(doctorInitials('dr. amal')).toBe('A');
    expect(doctorInitials('Salma El Idrissi')).toBe('SE');
    expect(doctorInitials('د. أحمد الإدريسي')).toBe('أا');
  });

  it('names today and tomorrow in the clinic calendar', () => {
    expect(relativeDay('2026-11-12', '2026-11-12', '2026-11-13')).toBe('today');
    expect(relativeDay('2026-11-13', '2026-11-12', '2026-11-13')).toBe('tomorrow');
    expect(relativeDay('2026-11-14', '2026-11-12', '2026-11-13')).toBeNull();
  });

  it('reports the latest availability check of a page, or none', () => {
    expect(lastChecked([doctor('A'), doctor('B')])).toBeNull();
    expect(lastChecked([
      doctor('A', { checkedAt: '2026-11-13T10:00:00+00:00' }), doctor('B', { checkedAt: '2026-11-13T10:02:00+00:00' }), doctor('C'),
    ])).toBe('2026-11-13T10:02:00+00:00');
  });
});
