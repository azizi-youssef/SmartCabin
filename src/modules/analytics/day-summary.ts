import type { AppointmentStatus } from '@/modules/appointments/domain/status';

/**
 * Day figures computed from the appointment rows the caller can see (BUSINESS_RULES §8).
 * Pure function: no sampling, no estimation — counts of real records only.
 */
export interface DaySummary {
  /** Every appointment of the day, cancelled ones included (K1 counts the same way: all statuses). */
  total: number;
  /** What the day is made of: everything that is not cancelled (upcoming + in clinic + completed + no-show). */
  active: number;
  /** Still expected today (pending + confirmed). */
  upcoming: number;
  inClinic: number;
  completed: number;
  cancelled: number;
  noShow: number;
  /** K4: no_show / (completed + no_show + left_before_consultation); null when undefined. */
  noShowRate: number | null;
}

export function summarizeDay(
  rows: ReadonlyArray<{ status: AppointmentStatus; source: string; cancellationReason?: string | null }>,
): DaySummary {
  const count = (status: AppointmentStatus) => rows.filter((r) => r.status === status).length;
  const scheduled = rows.filter((r) => r.source !== 'walk_in');
  const noShow = scheduled.filter((r) => r.status === 'no_show').length;
  const completedScheduled = scheduled.filter((r) => r.status === 'completed').length;
  const left = scheduled.filter((r) => r.status === 'cancelled' && r.cancellationReason === 'left_before_consultation').length;
  // K4 = no_show / (completed + no_show + left_before_consultation), the same as kpi_operational().
  const denominator = completedScheduled + noShow + left;
  return {
    total: rows.length,
    active: rows.length - count('cancelled'),
    upcoming: count('pending') + count('confirmed'),
    inClinic: count('checked_in') + count('in_progress'),
    completed: count('completed'),
    cancelled: count('cancelled'),
    noShow: count('no_show'),
    noShowRate: denominator === 0 ? null : noShow / denominator,
  };
}
