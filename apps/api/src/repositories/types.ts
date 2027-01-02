import type {
  AccountStatus,
  DepartmentStatus,
  HospitalApplicationStatus,
  HospitalLifecycleStatus,
  MembershipRole,
  MembershipStatus,
  OrganizationType,
  PlatformRole,
  StaffInvitationStatus,
} from '@vozavira/shared';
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
  MembershipRecord,
  MembershipWithHospital,
  NewAuditEntry,
  StaffCountsRecord,
  StaffInvitationRecord,
  StaffInvitationRow,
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

/** Applicant-supplied application fields (all optional except identity fields). */
export interface ApplicationFields {
  organizationName: string;
  organizationType: OrganizationType;
  otherTypeDescription?: string | null;
  contactPersonName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  stateRegion?: string | null;
  postalCode?: string | null;
  country?: string | null;
  timeZone?: string | null;
  website?: string | null;
  registrationReference?: string | null;
  description?: string | null;
}

export type ApplicationUpdateFields = Partial<ApplicationFields>;

export interface ApplicationTransitionInput {
  applicationId: string;
  expectedVersion: number;
  toStatus: HospitalApplicationStatus;
  actorId: string;
  correlationId: string;
  message?: string | null;
  internalNote?: string | null;
  /** When set, a transactional audit entry is written in the same transaction. */
  auditAction?: string;
  /** Submit transitions snapshot an immutable revision. */
  createRevision?: boolean;
  /** Admin review actions stamp reviewerId/reviewedAt. */
  reviewerId?: string;
}

export interface ApproveApplicationInput {
  applicationId: string;
  expectedVersion: number;
  reviewerId: string;
  correlationId: string;
  internalNote?: string | null;
}

export interface ApproveApplicationResult {
  application: HospitalApplicationRecord;
  hospital: HospitalRecord;
  alreadyApproved: boolean;
}

export interface HospitalLifecycleTransitionInput {
  hospitalId: string;
  expectedVersion: number;
  targetStatus: HospitalLifecycleStatus;
  reason: string;
  actorId: string;
  correlationId: string;
}

export interface AdminApplicationsQuery {
  status?: HospitalApplicationStatus;
  organizationType?: OrganizationType;
  search?: string;
  submittedFrom?: Date;
  submittedTo?: Date;
  skip: number;
  take: number;
}

export interface ApplicationStatusCounts {
  total: number;
  draft: number;
  submitted: number;
  underReview: number;
  changesRequested: number;
  approved: number;
  rejected: number;
  withdrawn: number;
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

  findUserById(userId: string): Promise<UserRecord | null>;

  // --- hospitals & memberships ---
  findHospitalById(hospitalId: string): Promise<HospitalRecord | null>;
  updateHospital(
    hospitalId: string,
    fields: Partial<
      Pick<
        HospitalRecord,
        'name' | 'contactEmail' | 'contactPhone' | 'address' | 'timeZone' | 'website'
      >
    >,
  ): Promise<HospitalRecord>;
  listHospitals(query: {
    search?: string;
    status?: HospitalRecord['status'];
    organizationType?: OrganizationType;
    skip: number;
    take: number;
  }): Promise<PaginatedResult<HospitalRecord>>;
  findMembership(userId: string, hospitalId: string): Promise<MembershipRecord | null>;
  listStaff(hospitalId: string, query: StaffListQuery): Promise<PaginatedResult<StaffRow>>;
  findStaffByMembershipId(hospitalId: string, membershipId: string): Promise<StaffRow | null>;
  getOwnMembership(userId: string, hospitalId: string): Promise<StaffRow | null>;
  staffCounts(hospitalId: string, now: Date): Promise<StaffCountsRecord>;
  /** Transactional department assignment replacement (+ audit). */
  assignDepartments(input: AssignDepartmentsInput): Promise<StaffRow>;
  /** Transactional membership lifecycle transition (+ audit). */
  transitionMembership(input: MembershipTransitionRepoInput): Promise<StaffRow>;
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

