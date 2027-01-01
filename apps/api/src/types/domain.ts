import type {
  AccountStatus,
  DepartmentStatus,
  DoctorVerificationStatus,
  HospitalStatus,
  MembershipRole,
  MembershipStatus,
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
