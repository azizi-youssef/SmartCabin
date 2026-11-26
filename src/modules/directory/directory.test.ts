import { describe, expect, it } from 'vitest';

import { formatWeekdayName } from '@/shared/lib/format';

import {
  activeFilterTags, bookingHref, calendarDays, DEFAULT_FILTERS, directoryHref, doctorInitials, hasActiveFilters, hoursByWeekday, lastChecked, pageCount,
  parseDirectoryFilters, parseProfileParams, pickDay, profileHref, relativeDay, sectionsOf, specialtyOptions, type DirectoryDoctor,
  type DirectoryFacets,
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

  it('lists the filters that are set as tags, each with the link that removes only it', () => {
    expect(activeFilterTags(DEFAULT_FILTERS)).toEqual([]);
    // The sort and the page are not filters.
    expect(activeFilterTags({ ...DEFAULT_FILTERS, sort: 'nom', page: 3 })).toEqual([]);

    const f = parseDirectoryFilters({ q: 'karim', specialite: 'cardiologie', ville: 'Nador', cabinet: 'al-amal', dispo: '3', prix: '300', tri: 'nom', page: '2' });
    const tags = activeFilterTags(f);
    expect(tags.map((t) => [t.kind, t.value])).toEqual([
      ['q', 'karim'], ['specialty', 'cardiologie'], ['city', 'Nador'], ['clinic', 'al-amal'], ['availability', '3'], ['price', '300'],
    ]);
    // Removing one keeps the others and the sort, and goes back to page 1.
    const city = tags.find((t) => t.kind === 'city');
    expect(city?.removeHref).toBe('/medecins?q=karim&specialite=cardiologie&cabinet=al-amal&prix=300&dispo=3&tri=nom');
    expect(tags.find((t) => t.kind === 'q')?.removeHref).toBe('/medecins?specialite=cardiologie&ville=Nador&cabinet=al-amal&prix=300&dispo=3&tri=nom');
    // The last filter removed leaves the plain directory (the sort stays).
    expect(activeFilterTags({ ...DEFAULT_FILTERS, city: 'Nador' })[0]?.removeHref).toBe('/medecins');
    expect(activeFilterTags({ ...DEFAULT_FILTERS, city: 'Nador', sort: 'dispo' })[0]?.removeHref).toBe('/medecins?tri=dispo');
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

describe('doctor profile helpers', () => {
  const services = [
    { id: '11111111-1111-4111-8111-111111111111', nameFr: 'Consultation', nameAr: null, durationMinutes: 20, priceMad: '200.00' },
    { id: '22222222-2222-4222-8222-222222222222', nameFr: 'ECG', nameAr: null, durationMinutes: 30, priceMad: '300.00' },
  ];

  it('lays out every day of the window, in the clinic calendar, empty days included', () => {
    // Casablanca is UTC+0 since 2026-09-20: 23:30 UTC on the 17th is still the 17th.
    const days = calendarDays(
      ['2026-11-18T09:20:00+00:00', '2026-11-17T23:30:00+00:00', '2026-11-18T09:00:00+00:00'],
      'Africa/Casablanca', '2026-11-17', 3,
    );
    expect(days).toEqual([
      { day: '2026-11-17', slots: ['2026-11-17T23:30:00+00:00'] },
      { day: '2026-11-18', slots: ['2026-11-18T09:00:00+00:00', '2026-11-18T09:20:00+00:00'] },
      { day: '2026-11-19', slots: [] },
    ]);
    expect(calendarDays([], 'Africa/Casablanca', '2026-12-30', 3).map((d) => d.day)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    // A summer slot keeps that date's offset (UTC+1): 23:30 UTC on 2026-07-15 is the 16th locally.
    expect(calendarDays(['2026-07-15T23:30:00+00:00'], 'Africa/Casablanca', '2026-07-15', 2)[1]!.slots).toHaveLength(1);
  });

  it('shows the day asked for when it is in the window, otherwise the first day with a free slot', () => {
    const days = [{ day: '2026-11-17', slots: [] }, { day: '2026-11-18', slots: ['x'] }, { day: '2026-11-19', slots: [] }];
    expect(pickDay(days, '2026-11-19')).toBe('2026-11-19');
    expect(pickDay(days, '2026-12-01')).toBe('2026-11-18');
    expect(pickDay(days, null)).toBe('2026-11-18');
    expect(pickDay([{ day: '2026-11-17', slots: [] }], null)).toBe('2026-11-17');
    expect(pickDay([], null)).toBeNull();
  });

  it('lists the seven weekdays from Monday with their windows', () => {
    const week = hoursByWeekday([
      { weekday: 1, start: '09:00', end: '12:30' }, { weekday: 1, start: '14:30', end: '18:00' }, { weekday: 6, start: '09:00', end: '13:00' },
    ]);
    expect(week.map((d) => d.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(week[0]!.windows).toEqual([{ start: '09:00', end: '12:30' }, { start: '14:30', end: '18:00' }]);
    expect(week[1]!.windows).toEqual([]);
    expect(formatWeekdayName('fr', 1)).toBe('lundi');
    expect(formatWeekdayName('fr', 7, 'short')).toBe('dim.');
    expect(formatWeekdayName('ar', 5)).toBe('الجمعة');
  });

  it('keeps only a service the doctor offers online and a well-formed day', () => {
    expect(parseProfileParams({ service: services[1]!.id, jour: '2026-11-18' }, services)).toEqual({ serviceId: services[1]!.id, day: '2026-11-18' });
    expect(parseProfileParams({ service: 'other', jour: '18/11/2026' }, services)).toEqual({ serviceId: services[0]!.id, day: null });
    expect(parseProfileParams({}, [])).toEqual({ serviceId: null, day: null });
  });

  it('builds the booking and profile links', () => {
    expect(bookingHref('cabinet-amal', 'doc')).toBe('/c/cabinet-amal?medecin=doc');
    expect(bookingHref('cabinet-amal', 'doc', 'svc', '2026-11-18T09:00:00+00:00'))
      .toBe('/c/cabinet-amal?medecin=doc&service=svc&creneau=2026-11-18T09%3A00%3A00%2B00%3A00');
    expect(profileHref('doc')).toBe('/medecins/doc');
    expect(profileHref('doc', { serviceId: 'svc', day: '2026-11-18' })).toBe('/medecins/doc?service=svc&jour=2026-11-18');
  });
});
