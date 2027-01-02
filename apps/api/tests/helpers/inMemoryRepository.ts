import { randomUUID } from 'node:crypto';
import {
  canTransitionApplication,
  canTransitionHospitalLifecycle,
  canTransitionMembership,
  ERROR_CODES,
  type AccountStatus,
  type MembershipRole,
  type PlatformRole,
} from '@vozavira/shared';
import type {
  AdminApplicationsQuery,
  ApplicationFields,
  ApplicationStatusCounts,
  ApplicationTransitionInput,
  ApplicationUpdateFields,
  ApproveApplicationInput,
  ApproveApplicationResult,
  AcceptStaffInvitationRepoInput,
  AssignDepartmentsInput,
  CreateDepartmentRepoInput,
  CreateIdentityInput,
  CreateStaffInvitationRepoInput,
  DeclineStaffInvitationRepoInput,
  DepartmentLifecycleRepoInput,
  DepartmentListQuery,
  MembershipTransitionRepoInput,
  RotateStaffInvitationRepoInput,
  RevokeStaffInvitationRepoInput,
  StaffInvitationsRepoQuery,
  StaffListQuery,
  UpdateDepartmentRepoInput,
  HospitalLifecycleTransitionInput,
  PlatformOverviewCounts,
  UpdateUserProfileFields,
  UserProfileAggregate,
  VozAviraRepository,
} from '../../src/repositories/types.js';
import type {
  AuditLogRecord,
  DepartmentRecord,
  DepartmentRow,
  InvitationDepartmentRecord,
  MembershipDepartmentRecord,
  DoctorProfileRecord,
  HospitalApplicationEventRecord,
  HospitalApplicationRecord,
  HospitalApplicationRevisionRecord,
  HospitalLifecycleEventRecord,
  HospitalRecord,
  MembershipRecord,
  NewAuditEntry,
  StaffCountsRecord,
  StaffInvitationRecord,
  StaffInvitationRow,
  PaginatedResult,
  StaffRow,
  AdminUserRow,
  UserPreferencesRecord,
  UserRecord,
} from '../../src/types/domain.js';
import { codedRepoError } from '../../src/utils/errors.js';
import { slugCandidates } from '../../src/utils/slug.js';

function uniqueViolation(): Error {
  return Object.assign(new Error('Unique constraint failed (in-memory test double)'), {
    code: 'P2002',
  });
}

