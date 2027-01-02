import { effectiveRoles, type AuthProfile, type PaginationMeta } from '@vozavira/shared';
import type {
  AuditLogRecord,
  DepartmentRecord,
  DepartmentRow,
  DoctorProfileRecord,
  HospitalApplicationEventRecord,
  HospitalApplicationRecord,
  HospitalApplicationRevisionRecord,
  HospitalLifecycleEventRecord,
  HospitalRecord,
  StaffInvitationRow,
  StaffRow,
  AdminUserRow,
  UserPreferencesRecord,
} from '../types/domain.js';
import type { UserProfileAggregate } from '../repositories/types.js';

export function paginationMeta(page: number, pageSize: number, total: number): PaginationMeta {
  return { page, pageSize, total, totalPages: total === 0 ? 0 : Math.ceil(total / pageSize) };
}

export function offsetFor(page: number, pageSize: number): number {
  return (page - 1) * pageSize;
}

/**
 * Serializes the authoritative profile. `emailVerified` comes from the
 * freshly verified Firebase token (never from the database or the client),
 * while roles/memberships always come from the database aggregate resolved
 * server-side on this request.
 */
export function toAuthProfile(
  aggregate: UserProfileAggregate,
  emailVerified: boolean,
): AuthProfile {
  const activeMembershipRoles = aggregate.memberships
    .filter((m) => m.status === 'ACTIVE')
    .map((m) => m.role);
  return {
    id: aggregate.user.id,
    firebaseUid: aggregate.user.firebaseUid,
    email: aggregate.user.email,
    emailVerified,
    fullName: aggregate.user.fullName,
    profileImageUrl: aggregate.user.profileImageUrl,
    accountStatus: aggregate.user.accountStatus,
    phone: aggregate.patientProfile.phone,
    preferredLanguage: aggregate.patientProfile.preferredLanguage,
    platformRoles: [...aggregate.platformRoles],
    memberships: aggregate.memberships.map((m) => ({
      id: m.id,
      hospitalId: m.hospitalId,
      hospitalName: m.hospital.name,
      hospitalSlug: m.hospital.slug,
      hospitalStatus: m.hospital.status,
      role: m.role,
      status: m.status,
      createdAt: m.createdAt.toISOString(),
    })),
    doctorProfiles: aggregate.doctorProfiles.map(toDoctorProfile),
    effectiveRoles: effectiveRoles({
      platformRoles: aggregate.platformRoles,
      membershipRoles: activeMembershipRoles,
    }),
    createdAt: aggregate.user.createdAt.toISOString(),
    updatedAt: aggregate.user.updatedAt.toISOString(),
  };
}

