import type { AccountStatus, MembershipRole, PlatformRole } from '@vozavira/shared';
import type {
  AuditLogRecord,
  DepartmentRecord,
  DoctorProfileRecord,
  HospitalRecord,
  MembershipRecord,
  MembershipWithHospital,
  NewAuditEntry,
  PaginatedResult,
  PatientProfileRecord,
  StaffRow,
  AdminUserRow,
  UserPreferencesRecord,
  UserRecord,
} from '../types/domain.js';

/**
 * Repository boundary. Services depend on this interface only; the Prisma
 * implementation is the production adapter, and tests supply an in-memory
 * adapter honouring the same uniqueness semantics (see tests/helpers).
 */
export interface UserProfileAggregate {
  user: UserRecord;
  patientProfile: PatientProfileRecord;
  preferences: UserPreferencesRecord;
  platformRoles: PlatformRole[];
  memberships: MembershipWithHospital[];
  doctorProfiles: DoctorProfileRecord[];
}

export interface CreateIdentityInput {
  firebaseUid: string;
  email: string;
  fullName: string;
  profileImageUrl: string | null;
  preferredLanguage: string;
}

export interface UpdateUserProfileFields {
  fullName?: string;
  profileImageUrl?: string | null;
  phone?: string | null;
  preferredLanguage?: string;
}

export interface PlatformOverviewCounts {
  totalHospitals: number;
  activeHospitals: number;
  totalUsers: number;
  activeUsers: number;
  totalMemberships: number;
  totalDepartments: number;
}

export interface VozAviraRepository {
  pingDatabase(): Promise<boolean>;

  // --- users / identity sync ---
  findUserByFirebaseUid(firebaseUid: string): Promise<UserRecord | null>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  getUserAggregate(userId: string): Promise<UserProfileAggregate | null>;
  /** Transactionally creates User + PatientProfile + UserPreferences (patient-only, no roles). */
  createPatientIdentity(input: CreateIdentityInput): Promise<UserRecord>;
  /** Syncs mutable identity fields from verified token claims (email/name/avatar). */
  syncIdentityFields(
    userId: string,
    fields: { email: string; fullName: string; profileImageUrl: string | null },
  ): Promise<UserRecord>;
  updateProfile(userId: string, fields: UpdateUserProfileFields): Promise<UserProfileAggregate>;
  updatePreferences(
    userId: string,
    fields: Partial<Omit<UserPreferencesRecord, 'userId' | 'updatedAt'>>,
  ): Promise<UserPreferencesRecord>;
  listUsers(query: {
    status?: AccountStatus;
    search?: string;
    skip: number;
    take: number;
  }): Promise<PaginatedResult<AdminUserRow>>;
  platformOverviewCounts(): Promise<PlatformOverviewCounts>;
  grantPlatformRole(userId: string, role: PlatformRole, assignedById: string | null): Promise<void>;

  // --- hospitals & memberships ---
  findHospitalById(hospitalId: string): Promise<HospitalRecord | null>;
  updateHospital(
    hospitalId: string,
    fields: Partial<
      Pick<HospitalRecord, 'name' | 'contactEmail' | 'contactPhone' | 'address' | 'timeZone'>
    >,
  ): Promise<HospitalRecord>;
  listHospitals(query: {
    search?: string;
    skip: number;
    take: number;
  }): Promise<PaginatedResult<HospitalRecord>>;
  findMembership(userId: string, hospitalId: string): Promise<MembershipRecord | null>;
  listStaff(
    hospitalId: string,
    query: { role?: MembershipRole; skip: number; take: number },
  ): Promise<PaginatedResult<StaffRow>>;
  countMembershipsByRole(hospitalId: string): Promise<Partial<Record<MembershipRole, number>>>;
  createMembership(input: {
    userId: string;
    hospitalId: string;
    role: MembershipRole;
  }): Promise<MembershipRecord>;

  // --- doctor profiles ---
  findDoctorProfile(userId: string, hospitalId: string): Promise<DoctorProfileRecord | null>;
  createDoctorProfile(input: {
    userId: string;
    hospitalId: string;
    displayName: string;
  }): Promise<DoctorProfileRecord>;
  updateDoctorProfile(
    userId: string,
    hospitalId: string,
    fields: Partial<
      Pick<DoctorProfileRecord, 'displayName' | 'specialization' | 'registrationReference'>
    >,
  ): Promise<DoctorProfileRecord>;

  // --- departments ---
  listDepartments(hospitalId: string): Promise<DepartmentRecord[]>;
  createDepartment(input: {
    hospitalId: string;
    name: string;
    description: string | null;
  }): Promise<DepartmentRecord>;
  updateDepartment(
    hospitalId: string,
    departmentId: string,
    fields: Partial<Pick<DepartmentRecord, 'name' | 'description' | 'status'>>,
  ): Promise<DepartmentRecord | null>;

  // --- audit ---
  createAuditEntry(entry: NewAuditEntry): Promise<void>;
  listAuditLogs(query: {
    hospitalId?: string;
    action?: string;
    skip: number;
    take: number;
  }): Promise<PaginatedResult<AuditLogRecord>>;
}
