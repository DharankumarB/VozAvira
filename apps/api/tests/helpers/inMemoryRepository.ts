import { randomUUID } from 'node:crypto';
import {
  canTransitionApplication,
  canTransitionHospitalLifecycle,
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
  CreateIdentityInput,
  HospitalLifecycleTransitionInput,
  PlatformOverviewCounts,
  UpdateUserProfileFields,
  UserProfileAggregate,
  VozAviraRepository,
} from '../../src/repositories/types.js';
import type {
  AuditLogRecord,
  DepartmentRecord,
  DoctorProfileRecord,
  HospitalApplicationEventRecord,
  HospitalApplicationRecord,
  HospitalApplicationRevisionRecord,
  HospitalLifecycleEventRecord,
  HospitalRecord,
  MembershipRecord,
  NewAuditEntry,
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

  async listStaff(
    hospitalId: string,
    query: { role?: MembershipRole; skip: number; take: number },
  ): Promise<PaginatedResult<StaffRow>> {
    let rows = [...this.memberships.values()].filter((m) => m.hospitalId === hospitalId);
    if (query.role) rows = rows.filter((m) => m.role === query.role);
    rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const total = rows.length;
    const items = rows.slice(query.skip, query.skip + query.take).map((m) => {
      const user = this.users.get(m.userId);
      if (!user) throw new Error('membership references missing user (test double invariant)');
      return { ...m, user: { ...user } };
    });
    return { items, total };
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

  async createDepartment(input: {
    hospitalId: string;
    name: string;
    description: string | null;
  }): Promise<DepartmentRecord> {
    for (const d of this.departments.values()) {
      if (d.hospitalId === input.hospitalId && d.name === input.name) throw uniqueViolation();
    }
    const now = new Date();
    const dept: DepartmentRecord = {
      id: randomUUID(),
      hospitalId: input.hospitalId,
      name: input.name,
      description: input.description,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    };
    this.departments.set(dept.id, dept);
    return { ...dept };
  }

  async updateDepartment(
    hospitalId: string,
    departmentId: string,
    fields: Partial<Pick<DepartmentRecord, 'name' | 'description' | 'status'>>,
  ): Promise<DepartmentRecord | null> {
    const dept = this.departments.get(departmentId);
    if (!dept || dept.hospitalId !== hospitalId) return null;
    if (fields.name !== undefined) {
      for (const d of this.departments.values()) {
        if (d.id !== departmentId && d.hospitalId === hospitalId && d.name === fields.name) {
          throw uniqueViolation();
        }
      }
    }
    Object.assign(dept, fields, { updatedAt: new Date() });
    return { ...dept };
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
    skip: number;
    take: number;
  }): Promise<PaginatedResult<AuditLogRecord>> {
    let rows = [...this.auditLogs];
    if (query.hospitalId) rows = rows.filter((a) => a.hospitalId === query.hospitalId);
    if (query.action) rows = rows.filter((a) => a.action === query.action);
    rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return {
      total: rows.length,
      items: rows.slice(query.skip, query.skip + query.take).map((a) => ({ ...a })),
    };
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
