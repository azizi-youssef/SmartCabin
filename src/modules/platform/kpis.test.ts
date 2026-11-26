import { describe, expect, it } from 'vitest';

import { auditHref, NO_AUDIT_FILTERS, NO_USER_FILTERS, parseAuditFilters, parseUserFilters, usersHref } from './console-filters';
import { arrOf, churnRate, registrationTrend, share, trialConversionRate, type PlatformKpiCounts } from './kpis';

const counts = (over: Partial<PlatformKpiCounts> = {}): PlatformKpiCounts => ({
  clinicsTotal: 10, clinicsActive: 6, clinicsPending: 2, clinicsSuspended: 1, usersTotal: 30, activeSubscriptions: 5, mrrMad: '1500.00',
  churnBase: 8, churned30d: 2, trialCohort: 4, trialConverted: 3, newClinics30d: 6, newClinicsPrev30d: 4, ...over,
});

describe('platform KPIs', () => {
  it('computes churn and trial conversion, "no data" instead of 0 % without a base', () => {
    expect(churnRate(counts())).toBe(0.25);
    expect(trialConversionRate(counts())).toBe(0.75);
    expect(churnRate(counts({ churnBase: 0, churned30d: 0 }))).toBeNull();
    expect(trialConversionRate(counts({ trialCohort: 0, trialConverted: 0 }))).toBeNull();
    expect(share(5, 3)).toBe(1);
  });

  it('computes ARR as twelve months of MRR and the registration trend', () => {
    expect(arrOf('1500.00')).toBe('18000.00');
    expect(arrOf('0')).toBe('0.00');
    expect(arrOf('99.99')).toBe('1199.88');
    expect(registrationTrend(counts())).toBe(0.5);
    expect(registrationTrend(counts({ newClinicsPrev30d: 0 }))).toBeNull();
  });
});

describe('console filters', () => {
  it('ignores invalid values and keeps filters in the address', () => {
    const f = parseUserFilters({ q: '  Amal   Karim ', role: 'patient', statut: 'active', page: '0' });
    expect(f).toEqual({ q: 'Amal Karim', role: null, status: 'active', page: 1 });
    expect(usersHref(f)).toBe('/platform/users?q=Amal+Karim&statut=active');
    expect(usersHref(NO_USER_FILTERS)).toBe('/platform/users');
    expect(usersHref({ ...f, page: 3 }, { page: 4 })).toContain('page=4');
  });

  it('refuses patient-level entities and bad actions, and swaps reversed dates', () => {
    const f = parseAuditFilters({ entite: 'patients', acteur: 'platform_admin', action: 'DROP TABLE', du: '2026-02-10', au: '2026-01-05' });
    expect(f).toMatchObject({ entity: null, actor: 'platform_admin', action: null, from: '2026-01-05', to: '2026-02-10' });
    expect(auditHref(f)).toBe('/platform/audit?acteur=platform_admin&du=2026-01-05&au=2026-02-10');
    expect(auditHref(NO_AUDIT_FILTERS)).toBe('/platform/audit');
    expect(parseAuditFilters({ action: 'Clinics.Update' }).action).toBe('clinics.update');
  });
});
