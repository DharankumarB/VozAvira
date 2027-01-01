import type { PrismaClient } from '@prisma/client';
import type { AccountStatus, MembershipRole, PlatformRole } from '@vozavira/shared';
import type {
  CreateIdentityInput,
  PlatformOverviewCounts,
  UpdateUserProfileFields,
  UserProfileAggregate,
  VozAviraRepository,
} from './types.js';
import type {
  AuditLogRecord,
  DepartmentRecord,
  DoctorProfileRecord,
  HospitalRecord,
  MembershipRecord,
  MembershipWithHospital,
  NewAuditEntry,
  PaginatedResult,
  StaffRow,
  AdminUserRow,
  UserPreferencesRecord,
  UserRecord,
} from '../types/domain.js';

/**
 * Production Prisma adapter. All queries are parameterized by Prisma (no
 * string-concatenated SQL), tenant-scoped by explicit hospitalId predicates,
 * and identity provisioning runs in a transaction so a half-created account
 * can never exist.
 */
export class PrismaVozAviraRepository implements VozAviraRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async pingDatabase(): Promise<boolean> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }

  async findUserByFirebaseUid(firebaseUid: string): Promise<UserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { firebaseUid } });
    return user ? toUserRecord(user) : null;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    return user ? toUserRecord(user) : null;
  }

  async getUserAggregate(userId: string): Promise<UserProfileAggregate | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        patientProfile: true,
        preferences: true,
        platformRoles: true,
        memberships: { include: { hospital: true }, orderBy: { createdAt: 'asc' } },
        doctorProfiles: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!user || !user.patientProfile || !user.preferences) return null;
    return {
      user: toUserRecord(user),
      patientProfile: {
        userId: user.id,
        phone: user.patientProfile.phone,
        preferredLanguage: user.patientProfile.preferredLanguage,
      },
      preferences: toPreferencesRecord(user.preferences),
      platformRoles: user.platformRoles.map((r) => r.role),
      memberships: user.memberships.map((m) => ({
        ...toMembershipRecord(m),
        hospital: toHospitalRecord(m.hospital),
      })),
      doctorProfiles: user.doctorProfiles.map(toDoctorProfileRecord),
    };
  }

  async createPatientIdentity(input: CreateIdentityInput): Promise<UserRecord> {
    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          firebaseUid: input.firebaseUid,
          email: input.email,
          fullName: input.fullName,
          profileImageUrl: input.profileImageUrl,
          accountStatus: 'ACTIVE',
        },
      });
      await tx.patientProfile.create({
        data: { userId: user.id, preferredLanguage: input.preferredLanguage },
      });
      await tx.userPreferences.create({
        data: { userId: user.id, preferredLanguage: input.preferredLanguage },
      });
      return user;
    });
    return toUserRecord(created);
  }

  async syncIdentityFields(
    userId: string,
    fields: { email: string; fullName: string; profileImageUrl: string | null },
  ): Promise<UserRecord> {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        email: fields.email,
        fullName: fields.fullName,
        profileImageUrl: fields.profileImageUrl,
      },
    });
    return toUserRecord(updated);
  }

  async updateProfile(
    userId: string,
    fields: UpdateUserProfileFields,
  ): Promise<UserProfileAggregate> {
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(fields.fullName !== undefined ? { fullName: fields.fullName } : {}),
          ...(fields.profileImageUrl !== undefined
            ? { profileImageUrl: fields.profileImageUrl }
            : {}),
        },
      });
      await tx.patientProfile.update({
        where: { userId },
        data: {
          ...(fields.phone !== undefined ? { phone: fields.phone } : {}),
          ...(fields.preferredLanguage !== undefined
            ? { preferredLanguage: fields.preferredLanguage }
            : {}),
        },
      });
      if (fields.preferredLanguage !== undefined) {
        await tx.userPreferences.update({
          where: { userId },
          data: { preferredLanguage: fields.preferredLanguage },
        });
      }
    });
    const aggregate = await this.getUserAggregate(userId);
    if (!aggregate) throw new Error('USER_NOT_FOUND after profile update');
    return aggregate;
  }

  async updatePreferences(
    userId: string,
    fields: Partial<Omit<UserPreferencesRecord, 'userId' | 'updatedAt'>>,
  ): Promise<UserPreferencesRecord> {
    const updated = await this.prisma.userPreferences.update({ where: { userId }, data: fields });
    return toPreferencesRecord(updated);
  }

  async listUsers(query: {
    status?: AccountStatus;
    search?: string;
    skip: number;
    take: number;
  }): Promise<PaginatedResult<AdminUserRow>> {
    const where = {
      ...(query.status ? { accountStatus: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { fullName: { contains: query.search, mode: 'insensitive' as const } },
              { email: { contains: query.search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        include: { platformRoles: true, _count: { select: { memberships: true } } },
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.take,
      }),
    ]);
    return {
      total,
      items: rows.map((row) => ({
        ...toUserRecord(row),
        platformRoles: row.platformRoles.map((r) => r.role),
        membershipCount: row._count.memberships,
      })),
    };
  }

  async platformOverviewCounts(): Promise<PlatformOverviewCounts> {
    const [
      totalHospitals,
      activeHospitals,
      totalUsers,
      activeUsers,
      totalMemberships,
      totalDepartments,
    ] = await this.prisma.$transaction([
      this.prisma.hospital.count(),
      this.prisma.hospital.count({ where: { status: 'ACTIVE' } }),
      this.prisma.user.count(),
      this.prisma.user.count({ where: { accountStatus: 'ACTIVE' } }),
      this.prisma.hospitalMembership.count(),
      this.prisma.department.count(),
    ]);
    return {
      totalHospitals,
      activeHospitals,
      totalUsers,
      activeUsers,
      totalMemberships,
      totalDepartments,
    };
  }

  async grantPlatformRole(
    userId: string,
    role: PlatformRole,
    assignedById: string | null,
  ): Promise<void> {
    await this.prisma.platformRoleAssignment.upsert({
      where: { userId_role: { userId, role } },
      update: {},
      create: { userId, role, assignedById },
    });
  }

  async findHospitalById(hospitalId: string): Promise<HospitalRecord | null> {
    const hospital = await this.prisma.hospital.findUnique({ where: { id: hospitalId } });
    return hospital ? toHospitalRecord(hospital) : null;
  }

  async updateHospital(
    hospitalId: string,
    fields: Partial<
      Pick<HospitalRecord, 'name' | 'contactEmail' | 'contactPhone' | 'address' | 'timeZone'>
    >,
  ): Promise<HospitalRecord> {
    const updated = await this.prisma.hospital.update({ where: { id: hospitalId }, data: fields });
    return toHospitalRecord(updated);
  }

  async listHospitals(query: {
    search?: string;
    skip: number;
    take: number;
  }): Promise<PaginatedResult<HospitalRecord>> {
    const where = query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' as const } },
            { slug: { contains: query.search, mode: 'insensitive' as const } },
          ],
        }
      : {};
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.hospital.count({ where }),
      this.prisma.hospital.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.take,
      }),
    ]);
    return { total, items: rows.map(toHospitalRecord) };
  }

  async findMembership(userId: string, hospitalId: string): Promise<MembershipRecord | null> {
    const membership = await this.prisma.hospitalMembership.findUnique({
      where: { userId_hospitalId: { userId, hospitalId } },
    });
    return membership ? toMembershipRecord(membership) : null;
  }

  async listStaff(
    hospitalId: string,
    query: { role?: MembershipRole; skip: number; take: number },
  ): Promise<PaginatedResult<StaffRow>> {
    const where = { hospitalId, ...(query.role ? { role: query.role } : {}) };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.hospitalMembership.count({ where }),
      this.prisma.hospitalMembership.findMany({
        where,
        include: { user: true },
        orderBy: { createdAt: 'asc' },
        skip: query.skip,
        take: query.take,
      }),
    ]);
    return {
      total,
      items: rows.map((row) => ({ ...toMembershipRecord(row), user: toUserRecord(row.user) })),
    };
  }

  async countMembershipsByRole(
    hospitalId: string,
  ): Promise<Partial<Record<MembershipRole, number>>> {
    const grouped = await this.prisma.hospitalMembership.groupBy({
      by: ['role'],
      where: { hospitalId, status: 'ACTIVE' },
      _count: { _all: true },
    });
    const result: Partial<Record<MembershipRole, number>> = {};
    for (const row of grouped) result[row.role] = row._count._all;
    return result;
  }

  async createMembership(input: {
    userId: string;
    hospitalId: string;
    role: MembershipRole;
  }): Promise<MembershipRecord> {
    const created = await this.prisma.$transaction(async (tx) => {
      const membership = await tx.hospitalMembership.create({
        data: {
          userId: input.userId,
          hospitalId: input.hospitalId,
          role: input.role,
          status: 'ACTIVE',
        },
      });
      if (input.role === 'DOCTOR') {
        const user = await tx.user.findUniqueOrThrow({ where: { id: input.userId } });
        await tx.doctorProfile.create({
          data: {
            userId: input.userId,
            hospitalId: input.hospitalId,
            displayName: user.fullName,
            verificationStatus: 'UNVERIFIED',
          },
        });
      }
      return membership;
    });
    return toMembershipRecord(created);
  }

  async findDoctorProfile(userId: string, hospitalId: string): Promise<DoctorProfileRecord | null> {
    const profile = await this.prisma.doctorProfile.findUnique({
      where: { userId_hospitalId: { userId, hospitalId } },
    });
    return profile ? toDoctorProfileRecord(profile) : null;
  }

  async createDoctorProfile(input: {
    userId: string;
    hospitalId: string;
    displayName: string;
  }): Promise<DoctorProfileRecord> {
    const created = await this.prisma.doctorProfile.create({
      data: { ...input, verificationStatus: 'UNVERIFIED' },
    });
    return toDoctorProfileRecord(created);
  }

  async updateDoctorProfile(
    userId: string,
    hospitalId: string,
    fields: Partial<
      Pick<DoctorProfileRecord, 'displayName' | 'specialization' | 'registrationReference'>
    >,
  ): Promise<DoctorProfileRecord> {
    const updated = await this.prisma.doctorProfile.update({
      where: { userId_hospitalId: { userId, hospitalId } },
      data: fields,
    });
    return toDoctorProfileRecord(updated);
  }

  async listDepartments(hospitalId: string): Promise<DepartmentRecord[]> {
    const rows = await this.prisma.department.findMany({
      where: { hospitalId },
      orderBy: { name: 'asc' },
    });
    return rows.map(toDepartmentRecord);
  }

  async createDepartment(input: {
    hospitalId: string;
    name: string;
    description: string | null;
  }): Promise<DepartmentRecord> {
    const created = await this.prisma.department.create({
      data: {
        hospitalId: input.hospitalId,
        name: input.name,
        description: input.description,
        status: 'ACTIVE',
      },
    });
    return toDepartmentRecord(created);
  }

  async updateDepartment(
    hospitalId: string,
    departmentId: string,
    fields: Partial<Pick<DepartmentRecord, 'name' | 'description' | 'status'>>,
  ): Promise<DepartmentRecord | null> {
    const existing = await this.prisma.department.findFirst({
      where: { id: departmentId, hospitalId },
    });
    if (!existing) return null;
    const updated = await this.prisma.department.update({
      where: { id: departmentId },
      data: fields,
    });
    return toDepartmentRecord(updated);
  }

  async createAuditEntry(entry: NewAuditEntry): Promise<void> {
    await this.prisma.auditLog.create({ data: entry });
  }

  async listAuditLogs(query: {
    hospitalId?: string;
    action?: string;
    skip: number;
    take: number;
  }): Promise<PaginatedResult<AuditLogRecord>> {
    const where = {
      ...(query.hospitalId ? { hospitalId: query.hospitalId } : {}),
      ...(query.action ? { action: query.action } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.take,
      }),
    ]);
    return { total, items: rows.map(toAuditLogRecord) };
  }
}

