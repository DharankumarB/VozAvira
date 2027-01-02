import type {
  AccountStatus,
  DepartmentStatus,
  DoctorVerificationStatus,
  HospitalApplicationStatus,
  HospitalStatus,
  MembershipRole,
  MembershipStatus,
  OrganizationType,
  PlatformRole,
  StaffInvitationStatus,
  ThemePreference,
} from '@vozavira/shared';

/** Domain records returned by repositories (Dates stay Dates until the
 *  service layer serializes them into ISO strings for the API). */

export interface UserRecord {
  id: string;
  firebaseUid: string;
  email: string;
  fullName: string;
  profileImageUrl: string | null;
  accountStatus: AccountStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface PatientProfileRecord {
  userId: string;
  phone: string | null;
  preferredLanguage: string;
}

export interface UserPreferencesRecord {
  userId: string;
  preferredLanguage: string;
  theme: ThemePreference;
  emailNotifications: boolean;
  inAppNotifications: boolean;
  updatedAt: Date;
}

export interface HospitalRecord {
  id: string;
  name: string;
  slug: string;
  contactEmail: string;
  contactPhone: string | null;
  address: string | null;
  timeZone: string;
  status: HospitalStatus;
  createdAt: Date;
  updatedAt: Date;
  // Phase 2.1 additions (null for legacy Phase 1 hospitals).
  organizationType: OrganizationType | null;
  otherTypeDescription: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  stateRegion: string | null;
  postalCode: string | null;
  country: string | null;
  website: string | null;
  registrationReference: string | null;
  description: string | null;
  onboardingSource: string | null;
  approvedAt: Date | null;
  approvedById: string | null;
  statusChangedAt: Date | null;
  statusChangedById: string | null;
  lifecycleVersion: number;
}

export interface MembershipRecord {
  id: string;
  userId: string;
  hospitalId: string;
  role: MembershipRole;
  status: MembershipStatus;
  createdAt: Date;
  updatedAt: Date;
  // Phase 2.2 membership lifecycle metadata.
  lifecycleVersion: number;
  suspendedAt: Date | null;
  suspendedById: string | null;
  revokedAt: Date | null;
  revokedById: string | null;
}

export interface MembershipWithHospital extends MembershipRecord {
  hospital: HospitalRecord;
}

export interface DoctorProfileRecord {
  id: string;
  userId: string;
  hospitalId: string;
  displayName: string;
  specialization: string | null;
  registrationReference: string | null;
  verificationStatus: DoctorVerificationStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface DepartmentRecord {
  id: string;
  hospitalId: string;
  name: string;
  normalizedName: string;
  code: string | null;
  normalizedCode: string | null;
  description: string | null;
  location: string | null;
  status: DepartmentStatus;
  version: number;
  createdById: string | null;
  archivedById: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Department plus the count of ACTIVE/SUSPENDED staff assignments. */
export interface DepartmentRow extends DepartmentRecord {
  staffCount: number;
}

export interface StaffDepartmentRefRecord {
  id: string;
  name: string;
  status: DepartmentStatus;
}

/** Phase 2.2 staff invitation. tokenDigest is the SHA-256 of the raw token;
 *  the raw token itself never reaches the database or logs. */
export interface StaffInvitationRecord {
  id: string;
  hospitalId: string;
  invitedEmail: string;
  normalizedEmail: string;
  role: MembershipRole;
  status: StaffInvitationStatus;
  tokenDigest: Buffer;
  pendingKey: string | null;
  tokenVersion: number;
  version: number;
  expiresAt: Date;
  invitedById: string;
  acceptedById: string | null;
  acceptedMembershipId: string | null;
  acceptedAt: Date | null;
  declinedAt: Date | null;
  revokedAt: Date | null;
  revokedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface StaffInvitationRow extends StaffInvitationRecord {
  departments: StaffDepartmentRefRecord[];
}

export interface MembershipDepartmentRecord {
  id: string;
  membershipId: string;
  departmentId: string;
  hospitalId: string;
  createdAt: Date;
}

export interface InvitationDepartmentRecord {
  id: string;
  invitationId: string;
  departmentId: string;
  hospitalId: string;
  createdAt: Date;
}

export interface StaffCountsRecord {
  activeDepartments: number;
  archivedDepartments: number;
  activeDoctors: number;
  activeReceptionists: number;
  suspendedStaff: number;
  pendingInvitations: number;
}

export interface AuditLogRecord {
  id: string;
  actorUserId: string | null;
  hospitalId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  correlationId: string;
  outcome: 'SUCCESS' | 'FAILURE' | 'DENIED';
  previousState: string | null;
  newState: string | null;
  reason: string | null;
  createdAt: Date;
}

export interface NewAuditEntry {
  actorUserId: string | null;
  hospitalId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  correlationId: string;
  outcome: 'SUCCESS' | 'FAILURE' | 'DENIED';
  previousState?: string | null;
  newState?: string | null;
  reason?: string | null;
}

export interface HospitalApplicationRecord {
  id: string;
  applicantId: string;
  organizationName: string;
  organizationType: OrganizationType;
  otherTypeDescription: string | null;
  contactPersonName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  stateRegion: string | null;
  postalCode: string | null;
  country: string | null;
  timeZone: string | null;
  website: string | null;
  registrationReference: string | null;
  description: string | null;
  status: HospitalApplicationStatus;
  version: number;
  submittedAt: Date | null;
  reviewedAt: Date | null;
  reviewerId: string | null;
  createdHospitalId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface HospitalApplicationEventRecord {
  id: string;
  applicationId: string;
  previousStatus: HospitalApplicationStatus | null;
  newStatus: HospitalApplicationStatus;
  actorId: string | null;
  message: string | null;
  internalNote: string | null;
  version: number;
  correlationId: string;
  createdAt: Date;
}

export interface HospitalApplicationRevisionRecord {
  id: string;
  applicationId: string;
  revisionNumber: number;
  organizationName: string;
  organizationType: OrganizationType;
  otherTypeDescription: string | null;
  contactPersonName: string;
  contactEmail: string;
  contactPhone: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  stateRegion: string;
  postalCode: string;
  country: string;
  timeZone: string;
  website: string | null;
  registrationReference: string | null;
  description: string | null;
  submittedAt: Date;
  createdAt: Date;
}

export interface HospitalLifecycleEventRecord {
  id: string;
  hospitalId: string;
  hospitalName?: string;
  previousStatus: HospitalStatus;
  newStatus: HospitalStatus;
  actorId: string | null;
  reason: string;
  correlationId: string;
  createdAt: Date;
}

export interface StaffRow extends MembershipRecord {
  user: UserRecord;
  /** Assignments of THIS membership (tenant-safe join). */
  departments: StaffDepartmentRefRecord[];
  /** Doctors only; null otherwise. Never implies verification. */
  verificationStatus: DoctorVerificationStatus | null;
}

export interface AdminUserRow extends UserRecord {
  platformRoles: PlatformRole[];
  membershipCount: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
}
