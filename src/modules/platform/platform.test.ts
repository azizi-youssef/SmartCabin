import { describe, expect, it } from 'vitest';

import {
  activeFilterCount, daysLeft, daysSince, MOVE_TARGET, NO_FILTERS, nextSort, pageRange, parsePlatformFilters, platformClinicSchema,
  platformHref, platformPageCount, statusMoves, usageOf,
} from './domain';

describe('platform administration list', () => {
  it('reads filters from the address bar and ignores invalid values', () => {
    expect(parsePlatformFilters({
      q: '  Cabinet   Amal ', statut: 'suspended', suivi: 'past_due', formule: 'pro', abonnement: 'trialing',
      du: '2026-10-01', au: '2026-11-15', tri: 'name', page: '2',
    })).toEqual({
      q: 'Cabinet Amal', status: 'suspended', attention: 'past_due', plan: 'pro', subscription: 'trialing',
      from: '2026-10-01', to: '2026-11-15', sort: 'name', page: 2,
    });
    expect(parsePlatformFilters({
      q: '', statut: 'deleted', suivi: 'all', formule: 'Pro!', abonnement: 'paid', du: '2026-02-30', au: 'hier', tri: 'random', page: '-1',
    })).toEqual(NO_FILTERS);
    expect(parsePlatformFilters({ q: 'x'.repeat(81) }).q).toBeNull();
    // Dates in the wrong order are swapped rather than refused.
    expect(parsePlatformFilters({ du: '2026-11-15', au: '2026-10-01' })).toMatchObject({ from: '2026-10-01', to: '2026-11-15' });
  });

  it('builds links that keep the other filters and the sort order, and go back to page 1', () => {
    const current = parsePlatformFilters({ q: 'amal', suivi: 'pending', abonnement: 'active', du: '2026-10-01', tri: 'oldest', page: '3' });
    expect(platformHref(current)).toBe('/platform?q=amal&suivi=pending&abonnement=active&du=2026-10-01&tri=oldest');
    expect(platformHref(current, { attention: null })).toBe('/platform?q=amal&abonnement=active&du=2026-10-01&tri=oldest');
    expect(platformHref(current, { page: 4 })).toBe('/platform?q=amal&suivi=pending&abonnement=active&du=2026-10-01&tri=oldest&page=4');
    expect(platformHref(current, { sort: 'priority' })).toBe('/platform?q=amal&suivi=pending&abonnement=active&du=2026-10-01');
    expect(platformHref(NO_FILTERS)).toBe('/platform');
    expect(platformPageCount(0)).toBe(1);
    expect(platformPageCount(26)).toBe(2);
  });

  it('counts the filters that narrow the list (not the sort order or the page)', () => {
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...NO_FILTERS, sort: 'name', page: 3 })).toBe(0);
    expect(activeFilterCount({ ...NO_FILTERS, q: 'amal', subscription: 'expired', from: '2026-01-01', to: '2026-02-01' })).toBe(4);
  });

  it('cycles a sortable column through its orders, then back to the default', () => {
    expect(nextSort('priority', 'name')).toBe('name');
    expect(nextSort('name', 'name')).toBe('priority');
    expect(nextSort('name', 'created')).toBe('newest');
    expect(nextSort('newest', 'created')).toBe('oldest');
    expect(nextSort('oldest', 'created')).toBe('priority');
    expect(nextSort('oldest', 'activity')).toBe('activity');
    expect(nextSort('activity', 'activity')).toBe('priority');
  });

  it('describes the rows of a page', () => {
    expect(pageRange(1, 0)).toEqual({ from: 0, to: 0 });
    expect(pageRange(1, 60)).toEqual({ from: 1, to: 25 });
    expect(pageRange(3, 60)).toEqual({ from: 51, to: 60 });
  });

  it('offers the status changes the database allows, with a reason for the destructive ones', () => {
    expect(statusMoves('pending_approval')).toEqual(['approve', 'reject']);
    expect(statusMoves('active')).toEqual(['suspend', 'close']);
    expect(statusMoves('suspended')).toEqual(['reactivate', 'close']);
    expect(statusMoves('closed')).toEqual([]);
    expect(MOVE_TARGET.reject).toEqual({ status: 'closed', reason: true, destructive: true });
    expect(MOVE_TARGET.approve).toEqual({ status: 'active', reason: false, destructive: false });
  });

  it("checks a clinic's corrected details with the clinic settings' rules", () => {
    const base = { displayName: 'Cabinet Al Amal', city: 'Nador' };
    expect(platformClinicSchema.safeParse({ ...base, phone: '06 12 34 56 78', ice: '001234567000089', email: 'a@b.ma' }).success).toBe(true);
    expect(platformClinicSchema.safeParse({ ...base, legalName: '', addressLine: '', phone: '', email: '', ice: '' }).success).toBe(true);
    expect(platformClinicSchema.safeParse({ ...base, ice: '123' }).success).toBe(false);
    expect(platformClinicSchema.safeParse({ ...base, phone: '12' }).success).toBe(false);
    expect(platformClinicSchema.safeParse({ ...base, displayName: 'X' }).success).toBe(false);
  });

  it('counts days left and days waited, never below zero', () => {
    const now = new Date('2026-11-22T10:00:00Z');
    expect(daysLeft('2026-11-25T10:00:00Z', now)).toBe(3);
    expect(daysLeft('2026-11-22T11:00:00Z', now)).toBe(1);
    expect(daysLeft('2026-11-20T10:00:00Z', now)).toBe(0);
    expect(daysSince('2026-11-19T09:00:00Z', now)).toBe(3);
    expect(daysSince('2026-11-23T09:00:00Z', now)).toBe(0);
  });

  it('compares usage with a plan limit, a missing limit meaning unlimited', () => {
    expect(usageOf(4, 10)).toEqual({ used: 4, limit: 10, over: false });
    expect(usageOf(11, 10)).toEqual({ used: 11, limit: 10, over: true });
    expect(usageOf(120, null)).toEqual({ used: 120, limit: null, over: false });
  });
});