// --- Prisma row -> domain record mappers (explicit, no spreading of _count etc.) ---

type UserRow = {
  id: string;
  firebaseUid: string;
  email: string;
  fullName: string;
  profileImageUrl: string | null;
  accountStatus: AccountStatus;
  createdAt: Date;
  updatedAt: Date;
};
function toUserRecord(row: UserRow): UserRecord {
  return {
    id: row.id,
    firebaseUid: row.firebaseUid,
    email: row.email,
    fullName: row.fullName,
    profileImageUrl: row.profileImageUrl,
    accountStatus: row.accountStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

type HospitalRow = {
  id: string;
  name: string;
  slug: string;
  contactEmail: string;
  contactPhone: string | null;
  address: string | null;
  timeZone: string;
  status: HospitalRecord['status'];
  createdAt: Date;
  updatedAt: Date;
};
function toHospitalRecord(row: HospitalRow): HospitalRecord {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    contactEmail: row.contactEmail,
    contactPhone: row.contactPhone,
    address: row.address,
    timeZone: row.timeZone,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

type MembershipRow = {
  id: string;
  userId: string;
  hospitalId: string;
  role: MembershipRole;
  status: MembershipRecord['status'];
  createdAt: Date;
  updatedAt: Date;
};
function toMembershipRecord(row: MembershipRow): MembershipRecord {
  return {
    id: row.id,
    userId: row.userId,
    hospitalId: row.hospitalId,
    role: row.role,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDoctorProfileRecord(row: DoctorProfileRecord): DoctorProfileRecord {
  return { ...row };
}

function toDepartmentRecord(row: DepartmentRecord): DepartmentRecord {
  return { ...row };
}

type PreferencesRow = Omit<UserPreferencesRecord, 'userId'> & { userId: string };
function toPreferencesRecord(row: PreferencesRow): UserPreferencesRecord {
  return {
    userId: row.userId,
    preferredLanguage: row.preferredLanguage,
    theme: row.theme,
    emailNotifications: row.emailNotifications,
    inAppNotifications: row.inAppNotifications,
    updatedAt: row.updatedAt,
  };
}

function toAuditLogRecord(row: AuditLogRecord): AuditLogRecord {
  return { ...row };
}

export type { MembershipWithHospital };
