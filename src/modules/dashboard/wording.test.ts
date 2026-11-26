import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';

import ar from '../../../messages/ar.json';
import fr from '../../../messages/fr.json';

import { describeDelta, formatDelta } from './trend';

/** The sentences the dashboard actually shows, from the real dictionaries (not a copy of them). */
const format = { number: (n: number) => String(n), percent: (n: number) => `${Math.round(n * 100)} %` };
const french = createTranslator({ locale: 'fr', messages: fr });
const arabic = createTranslator({ locale: 'ar', messages: ar });

function week(current: number, previous: number | null, t: typeof french = french, higherIsBetter = true): string | null {
  const words = describeDelta(formatDelta(current, previous), higherIsBetter, format);
  return words ? t(`dashboard.week.${words.key}`, { value: words.value }) : null;
}

describe('"7 derniers jours" wording (demo data: 2 against 1, 0 against 0)', () => {
  it('says +1, not +100 %, for a handful of appointments', () => {
    expect(week(2, 1)).toBe('+1 par rapport aux 7 jours précédents');
    expect(week(3, 5)).toBe('−2 par rapport aux 7 jours précédents');
  });

  it('says unchanged for 0 against 0, with the figure', () => {
    expect(week(0, 0)).toBe('inchangé (0)');
    expect(week(0, 0, arabic)).toBe('دون تغيير (0)');
  });

  it('uses a percentage from 10 on, and says nothing without data to compare with', () => {
    expect(week(15, 10)).toBe('+50 % par rapport aux 7 jours précédents');
    expect(week(6, 12)).toBe('−50 % par rapport aux 7 jours précédents');
    expect(week(5, null)).toBeNull();
  });

  it('knows which direction is good news for each indicator', () => {
    expect(describeDelta(formatDelta(2, 1), true, format)?.good).toBe(true);
    expect(describeDelta(formatDelta(2, 1), false, format)?.good).toBe(false);
    expect(describeDelta(formatDelta(0, 0), true, format)?.good).toBeNull();
  });
});

describe('"Rendez-vous par jour" (the 7-day chart, read by a screen reader)', () => {
  it('says the day and how many appointments, in French', () => {
    expect(french('dashboard.week.chartDay', { date: 'mercredi 25 novembre 2026', count: 0 })).toBe('mercredi 25 novembre 2026 : aucun rendez-vous');
    expect(french('dashboard.week.chartDay', { date: 'mardi 24 novembre 2026', count: 1 })).toBe('mardi 24 novembre 2026 : 1 rendez-vous');
    expect(french('dashboard.week.chartDay', { date: 'lundi 23 novembre 2026', count: 7 })).toBe('lundi 23 novembre 2026 : 7 rendez-vous');
  });

  it('has a form for every Arabic plural category', () => {
    for (const count of [0, 1, 2, 3, 10, 11, 25, 100]) {
      expect(arabic('dashboard.week.chartDay', { date: 'الأربعاء', count }), String(count)).toMatch(/\S/);
    }
    expect(arabic('dashboard.week.chartDay', { date: 'الأربعاء', count: 3 })).toContain('3');
    expect(arabic('dashboard.week.chartDay', { date: 'الأربعاء', count: 12 })).toContain('12');
  });
});
