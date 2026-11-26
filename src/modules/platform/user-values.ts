/* Vocabularies of the platform's user management, importable from client components. */
export type MemberStatus = 'active' | 'suspended' | 'removed';
export const CLINIC_ROLES = ['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'accountant'] as const;
export type ClinicRoleValue = (typeof CLINIC_ROLES)[number];