  // --- departments (Phase 2.2) ---
  listDepartments(hospitalId: string): Promise<DepartmentRecord[]>;
  listDepartmentsPage(
    hospitalId: string,
    query: DepartmentListQuery,
  ): Promise<PaginatedResult<DepartmentRow>>;
  findDepartmentById(hospitalId: string, departmentId: string): Promise<DepartmentRow | null>;
  createDepartment(input: CreateDepartmentRepoInput): Promise<DepartmentRow>;
  updateDepartment(input: UpdateDepartmentRepoInput): Promise<DepartmentRow>;
  archiveDepartment(input: DepartmentLifecycleRepoInput): Promise<DepartmentRow>;
  restoreDepartment(input: DepartmentLifecycleRepoInput): Promise<DepartmentRow>;

  // --- staff invitations (Phase 2.2) ---
  createStaffInvitation(input: CreateStaffInvitationRepoInput): Promise<StaffInvitationRow>;
  listStaffInvitations(
    hospitalId: string,
    query: StaffInvitationsRepoQuery,
    now: Date,
  ): Promise<PaginatedResult<StaffInvitationRow>>;
  findStaffInvitationById(
    hospitalId: string,
    invitationId: string,
  ): Promise<StaffInvitationRow | null>;
  rotateStaffInvitation(input: RotateStaffInvitationRepoInput): Promise<StaffInvitationRow>;
  revokeStaffInvitation(input: RevokeStaffInvitationRepoInput): Promise<StaffInvitationRow>;
  previewStaffInvitation(tokenDigest: Buffer): Promise<StaffInvitationPreviewRecord>;
  acceptStaffInvitation(input: AcceptStaffInvitationRepoInput): Promise<AcceptInvitationRecord>;
  declineStaffInvitation(input: DeclineStaffInvitationRepoInput): Promise<{ status: 'DECLINED' }>;

  // --- audit ---
  createAuditEntry(entry: NewAuditEntry): Promise<void>;
  listAuditLogs(query: {
    hospitalId?: string;
    action?: string;
    resourceType?: string;
    resourceId?: string;
    skip: number;
    take: number;
  }): Promise<PaginatedResult<AuditLogRecord>>;

  // --- Phase 2.1: hospital onboarding applications ---
  createApplication(input: {
    applicantId: string;
    fields: ApplicationFields;
    correlationId: string;
  }): Promise<HospitalApplicationRecord>;
  findApplicationById(applicationId: string): Promise<HospitalApplicationRecord | null>;
  listApplicationsByApplicant(
    applicantId: string,
    query: { skip: number; take: number },
  ): Promise<PaginatedResult<HospitalApplicationRecord>>;
  listAdminApplications(
    query: AdminApplicationsQuery,
  ): Promise<PaginatedResult<HospitalApplicationRecord>>;
  countApplicationsByStatus(): Promise<ApplicationStatusCounts>;
  /** Draft edit with optimistic concurrency; throws coded errors (see utils/errors). */
  updateApplicationFields(input: {
    applicationId: string;
    expectedVersion: number;
    fields: ApplicationUpdateFields;
  }): Promise<HospitalApplicationRecord>;
  /** Transactional state transition (+ event, optional revision, optional audit). */
  transitionApplication(input: ApplicationTransitionInput): Promise<HospitalApplicationRecord>;
  /**
   * Transactional approval provisioning: creates Hospital + initial
   * HOSPITAL_ADMIN membership + APPROVED transition + events + audit,
   * all-or-nothing. Idempotent for already-approved applications.
   */
  approveApplication(input: ApproveApplicationInput): Promise<ApproveApplicationResult>;
  listApplicationEvents(applicationId: string): Promise<HospitalApplicationEventRecord[]>;
  listApplicationRevisions(applicationId: string): Promise<HospitalApplicationRevisionRecord[]>;

