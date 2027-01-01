/**
 * VozAvira role model.
 *
 * Two deliberately separate axes:
 *  - Platform roles: held globally (PlatformRoleAssignment). Today there is a
 *    single platform role: PLATFORM_ADMIN.
 *  - Hospital membership roles: held per-hospital (HospitalMembership). A user
 *    may belong to many hospitals with different roles in each.
 *
 * PATIENT is not a stored authorization grant: any authenticated user may use
 * the patient workspace for their own data. Privileged roles (DOCTOR,
 * RECEPTIONIST, HOSPITAL_ADMIN, PLATFORM_ADMIN) can ONLY be granted
 * server-side through the controlled provisioning paths documented in
 * docs/RBAC.md — never through public registration or self-service APIs.
 */

export const PLATFORM_ROLES = ['PLATFORM_ADMIN'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const MEMBERSHIP_ROLES = ['DOCTOR', 'RECEPTIONIST', 'HOSPITAL_ADMIN'] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

/** Effective role vocabulary used by permissions and route guards. */
export const APP_ROLES = [
  'PATIENT',
  'DOCTOR',
  'RECEPTIONIST',
  'HOSPITAL_ADMIN',
  'PLATFORM_ADMIN',
] as const;
export type AppRole = (typeof APP_ROLES)[number];

export const ACCOUNT_STATUSES = ['ACTIVE', 'SUSPENDED', 'DISABLED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const MEMBERSHIP_STATUSES = ['ACTIVE', 'SUSPENDED', 'REVOKED'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const HOSPITAL_STATUSES = ['ONBOARDING', 'ACTIVE', 'SUSPENDED', 'DISABLED'] as const;
export type HospitalStatus = (typeof HOSPITAL_STATUSES)[number];

export const DOCTOR_VERIFICATION_STATUSES = [
  'UNVERIFIED',
  'PENDING',
  'VERIFIED',
  'REJECTED',
] as const;
export type DoctorVerificationStatus = (typeof DOCTOR_VERIFICATION_STATUSES)[number];

export const DEPARTMENT_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type DepartmentStatus = (typeof DEPARTMENT_STATUSES)[number];

export const THEME_PREFERENCES = ['SYSTEM', 'LIGHT', 'DARK'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === 'string' && (PLATFORM_ROLES as readonly string[]).includes(value);
}

export function isMembershipRole(value: unknown): value is MembershipRole {
  return typeof value === 'string' && (MEMBERSHIP_ROLES as readonly string[]).includes(value);
}

export function isAppRole(value: unknown): value is AppRole {
  return typeof value === 'string' && (APP_ROLES as readonly string[]).includes(value);
}
