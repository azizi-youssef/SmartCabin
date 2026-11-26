/*
 * Platform headline figures (migration 0040, platform_kpis). The database returns raw counts;
 * the ratios are computed here, once, with the formulas below (also in docs/SECURITY_MODEL.md).
 * Pure helpers, no server-only import: the console pages and the tests use them.
 *
 *   MRR            sum of the monthly prices of the 'active' subscriptions of 'active' clinics
 *   ARR            12 x MRR
 *   Churn (30 d)   paying subscriptions ended or cancelled in the last 30 days
 *                  / paying subscriptions live at the start of that window
 *   Trial conversion (90 d)
 *                  clinics whose trial ended in the last 90 days and that then had a paid period
 *                  / clinics whose trial ended in the last 90 days
 *   Registrations  clinics created in the last 30 days, against the 30 days before
 */

export interface PlatformKpiCounts {
  clinicsTotal: number;
  clinicsActive: number;
  clinicsPending: number;
  clinicsSuspended: number;
  usersTotal: number;
  activeSubscriptions: number;
  /** Decimal string, MAD. */
  mrrMad: string;
  churnBase: number;
  churned30d: number;
  trialCohort: number;
  trialConverted: number;
  newClinics30d: number;
  newClinicsPrev30d: number;
}

/** A share between 0 and 1, or null when there is nothing to divide by (shown as "—", never as 0 %). */
export function share(part: number, whole: number): number | null {
  return whole > 0 ? Math.min(1, Math.max(0, part / whole)) : null;
}

export const churnRate = (k: PlatformKpiCounts) => share(k.churned30d, k.churnBase);
export const trialConversionRate = (k: PlatformKpiCounts) => share(k.trialConverted, k.trialCohort);

/** Annual recurring revenue: 12 months of MRR, as a two-decimal string. */
export function arrOf(mrrMad: string): string {
  return (Math.round(Number(mrrMad) * 12 * 100) / 100).toFixed(2);
}

/** Change of registrations against the previous 30 days, as a ratio (0.25 = +25 %); null without a base. */
export function registrationTrend(k: PlatformKpiCounts): number | null {
  return k.newClinicsPrev30d > 0 ? (k.newClinics30d - k.newClinicsPrev30d) / k.newClinicsPrev30d : null;
}
