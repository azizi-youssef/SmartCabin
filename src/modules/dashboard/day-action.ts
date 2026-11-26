/**
 * What the doctor's main button on the dashboard does, from the state of their own day:
 * nothing started (or only planned) → open it, paused → resume it, running or finished → just go to it.
 * Opening and resuming run the same commands as the doctor's console, then lead there.
 */
export type DayAction = { kind: 'open'; id: string } | { kind: 'resume'; id: string } | { kind: 'view' };

export function dayAction(session: { id: string; status: string } | undefined, doctorId: string | undefined): DayAction {
  if (!doctorId) return { kind: 'view' };
  if (!session || session.status === 'planned') return { kind: 'open', id: doctorId };
  if (session.status === 'paused') return { kind: 'resume', id: session.id };
  return { kind: 'view' };
}
