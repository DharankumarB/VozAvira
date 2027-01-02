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
  description: string | null;
  status: DepartmentStatus;
  createdAt: Date;
  updatedAt: Date;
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
}

export interface AdminUserRow extends UserRecord {
  platformRoles: PlatformRole[];
  membershipCount: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
}
