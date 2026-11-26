import { describe, expect, it } from 'vitest';

import { attentionItems, daysUntil } from './attention';
import { formatDelta, isFavourable, rateChange } from './trend';

describe('"À traiter" items', () => {
  const base = '/w/cabinet';

  it('lists only what needs action, most urgent first, each with its link', () => {
    const items = attentionItems({
      base,
      subscription: { status: 'past_due', trialEndsInDays: null },
      dpaPending: true,
      pendingRequests: 2,
      unresolvedToday: 0,
      unpaid: { count: 3, balance: '450.00' },
      drafts: 1,
      onlineBookingOff: true,
    });
    expect(items.map((i) => [i.id, i.tone])).toEqual([
      ['subscriptionPastDue', 'danger'],
      ['dpaPending', 'warning'],
      ['pendingRequests', 'warning'],
      ['unpaidInvoices', 'info'],
      ['draftInvoices', 'info'],
      ['onlineBookingOff', 'info'],
    ]);
    expect(items.find((i) => i.id === 'unpaidInvoices')).toMatchObject({ href: '/w/cabinet/billing?status=unpaid', values: { count: 3, amount: '450.00' } });
  });

  it('says nothing when everything is in order, or when the caller may not see a fact', () => {
    expect(attentionItems({ base })).toEqual([]);
    expect(attentionItems({ base, subscription: { status: 'active', trialEndsInDays: null }, unpaid: { count: 0, balance: '0.00' }, pendingRequests: 0 })).toEqual([]);
  });

  it('warns about a trial ending within 7 days, and an expired subscription comes first', () => {
    expect(attentionItems({ base, subscription: { status: 'trialing', trialEndsInDays: 3 } })[0]).toMatchObject({ id: 'trialEnding', values: { days: 3 } });
    expect(attentionItems({ base, subscription: { status: 'trialing', trialEndsInDays: 20 } })).toEqual([]);
    expect(attentionItems({ base, subscription: { status: 'trialing', trialEndsInDays: null } })).toEqual([]);
    expect(attentionItems({ base, drafts: 2, subscription: { status: 'expired', trialEndsInDays: null } })[0]?.id).toBe('subscriptionExpired');
  });

  it('counts days left, rounded up', () => {
    const now = new Date('2026-11-12T10:00:00Z');
    expect(daysUntil('2026-11-12T13:00:00Z', now)).toBe(1);
    expect(daysUntil('2026-11-15T10:00:00Z', now)).toBe(3);
    expect(daysUntil(null, now)).toBeNull();
  });
});

describe('week-over-week changes', () => {
  it('says 0 → 0 is unchanged, never "no comparable period"', () => {
    expect(formatDelta(0, 0)).toEqual({ kind: 'unchanged', direction: 'flat', value: 0 });
    expect(formatDelta(7, 7)).toEqual({ kind: 'unchanged', direction: 'flat', value: 7 });
  });

  it('gives the difference, not a percentage, when the previous period is under 10', () => {
    expect(formatDelta(2, 1)).toEqual({ kind: 'absolute', direction: 'up', value: 1 });
    expect(formatDelta(3, 5)).toEqual({ kind: 'absolute', direction: 'down', value: -2 });
    // Nothing last period is still a period: 0 → 3 is +3, not "no comparable period".
    expect(formatDelta(3, 0)).toEqual({ kind: 'absolute', direction: 'up', value: 3 });
    expect(formatDelta(0, 9)).toEqual({ kind: 'absolute', direction: 'down', value: -9 });
  });

  it('switches to a relative change from a previous value of 10', () => {
    expect(formatDelta(15, 10)).toEqual({ kind: 'percent', direction: 'up', value: 0.5 });
    expect(formatDelta(6, 12)).toEqual({ kind: 'percent', direction: 'down', value: -0.5 });
    // 9 is still a handful, 10 is not.
    expect(formatDelta(18, 9).kind).toBe('absolute');
    expect(formatDelta(20, 10).kind).toBe('percent');
  });

  it('has nothing to say only when there is truly no data for the previous period', () => {
    expect(formatDelta(5, null)).toEqual({ kind: 'none', direction: 'flat', value: 0 });
    expect(formatDelta(0, null).kind).toBe('none');
  });

  it('does not announce a change that rounds to 0 %', () => {
    expect(formatDelta(1001, 1000).kind).toBe('unchanged');
    expect(formatDelta(1010, 1000).kind).toBe('percent');
  });

  it('compares rates in points, and gives no change when a rate is unknown', () => {
    expect(rateChange(0.12, 0.1)?.direction).toBe('up');
    expect(rateChange(0.12, 0.1)?.amount).toBeCloseTo(2);
    expect(rateChange(0.1, 0.101)?.direction).toBe('flat');
    expect(rateChange(null, 0.1)).toBeNull();
  });

  it('knows which direction is good news', () => {
    expect(isFavourable({ direction: 'up' }, true)).toBe(true);
    expect(isFavourable({ direction: 'up' }, false)).toBe(false);
    expect(isFavourable({ direction: 'flat' }, true)).toBeNull();
  });
});
