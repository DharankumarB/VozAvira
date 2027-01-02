import type { AppRole, MembershipRole, PlatformRole } from './roles.js';

/**
 * Least-privilege permission matrix (Phase 1; extended in Phase 2.1).
 *
 * This module is the single source of truth consumed by BOTH the API
 * (authoritative enforcement) and the web app (supplementary route guards /
 * navigation). The backend `requirePermission` middleware re-checks every
 * request; the frontend checks only improve UX and are never trusted.
 *
 * PLATFORM_ADMIN intentionally does NOT receive clinical-record permissions:
 * platform administration is operational, not a licence to read patient data.
 */
export const PERMISSIONS = [
  'profile.read',
  'profile.update',
  'preferences.read',
  'preferences.update',
  'hospital.read.own',
  'hospital.update.own',
  'hospital.staff.read.own',
  'hospital.departments.read.own',
  'hospital.departments.write.own',
  // Phase 2.2 department administration (granular; HOSPITAL_ADMIN only).
  'hospital.departments.create',
  'hospital.departments.update',
  'hospital.departments.archive',
  'hospital.departments.restore',
  'hospital.departments.history.read',
  // Phase 2.2 staff directory + membership lifecycle (HOSPITAL_ADMIN only).
  'hospital.staff.read',
  'hospital.staff.departments.manage',
  'hospital.staff.suspend',
  'hospital.staff.reactivate',
  'hospital.staff.revoke',
  'hospital.staff.history.read',
  // Phase 2.2 staff invitations (HOSPITAL_ADMIN only).
  'hospital.staffInvitations.read',
  'hospital.staffInvitations.create',
  'hospital.staffInvitations.rotate',
  'hospital.staffInvitations.revoke',
  'hospital.memberships.provision',
  'doctor.profile.read.own',
  'doctor.profile.update.own',
  'platform.hospitals.read',
  'platform.hospitals.write',
  'platform.users.read',
  'platform.audit.read',
  'platform.overview.read',
  // Phase 2.1 hospital onboarding (applicant-scoped; ownership enforced in service).
  'hospital.application.create',
  'hospital.application.readOwn',
  'hospital.application.updateOwn',
  'hospital.application.submitOwn',
  'hospital.application.withdrawOwn',
  // Phase 2.1 platform review + organization lifecycle (PLATFORM_ADMIN only).
  'platform.hospitalApplications.read',
  'platform.hospitalApplications.review',
  'platform.hospitalApplications.approve',
  'platform.hospitalApplications.reject',
  'platform.hospitals.lifecycle.read',
  'platform.hospitals.lifecycle.manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Readonly<Record<AppRole, readonly Permission[]>> = {
  PATIENT: [
    'profile.read',
    'profile.update',
    'preferences.read',
    'preferences.update',
    // Any verified signed-in user may apply to onboard an organization.
    // Because effectiveRoles always includes the PATIENT baseline, doctor /
    // receptionist / hospital-admin / platform-admin accounts may also hold
    // applications; ownership scoping is enforced server-side.
    'hospital.application.create',
    'hospital.application.readOwn',
    'hospital.application.updateOwn',
    'hospital.application.submitOwn',
    'hospital.application.withdrawOwn',
  ],
  DOCTOR: [
    'profile.read',
    'profile.update',
    'preferences.read',
    'preferences.update',
    'hospital.read.own',
    'hospital.departments.read.own',
    'doctor.profile.read.own',
    'doctor.profile.update.own',
  ],
  RECEPTIONIST: [
    'profile.read',
    'profile.update',
    'preferences.read',
    'preferences.update',
    'hospital.read.own',
    'hospital.departments.read.own',
  ],
  HOSPITAL_ADMIN: [
    'profile.read',
    'profile.update',
    'preferences.read',
    'preferences.update',
    'hospital.read.own',
    'hospital.update.own',
    'hospital.staff.read.own',
    'hospital.departments.read.own',
    'hospital.departments.write.own',
    'hospital.memberships.provision',
    // Phase 2.2: department administration, staff directory/lifecycle and
    // invitations — scoped to the admin's own ACTIVE hospital by the tenant
    // guard; never confers PLATFORM_ADMIN or cross-tenant authority.
    'hospital.departments.create',
    'hospital.departments.update',
    'hospital.departments.archive',
    'hospital.departments.restore',
    'hospital.departments.history.read',
    'hospital.staff.read',
    'hospital.staff.departments.manage',
    'hospital.staff.suspend',
    'hospital.staff.reactivate',
    'hospital.staff.revoke',
    'hospital.staff.history.read',
    'hospital.staffInvitations.read',
    'hospital.staffInvitations.create',
    'hospital.staffInvitations.rotate',
    'hospital.staffInvitations.revoke',
  ],
  PLATFORM_ADMIN: [
    'profile.read',
    'profile.update',
    'preferences.read',
    'preferences.update',
    'platform.hospitals.read',
    'platform.hospitals.write',
    'platform.users.read',
    'platform.audit.read',
    'platform.overview.read',
    'hospital.memberships.provision',
    // Phase 2.1: application review + lifecycle management. These are
    // operational platform permissions only — they confer no clinical-data
    // access and no ordinary tenant membership anywhere.
    'platform.hospitalApplications.read',
    'platform.hospitalApplications.review',
    'platform.hospitalApplications.approve',
    'platform.hospitalApplications.reject',
    'platform.hospitals.lifecycle.read',
    'platform.hospitals.lifecycle.manage',
  ],
} as const;

export function hasPermission(role: AppRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/** Effective AppRoles for a user: PATIENT baseline + platform + memberships. */
export interface RoleBearer {
  platformRoles: readonly PlatformRole[];
  membershipRoles: readonly MembershipRole[];
}

export function effectiveRoles(bearer: RoleBearer): AppRole[] {
  const roles = new Set<AppRole>(['PATIENT']);
  for (const role of bearer.platformRoles) roles.add(role);
  for (const role of bearer.membershipRoles) roles.add(role);
  return [...roles];
}

export function bearerHasPermission(bearer: RoleBearer, permission: Permission): boolean {
  return effectiveRoles(bearer).some((role) => hasPermission(role, permission));
}

/** Roles that may never be self-assigned through any public endpoint. */
export const PRIVILEGED_ROLES: readonly AppRole[] = [
  'DOCTOR',
  'RECEPTIONIST',
  'HOSPITAL_ADMIN',
  'PLATFORM_ADMIN',
] as const;
