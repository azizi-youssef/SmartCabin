/**
 * The 7-day bar chart of the dashboard: appointments per local day, from the same figures as the
 * "Rendez-vous" row under it (K1, `kpi_operational` grouped by day). Pure functions, so the shape of
 * the chart (missing days, scale, today) is tested without a browser.
 */

export interface DayBar {
  /** Local calendar day, "2026-11-25". */
  day: string;
  count: number;
  isToday: boolean;
  /** ISO weekday of the day: 1 = Monday … 7 = Sunday. */
  weekday: number;
  /** Bar height, 0–100 (a day with at least one appointment is never drawn flat). */
  percent: number;
}

/** Every local day from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  const end = Date.parse(`${to}T12:00:00Z`);
  for (let t = Date.parse(`${from}T12:00:00Z`); t <= end; t += 86_400_000) days.push(new Date(t).toISOString().slice(0, 10));
  return days;
}

/** The smallest bar of a non-empty day, so one appointment stays visible next to a busy day. */
const MIN_PERCENT = 10;

/**
 * One bar per day of the window. A day the database returned no row for had no appointment: it is
 * a zero, not a gap. The scale is the busiest day of the window.
 */
export function weekBars(rows: ReadonlyArray<{ key: string; appointments: number }>, from: string, to: string, today: string): DayBar[] {
  const byDay = new Map(rows.map((r) => [r.key, r.appointments]));
  const days = daysBetween(from, to);
  const max = Math.max(0, ...days.map((d) => byDay.get(d) ?? 0));
  return days.map((day) => {
    const count = byDay.get(day) ?? 0;
    const weekday = ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
    const percent = count === 0 || max === 0 ? 0 : Math.max(MIN_PERCENT, Math.round((count / max) * 100));
    return { day, count, isToday: day === today, weekday, percent };
  });
}