  // --- Phase 2.1: hospital lifecycle ---
  /** Transactional lifecycle transition (+ lifecycle event + audit). */
  transitionHospitalLifecycle(input: HospitalLifecycleTransitionInput): Promise<HospitalRecord>;
  listLifecycleEvents(
    hospitalId: string,
    query: { skip: number; take: number },
  ): Promise<PaginatedResult<HospitalLifecycleEventRecord>>;
  listAllLifecycleEvents(query: {
    skip: number;
    take: number;
  }): Promise<PaginatedResult<HospitalLifecycleEventRecord>>;
}

// ---------------------------------------------------------------------------
// Phase 2.2 repository contracts. Transactional methods throw coded errors
// (see utils/errors.codedRepoError) and write their audit entry inside the
// same transaction: mutation + audit commit together or not at all.
// ---------------------------------------------------------------------------

export interface StaffListQuery {
  search?: string;
  role?: MembershipRole;
  status?: MembershipStatus;
  departmentId?: string;
  skip: number;
  take: number;
}

export interface AssignDepartmentsInput {
  hospitalId: string;
  membershipId: string;
  departmentIds: string[];
  expectedVersion: number;
  actorId: string;
  correlationId: string;
}

export interface MembershipTransitionRepoInput {
  hospitalId: string;
  membershipId: string;
  expectedVersion: number;
  targetStatus: Extract<MembershipStatus, 'ACTIVE' | 'SUSPENDED' | 'REVOKED'>;
  reason: string;
  actorId: string;
  correlationId: string;
  now: Date;
}

export interface DepartmentListQuery {
  search?: string;
  status?: DepartmentStatus;
  skip: number;
  take: number;
}

export interface CreateDepartmentRepoInput {
  hospitalId: string;
  name: string;
  normalizedName: string;
  code: string | null;
  normalizedCode: string | null;
  description: string | null;
  location: string | null;
  createdById: string;
  correlationId: string;
}

export interface UpdateDepartmentRepoInput {
  hospitalId: string;
  departmentId: string;
  expectedVersion: number;
  fields: {
    name?: string;
    normalizedName?: string;
    code?: string | null;
    normalizedCode?: string | null;
    description?: string | null;
    location?: string | null;
  };
  actorId: string;
  correlationId: string;
}

export interface DepartmentLifecycleRepoInput {
  hospitalId: string;
  departmentId: string;
  expectedVersion: number;
  actorId: string;
  correlationId: string;
  reason?: string | null;
  now: Date;
}

export interface CreateStaffInvitationRepoInput {
  hospitalId: string;
  invitedEmail: string;
  normalizedEmail: string;
  pendingKey: string;
  role: MembershipRole;
  departmentIds: string[];
  invitedById: string;
  tokenDigest: Buffer;
  expiresAt: Date;
  actorId: string;
  correlationId: string;
  now: Date;
}

export interface StaffInvitationsRepoQuery {
  status?: StaffInvitationStatus;
  search?: string;
  skip: number;
  take: number;
}

export interface RotateStaffInvitationRepoInput {
  hospitalId: string;
  invitationId: string;
  expectedVersion: number;
  newTokenDigest: Buffer;
  newExpiresAt: Date;
  actorId: string;
  correlationId: string;
  now: Date;
}

export interface RevokeStaffInvitationRepoInput {
  hospitalId: string;
  invitationId: string;
  expectedVersion: number;
  actorId: string;
  correlationId: string;
  reason: string;
  now: Date;
}

export interface StaffInvitationPreviewRecord {
  hospitalName: string;
  invitedRole: MembershipRole;
  departments: Array<{ id: string; name: string }>;
  expiresAt: Date;
}

export interface AcceptStaffInvitationRepoInput {
  tokenDigest: Buffer;
  userId: string;
  normalizedVerifiedEmail: string;
  correlationId: string;
  now: Date;
}

export interface DeclineStaffInvitationRepoInput {
  tokenDigest: Buffer;
  userId: string;
  normalizedVerifiedEmail: string;
  correlationId: string;
  now: Date;
}

export interface AcceptInvitationRecord {
  membershipId: string;
  hospitalId: string;
  role: MembershipRole;
  status: MembershipStatus;
}
