import { randomUUID } from 'node:crypto';
import type { AccountStatus, MembershipRole, PlatformRole } from '@vozavira/shared';
import type {
  CreateIdentityInput,
  PlatformOverviewCounts,
  UpdateUserProfileFields,
  UserProfileAggregate,
  VozAviraRepository,
} from '../../src/repositories/types.js';
import type {
  AuditLogRecord,
  DepartmentRecord,
  DoctorProfileRecord,
  HospitalRecord,
  MembershipRecord,
  NewAuditEntry,
  PaginatedResult,
  StaffRow,
  AdminUserRow,
  UserPreferencesRecord,
  UserRecord,
} from '../../src/types/domain.js';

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
    };
    this.hospitals.set(hospital.id, hospital);
    return { ...hospital };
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
      Pick<HospitalRecord, 'name' | 'contactEmail' | 'contactPhone' | 'address' | 'timeZone'>
    >,
  ): Promise<HospitalRecord> {
    const hospital = this.hospitals.get(hospitalId);
    if (!hospital) throw Object.assign(new Error('not found'), { code: 'P2025' });
    Object.assign(hospital, fields, { updatedAt: new Date() });
    return { ...hospital };
  }

  async listHospitals(query: {
    search?: string;
    skip: number;
    take: number;
  }): Promise<PaginatedResult<HospitalRecord>> {
    let rows = [...this.hospitals.values()];
    if (query.search) {
      const needle = query.search.toLowerCase();
      rows = rows.filter(
        (h) => h.name.toLowerCase().includes(needle) || h.slug.toLowerCase().includes(needle),
      );
    }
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
      ...entry,
      createdAt: new Date(),
    });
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
}
