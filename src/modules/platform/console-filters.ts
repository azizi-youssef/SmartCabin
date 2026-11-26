import { z } from 'zod';

import { PLATFORM_PAGE_SIZE } from './domain';

/*
 * Address-bar filters of the platform user directory and audit trail (migration 0040). Pure
 * helpers: an invalid value is ignored, never an error; the database validates again.
 */

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s));
const pageNumber = z.coerce.number().int().min(1).max(4000);

export const CONSOLE_PAGE_SIZE = PLATFORM_PAGE_SIZE;

function read<S extends z.ZodType>(schema: S, value: string | string[] | undefined): z.output<S> | null {
  const v = first(value);
  if (v === undefined || v === '') return null;
  const parsed = schema.safeParse(v);
  return parsed.success ? (parsed.data as z.output<S>) : null;
}

// ---------------------------------------------------------------- users
export const USER_ROLES = ['platform_admin', 'clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'accountant'] as const;
export const USER_STATUSES = ['active', 'suspended', 'inactive', 'blocked'] as const;
export interface UserFilters {
  q: string | null;
  role: (typeof USER_ROLES)[number] | null;
  status: (typeof USER_STATUSES)[number] | null;
  page: number;
}
export const NO_USER_FILTERS: UserFilters = { q: null, role: null, status: null, page: 1 };

const userQuery = z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(80));

export function parseUserFilters(params: Params): UserFilters {
  return {
    q: read(userQuery, params['q']),
    role: read(z.enum(USER_ROLES), params['role']),
    status: read(z.enum(USER_STATUSES), params['statut']),
    page: read(pageNumber, params['page']) ?? 1,
  };
}

export const activeUserFilterCount = (f: UserFilters) => [f.q, f.role, f.status].filter(Boolean).length;

export function usersHref(current: UserFilters, change: Partial<UserFilters> = {}): string {
  const next = { ...current, ...change };
  if (!('page' in change)) next.page = 1;
  const params = new URLSearchParams();
  if (next.q) params.set('q', next.q);
  if (next.role) params.set('role', next.role);
  if (next.status) params.set('statut', next.status);
  if (next.page > 1) params.set('page', String(next.page));
  const query = params.toString();
  return query ? `/platform/users?${query}` : '/platform/users';
}

// ---------------------------------------------------------------- audit
export const AUDIT_ACTORS = ['platform_admin', 'user', 'system'] as const;
/** Organization entities only (same list as platform_clinic_history): never a patient-level table. */
export const AUDIT_ENTITIES = [
  'clinics', 'clinic_settings', 'clinic_members', 'clinic_invitations', 'clinic_closures',
  'doctors', 'services', 'doctor_services', 'doctor_schedules', 'doctor_time_off', 'subscriptions',
  'subscription_payments',
] as const;
export interface AuditFilters {
  actor: (typeof AUDIT_ACTORS)[number] | null;
  entity: (typeof AUDIT_ENTITIES)[number] | null;
  action: string | null;
  from: string | null;
  to: string | null;
  page: number;
}
export const NO_AUDIT_FILTERS: AuditFilters = { actor: null, entity: null, action: null, from: null, to: null, page: 1 };

const auditAction = z.string().trim().toLowerCase().regex(/^[a-z_.]{1,60}$/);

export function parseAuditFilters(params: Params): AuditFilters {
  let from = read(localDate, params['du']);
  let to = read(localDate, params['au']);
  if (from && to && from > to) [from, to] = [to, from];
  return {
    actor: read(z.enum(AUDIT_ACTORS), params['acteur']),
    entity: read(z.enum(AUDIT_ENTITIES), params['entite']),
    action: read(auditAction, params['action']),
    from,
    to,
    page: read(pageNumber, params['page']) ?? 1,
  };
}

export const activeAuditFilterCount = (f: AuditFilters) => [f.actor, f.entity, f.action, f.from, f.to].filter(Boolean).length;

export function auditHref(current: AuditFilters, change: Partial<AuditFilters> = {}): string {
  const next = { ...current, ...change };
  if (!('page' in change)) next.page = 1;
  const params = new URLSearchParams();
  if (next.actor) params.set('acteur', next.actor);
  if (next.entity) params.set('entite', next.entity);
  if (next.action) params.set('action', next.action);
  if (next.from) params.set('du', next.from);
  if (next.to) params.set('au', next.to);
  if (next.page > 1) params.set('page', String(next.page));
  const query = params.toString();
  return query ? `/platform/audit?${query}` : '/platform/audit';
}