export function toDoctorProfile(record: DoctorProfileRecord) {
  return {
    id: record.id,
    hospitalId: record.hospitalId,
    displayName: record.displayName,
    specialization: record.specialization,
    registrationReference: record.registrationReference,
    verificationStatus: record.verificationStatus,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toHospitalSummary(
  hospital: HospitalRecord,
  extras?: {
    membershipCounts?: Partial<Record<'DOCTOR' | 'RECEPTIONIST' | 'HOSPITAL_ADMIN', number>>;
    departmentCount?: number;
  },
) {
  return {
    id: hospital.id,
    name: hospital.name,
    slug: hospital.slug,
    contactEmail: hospital.contactEmail,
    contactPhone: hospital.contactPhone,
    address: hospital.address,
    timeZone: hospital.timeZone,
    status: hospital.status,
    createdAt: hospital.createdAt.toISOString(),
    updatedAt: hospital.updatedAt.toISOString(),
    ...(extras?.membershipCounts ? { membershipCounts: extras.membershipCounts } : {}),
    ...(extras?.departmentCount !== undefined ? { departmentCount: extras.departmentCount } : {}),
    // Phase 2.1 organization identity (nulls for legacy hospitals).
    organizationType: hospital.organizationType,
    otherTypeDescription: hospital.otherTypeDescription,
    addressLine1: hospital.addressLine1,
    addressLine2: hospital.addressLine2,
    city: hospital.city,
    stateRegion: hospital.stateRegion,
    postalCode: hospital.postalCode,
    country: hospital.country,
    website: hospital.website,
    registrationReference: hospital.registrationReference,
    description: hospital.description,
    onboardingSource: hospital.onboardingSource,
    approvedAt: hospital.approvedAt?.toISOString() ?? null,
    approvedById: hospital.approvedById,
    statusChangedAt: hospital.statusChangedAt?.toISOString() ?? null,
    lifecycleVersion: hospital.lifecycleVersion,
  };
}

/**
 * Applicant-facing application serializer. NEVER includes reviewer identity
 * or internal operational notes — those exist only on admin serializers.
 * Firebase UIDs are never exposed here (internal user UUIDs only).
 */
export function toHospitalApplicationSummary(record: HospitalApplicationRecord) {
  return {
    id: record.id,
    applicantId: record.applicantId,
    organizationName: record.organizationName,
    organizationType: record.organizationType,
    otherTypeDescription: record.otherTypeDescription,
    contactPersonName: record.contactPersonName,
    contactEmail: record.contactEmail,
    contactPhone: record.contactPhone,
    addressLine1: record.addressLine1,
    addressLine2: record.addressLine2,
    city: record.city,
    stateRegion: record.stateRegion,
    postalCode: record.postalCode,
    country: record.country,
    timeZone: record.timeZone,
    website: record.website,
    registrationReference: record.registrationReference,
    description: record.description,
    status: record.status,
    version: record.version,
    submittedAt: record.submittedAt?.toISOString() ?? null,
    reviewedAt: record.reviewedAt?.toISOString() ?? null,
    createdHospitalId: record.createdHospitalId,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/** Applicant-visible event: internal notes and actor identity stripped. */
export function toHospitalApplicationEvent(record: HospitalApplicationEventRecord) {
  return {
    id: record.id,
    applicationId: record.applicationId,
    previousStatus: record.previousStatus,
    newStatus: record.newStatus,
    message: record.message,
    version: record.version,
    createdAt: record.createdAt.toISOString(),
  };
}

/** Platform-admin event: includes internal note, actor and correlation id. */
export function toAdminHospitalApplicationEvent(record: HospitalApplicationEventRecord) {
  return {
    ...toHospitalApplicationEvent(record),
    actorUserId: record.actorId,
    internalNote: record.internalNote,
    correlationId: record.correlationId,
  };
}

export function toApplicationRevision(record: HospitalApplicationRevisionRecord) {
  return {
    id: record.id,
    applicationId: record.applicationId,
    revisionNumber: record.revisionNumber,
    organizationName: record.organizationName,
    organizationType: record.organizationType,
    otherTypeDescription: record.otherTypeDescription,
    contactPersonName: record.contactPersonName,
    contactEmail: record.contactEmail,
    contactPhone: record.contactPhone,
    addressLine1: record.addressLine1,
    addressLine2: record.addressLine2,
    city: record.city,
    stateRegion: record.stateRegion,
    postalCode: record.postalCode,
    country: record.country,
    timeZone: record.timeZone,
    website: record.website,
    registrationReference: record.registrationReference,
    description: record.description,
    submittedAt: record.submittedAt.toISOString(),
    createdAt: record.createdAt.toISOString(),
  };
}

export function toHospitalLifecycleEvent(record: HospitalLifecycleEventRecord) {
  return {
    id: record.id,
    hospitalId: record.hospitalId,
    ...(record.hospitalName ? { hospitalName: record.hospitalName } : {}),
    previousStatus: record.previousStatus,
    newStatus: record.newStatus,
    actorUserId: record.actorId,
    reason: record.reason,
    correlationId: record.correlationId,
    createdAt: record.createdAt.toISOString(),
  };
}

export function toPreferences(record: UserPreferencesRecord) {
  return {
    preferredLanguage: record.preferredLanguage,
    theme: record.theme,
    emailNotifications: record.emailNotifications,
    inAppNotifications: record.inAppNotifications,
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toStaffMember(row: StaffRow) {
  return {
    membershipId: row.id,
    userId: row.userId,
    email: row.user.email,
    fullName: row.user.fullName,
    role: row.role,
    status: row.status,
    accountStatus: row.user.accountStatus,
    departments: row.departments.map((d) => ({ id: d.id, name: d.name, status: d.status })),
    verificationStatus: row.verificationStatus,
    lifecycleVersion: row.lifecycleVersion,
    suspendedAt: row.suspendedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    joinedAt: row.createdAt.toISOString(),
  };
}

export function toDepartment(row: DepartmentRow) {
  return {
    id: row.id,
    hospitalId: row.hospitalId,
    name: row.name,
    code: row.code,
    description: row.description,
    location: row.location,
    status: row.status,
    version: row.version,
    createdById: row.createdById,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    archivedById: row.archivedById,
    staffCount: row.staffCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toStaffInvitation(row: StaffInvitationRow) {
  return {
    id: row.id,
    hospitalId: row.hospitalId,
    invitedEmail: row.invitedEmail,
    role: row.role,
    status: row.status,
    departmentIds: row.departments.map((d) => d.id),
    departments: row.departments.map((d) => ({ id: d.id, name: d.name, status: d.status })),
    expiresAt: row.expiresAt.toISOString(),
    version: row.version,
    tokenVersion: row.tokenVersion,
    invitedById: row.invitedById,
    acceptedById: row.acceptedById,
    acceptedMembershipId: row.acceptedMembershipId,
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    declinedAt: row.declinedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toAdminUser(row: AdminUserRow) {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    accountStatus: row.accountStatus,
    platformRoles: [...row.platformRoles],
    membershipCount: row.membershipCount,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toAuditLog(record: AuditLogRecord) {
  return {
    id: record.id,
    actorUserId: record.actorUserId,
    hospitalId: record.hospitalId,
    action: record.action,
    resourceType: record.resourceType,
    resourceId: record.resourceId,
    correlationId: record.correlationId,
    outcome: record.outcome,
    previousState: record.previousState,
    newState: record.newState,
    reason: record.reason,
    createdAt: record.createdAt.toISOString(),
  };
}
