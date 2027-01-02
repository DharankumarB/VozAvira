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

/**
 * Phase 2.2 department lifecycle: ACTIVE ⇄ ARCHIVED (non-destructive).
 * The Phase 1 `INACTIVE` value existed only as a display toggle; the 2.2
 * migration maps legacy INACTIVE rows to ARCHIVED (no departments are
 * deleted or merged).
 */
export const DEPARTMENT_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
export type DepartmentStatus = (typeof DEPARTMENT_STATUSES)[number];

export const THEME_PREFERENCES = ['SYSTEM', 'LIGHT', 'DARK'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

/**
 * Controlled organization-type vocabulary for hospital onboarding (Phase 2.1).
 * A type describes what the applicant says the organization is; it never
 * implies accreditation, licensing or legal-registration status.
 */
export const ORGANIZATION_TYPES = [
  'GENERAL_HOSPITAL',
  'MULTISPECIALITY_HOSPITAL',
  'SPECIALTY_HOSPITAL',
  'INDEPENDENT_CLINIC',
  'DENTAL_CLINIC',
  'DIAGNOSTIC_CENTRE',
  'OTHER',
] as const;
export type OrganizationType = (typeof ORGANIZATION_TYPES)[number];

export const HOSPITAL_APPLICATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'REJECTED',
  'WITHDRAWN',
] as const;
export type HospitalApplicationStatus = (typeof HOSPITAL_APPLICATION_STATUSES)[number];
export type HospitalApplicationTerminalStatus = 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

/**
 * Explicit application state machine (Phase 2.1). The backend `transition`
 * service is authoritative; this map is the shared contract both sides test
 * against. APPROVED, REJECTED and WITHDRAWN are terminal — a fresh
 * application must be created to apply again.
 */
export const APPLICATION_TRANSITIONS: Readonly<
  Record<HospitalApplicationStatus, readonly HospitalApplicationStatus[]>
> = {
  DRAFT: ['SUBMITTED', 'WITHDRAWN'],
  SUBMITTED: ['UNDER_REVIEW', 'WITHDRAWN'],
  UNDER_REVIEW: ['CHANGES_REQUESTED', 'APPROVED', 'REJECTED'],
  CHANGES_REQUESTED: ['SUBMITTED', 'WITHDRAWN'],
  APPROVED: [],
  REJECTED: [],
  WITHDRAWN: [],
} as const;

/** Application statuses in which the applicant may still edit the draft. */
export const APPLICATION_EDITABLE_STATUSES: readonly HospitalApplicationStatus[] = [
  'DRAFT',
  'CHANGES_REQUESTED',
] as const;

/** Organization lifecycle states managed by platform administrators (Phase 2.1). */
export const HOSPITAL_LIFECYCLE_STATUSES = ['ACTIVE', 'SUSPENDED', 'DISABLED'] as const;
export type HospitalLifecycleStatus = (typeof HOSPITAL_LIFECYCLE_STATUSES)[number];

/**
 * Explicit hospital lifecycle transitions. ONBOARDING is the legacy
 * pre-provisioning state and has no lifecycle transitions; approved
 * onboarding applications are created directly in ACTIVE.
 */
export const HOSPITAL_LIFECYCLE_TRANSITIONS: Readonly<
  Record<HospitalStatus, readonly HospitalLifecycleStatus[]>
> = {
  ONBOARDING: [],
  ACTIVE: ['SUSPENDED', 'DISABLED'],
  SUSPENDED: ['ACTIVE', 'DISABLED'],
  DISABLED: ['ACTIVE'],
} as const;

export function isOrganizationType(value: unknown): value is OrganizationType {
  return typeof value === 'string' && (ORGANIZATION_TYPES as readonly string[]).includes(value);
}

export function isHospitalApplicationStatus(value: unknown): value is HospitalApplicationStatus {
  return (
    typeof value === 'string' &&
    (HOSPITAL_APPLICATION_STATUSES as readonly string[]).includes(value)
  );
}

export function canTransitionApplication(
  from: HospitalApplicationStatus,
  to: HospitalApplicationStatus,
): boolean {
  return APPLICATION_TRANSITIONS[from].includes(to);
}

export function canTransitionHospitalLifecycle(
  from: HospitalStatus,
  to: HospitalLifecycleStatus,
): boolean {
  return HOSPITAL_LIFECYCLE_TRANSITIONS[from].includes(to);
}

export const STAFF_INVITATION_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'DECLINED',
  'REVOKED',
  'EXPIRED',
] as const;
export type StaffInvitationStatus = (typeof STAFF_INVITATION_STATUSES)[number];

/** Roles a hospital administrator may invite in Phase 2.2. */
export const INVITABLE_ROLES = ['DOCTOR', 'RECEPTIONIST'] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

/**
 * Invitation state machine (Phase 2.2). Terminal states never reactivate;
 * re-inviting always creates a new invitation with a new token.
 */
export const STAFF_INVITATION_TRANSITIONS: Record<
  StaffInvitationStatus,
  readonly StaffInvitationStatus[]
> = {
  PENDING: ['ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED'],
  ACCEPTED: [],
  DECLINED: [],
  REVOKED: [],
  EXPIRED: [],
};

export function canTransitionStaffInvitation(
  from: StaffInvitationStatus,
  to: StaffInvitationStatus,
): boolean {
  return STAFF_INVITATION_TRANSITIONS[from].includes(to);
}

/** Membership lifecycle (Phase 2.2): REVOKED is terminal for ordinary workflows. */
export const MEMBERSHIP_LIFECYCLE_TRANSITIONS: Record<
  MembershipStatus,
  readonly MembershipStatus[]
> = {
  ACTIVE: ['SUSPENDED', 'REVOKED'],
  SUSPENDED: ['ACTIVE', 'REVOKED'],
  REVOKED: [],
};

export function canTransitionMembership(from: MembershipStatus, to: MembershipStatus): boolean {
  return MEMBERSHIP_LIFECYCLE_TRANSITIONS[from].includes(to);
}

/** Department lifecycle (Phase 2.2): ACTIVE ⇄ ARCHIVED, non-destructive. */
export const DEPARTMENT_LIFECYCLE_TRANSITIONS: Record<
  DepartmentStatus,
  readonly DepartmentStatus[]
> = {
  ACTIVE: ['ARCHIVED'],
  ARCHIVED: ['ACTIVE'],
};

export function canTransitionDepartment(from: DepartmentStatus, to: DepartmentStatus): boolean {
  return DEPARTMENT_LIFECYCLE_TRANSITIONS[from].includes(to);
}

/**
 * Documented normalization policies (Phase 2.2):
 * - Emails: trim + lowercase ONLY (no provider-specific alias stripping).
 * - Department names: trim, collapse internal whitespace to one space,
 *   lowercase — used for uniqueness/search; display name keeps author case.
 * - Department codes: trim + uppercase.
 */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeDepartmentName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeDepartmentCode(value: string): string {
  return value.trim().toUpperCase();
}

export function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === 'string' && (PLATFORM_ROLES as readonly string[]).includes(value);
}

export function isMembershipRole(value: unknown): value is MembershipRole {
  return typeof value === 'string' && (MEMBERSHIP_ROLES as readonly string[]).includes(value);
}

export function isAppRole(value: unknown): value is AppRole {
  return typeof value === 'string' && (APP_ROLES as readonly string[]).includes(value);
}
