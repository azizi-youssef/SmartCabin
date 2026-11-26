import { describe, expect, it } from 'vitest';

import { dayAction } from './day-action';
import { daysBetween, weekBars } from './week-chart';

describe('weekBars (the 7-day chart)', () => {
  const from = '2026-11-19';
  const to = '2026-11-25';

  it('has one bar per day of the window, today last, with the weekday of each day', () => {
    const bars = weekBars([], from, to, to);
    expect(bars.map((b) => b.day)).toEqual(['2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25']);
    // 2026-11-19 is a Thursday, 2026-11-25 a Wednesday.
    expect(bars.map((b) => b.weekday)).toEqual([4, 5, 6, 7, 1, 2, 3]);
    expect(bars.filter((b) => b.isToday).map((b) => b.day)).toEqual(['2026-11-25']);
  });

  it('turns a day without a row into a zero, not a gap, and draws nothing for it', () => {
    const bars = weekBars([{ key: '2026-11-23', appointments: 4 }], from, to, to);
    expect(bars).toHaveLength(7);
    expect(bars.filter((b) => b.count === 0)).toHaveLength(6);
    expect(bars.filter((b) => b.count === 0).every((b) => b.percent === 0)).toBe(true);
  });

  it('scales to the busiest day, and never draws a non-empty day flat', () => {
    const bars = weekBars(
      [
        { key: '2026-11-20', appointments: 20 },
        { key: '2026-11-21', appointments: 10 },
        { key: '2026-11-22', appointments: 1 },
      ],
      from,
      to,
      to,
    );
    const percent = Object.fromEntries(bars.map((b) => [b.day, b.percent]));
    expect(percent['2026-11-20']).toBe(100);
    expect(percent['2026-11-21']).toBe(50);
    expect(percent['2026-11-22']).toBe(10);
  });

  it('adds up to the same figure as the week total it sits above', () => {
    const rows = [
      { key: '2026-11-19', appointments: 3 },
      { key: '2026-11-23', appointments: 5 },
      { key: '2026-11-25', appointments: 2 },
    ];
    expect(weekBars(rows, from, to, to).reduce((sum, b) => sum + b.count, 0)).toBe(10);
  });

  it('is flat, not a division by zero, when the whole window is empty', () => {
    expect(weekBars([], from, to, to).every((b) => b.percent === 0 && b.count === 0)).toBe(true);
  });

  it('ignores rows outside the window (the total is only what the window holds)', () => {
    const bars = weekBars([{ key: '2026-10-01', appointments: 9 }], from, to, to);
    expect(bars.reduce((sum, b) => sum + b.count, 0)).toBe(0);
  });
});

describe('daysBetween', () => {
  it('is inclusive, crosses months, and does not drift with daylight saving', () => {
    expect(daysBetween('2026-11-29', '2026-12-02')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
    expect(daysBetween('2026-03-28', '2026-03-30')).toEqual(['2026-03-28', '2026-03-29', '2026-03-30']);
    expect(daysBetween('2026-11-25', '2026-11-25')).toEqual(['2026-11-25']);
  });
});

describe('dayAction (the doctor\'s main button)', () => {
  const doctorId = 'doctor-1';

  it('opens the day when nothing has started, or when it is only planned', () => {
    expect(dayAction(undefined, doctorId)).toEqual({ kind: 'open', id: doctorId });
    expect(dayAction({ id: 's1', status: 'planned' }, doctorId)).toEqual({ kind: 'open', id: doctorId });
  });

  it('resumes a paused day with its session', () => {
    expect(dayAction({ id: 's1', status: 'paused' }, doctorId)).toEqual({ kind: 'resume', id: 's1' });
  });

  it('only leads to the console when the day is running or finished, or there is no doctor record', () => {
    expect(dayAction({ id: 's1', status: 'open' }, doctorId)).toEqual({ kind: 'view' });
    expect(dayAction({ id: 's1', status: 'closed' }, doctorId)).toEqual({ kind: 'view' });
    expect(dayAction(undefined, undefined)).toEqual({ kind: 'view' });
  });
});
