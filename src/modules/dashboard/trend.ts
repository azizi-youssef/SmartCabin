/*
 * Week-over-week comparison for the dashboard: the last 7 local days against the 7 before.
 * A change is null (shown "—") when there is nothing to compare with, never an invented 0 %.
 */

export type Direction = 'up' | 'down' | 'flat';

export interface Change {
  direction: Direction;
  /** The difference of two rates in points (2 = two points more). */
  amount: number;
}

/** Difference of two rates in percentage points: null when either rate is unknown. */
export function rateChange(current: number | null, previous: number | null): Change | null {
  if (current === null || previous === null) return null;
  const amount = (current - previous) * 100;
  return { direction: Math.abs(amount) < 0.5 ? 'flat' : amount > 0 ? 'up' : 'down', amount };
}

/** Whether a change is good news: more consultations is good, more no-shows is not. */
export function isFavourable(change: { direction: Direction }, higherIsBetter: boolean): boolean | null {
  if (change.direction === 'flat') return null;
  return (change.direction === 'up') === higherIsBetter;
}

/**
 * How a count compares with the same count one period earlier, in the one way the dashboard says it:
 *
 *   none       nothing to compare with (`previous` is null: no data for that period, a clinic too new)
 *   unchanged  the same value twice (0 and 0 included); `value` is that value
 *   absolute   `previous` under 10: a percentage of a handful is noise (1 → 2 is "+100 %"), so the
 *              difference itself is given; `value` is the signed difference (+1, −2)
 *   percent    otherwise: `value` is the relative change (0.5 = +50 %)
 */
export type DeltaKind = 'none' | 'unchanged' | 'absolute' | 'percent';

export interface Delta {
  kind: DeltaKind;
  direction: Direction;
  value: number;
}

/** Below this previous value the absolute difference is shown instead of a percentage. */
export const PERCENT_FROM = 10;

export function formatDelta(current: number, previous: number | null): Delta {
  if (previous === null) return { kind: 'none', direction: 'flat', value: 0 };
  if (current === previous) return { kind: 'unchanged', direction: 'flat', value: previous };
  if (previous < PERCENT_FROM) {
    const difference = current - previous;
    return { kind: 'absolute', direction: difference > 0 ? 'up' : 'down', value: difference };
  }
  const relative = (current - previous) / previous;
  // A change that rounds to 0 % is not a change worth announcing.
  if (Math.round(relative * 100) === 0) return { kind: 'unchanged', direction: 'flat', value: current };
  return { kind: 'percent', direction: relative > 0 ? 'up' : 'down', value: relative };
}

/** How a count's change is said: which message, which figure, and whether it is good news. */
export interface ChangeWording {
  direction: Direction;
  /** Good news, bad news, or neither (null). */
  good: boolean | null;
  /** `dashboard.week.<key>`: "up" and "down" take the figure as the whole value ("+1", "+50 %"). */
  key: 'up' | 'down' | 'unchanged';
  value: string;
}

/**
 * The words for a {@link formatDelta} result, or null when there is nothing to say (no data to compare
 * with). "absolute" gives a signed count ("+1", "−2"), "percent" a signed percentage ("+50 %"),
 * "unchanged" the figure itself ("inchangé (0)"). `format` words the numbers for the locale.
 */
export function describeDelta(
  delta: Delta,
  higherIsBetter: boolean,
  format: { number: (n: number) => string; percent: (n: number) => string },
): ChangeWording | null {
  if (delta.kind === 'none') return null;
  if (delta.kind === 'unchanged') return { direction: 'flat', good: null, key: 'unchanged', value: format.number(delta.value) };
  const sign = delta.value > 0 ? '+' : '−';
  const figure = delta.kind === 'absolute' ? format.number(Math.abs(delta.value)) : format.percent(Math.abs(delta.value));
  return {
    direction: delta.direction,
    good: isFavourable(delta, higherIsBetter),
    key: delta.direction === 'up' ? 'up' : 'down',
    value: `${sign}${figure}`,
  };
}