function digestEquals(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

function departmentNotFound22() {
  return codedRepoError(
    ERROR_CODES.DEPARTMENT_NOT_FOUND,
    404,
    'Department was not found in this hospital.',
  );
}
function departmentVersionConflict22() {
  return codedRepoError(
    ERROR_CODES.DEPARTMENT_VERSION_CONFLICT,
    409,
    'This department changed since you loaded it. Refresh and try again.',
  );
}
function membershipNotFound22() {
  return codedRepoError(
    ERROR_CODES.MEMBERSHIP_NOT_FOUND,
    404,
    'Staff membership was not found in this hospital.',
  );
}
function membershipVersionConflict22() {
  return codedRepoError(
    ERROR_CODES.MEMBERSHIP_VERSION_CONFLICT,
    409,
    'This membership changed since you loaded it. Refresh and try again.',
  );
}
function invitationNotFound22() {
  return codedRepoError(
    ERROR_CODES.INVITATION_NOT_FOUND,
    404,
    'Staff invitation was not found in this hospital.',
  );
}
function invitationInvalid22() {
  return codedRepoError(
    ERROR_CODES.INVITATION_INVALID,
    404,
    'This invitation link is invalid or has already been used.',
  );
}
function invitationExpired22() {
  return codedRepoError(
    ERROR_CODES.INVITATION_EXPIRED,
    409,
    'This invitation has expired. Ask a hospital administrator for a new invitation.',
  );
}
function invitationNotPending22(status: string) {
  return codedRepoError(
    ERROR_CODES.INVITATION_NOT_PENDING,
    409,
    `This invitation is ${status} and can no longer be used.`,
  );
}
function invitationVersionConflict22() {
  return codedRepoError(
    ERROR_CODES.INVITATION_VERSION_CONFLICT,
    409,
    'This invitation changed since you loaded it. Refresh and try again.',
  );
}

/**
 * In-memory repository adapter for integration tests. It deliberately
 * reproduces the PostgreSQL invariants the services rely on (unique
 * firebaseUid/email/slug/membership/department-name constraints raising
 * P2002-style errors, transactional patient provisioning, tenant scoping)
 * so HTTP-level tests exercise real service/middleware logic. It is NOT a
 * substitute for the real-database suite (tests/db) — see docs/TESTING.md.
 */
export class InMemoryVozAviraRepository implements VozAviraRepository {
  users = new Map<string, UserRecord>();
  hospitals = new Map<string, HospitalRecord>();
  memberships = new Map<string, MembershipRecord>();
  applications = new Map<string, HospitalApplicationRecord>();
  applicationEvents: HospitalApplicationEventRecord[] = [];
  applicationRevisions: HospitalApplicationRevisionRecord[] = [];
  lifecycleEvents: HospitalLifecycleEventRecord[] = [];
  /** Failure injection: next transactional audit write throws (rollback tests). */
  failNextTransactionalAudit = false;
  /** Failure injection: next membership creation inside approval throws. */
  failNextMembershipCreate = false;
  doctorProfiles = new Map<string, DoctorProfileRecord>();
  departments = new Map<string, DepartmentRecord>();
  /** Phase 2.2 stores (test double mirrors the PostgreSQL invariants). */
  membershipDepartments: MembershipDepartmentRecord[] = [];
  staffInvitations = new Map<string, StaffInvitationRecord>();
  invitationDepartments: InvitationDepartmentRecord[] = [];
  auditLogs: AuditLogRecord[] = [];
  private patientProfiles = new Map<
    string,
    { userId: string; phone: string | null; preferredLanguage: string }
  >();
  private preferences = new Map<string, UserPreferencesRecord>();
  private platformRoles: Array<{ userId: string; role: PlatformRole }> = [];

  async pingDatabase(): Promise<boolean> {
    return true;
  }

  // --- test-only seeding helpers (not part of the production interface) ---
  seedHospital(input: {
    name: string;
    slug: string;
    status?: HospitalRecord['status'];
    contactEmail?: string;
    organizationType?: HospitalRecord['organizationType'];
  }): HospitalRecord {
    if ([...this.hospitals.values()].some((h) => h.slug === input.slug)) throw uniqueViolation();
    const now = new Date();
    const hospital: HospitalRecord = {
      id: randomUUID(),
      name: input.name,
      slug: input.slug,
      contactEmail: input.contactEmail ?? `contact@${input.slug}.example`,
      contactPhone: null,
      address: null,
      timeZone: 'Asia/Kolkata',
      status: input.status ?? 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      organizationType: input.organizationType ?? null,
      otherTypeDescription: null,
      addressLine1: null,
      addressLine2: null,
      city: null,
      stateRegion: null,
      postalCode: null,
      country: null,
      website: null,
      registrationReference: null,
      description: null,
      onboardingSource: null,
      approvedAt: null,
      approvedById: null,
      statusChangedAt: null,
      statusChangedById: null,
      lifecycleVersion: 1,
    };
    this.hospitals.set(hospital.id, hospital);
    return { ...hospital };
  }

  /** Test-only helper: force a membership status (suspension/revocation fixtures). */
  forceMembershipStatus(membershipId: string, status: MembershipRecord['status']): void {
    const membership = this.memberships.get(membershipId);
    if (membership) membership.status = status;
  }

  forceUserStatus(userId: string, status: AccountStatus): void {
    const user = this.users.get(userId);
    if (user) user.accountStatus = status;
  }

  // --- identity ---
  async findUserByFirebaseUid(firebaseUid: string): Promise<UserRecord | null> {
    for (const user of this.users.values())
      if (user.firebaseUid === firebaseUid) return { ...user };
    return null;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    for (const user of this.users.values()) if (user.email === email) return { ...user };
    return null;
  }

  async getUserAggregate(userId: string): Promise<UserProfileAggregate | null> {
    const user = this.users.get(userId);
    const patientProfile = this.patientProfiles.get(userId);
    const preferences = this.preferences.get(userId);
    if (!user || !patientProfile || !preferences) return null;
    const memberships = [...this.memberships.values()]
      .filter((m) => m.userId === userId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((m) => {
        const hospital = this.hospitals.get(m.hospitalId);
        if (!hospital)
          throw new Error('membership references missing hospital (test double invariant)');
        return { ...m, hospital: { ...hospital } };
      });
    return {
      user: { ...user },
      patientProfile: { ...patientProfile },
      preferences: { ...preferences },
      platformRoles: this.platformRoles.filter((r) => r.userId === userId).map((r) => r.role),
      memberships,
      doctorProfiles: [...this.doctorProfiles.values()]
        .filter((d) => d.userId === userId)
        .map((d) => ({ ...d })),
    };
  }

  async createPatientIdentity(input: CreateIdentityInput): Promise<UserRecord> {
    // Check-then-insert with no awaits in between: atomic under JS concurrency,
    // mirroring the database unique constraint that decides sync races.
    for (const user of this.users.values()) {
      if (user.firebaseUid === input.firebaseUid || user.email === input.email)
        throw uniqueViolation();
    }
    const now = new Date();
    const user: UserRecord = {
      id: randomUUID(),
      firebaseUid: input.firebaseUid,
      email: input.email,
      fullName: input.fullName,
      profileImageUrl: input.profileImageUrl,
      accountStatus: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(user.id, user);
    this.patientProfiles.set(user.id, {
      userId: user.id,
      phone: null,
      preferredLanguage: input.preferredLanguage,
    });
    this.preferences.set(user.id, {
      userId: user.id,
      preferredLanguage: input.preferredLanguage,
      theme: 'SYSTEM',
      emailNotifications: true,
      inAppNotifications: true,
      updatedAt: now,
    });
    return { ...user };
  }

  async syncIdentityFields(
    userId: string,
    fields: { email: string; fullName: string; profileImageUrl: string | null },
  ): Promise<UserRecord> {
    for (const user of this.users.values()) {
      if (user.id !== userId && user.email === fields.email) throw uniqueViolation();
    }
    const user = this.users.get(userId);
    if (!user) throw Object.assign(new Error('not found'), { code: 'P2025' });
    user.email = fields.email;
    user.fullName = fields.fullName;
    user.profileImageUrl = fields.profileImageUrl;
    user.updatedAt = new Date();
    return { ...user };
  }

  async updateProfile(
    userId: string,
    fields: UpdateUserProfileFields,
  ): Promise<UserProfileAggregate> {
    const user = this.users.get(userId);
    const patient = this.patientProfiles.get(userId);
    if (!user || !patient) throw Object.assign(new Error('not found'), { code: 'P2025' });
    if (fields.fullName !== undefined) user.fullName = fields.fullName;
    if (fields.profileImageUrl !== undefined) user.profileImageUrl = fields.profileImageUrl;
    if (fields.phone !== undefined) patient.phone = fields.phone;
    if (fields.preferredLanguage !== undefined) {
      patient.preferredLanguage = fields.preferredLanguage;
      const prefs = this.preferences.get(userId);
      if (prefs) prefs.preferredLanguage = fields.preferredLanguage;
    }
    user.updatedAt = new Date();
    const aggregate = await this.getUserAggregate(userId);
    if (!aggregate) throw new Error('aggregate missing after update (test double)');
    return aggregate;
  }

  async updatePreferences(
    userId: string,
    fields: Partial<Omit<UserPreferencesRecord, 'userId' | 'updatedAt'>>,
  ): Promise<UserPreferencesRecord> {
    const prefs = this.preferences.get(userId);
    if (!prefs) throw Object.assign(new Error('not found'), { code: 'P2025' });
    Object.assign(prefs, fields, { updatedAt: new Date() });
    return { ...prefs };
  }

  async listUsers(query: {
    status?: AccountStatus;
    search?: string;
    skip: number;
    take: number;
  }): Promise<PaginatedResult<AdminUserRow>> {
    let rows = [...this.users.values()];
    if (query.status) rows = rows.filter((u) => u.accountStatus === query.status);
    if (query.search) {
      const needle = query.search.toLowerCase();
      rows = rows.filter(
        (u) => u.fullName.toLowerCase().includes(needle) || u.email.toLowerCase().includes(needle),
      );
    }
    rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const total = rows.length;
    const items = rows.slice(query.skip, query.skip + query.take).map((u) => ({
      ...u,
      platformRoles: this.platformRoles.filter((r) => r.userId === u.id).map((r) => r.role),
      membershipCount: [...this.memberships.values()].filter((m) => m.userId === u.id).length,
    }));
    return { items, total };
  }

  async platformOverviewCounts(): Promise<PlatformOverviewCounts> {
    const hospitals = [...this.hospitals.values()];
    const users = [...this.users.values()];
    return {
      totalHospitals: hospitals.length,
      activeHospitals: hospitals.filter((h) => h.status === 'ACTIVE').length,
      totalUsers: users.length,
      activeUsers: users.filter((u) => u.accountStatus === 'ACTIVE').length,
      totalMemberships: this.memberships.size,
      totalDepartments: this.departments.size,
    };
  }

  async grantPlatformRole(
    userId: string,
    role: PlatformRole,
    _assignedById: string | null,
  ): Promise<void> {
    if (!this.platformRoles.some((r) => r.userId === userId && r.role === role)) {
      this.platformRoles.push({ userId, role });
    }
  }

  // --- hospitals & memberships ---
  async findHospitalById(hospitalId: string): Promise<HospitalRecord | null> {
    const hospital = this.hospitals.get(hospitalId);
    return hospital ? { ...hospital } : null;
  }

  async updateHospital(
    hospitalId: string,
    fields: Partial<
      Pick<
        HospitalRecord,
        'name' | 'contactEmail' | 'contactPhone' | 'address' | 'timeZone' | 'website'
      >
    >,
  ): Promise<HospitalRecord> {
    const hospital = this.hospitals.get(hospitalId);
    if (!hospital) throw Object.assign(new Error('not found'), { code: 'P2025' });
    Object.assign(hospital, fields, { updatedAt: new Date() });
    return { ...hospital };
  }

  async listHospitals(query: {
    search?: string;
    status?: HospitalRecord['status'];
    organizationType?: HospitalRecord['organizationType'];
    skip: number;
    take: number;
  }): Promise<PaginatedResult<HospitalRecord>> {
    let rows = [...this.hospitals.values()];
    if (query.search) {
      const needle = query.search.toLowerCase();
      rows = rows.filter(
        (h) =>
          h.name.toLowerCase().includes(needle) ||
          h.slug.toLowerCase().includes(needle) ||
          (h.city ?? '').toLowerCase().includes(needle),
      );
    }
    if (query.status) rows = rows.filter((h) => h.status === query.status);
    if (query.organizationType)
      rows = rows.filter((h) => h.organizationType === query.organizationType);
    rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return {
      total: rows.length,
      items: rows.slice(query.skip, query.skip + query.take).map((h) => ({ ...h })),
    };
  }

  async findMembership(userId: string, hospitalId: string): Promise<MembershipRecord | null> {
    for (const m of this.memberships.values()) {
      if (m.userId === userId && m.hospitalId === hospitalId) return { ...m };
    }
    return null;
  }

  async listStaff(hospitalId: string, query: StaffListQuery): Promise<PaginatedResult<StaffRow>> {
    let rows = [...this.memberships.values()].filter((m) => m.hospitalId === hospitalId);
    if (query.role) rows = rows.filter((m) => m.role === query.role);
    if (query.status) rows = rows.filter((m) => m.status === query.status);
    if (query.departmentId) {
      const ids = new Set(
        this.membershipDepartments
          .filter((d) => d.departmentId === query.departmentId)
          .map((d) => d.membershipId),
      );
      rows = rows.filter((m) => ids.has(m.id));
    }
    if (query.search) {
      const needle = query.search.toLowerCase();
      rows = rows.filter((m) => {
        const user = this.users.get(m.userId);
        return (
          user !== undefined &&
          (user.fullName.toLowerCase().includes(needle) ||
            user.email.toLowerCase().includes(needle))
        );
      });
    }
    rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    const total = rows.length;
    const items = rows.slice(query.skip, query.skip + query.take).map((m) => this.toStaffRow(m));
    return { items, total };
  }

  async findStaffByMembershipId(
    hospitalId: string,
    membershipId: string,
  ): Promise<StaffRow | null> {
    const membership = this.memberships.get(membershipId);
    if (!membership || membership.hospitalId !== hospitalId) return null;
    return this.toStaffRow(membership);
  }

  async getOwnMembership(userId: string, hospitalId: string): Promise<StaffRow | null> {
    const membership = [...this.memberships.values()].find(
      (m) => m.userId === userId && m.hospitalId === hospitalId,
    );
    return membership ? this.toStaffRow(membership) : null;
  }

  private toStaffRow(membership: MembershipRecord): StaffRow {
    const user = this.users.get(membership.userId);
    if (!user) throw new Error('membership references missing user (test double invariant)');
    const departments = this.membershipDepartments
      .filter((d) => d.membershipId === membership.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((d) => {
        const dept = this.departments.get(d.departmentId);
        if (!dept)
          throw new Error('assignment references missing department (test double invariant)');
        return { id: dept.id, name: dept.name, status: dept.status };
      });
    let verificationStatus: StaffRow['verificationStatus'] = null;
    if (membership.role === 'DOCTOR') {
      const profile = [...this.doctorProfiles.values()].find(
        (pr) => pr.userId === membership.userId && pr.hospitalId === membership.hospitalId,
      );
      verificationStatus = profile?.verificationStatus ?? null;
    }
    return { ...membership, user: { ...user }, departments, verificationStatus };
  }

  async staffCounts(hospitalId: string, now: Date): Promise<StaffCountsRecord> {
    const depts = [...this.departments.values()].filter((d) => d.hospitalId === hospitalId);
    const members = [...this.memberships.values()].filter((m) => m.hospitalId === hospitalId);
    return {
      activeDepartments: depts.filter((d) => d.status === 'ACTIVE').length,
      archivedDepartments: depts.filter((d) => d.status === 'ARCHIVED').length,
      activeDoctors: members.filter((m) => m.role === 'DOCTOR' && m.status === 'ACTIVE').length,
      activeReceptionists: members.filter((m) => m.role === 'RECEPTIONIST' && m.status === 'ACTIVE')
        .length,
      suspendedStaff: members.filter((m) => m.status === 'SUSPENDED').length,
      pendingInvitations: [...this.staffInvitations.values()].filter(
        (i) => i.hospitalId === hospitalId && i.status === 'PENDING' && i.expiresAt > now,
      ).length,
    };
  }

  async assignDepartments(input: AssignDepartmentsInput): Promise<StaffRow> {
    const snapshot = this.snapshot22();
    try {
      const membership = this.membershipDepartmentsTarget(input.hospitalId, input.membershipId);
      this.assertManageable22(membership, input.actorId);
      if (membership.status === 'REVOKED') {
        throw codedRepoError(
          ERROR_CODES.MEMBERSHIP_REVOKED,
          409,
          'This membership has been revoked and can no longer be changed.',
        );
      }
      if (membership.lifecycleVersion !== input.expectedVersion)
        throw membershipVersionConflict22();
      const departmentIds = [...new Set(input.departmentIds)];
      if (membership.role === 'DOCTOR' && departmentIds.length === 0) {
        throw codedRepoError(
          ERROR_CODES.VALIDATION_FAILED,
          400,
          'A doctor must belong to at least one department.',
        );
      }
      this.validateDepartments22(input.hospitalId, departmentIds);
      const previous = this.membershipDepartments
        .filter((d) => d.membershipId === membership.id)
        .map((d) => d.departmentId);
      this.membershipDepartments = this.membershipDepartments.filter(
        (d) => d.membershipId !== membership.id,
      );
      const now = new Date();
      for (const departmentId of departmentIds) {
        this.membershipDepartments.push({
          id: randomUUID(),
          membershipId: membership.id,
          departmentId,
          hospitalId: input.hospitalId,
          createdAt: now,
        });
      }
      membership.lifecycleVersion += 1;
      membership.updatedAt = now;
      this.audit22({
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action: 'hospital.staff.departments.assign',
        resourceType: 'hospital_membership',
        resourceId: membership.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: previous.join(','),
        newState: departmentIds.join(','),
      });
      return this.toStaffRow(membership);
    } catch (error) {
      this.restore22(snapshot);
      throw error;
    }
  }

  async transitionMembership(input: MembershipTransitionRepoInput): Promise<StaffRow> {
    const snapshot = this.snapshot22();
    try {
      const membership = this.membershipDepartmentsTarget(input.hospitalId, input.membershipId);
      this.assertManageable22(membership, input.actorId);
      if (membership.lifecycleVersion !== input.expectedVersion)
        throw membershipVersionConflict22();
      if (!canTransitionMembership(membership.status, input.targetStatus)) {
        if (membership.status === 'REVOKED') {
          throw codedRepoError(
            ERROR_CODES.MEMBERSHIP_REVOKED,
            409,
            'This membership has been revoked. Revocation is permanent and cannot be undone.',
          );
        }
        throw codedRepoError(
          ERROR_CODES.INVALID_MEMBERSHIP_TRANSITION,
          409,
          `Membership cannot move from ${membership.status} to ${input.targetStatus}.`,
        );
      }
      if (input.targetStatus === 'ACTIVE') {
        const user = this.users.get(membership.userId);
        if (!user || user.accountStatus !== 'ACTIVE') {
          throw codedRepoError(
            ERROR_CODES.CONFLICT,
            409,
            'That user account is not active, so the membership cannot be reactivated.',
          );
        }
      }
      const previousStatus = membership.status;
      membership.status = input.targetStatus;
      if (input.targetStatus === 'SUSPENDED') {
        membership.suspendedAt = input.now;
        membership.suspendedById = input.actorId;
      } else if (input.targetStatus === 'REVOKED') {
        membership.revokedAt = input.now;
        membership.revokedById = input.actorId;
      } else {
        membership.suspendedAt = null;
        membership.suspendedById = null;
      }
      membership.lifecycleVersion += 1;
      membership.updatedAt = input.now;
      this.audit22({
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action:
          input.targetStatus === 'SUSPENDED'
            ? 'hospital.staff.suspend'
            : input.targetStatus === 'REVOKED'
              ? 'hospital.staff.revoke'
              : 'hospital.staff.reactivate',
        resourceType: 'hospital_membership',
        resourceId: membership.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: previousStatus,
        newState: input.targetStatus,
        reason: input.reason,
      });
      return this.toStaffRow(membership);
    } catch (error) {
      this.restore22(snapshot);
      throw error;
    }
  }

  private membershipDepartmentsTarget(hospitalId: string, membershipId: string): MembershipRecord {
    const membership = this.memberships.get(membershipId);
    if (!membership || membership.hospitalId !== hospitalId) throw membershipNotFound22();
    return membership;
  }

  private assertManageable22(membership: MembershipRecord, actorId: string): void {
    if (membership.role === 'HOSPITAL_ADMIN' || membership.userId === actorId) {
      throw codedRepoError(
        ERROR_CODES.STAFF_ROLE_NOT_MANAGEABLE,
        403,
        'Hospital administrator memberships cannot be modified through staff management.',
      );
    }
  }

  private validateDepartments22(hospitalId: string, departmentIds: string[]): void {
    for (const id of departmentIds) {
      const dept = this.departments.get(id);
      if (!dept || dept.hospitalId !== hospitalId) {
        throw codedRepoError(
          ERROR_CODES.CROSS_TENANT_ASSIGNMENT,
          409,
          'One or more departments do not belong to this hospital.',
        );
      }
      if (dept.status === 'ARCHIVED') {
        throw codedRepoError(
          ERROR_CODES.DEPARTMENT_ARCHIVED,
          409,
          'Archived departments cannot receive staff assignments. Restore the department first.',
        );
      }
    }
  }

  private snapshot22(): unknown {
    return structuredClone({
      memberships: this.memberships,
      membershipDepartments: this.membershipDepartments,
      departments: this.departments,
      staffInvitations: this.staffInvitations,
      invitationDepartments: this.invitationDepartments,
      doctorProfiles: this.doctorProfiles,
      auditLogs: this.auditLogs,
    });
  }

  private restore22(snapshot: unknown): void {
    const state = snapshot as {
      memberships: Map<string, MembershipRecord>;
      membershipDepartments: MembershipDepartmentRecord[];
      departments: Map<string, DepartmentRecord>;
      staffInvitations: Map<string, StaffInvitationRecord>;
      invitationDepartments: InvitationDepartmentRecord[];
      doctorProfiles: Map<string, DoctorProfileRecord>;
      auditLogs: AuditLogRecord[];
    };
    this.memberships = state.memberships;
    this.membershipDepartments = state.membershipDepartments;
    this.departments = state.departments;
    this.staffInvitations = state.staffInvitations;
    this.invitationDepartments = state.invitationDepartments;
    this.doctorProfiles = state.doctorProfiles;
    this.auditLogs = state.auditLogs;
  }

  private audit22(entry: Omit<AuditLogRecord, 'id' | 'createdAt'>): void {
    if (this.failNextTransactionalAudit) {
      this.failNextTransactionalAudit = false;
      throw new Error('Injected transactional audit failure (test double)');
    }
    this.auditLogs.push({ id: randomUUID(), createdAt: new Date(), ...entry });
  }

  async countMembershipsByRole(
    hospitalId: string,
  ): Promise<Partial<Record<MembershipRole, number>>> {
    const result: Partial<Record<MembershipRole, number>> = {};
    for (const m of this.memberships.values()) {
      if (m.hospitalId === hospitalId && m.status === 'ACTIVE') {
        result[m.role] = (result[m.role] ?? 0) + 1;
      }
    }
    return result;
  }

  async createMembership(input: {
    userId: string;
    hospitalId: string;
    role: MembershipRole;
  }): Promise<MembershipRecord> {
    for (const m of this.memberships.values()) {
      if (m.userId === input.userId && m.hospitalId === input.hospitalId) throw uniqueViolation();
    }
    const now = new Date();
    const membership: MembershipRecord = {
      id: randomUUID(),
      userId: input.userId,
      hospitalId: input.hospitalId,
      role: input.role,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      lifecycleVersion: 1,
      suspendedAt: null,
      suspendedById: null,
      revokedAt: null,
      revokedById: null,
    };
    this.memberships.set(membership.id, membership);
    if (input.role === 'DOCTOR') {
      const user = this.users.get(input.userId);
      const profile: DoctorProfileRecord = {
        id: randomUUID(),
        userId: input.userId,
        hospitalId: input.hospitalId,
        displayName: user?.fullName ?? 'Doctor',
        specialization: null,
        registrationReference: null,
        verificationStatus: 'UNVERIFIED',
        createdAt: now,
        updatedAt: now,
      };
      this.doctorProfiles.set(profile.id, profile);
    }
    return { ...membership };
  }

  // --- doctor profiles ---
  async findDoctorProfile(userId: string, hospitalId: string): Promise<DoctorProfileRecord | null> {
    for (const d of this.doctorProfiles.values()) {
      if (d.userId === userId && d.hospitalId === hospitalId) return { ...d };
    }
    return null;
  }

  async createDoctorProfile(input: {
    userId: string;
    hospitalId: string;
    displayName: string;
  }): Promise<DoctorProfileRecord> {
    if (await this.findDoctorProfile(input.userId, input.hospitalId)) throw uniqueViolation();
    const now = new Date();
    const profile: DoctorProfileRecord = {
      id: randomUUID(),
      userId: input.userId,
      hospitalId: input.hospitalId,
      displayName: input.displayName,
      specialization: null,
      registrationReference: null,
      verificationStatus: 'UNVERIFIED',
      createdAt: now,
      updatedAt: now,
    };
    this.doctorProfiles.set(profile.id, profile);
    return { ...profile };
  }

  async updateDoctorProfile(
    userId: string,
    hospitalId: string,
    fields: Partial<
      Pick<DoctorProfileRecord, 'displayName' | 'specialization' | 'registrationReference'>
    >,
  ): Promise<DoctorProfileRecord> {
    const profile = [...this.doctorProfiles.values()].find(
      (d) => d.userId === userId && d.hospitalId === hospitalId,
    );
    if (!profile) throw Object.assign(new Error('not found'), { code: 'P2025' });
    Object.assign(profile, fields, { updatedAt: new Date() });
    return { ...profile };
  }

  // --- departments ---
  async listDepartments(hospitalId: string): Promise<DepartmentRecord[]> {
    return [...this.departments.values()]
      .filter((d) => d.hospitalId === hospitalId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((d) => ({ ...d }));
  }

  async listDepartmentsPage(
    hospitalId: string,
    query: DepartmentListQuery,
  ): Promise<PaginatedResult<DepartmentRow>> {
    let rows = [...this.departments.values()].filter((d) => d.hospitalId === hospitalId);
    if (query.status) rows = rows.filter((d) => d.status === query.status);
    if (query.search) {
      const needle = query.search.toLowerCase();
      rows = rows.filter(
        (d) => d.name.toLowerCase().includes(needle) || d.normalizedName.includes(needle),
      );
    }
    rows.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const total = rows.length;
    return {
      total,
      items: rows
        .slice(query.skip, query.skip + query.take)
        .map((d) => ({ ...d, staffCount: this.departmentStaffCount(d.id) })),
    };
  }

  async findDepartmentById(
    hospitalId: string,
    departmentId: string,
  ): Promise<DepartmentRow | null> {
    const dept = this.departments.get(departmentId);
    if (!dept || dept.hospitalId !== hospitalId) return null;
    return { ...dept, staffCount: this.departmentStaffCount(dept.id) };
  }

  private departmentStaffCount(departmentId: string): number {
    let count = 0;
    for (const join of this.membershipDepartments) {
      if (join.departmentId !== departmentId) continue;
      const membership = this.memberships.get(join.membershipId);
      if (membership && (membership.status === 'ACTIVE' || membership.status === 'SUSPENDED')) {
        count += 1;
      }
    }
    return count;
  }

  private assertDepartmentUniqueness22(
    hospitalId: string,
    normalizedName: string,
    normalizedCode: string | null,
    excludeId?: string,
  ): void {
    for (const d of this.departments.values()) {
      if (d.hospitalId !== hospitalId || d.id === excludeId) continue;
      if (d.normalizedName === normalizedName) {
        throw codedRepoError(
          ERROR_CODES.DEPARTMENT_NAME_CONFLICT,
          409,
          'A department with this name already exists in this hospital.',
        );
      }
      if (normalizedCode !== null && d.normalizedCode === normalizedCode) {
        throw codedRepoError(
          ERROR_CODES.DEPARTMENT_CODE_CONFLICT,
          409,
          'A department with this code already exists in this hospital.',
        );
      }
    }
  }

  async createDepartment(input: CreateDepartmentRepoInput): Promise<DepartmentRow> {
    const snapshot = this.snapshot22();
    try {
      this.assertDepartmentUniqueness22(
        input.hospitalId,
        input.normalizedName,
        input.normalizedCode,
      );
      const now = new Date();
      const dept: DepartmentRecord = {
        id: randomUUID(),
        hospitalId: input.hospitalId,
        name: input.name,
        normalizedName: input.normalizedName,
        code: input.code,
        normalizedCode: input.normalizedCode,
        description: input.description,
        location: input.location,
        status: 'ACTIVE',
        version: 1,
        createdById: input.createdById,
        archivedById: null,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      this.departments.set(dept.id, dept);
      this.audit22({
        actorUserId: input.createdById,
        hospitalId: input.hospitalId,
        action: 'hospital.department.create',
        resourceType: 'department',
        resourceId: dept.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: null,
        newState: 'ACTIVE',
        reason: null,
      });
      return { ...dept, staffCount: 0 };
    } catch (error) {
      this.restore22(snapshot);
      throw error;
    }
  }

  async updateDepartment(input: UpdateDepartmentRepoInput): Promise<DepartmentRow> {
    const snapshot = this.snapshot22();
    try {
      const dept = this.departments.get(input.departmentId);
      if (!dept || dept.hospitalId !== input.hospitalId) throw departmentNotFound22();
      if (dept.version !== input.expectedVersion) throw departmentVersionConflict22();
      if (dept.status === 'ARCHIVED') {
        throw codedRepoError(
          ERROR_CODES.DEPARTMENT_ARCHIVED,
          409,
          'This department is archived. Restore it before editing.',
        );
      }
      this.assertDepartmentUniqueness22(
        input.hospitalId,
        input.fields.normalizedName ?? dept.normalizedName,
        input.fields.normalizedCode !== undefined
          ? input.fields.normalizedCode
          : dept.normalizedCode,
        dept.id,
      );
      Object.assign(dept, input.fields, {
        version: dept.version + 1,
        updatedAt: new Date(),
      });
      this.audit22({
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action: 'hospital.department.update',
        resourceType: 'department',
        resourceId: dept.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: dept.status,
        newState: dept.status,
        reason: null,
      });
      return { ...dept, staffCount: this.departmentStaffCount(dept.id) };
    } catch (error) {
      this.restore22(snapshot);
      throw error;
    }
  }

  async archiveDepartment(input: DepartmentLifecycleRepoInput): Promise<DepartmentRow> {
    const snapshot = this.snapshot22();
    try {
      const dept = this.departments.get(input.departmentId);
      if (!dept || dept.hospitalId !== input.hospitalId) throw departmentNotFound22();
      if (dept.version !== input.expectedVersion) throw departmentVersionConflict22();
      if (dept.status !== 'ACTIVE') {
        throw codedRepoError(
          ERROR_CODES.DEPARTMENT_INVALID_TRANSITION,
          409,
          'Only an active department can be archived.',
        );
      }
      const staffCount = this.departmentStaffCount(dept.id);
      const pendingInvitationIds = new Set(
        [...this.staffInvitations.values()]
          .filter(
            (i) =>
              i.hospitalId === input.hospitalId &&
              i.status === 'PENDING' &&
              i.expiresAt > input.now,
          )
          .map((i) => i.id),
      );
      const pendingCount = this.invitationDepartments.filter(
        (j) => j.departmentId === dept.id && pendingInvitationIds.has(j.invitationId),
      ).length;
      if (staffCount > 0 || pendingCount > 0) {
        throw codedRepoError(
          ERROR_CODES.DEPARTMENT_IN_USE,
          409,
          `This department cannot be archived yet: ${staffCount} staff assignment(s) and ${pendingCount} pending invitation(s) still reference it. Reassign staff or resolve the invitations first.`,
        );
      }
      const previousStatus = dept.status;
      dept.status = 'ARCHIVED';
      dept.archivedAt = input.now;
      dept.archivedById = input.actorId;
      dept.version += 1;
      dept.updatedAt = input.now;
      this.audit22({
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action: 'hospital.department.archive',
        resourceType: 'department',
        resourceId: dept.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: previousStatus,
        newState: 'ARCHIVED',
        reason: input.reason ?? null,
      });
      return { ...dept, staffCount: this.departmentStaffCount(dept.id) };
    } catch (error) {
      this.restore22(snapshot);
      throw error;
    }
  }

  async restoreDepartment(input: DepartmentLifecycleRepoInput): Promise<DepartmentRow> {
    const snapshot = this.snapshot22();
    try {
      const dept = this.departments.get(input.departmentId);
      if (!dept || dept.hospitalId !== input.hospitalId) throw departmentNotFound22();
      if (dept.version !== input.expectedVersion) throw departmentVersionConflict22();
      if (dept.status !== 'ARCHIVED') {
        throw codedRepoError(
          ERROR_CODES.DEPARTMENT_INVALID_TRANSITION,
          409,
          'Only an archived department can be restored.',
        );
      }
      dept.status = 'ACTIVE';
      dept.archivedAt = null;
      dept.archivedById = null;
      dept.version += 1;
      dept.updatedAt = input.now;
      this.audit22({
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action: 'hospital.department.restore',
        resourceType: 'department',
        resourceId: dept.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: 'ARCHIVED',
        newState: 'ACTIVE',
        reason: input.reason ?? null,
      });
      return { ...dept, staffCount: this.departmentStaffCount(dept.id) };
    } catch (error) {
      this.restore22(snapshot);
      throw error;
    }
  }

  // --- audit ---
  async createAuditEntry(entry: NewAuditEntry): Promise<void> {
    this.auditLogs.push({
      id: randomUUID(),
      previousState: null,
      newState: null,
      reason: null,
      ...entry,
      createdAt: new Date(),
    });
  }

  async findUserById(userId: string): Promise<UserRecord | null> {
    const user = this.users.get(userId);
    return user ? { ...user } : null;
  }

  async listAuditLogs(query: {
    hospitalId?: string;
    action?: string;
    resourceType?: string;
    resourceId?: string;
    skip: number;
    take: number;
  }): Promise<PaginatedResult<AuditLogRecord>> {
    let rows = [...this.auditLogs];
    if (query.hospitalId) rows = rows.filter((a) => a.hospitalId === query.hospitalId);
    if (query.action) rows = rows.filter((a) => a.action === query.action);
    if (query.resourceType) rows = rows.filter((a) => a.resourceType === query.resourceType);
    if (query.resourceId) rows = rows.filter((a) => a.resourceId === query.resourceId);
    rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return {
      total: rows.length,
      items: rows.slice(query.skip, query.skip + query.take).map((a) => ({ ...a })),
    };
  }

  // --- Phase 2.2: staff invitations (transaction emulation) ---

  private expireStale22(hospitalId: string, now: Date): void {
    for (const inv of this.staffInvitations.values()) {
      if (inv.hospitalId === hospitalId && inv.status === 'PENDING' && inv.expiresAt <= now) {
        inv.status = 'EXPIRED';
        inv.pendingKey = null;
        inv.version += 1;
        inv.updatedAt = now;
      }
    }
  }

  private expireRow22(invitation: StaffInvitationRecord, now: Date): void {
    invitation.status = 'EXPIRED';
    invitation.pendingKey = null;
    invitation.version += 1;
    invitation.updatedAt = now;
  }

  private toInvitationRow(invitation: StaffInvitationRecord): StaffInvitationRow {
    const departments = this.invitationDepartments
      .filter((j) => j.invitationId === invitation.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((j) => {
        const dept = this.departments.get(j.departmentId);
        if (!dept)
          throw new Error('invitation join references missing department (test double invariant)');
        return { id: dept.id, name: dept.name, status: dept.status };
      });
    return { ...invitation, tokenDigest: Buffer.from(invitation.tokenDigest), departments };
  }

  private findInvitationOrThrow22(hospitalId: string, invitationId: string): StaffInvitationRecord {
    const inv = this.staffInvitations.get(invitationId);
    if (!inv || inv.hospitalId !== hospitalId) throw invitationNotFound22();
    return inv;
  }

  private assertHospitalInvitationable22(hospitalId: string): void {
    const hospital = this.hospitals.get(hospitalId);
    if (!hospital) throw codedRepoError(ERROR_CODES.NOT_FOUND, 404, 'Hospital was not found.');
    if (hospital.status === 'SUSPENDED') {
      throw codedRepoError(
        ERROR_CODES.HOSPITAL_SUSPENDED,
        403,
        'This organization is suspended and cannot accept staff invitations right now.',
      );
    }
    if (hospital.status === 'DISABLED') {
      throw codedRepoError(
        ERROR_CODES.HOSPITAL_DISABLED,
        403,
        'This organization has been disabled and cannot accept staff invitations.',
      );
    }
  }

  async createStaffInvitation(input: CreateStaffInvitationRepoInput): Promise<StaffInvitationRow> {
    const snapshot = this.snapshot22();
    try {
      this.expireStale22(input.hospitalId, input.now);
      this.assertHospitalInvitationable22(input.hospitalId);
      const departmentIds = [...new Set(input.departmentIds)];
      if (input.role === 'DOCTOR' && departmentIds.length === 0) {
        throw codedRepoError(
          ERROR_CODES.VALIDATION_FAILED,
          400,
          'A doctor invitation must include at least one department.',
        );
      }
      for (const id of departmentIds) {
        const dept = this.departments.get(id);
        if (!dept || dept.hospitalId !== input.hospitalId) {
          throw codedRepoError(
            ERROR_CODES.CROSS_TENANT_ASSIGNMENT,
            409,
            'One or more departments do not belong to this hospital.',
          );
        }
        if (dept.status === 'ARCHIVED') {
          throw codedRepoError(
            ERROR_CODES.DEPARTMENT_ARCHIVED,
            409,
            'Archived departments cannot be added to invitations. Restore the department first.',
          );
        }
      }
      for (const inv of this.staffInvitations.values()) {
        if (inv.pendingKey === input.pendingKey) {
          throw codedRepoError(
            ERROR_CODES.INVITATION_ALREADY_PENDING,
            409,
            'An unexpired invitation for this email and role is already pending. Rotate or revoke it instead of creating a duplicate.',
          );
        }
      }
      const invitedUser = [...this.users.values()].find(
        (u) => u.email.toLowerCase() === input.normalizedEmail,
      );
      if (invitedUser) {
        const existing = [...this.memberships.values()].find(
          (m) => m.userId === invitedUser.id && m.hospitalId === input.hospitalId,
        );
        if (existing) {
          if (existing.status === 'REVOKED') {
            throw codedRepoError(
              ERROR_CODES.MEMBERSHIP_REVOKED,
              409,
              'This person has a revoked membership in this hospital and cannot be re-invited in Phase 2.2.',
            );
          }
          throw codedRepoError(
            ERROR_CODES.MEMBERSHIP_ALREADY_EXISTS,
            409,
            existing.status === 'SUSPENDED'
              ? 'This person already has a suspended membership in this hospital. Reactivate it instead of inviting again.'
              : 'This person already has a membership in this hospital.',
          );
        }
      }
      const now = input.now;
      const invitation: StaffInvitationRecord = {
        id: randomUUID(),
        hospitalId: input.hospitalId,
        invitedEmail: input.invitedEmail,
        normalizedEmail: input.normalizedEmail,
        role: input.role,
        status: 'PENDING',
        tokenDigest: Buffer.from(input.tokenDigest),
        pendingKey: input.pendingKey,
        tokenVersion: 1,
        version: 1,
        expiresAt: input.expiresAt,
        invitedById: input.invitedById,
        acceptedById: null,
        acceptedMembershipId: null,
        acceptedAt: null,
        declinedAt: null,
        revokedAt: null,
        revokedById: null,
        createdAt: now,
        updatedAt: now,
      };
      this.staffInvitations.set(invitation.id, invitation);
      for (const departmentId of departmentIds) {
        this.invitationDepartments.push({
          id: randomUUID(),
          invitationId: invitation.id,
          departmentId,
          hospitalId: input.hospitalId,
          createdAt: now,
        });
      }
      this.audit22({
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action: 'hospital.staffInvitation.create',
        resourceType: 'staff_invitation',
        resourceId: invitation.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: null,
        newState: 'PENDING',
        reason: null,
      });
      return this.toInvitationRow(invitation);
    } catch (error) {
      this.restore22(snapshot);
      throw error;
    }
  }

  async listStaffInvitations(
    hospitalId: string,
    query: StaffInvitationsRepoQuery,
    now: Date,
  ): Promise<PaginatedResult<StaffInvitationRow>> {
    this.expireStale22(hospitalId, now);
    let rows = [...this.staffInvitations.values()].filter((i) => i.hospitalId === hospitalId);
    if (query.status) rows = rows.filter((i) => i.status === query.status);
    if (query.search) {
      const needle = query.search.toLowerCase();
      rows = rows.filter((i) => i.normalizedEmail.includes(needle));
    }
    rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
    return {
      total: rows.length,
      items: rows.slice(query.skip, query.skip + query.take).map((i) => this.toInvitationRow(i)),
    };
  }

  async findStaffInvitationById(
    hospitalId: string,
    invitationId: string,
  ): Promise<StaffInvitationRow | null> {
    const inv = this.staffInvitations.get(invitationId);
    if (!inv || inv.hospitalId !== hospitalId) return null;
    return this.toInvitationRow(inv);
  }

  async rotateStaffInvitation(input: RotateStaffInvitationRepoInput): Promise<StaffInvitationRow> {
    const snapshot = this.snapshot22();
    try {
      const inv = this.findInvitationOrThrow22(input.hospitalId, input.invitationId);
      if (inv.status === 'PENDING' && inv.expiresAt <= input.now) {
        this.expireRow22(inv, input.now);
        throw invitationExpired22();
      }
      if (inv.status !== 'PENDING') throw invitationNotPending22(inv.status);
      if (inv.version !== input.expectedVersion) throw invitationVersionConflict22();
      const previousTokenVersion = inv.tokenVersion;
      inv.tokenDigest = Buffer.from(input.newTokenDigest);
      inv.tokenVersion += 1;
      inv.version += 1;
      inv.expiresAt = input.newExpiresAt;
      inv.updatedAt = input.now;
      this.audit22({
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action: 'hospital.staffInvitation.rotate',
        resourceType: 'staff_invitation',
        resourceId: inv.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: `PENDING tokenVersion=${previousTokenVersion}`,
        newState: `PENDING tokenVersion=${previousTokenVersion + 1}`,
        reason: null,
      });
      return this.toInvitationRow(inv);
    } catch (error) {
      this.restore22(snapshot);
      throw error;
    }
  }

  async revokeStaffInvitation(input: RevokeStaffInvitationRepoInput): Promise<StaffInvitationRow> {
    const snapshot = this.snapshot22();
    try {
      const inv = this.findInvitationOrThrow22(input.hospitalId, input.invitationId);
      if (inv.status === 'PENDING' && inv.expiresAt <= input.now) {
        this.expireRow22(inv, input.now);
        throw invitationExpired22();
      }
      if (inv.status !== 'PENDING') throw invitationNotPending22(inv.status);
      if (inv.version !== input.expectedVersion) throw invitationVersionConflict22();
      inv.status = 'REVOKED';
      inv.pendingKey = null;
      inv.revokedAt = input.now;
      inv.revokedById = input.actorId;
      inv.version += 1;
      inv.updatedAt = input.now;
      this.audit22({
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action: 'hospital.staffInvitation.revoke',
        resourceType: 'staff_invitation',
        resourceId: inv.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: 'PENDING',
        newState: 'REVOKED',
        reason: input.reason,
      });
      return this.toInvitationRow(inv);
    } catch (error) {
      this.restore22(snapshot);
      throw error;
    }
  }

  private findInvitationByDigest22(tokenDigest: Buffer): StaffInvitationRecord | null {
    for (const inv of this.staffInvitations.values()) {
      if (digestEquals(inv.tokenDigest, tokenDigest)) return inv;
    }
    return null;
  }

  async previewStaffInvitation(tokenDigest: Buffer) {
    const inv = this.findInvitationByDigest22(tokenDigest);
    if (!inv) throw invitationInvalid22();
    if (inv.status === 'EXPIRED' || (inv.status === 'PENDING' && inv.expiresAt <= new Date())) {
      throw invitationExpired22();
    }
    if (inv.status !== 'PENDING') throw invitationInvalid22();
    const hospital = this.hospitals.get(inv.hospitalId);
    return {
      hospitalName: hospital?.name ?? '',
      invitedRole: inv.role,
      departments: this.invitationDepartments
        .filter((j) => j.invitationId === inv.id)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((j) => {
          const dept = this.departments.get(j.departmentId);
          return { id: j.departmentId, name: dept?.name ?? '' };
        }),
      expiresAt: inv.expiresAt,
    };
  }

  async acceptStaffInvitation(input: AcceptStaffInvitationRepoInput) {
    const snapshot = this.snapshot22();
    try {
      const inv = this.findInvitationByDigest22(input.tokenDigest);
      if (!inv) throw invitationInvalid22();
      if (inv.status === 'PENDING' && inv.expiresAt <= input.now) {
        this.expireRow22(inv, input.now);
        throw invitationExpired22();
      }
      if (inv.status === 'EXPIRED') throw invitationExpired22();
      if (inv.status !== 'PENDING') throw invitationInvalid22();
      if (input.normalizedVerifiedEmail !== inv.normalizedEmail) {
        throw codedRepoError(
          ERROR_CODES.INVITATION_EMAIL_MISMATCH,
          403,
          'This invitation was issued for a different email address. Sign in with the invited account to accept it.',
        );
      }
      const user = this.users.get(input.userId);
      if (!user) throw invitationInvalid22();
      if (user.accountStatus !== 'ACTIVE') {
        throw codedRepoError(
          ERROR_CODES.CONFLICT,
          409,
          'Your account is not active, so this invitation cannot be accepted.',
        );
      }
      const hospital = this.hospitals.get(inv.hospitalId);
      if (!hospital) throw invitationInvalid22();
      if (hospital.status === 'SUSPENDED') {
        throw codedRepoError(
          ERROR_CODES.HOSPITAL_SUSPENDED,
          403,
          'This organization is suspended and cannot accept staff invitations right now.',
        );
      }
      if (hospital.status === 'DISABLED') {
        throw codedRepoError(
          ERROR_CODES.HOSPITAL_DISABLED,
          403,
          'This organization has been disabled and cannot accept staff invitations.',
        );
      }
      const inviter = [...this.memberships.values()].find(
        (m) => m.userId === inv.invitedById && m.hospitalId === inv.hospitalId,
      );
      const inviterUser = this.users.get(inv.invitedById);
      if (
        !inviterUser ||
        inviterUser.accountStatus !== 'ACTIVE' ||
        !inviter ||
        inviter.role !== 'HOSPITAL_ADMIN' ||
        inviter.status !== 'ACTIVE'
      ) {
        throw codedRepoError(
          ERROR_CODES.INVITING_ADMIN_INELIGIBLE,
          409,
          'The administrator who issued this invitation is no longer eligible. Ask a current hospital administrator for a new invitation.',
        );
      }
      const existing = [...this.memberships.values()].find(
        (m) => m.userId === input.userId && m.hospitalId === inv.hospitalId,
      );
      if (existing) {
        if (existing.status === 'REVOKED') {
          throw codedRepoError(
            ERROR_CODES.MEMBERSHIP_REVOKED,
            409,
            'Your membership in this hospital was revoked and cannot be restored through an invitation.',
          );
        }
        throw codedRepoError(
          ERROR_CODES.MEMBERSHIP_ALREADY_EXISTS,
          409,
          'You already have a membership in this hospital.',
        );
      }
      const departments = this.invitationDepartments
        .filter((j) => j.invitationId === inv.id)
        .map((j) => this.departments.get(j.departmentId))
        .filter((d): d is NonNullable<typeof d> => d !== undefined);
      if (departments.some((d) => d.status === 'ARCHIVED')) {
        throw codedRepoError(
          ERROR_CODES.DEPARTMENT_ARCHIVED,
          409,
          'One of the departments in this invitation has been archived. Ask an administrator for a corrected invitation.',
        );
      }
      if (inv.role === 'DOCTOR' && departments.length === 0) {
        throw codedRepoError(
          ERROR_CODES.VALIDATION_FAILED,
          400,
          'This doctor invitation has no department. Ask an administrator for a corrected invitation.',
        );
      }
      const now = input.now;
      const membership: MembershipRecord = {
        id: randomUUID(),
        userId: input.userId,
        hospitalId: inv.hospitalId,
        role: inv.role,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
        lifecycleVersion: 1,
        suspendedAt: null,
        suspendedById: null,
        revokedAt: null,
        revokedById: null,
      };
      this.memberships.set(membership.id, membership);
      for (const dept of departments) {
        this.membershipDepartments.push({
          id: randomUUID(),
          membershipId: membership.id,
          departmentId: dept.id,
          hospitalId: inv.hospitalId,
          createdAt: now,
        });
      }
      if (inv.role === 'DOCTOR') {
        const profile = [...this.doctorProfiles.values()].find(
          (p) => p.userId === input.userId && p.hospitalId === inv.hospitalId,
        );
        if (!profile) {
          const created: DoctorProfileRecord = {
            id: randomUUID(),
            userId: input.userId,
            hospitalId: inv.hospitalId,
            displayName: user.fullName,
            specialization: null,
            registrationReference: null,
            verificationStatus: 'UNVERIFIED',
            createdAt: now,
            updatedAt: now,
          };
          this.doctorProfiles.set(created.id, created);
        }
      }
      inv.status = 'ACCEPTED';
      inv.pendingKey = null;
      inv.acceptedById = input.userId;
      inv.acceptedMembershipId = membership.id;
      inv.acceptedAt = now;
      inv.version += 1;
      inv.updatedAt = now;
      this.audit22({
        actorUserId: input.userId,
        hospitalId: inv.hospitalId,
        action: 'hospital.staffInvitation.accept',
        resourceType: 'staff_invitation',
        resourceId: inv.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: 'PENDING',
        newState: 'ACCEPTED',
        reason: null,
      });
      return {
        membershipId: membership.id,
        hospitalId: inv.hospitalId,
        role: inv.role,
        status: 'ACTIVE' as const,
      };
    } catch (error) {
      this.restore22(snapshot);
      throw error;
    }
  }

  async declineStaffInvitation(input: DeclineStaffInvitationRepoInput) {
    const snapshot = this.snapshot22();
    try {
      const inv = this.findInvitationByDigest22(input.tokenDigest);
      if (!inv) throw invitationInvalid22();
      if (inv.status === 'PENDING' && inv.expiresAt <= input.now) {
        this.expireRow22(inv, input.now);
        throw invitationExpired22();
      }
      if (inv.status === 'EXPIRED') throw invitationExpired22();
      if (inv.status !== 'PENDING') throw invitationInvalid22();
      if (input.normalizedVerifiedEmail !== inv.normalizedEmail) {
        throw codedRepoError(
          ERROR_CODES.INVITATION_EMAIL_MISMATCH,
          403,
          'This invitation was issued for a different email address.',
        );
      }
      inv.status = 'DECLINED';
      inv.pendingKey = null;
      inv.declinedAt = input.now;
      inv.version += 1;
      inv.updatedAt = input.now;
      this.audit22({
        actorUserId: input.userId,
        hospitalId: inv.hospitalId,
        action: 'hospital.staffInvitation.decline',
        resourceType: 'staff_invitation',
        resourceId: inv.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: 'PENDING',
        newState: 'DECLINED',
        reason: null,
      });
      return { status: 'DECLINED' as const };
    } catch (error) {
      this.restore22(snapshot);
      throw error;
    }
  }

  // --- Phase 2.1: hospital onboarding applications (transaction emulation) ---
  //
  // Each method performs its check-then-mutate sequence synchronously (no
  // awaits in between), which is atomic under JS concurrency — mirroring the
  // Prisma adapter's updateMany claim + $transaction. A structuredClone
  // snapshot/restore emulates rollback on any thrown error.

  private snapshotPhase21(): unknown {
    return structuredClone({
      hospitals: this.hospitals,
      memberships: this.memberships,
      applications: this.applications,
      applicationEvents: this.applicationEvents,
      applicationRevisions: this.applicationRevisions,
      lifecycleEvents: this.lifecycleEvents,
      auditLogs: this.auditLogs,
    });
  }

  private restorePhase21(snapshot: unknown): void {
    const state = snapshot as {
      hospitals: Map<string, HospitalRecord>;
      memberships: Map<string, MembershipRecord>;
      applications: Map<string, HospitalApplicationRecord>;
      applicationEvents: HospitalApplicationEventRecord[];
      applicationRevisions: HospitalApplicationRevisionRecord[];
      lifecycleEvents: HospitalLifecycleEventRecord[];
      auditLogs: AuditLogRecord[];
    };
    this.hospitals = state.hospitals;
    this.memberships = state.memberships;
    this.applications = state.applications;
    this.applicationEvents = state.applicationEvents;
    this.applicationRevisions = state.applicationRevisions;
    this.lifecycleEvents = state.lifecycleEvents;
    this.auditLogs = state.auditLogs;
  }

  private auditTx(entry: NewAuditEntry): void {
    if (this.failNextTransactionalAudit) {
      this.failNextTransactionalAudit = false;
      throw new Error('Injected transactional audit failure (test double)');
    }
    this.auditLogs.push({
      id: randomUUID(),
      previousState: null,
      newState: null,
      reason: null,
      ...entry,
      createdAt: new Date(),
    });
  }

  private appNotFound(): Error {
    return codedRepoError(
      ERROR_CODES.APPLICATION_NOT_FOUND,
      404,
      'Hospital application was not found.',
    );
  }

  private appVersionConflict(): Error {
    return codedRepoError(
      ERROR_CODES.APPLICATION_VERSION_CONFLICT,
      409,
      'This application changed since you loaded it. Reload and try again.',
    );
  }

  private appInvalidTransition(from: string, to: string): Error {
    return codedRepoError(
      ERROR_CODES.INVALID_APPLICATION_TRANSITION,
      409,
      `Application cannot move from ${from} to ${to}.`,
    );
  }

  async createApplication(input: {
    applicantId: string;
    fields: ApplicationFields;
    correlationId: string;
  }): Promise<HospitalApplicationRecord> {
    const now = new Date();
    const application: HospitalApplicationRecord = {
      id: randomUUID(),
      applicantId: input.applicantId,
      organizationName: input.fields.organizationName,
      organizationType: input.fields.organizationType,
      otherTypeDescription: input.fields.otherTypeDescription ?? null,
      contactPersonName: input.fields.contactPersonName ?? null,
      contactEmail: input.fields.contactEmail ?? null,
      contactPhone: input.fields.contactPhone ?? null,
      addressLine1: input.fields.addressLine1 ?? null,
      addressLine2: input.fields.addressLine2 ?? null,
      city: input.fields.city ?? null,
      stateRegion: input.fields.stateRegion ?? null,
      postalCode: input.fields.postalCode ?? null,
      country: input.fields.country ?? null,
      timeZone: input.fields.timeZone ?? null,
      website: input.fields.website ?? null,
      registrationReference: input.fields.registrationReference ?? null,
      description: input.fields.description ?? null,
      status: 'DRAFT',
      version: 1,
      submittedAt: null,
      reviewedAt: null,
      reviewerId: null,
      createdHospitalId: null,
      createdAt: now,
      updatedAt: now,
    };
    this.applications.set(application.id, application);
    this.applicationEvents.push({
      id: randomUUID(),
      applicationId: application.id,
      previousStatus: null,
      newStatus: 'DRAFT',
      actorId: input.applicantId,
      message: null,
      internalNote: null,
      version: 1,
      correlationId: input.correlationId,
      createdAt: now,
    });
    return { ...application };
  }

  async findApplicationById(applicationId: string): Promise<HospitalApplicationRecord | null> {
    const application = this.applications.get(applicationId);
    return application ? { ...application } : null;
  }

  async listApplicationsByApplicant(
    applicantId: string,
    query: { skip: number; take: number },
  ): Promise<PaginatedResult<HospitalApplicationRecord>> {
    const rows = [...this.applications.values()]
      .filter((a) => a.applicantId === applicantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return {
      total: rows.length,
      items: rows.slice(query.skip, query.skip + query.take).map((a) => ({ ...a })),
    };
  }

  async listAdminApplications(
    query: AdminApplicationsQuery,
  ): Promise<PaginatedResult<HospitalApplicationRecord>> {
    let rows = [...this.applications.values()];
    if (query.status) rows = rows.filter((a) => a.status === query.status);
    if (query.organizationType)
      rows = rows.filter((a) => a.organizationType === query.organizationType);
    if (query.search) {
      const needle = query.search.toLowerCase();
      rows = rows.filter(
        (a) =>
          a.organizationName.toLowerCase().includes(needle) ||
          (a.contactEmail ?? '').toLowerCase().includes(needle) ||
          (a.city ?? '').toLowerCase().includes(needle),
      );
    }
    if (query.submittedFrom)
      rows = rows.filter((a) => a.submittedAt && a.submittedAt >= query.submittedFrom!);
    if (query.submittedTo)
      rows = rows.filter((a) => a.submittedAt && a.submittedAt <= query.submittedTo!);
    rows.sort(
      (a, b) =>
        (b.submittedAt?.getTime() ?? 0) - (a.submittedAt?.getTime() ?? 0) ||
        b.createdAt.getTime() - a.createdAt.getTime(),
    );
    return {
      total: rows.length,
      items: rows.slice(query.skip, query.skip + query.take).map((a) => ({ ...a })),
    };
  }

  async countApplicationsByStatus(): Promise<ApplicationStatusCounts> {
    const counts: ApplicationStatusCounts = {
      total: this.applications.size,
      draft: 0,
      submitted: 0,
      underReview: 0,
      changesRequested: 0,
      approved: 0,
      rejected: 0,
      withdrawn: 0,
    };
    for (const app of this.applications.values()) {
      switch (app.status) {
        case 'DRAFT':
          counts.draft += 1;
          break;
        case 'SUBMITTED':
          counts.submitted += 1;
          break;
        case 'UNDER_REVIEW':
          counts.underReview += 1;
          break;
        case 'CHANGES_REQUESTED':
          counts.changesRequested += 1;
          break;
        case 'APPROVED':
          counts.approved += 1;
          break;
        case 'REJECTED':
          counts.rejected += 1;
          break;
        case 'WITHDRAWN':
          counts.withdrawn += 1;
          break;
      }
    }
    return counts;
  }

  async updateApplicationFields(input: {
    applicationId: string;
    expectedVersion: number;
    fields: ApplicationUpdateFields;
  }): Promise<HospitalApplicationRecord> {
    const snapshot = this.snapshotPhase21();
    try {
      const current = this.applications.get(input.applicationId);
      if (!current) throw this.appNotFound();
      if (current.status !== 'DRAFT' && current.status !== 'CHANGES_REQUESTED') {
        throw codedRepoError(
          ERROR_CODES.APPLICATION_NOT_EDITABLE,
          409,
          'This application can no longer be edited in its current status.',
        );
      }
      if (current.version !== input.expectedVersion) throw this.appVersionConflict();
      Object.assign(current, input.fields, {
        version: current.version + 1,
        updatedAt: new Date(),
      });
      return { ...current };
    } catch (error) {
      this.restorePhase21(snapshot);
      throw error;
    }
  }

  async transitionApplication(
    input: ApplicationTransitionInput,
  ): Promise<HospitalApplicationRecord> {
    const snapshot = this.snapshotPhase21();
    try {
      const current = this.applications.get(input.applicationId);
      if (!current) throw this.appNotFound();
      if (current.version !== input.expectedVersion) throw this.appVersionConflict();
      if (!canTransitionApplication(current.status, input.toStatus)) {
        throw this.appInvalidTransition(current.status, input.toStatus);
      }
      const now = new Date();
      const previousStatus = current.status;
      current.status = input.toStatus;
      current.version += 1;
      current.updatedAt = now;
      if (input.toStatus === 'SUBMITTED') current.submittedAt = now;
      if (input.reviewerId) {
        current.reviewerId = input.reviewerId;
        current.reviewedAt = now;
      }
      if (input.createRevision) {
        const revisionNumber =
          this.applicationRevisions
            .filter((r) => r.applicationId === current.id)
            .reduce((max, r) => Math.max(max, r.revisionNumber), 0) + 1;
        this.applicationRevisions.push({
          id: randomUUID(),
          applicationId: current.id,
          revisionNumber,
          organizationName: current.organizationName,
          organizationType: current.organizationType,
          otherTypeDescription: current.otherTypeDescription,
          contactPersonName: current.contactPersonName ?? '',
          contactEmail: current.contactEmail ?? '',
          contactPhone: current.contactPhone ?? '',
          addressLine1: current.addressLine1 ?? '',
          addressLine2: current.addressLine2,
          city: current.city ?? '',
          stateRegion: current.stateRegion ?? '',
          postalCode: current.postalCode ?? '',
          country: current.country ?? '',
          timeZone: current.timeZone ?? '',
          website: current.website,
          registrationReference: current.registrationReference,
          description: current.description,
          submittedAt: now,
          createdAt: now,
        });
      }
      this.applicationEvents.push({
        id: randomUUID(),
        applicationId: current.id,
        previousStatus,
        newStatus: input.toStatus,
        actorId: input.actorId,
        message: input.message ?? null,
        internalNote: input.internalNote ?? null,
        version: input.expectedVersion + 1,
        correlationId: input.correlationId,
        createdAt: now,
      });
      if (input.auditAction) {
        this.auditTx({
          actorUserId: input.actorId,
          hospitalId: current.createdHospitalId,
          action: input.auditAction,
          resourceType: 'hospital_application',
          resourceId: current.id,
          correlationId: input.correlationId,
          outcome: 'SUCCESS',
          previousState: previousStatus,
          newState: input.toStatus,
          reason: input.message ? input.message.slice(0, 500) : null,
        });
      }
      return { ...current };
    } catch (error) {
      this.restorePhase21(snapshot);
      throw error;
    }
  }

  async approveApplication(input: ApproveApplicationInput): Promise<ApproveApplicationResult> {
    const snapshot = this.snapshotPhase21();
    try {
      const current = this.applications.get(input.applicationId);
      if (!current) throw this.appNotFound();
      if (current.status === 'APPROVED' && current.createdHospitalId) {
        const hospital = this.hospitals.get(current.createdHospitalId);
        if (!hospital) throw new Error('approved application references missing hospital');
        return {
          application: { ...current },
          hospital: { ...hospital },
          alreadyApproved: true,
        };
      }
      if (current.status !== 'UNDER_REVIEW') {
        throw this.appInvalidTransition(current.status, 'APPROVED');
      }
      if (current.version !== input.expectedVersion) throw this.appVersionConflict();
      const applicant = this.users.get(current.applicantId);
      if (!applicant || applicant.accountStatus !== 'ACTIVE') {
        throw codedRepoError(
          ERROR_CODES.ACCOUNT_INACTIVE,
          409,
          'The applicant account is not active and cannot be granted a hospital administrator membership.',
        );
      }
      if (current.registrationReference) {
        const duplicate = [...this.hospitals.values()].some(
          (h) => h.registrationReference === current.registrationReference,
        );
        if (duplicate) {
          throw codedRepoError(
            ERROR_CODES.HOSPITAL_DUPLICATE_CONFLICT,
            409,
            'An organization with this registration reference already exists on the platform.',
          );
        }
      }
      // Atomic claim (synchronous — no await between check and mutation).
      const now = new Date();
      const previousStatus = current.status;
      current.status = 'APPROVED';
      current.version += 1;
      current.reviewedAt = now;
      current.reviewerId = input.reviewerId;
      current.updatedAt = now;

      let slug: string | null = null;
      for (const candidate of slugCandidates(current.organizationName)) {
        if (![...this.hospitals.values()].some((h) => h.slug === candidate)) {
          slug = candidate;
          break;
        }
      }
      slug ??= `${slugCandidates(current.organizationName)[0]}-${Date.now().toString(36)}`;

      const hospital: HospitalRecord = {
        id: randomUUID(),
        name: current.organizationName,
        slug,
        contactEmail: current.contactEmail ?? applicant.email,
        contactPhone: current.contactPhone,
        address:
          [
            current.addressLine1,
            current.addressLine2,
            current.city,
            current.stateRegion,
            current.postalCode,
            current.country,
          ]
            .filter((part): part is string => Boolean(part && part.trim()))
            .join(', ') || null,
        timeZone: current.timeZone ?? 'UTC',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
        organizationType: current.organizationType,
        otherTypeDescription: current.otherTypeDescription,
        addressLine1: current.addressLine1,
        addressLine2: current.addressLine2,
        city: current.city,
        stateRegion: current.stateRegion,
        postalCode: current.postalCode,
        country: current.country,
        website: current.website,
        registrationReference: current.registrationReference,
        description: current.description,
        onboardingSource: 'APPLICATION',
        approvedAt: now,
        approvedById: input.reviewerId,
        statusChangedAt: now,
        statusChangedById: input.reviewerId,
        lifecycleVersion: 1,
      };
      this.hospitals.set(hospital.id, hospital);

      if (this.failNextMembershipCreate) {
        this.failNextMembershipCreate = false;
        throw new Error('Injected membership creation failure (test double)');
      }
      for (const m of this.memberships.values()) {
        if (m.userId === current.applicantId && m.hospitalId === hospital.id) {
          throw uniqueViolation();
        }
      }
      const membershipId = randomUUID();
      this.memberships.set(membershipId, {
        id: membershipId,
        userId: current.applicantId,
        hospitalId: hospital.id,
        role: 'HOSPITAL_ADMIN',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
        lifecycleVersion: 1,
        suspendedAt: null,
        suspendedById: null,
        revokedAt: null,
        revokedById: null,
      });

      current.createdHospitalId = hospital.id;

      this.applicationEvents.push({
        id: randomUUID(),
        applicationId: current.id,
        previousStatus,
        newStatus: 'APPROVED',
        actorId: input.reviewerId,
        message: null,
        internalNote: input.internalNote ?? null,
        version: input.expectedVersion + 1,
        correlationId: input.correlationId,
        createdAt: now,
      });
      this.lifecycleEvents.push({
        id: randomUUID(),
        hospitalId: hospital.id,
        previousStatus: 'ONBOARDING',
        newStatus: 'ACTIVE',
        actorId: input.reviewerId,
        reason: 'Initial provisioning from approved hospital onboarding application.',
        correlationId: input.correlationId,
        createdAt: now,
      });
      this.auditTx({
        actorUserId: input.reviewerId,
        hospitalId: hospital.id,
        action: 'hospital.application.approve',
        resourceType: 'hospital_application',
        resourceId: current.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: 'UNDER_REVIEW',
        newState: 'ACTIVE',
        reason: 'Onboarding application approved; hospital and initial administrator provisioned.',
      });
      return {
        application: { ...current },
        hospital: { ...hospital },
        alreadyApproved: false,
      };
    } catch (error) {
      this.restorePhase21(snapshot);
      throw error;
    }
  }

  async listApplicationEvents(applicationId: string): Promise<HospitalApplicationEventRecord[]> {
    return this.applicationEvents
      .filter((e) => e.applicationId === applicationId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((e) => ({ ...e }));
  }

  async listApplicationRevisions(
    applicationId: string,
  ): Promise<HospitalApplicationRevisionRecord[]> {
    return this.applicationRevisions
      .filter((r) => r.applicationId === applicationId)
      .sort((a, b) => a.revisionNumber - b.revisionNumber)
      .map((r) => ({ ...r }));
  }

  async transitionHospitalLifecycle(
    input: HospitalLifecycleTransitionInput,
  ): Promise<HospitalRecord> {
    const snapshot = this.snapshotPhase21();
    try {
      const current = this.hospitals.get(input.hospitalId);
      if (!current) {
        throw codedRepoError(ERROR_CODES.NOT_FOUND, 404, 'Hospital was not found.');
      }
      if (current.lifecycleVersion !== input.expectedVersion) {
        throw codedRepoError(
          ERROR_CODES.HOSPITAL_VERSION_CONFLICT,
          409,
          'This hospital changed since you loaded it. Reload and try again.',
        );
      }
      if (!canTransitionHospitalLifecycle(current.status, input.targetStatus)) {
        throw codedRepoError(
          ERROR_CODES.INVALID_HOSPITAL_TRANSITION,
          409,
          `Hospital cannot move from ${current.status} to ${input.targetStatus}.`,
        );
      }
      if (input.targetStatus === 'ACTIVE') {
        const eligible = [...this.memberships.values()].some((m) => {
          if (
            m.hospitalId !== input.hospitalId ||
            m.role !== 'HOSPITAL_ADMIN' ||
            m.status !== 'ACTIVE'
          )
            return false;
          return this.users.get(m.userId)?.accountStatus === 'ACTIVE';
        });
        if (!eligible) {
          throw codedRepoError(
            ERROR_CODES.HOSPITAL_ADMIN_REQUIRED,
            409,
            'No eligible active hospital administrator exists, so this organization cannot be reactivated.',
          );
        }
      }
      const previousStatus = current.status;
      current.status = input.targetStatus;
      current.lifecycleVersion += 1;
      current.statusChangedAt = new Date();
      current.statusChangedById = input.actorId;
      current.updatedAt = new Date();
      this.lifecycleEvents.push({
        id: randomUUID(),
        hospitalId: current.id,
        previousStatus,
        newStatus: input.targetStatus,
        actorId: input.actorId,
        reason: input.reason,
        correlationId: input.correlationId,
        createdAt: new Date(),
      });
      this.auditTx({
        actorUserId: input.actorId,
        hospitalId: current.id,
        action: 'hospital.lifecycle.transition',
        resourceType: 'hospital',
        resourceId: current.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: previousStatus,
        newState: input.targetStatus,
        reason: input.reason.slice(0, 500),
      });
      return { ...current };
    } catch (error) {
      this.restorePhase21(snapshot);
      throw error;
    }
  }

  async listLifecycleEvents(
    hospitalId: string,
    query: { skip: number; take: number },
  ): Promise<PaginatedResult<HospitalLifecycleEventRecord>> {
    const rows = this.lifecycleEvents
      .filter((e) => e.hospitalId === hospitalId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return {
      total: rows.length,
      items: rows.slice(query.skip, query.skip + query.take).map((e) => ({ ...e })),
    };
  }

  async listAllLifecycleEvents(query: {
    skip: number;
    take: number;
  }): Promise<PaginatedResult<HospitalLifecycleEventRecord>> {
    const rows = [...this.lifecycleEvents]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((e) => ({
        ...e,
        hospitalName: this.hospitals.get(e.hospitalId)?.name ?? 'Unknown hospital',
      }));
    return {
      total: rows.length,
      items: rows.slice(query.skip, query.skip + query.take),
    };
  }
}
