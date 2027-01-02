import type { Prisma, PrismaClient } from '@prisma/client';
import {
  canTransitionApplication,
  canTransitionHospitalLifecycle,
  canTransitionMembership,
  ERROR_CODES,
  type AccountStatus,
  type HospitalApplicationStatus,
  type MembershipRole,
  type PlatformRole,
} from '@vozavira/shared';
import type {
  AdminApplicationsQuery,
  ApplicationStatusCounts,
  ApplicationTransitionInput,
  ApplicationUpdateFields,
  ApproveApplicationInput,
  ApproveApplicationResult,
  ApplicationFields,
  AcceptStaffInvitationRepoInput,
  AssignDepartmentsInput,
  CreateDepartmentRepoInput,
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
  CreateIdentityInput,
  HospitalLifecycleTransitionInput,
  PlatformOverviewCounts,
  UpdateUserProfileFields,
  UserProfileAggregate,
  VozAviraRepository,
} from './types.js';
import type {
  AuditLogRecord,
  DepartmentRecord,
  DepartmentRow,
  StaffCountsRecord,
  StaffInvitationRecord,
  StaffInvitationRow,
  DoctorProfileRecord,
  HospitalApplicationEventRecord,
  HospitalApplicationRecord,
  HospitalApplicationRevisionRecord,
  HospitalLifecycleEventRecord,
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
import { codedRepoError, isUniqueViolation } from '../utils/errors.js';
import { slugCandidates } from '../utils/slug.js';

/**
 * Production Prisma adapter. All queries are parameterized by Prisma (no
 * string-concatenated SQL), tenant-scoped by explicit hospitalId predicates,
 * and identity provisioning runs in a transaction so a half-created account
 * can never exist.
 */
/** Row-lock (SELECT ... FOR UPDATE) inside a transaction for multi-step
 * guarded operations. Serializes accept/rotate/revoke/decline races so the
 * second writer observes the committed terminal state instead of a stale
 * read. The conditional updateMany claims remain the ultimate guard. */
async function lockInvitationRow(
  tx: Prisma.TransactionClient,
  invitationId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "HospitalStaffInvitation" WHERE id = ${invitationId}::uuid FOR UPDATE`;
}
async function lockDepartmentRow(
  tx: Prisma.TransactionClient,
  departmentId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Department" WHERE id = ${departmentId}::uuid FOR UPDATE`;
}
async function lockMembershipRow(
  tx: Prisma.TransactionClient,
  membershipId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "HospitalMembership" WHERE id = ${membershipId}::uuid FOR UPDATE`;
}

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
      Pick<
        HospitalRecord,
        'name' | 'contactEmail' | 'contactPhone' | 'address' | 'timeZone' | 'website'
      >
    >,
  ): Promise<HospitalRecord> {
    const updated = await this.prisma.hospital.update({ where: { id: hospitalId }, data: fields });
    return toHospitalRecord(updated);
  }

  async listHospitals(query: {
    search?: string;
    status?: HospitalRecord['status'];
    organizationType?: HospitalRecord['organizationType'];
    skip: number;
    take: number;
  }): Promise<PaginatedResult<HospitalRecord>> {
    const searchWhere = query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' as const } },
            { slug: { contains: query.search, mode: 'insensitive' as const } },
            { city: { contains: query.search, mode: 'insensitive' as const } },
          ],
        }
      : {};
    const where = {
      ...searchWhere,
      ...(query.status ? { status: query.status } : {}),
      ...(query.organizationType ? { organizationType: query.organizationType } : {}),
    };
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

  async listStaff(hospitalId: string, query: StaffListQuery): Promise<PaginatedResult<StaffRow>> {
    const where = {
      hospitalId,
      ...(query.role ? { role: query.role } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.departmentId
        ? { departments: { some: { departmentId: query.departmentId } } }
        : {}),
      ...(query.search
        ? {
            user: {
              OR: [
                { fullName: { contains: query.search, mode: 'insensitive' as const } },
                { email: { contains: query.search, mode: 'insensitive' as const } },
              ],
            },
          }
        : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.hospitalMembership.count({ where }),
      this.prisma.hospitalMembership.findMany({
        where,
        include: staffInclude,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: query.skip,
        take: query.take,
      }),
    ]);
    const verification = await this.verificationByUserId(hospitalId, rows);
    return { total, items: rows.map((row) => toStaffRow(row, verification)) };
  }

  async findStaffByMembershipId(
    hospitalId: string,
    membershipId: string,
  ): Promise<StaffRow | null> {
    const row = await this.prisma.hospitalMembership.findFirst({
      where: { id: membershipId, hospitalId },
      include: staffInclude,
    });
    if (!row) return null;
    const verification = await this.verificationByUserId(hospitalId, [row]);
    return toStaffRow(row, verification);
  }

  async getOwnMembership(userId: string, hospitalId: string): Promise<StaffRow | null> {
    const row = await this.prisma.hospitalMembership.findUnique({
      where: { userId_hospitalId: { userId, hospitalId } },
      include: staffInclude,
    });
    if (!row) return null;
    const verification = await this.verificationByUserId(hospitalId, [row]);
    return toStaffRow(row, verification);
  }

  /** Doctor verification status per user (same hospital only). */
  private async verificationByUserId(
    hospitalId: string,
    rows: Array<{ userId: string; role: MembershipRole }>,
  ): Promise<Map<string, DoctorProfileRecord['verificationStatus']>> {
    const doctorIds = rows.filter((r) => r.role === 'DOCTOR').map((r) => r.userId);
    const map = new Map<string, DoctorProfileRecord['verificationStatus']>();
    if (doctorIds.length === 0) return map;
    const profiles = await this.prisma.doctorProfile.findMany({
      where: { hospitalId, userId: { in: doctorIds } },
      select: { userId: true, verificationStatus: true },
    });
    for (const profile of profiles) map.set(profile.userId, profile.verificationStatus);
    return map;
  }

  async staffCounts(hospitalId: string, now: Date): Promise<StaffCountsRecord> {
    const [departmentGroups, roleGroups, suspendedStaff, pendingInvitations] = await Promise.all([
      this.prisma.department.groupBy({
        by: ['status'],
        where: { hospitalId },
        _count: { _all: true },
      }),
      this.prisma.hospitalMembership.groupBy({
        by: ['role'],
        where: { hospitalId, status: 'ACTIVE' },
        _count: { _all: true },
      }),
      this.prisma.hospitalMembership.count({ where: { hospitalId, status: 'SUSPENDED' } }),
      this.prisma.hospitalStaffInvitation.count({
        where: { hospitalId, status: 'PENDING', expiresAt: { gt: now } },
      }),
    ]);
    let activeDepartments = 0;
    let archivedDepartments = 0;
    for (const group of departmentGroups) {
      if (group.status === 'ACTIVE') activeDepartments = group._count._all;
      if (group.status === 'ARCHIVED') archivedDepartments = group._count._all;
    }
    let activeDoctors = 0;
    let activeReceptionists = 0;
    for (const group of roleGroups) {
      if (group.role === 'DOCTOR') activeDoctors = group._count._all;
      if (group.role === 'RECEPTIONIST') activeReceptionists = group._count._all;
    }
    return {
      activeDepartments,
      archivedDepartments,
      activeDoctors,
      activeReceptionists,
      suspendedStaff,
      pendingInvitations,
    };
  }

  async assignDepartments(input: AssignDepartmentsInput): Promise<StaffRow> {
    return this.prisma.$transaction(async (tx) => {
      let membership = await tx.hospitalMembership.findFirst({
        where: { id: input.membershipId, hospitalId: input.hospitalId },
      });
      if (!membership) throw membershipNotFound();
      await lockMembershipRow(tx, membership.id);
      membership = await tx.hospitalMembership.findUniqueOrThrow({ where: { id: membership.id } });
      assertStaffManageable(membership, input.actorId);
      if (membership.status === 'REVOKED') {
        throw codedRepoError(
          ERROR_CODES.MEMBERSHIP_REVOKED,
          409,
          'This membership has been revoked and can no longer be changed.',
        );
      }
      if (membership.lifecycleVersion !== input.expectedVersion) throw membershipVersionConflict();
      const departmentIds = [...new Set(input.departmentIds)];
      if (membership.role === 'DOCTOR' && departmentIds.length === 0) {
        throw codedRepoError(
          ERROR_CODES.VALIDATION_FAILED,
          400,
          'A doctor must belong to at least one department.',
        );
      }
      for (const departmentId of [...departmentIds].sort()) {
        await lockDepartmentRow(tx, departmentId);
      }
      const departments = await tx.department.findMany({
        where: { id: { in: departmentIds }, hospitalId: input.hospitalId },
        select: { id: true, status: true },
      });
      if (departments.length !== departmentIds.length) {
        throw codedRepoError(
          ERROR_CODES.CROSS_TENANT_ASSIGNMENT,
          409,
          'One or more departments do not belong to this hospital.',
        );
      }
      if (departments.some((d) => d.status === 'ARCHIVED')) {
        throw codedRepoError(
          ERROR_CODES.DEPARTMENT_ARCHIVED,
          409,
          'Archived departments cannot receive staff assignments. Restore the department first.',
        );
      }
      const previous = await tx.membershipDepartment.findMany({
        where: { membershipId: membership.id },
        orderBy: { createdAt: 'asc' },
        select: { departmentId: true },
      });
      await tx.membershipDepartment.deleteMany({ where: { membershipId: membership.id } });
      if (departmentIds.length > 0) {
        await tx.membershipDepartment.createMany({
          data: departmentIds.map((departmentId) => ({
            membershipId: membership.id,
            departmentId,
            hospitalId: input.hospitalId,
          })),
        });
      }
      const claimed = await tx.hospitalMembership.updateMany({
        where: { id: membership.id, lifecycleVersion: input.expectedVersion },
        data: { lifecycleVersion: { increment: 1 } },
      });
      if (claimed.count !== 1) throw membershipVersionConflict();
      await auditInTx(tx, {
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action: 'hospital.staff.departments.assign',
        resourceType: 'hospital_membership',
        resourceId: membership.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: previous.map((d) => d.departmentId).join(','),
        newState: departmentIds.join(','),
      });
      const fresh = await tx.hospitalMembership.findUniqueOrThrow({
        where: { id: membership.id },
        include: staffInclude,
      });
      const profiles = await tx.doctorProfile.findMany({
        where: { hospitalId: input.hospitalId, userId: membership.userId },
        select: { userId: true, verificationStatus: true },
      });
      return toStaffRow(fresh, new Map(profiles.map((pr) => [pr.userId, pr.verificationStatus])));
    });
  }

  async transitionMembership(input: MembershipTransitionRepoInput): Promise<StaffRow> {
    return this.prisma.$transaction(async (tx) => {
      let membership = await tx.hospitalMembership.findFirst({
        where: { id: input.membershipId, hospitalId: input.hospitalId },
      });
      if (!membership) throw membershipNotFound();
      await lockMembershipRow(tx, membership.id);
      membership = await tx.hospitalMembership.findUniqueOrThrow({ where: { id: membership.id } });
      assertStaffManageable(membership, input.actorId);
      if (membership.lifecycleVersion !== input.expectedVersion) throw membershipVersionConflict();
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
        const user = await tx.user.findUnique({ where: { id: membership.userId } });
        if (!user || user.accountStatus !== 'ACTIVE') {
          throw codedRepoError(
            ERROR_CODES.CONFLICT,
            409,
            'That user account is not active, so the membership cannot be reactivated.',
          );
        }
      }
      const data =
        input.targetStatus === 'SUSPENDED'
          ? { status: input.targetStatus, suspendedAt: input.now, suspendedById: input.actorId }
          : input.targetStatus === 'REVOKED'
            ? { status: input.targetStatus, revokedAt: input.now, revokedById: input.actorId }
            : { status: input.targetStatus, suspendedAt: null, suspendedById: null };
      const claimed = await tx.hospitalMembership.updateMany({
        where: {
          id: membership.id,
          lifecycleVersion: input.expectedVersion,
          status: membership.status,
        },
        data: { ...data, lifecycleVersion: { increment: 1 } },
      });
      if (claimed.count !== 1) throw membershipVersionConflict();
      await auditInTx(tx, {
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
        previousState: membership.status,
        newState: input.targetStatus,
        reason: input.reason,
      });
      const fresh = await tx.hospitalMembership.findUniqueOrThrow({
        where: { id: membership.id },
        include: staffInclude,
      });
      const profiles = await tx.doctorProfile.findMany({
        where: { hospitalId: input.hospitalId, userId: membership.userId },
        select: { userId: true, verificationStatus: true },
      });
      return toStaffRow(fresh, new Map(profiles.map((pr) => [pr.userId, pr.verificationStatus])));
    });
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

  async listDepartmentsPage(
    hospitalId: string,
    query: DepartmentListQuery,
  ): Promise<PaginatedResult<DepartmentRow>> {
    const where = {
      hospitalId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' as const } },
              {
                normalizedName: {
                  contains: query.search.toLowerCase(),
                  mode: 'insensitive' as const,
                },
              },
            ],
          }
        : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.department.count({ where }),
      this.prisma.department.findMany({
        where,
        include: departmentCountInclude,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: query.skip,
        take: query.take,
      }),
    ]);
    return { total, items: rows.map(toDepartmentRow) };
  }

  async findDepartmentById(
    hospitalId: string,
    departmentId: string,
  ): Promise<DepartmentRow | null> {
    const row = await this.prisma.department.findFirst({
      where: { id: departmentId, hospitalId },
      include: departmentCountInclude,
    });
    return row ? toDepartmentRow(row) : null;
  }

  async createDepartment(input: CreateDepartmentRepoInput): Promise<DepartmentRow> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.department.create({
          data: {
            hospitalId: input.hospitalId,
            name: input.name,
            normalizedName: input.normalizedName,
            code: input.code,
            normalizedCode: input.normalizedCode,
            description: input.description,
            location: input.location,
            status: 'ACTIVE',
            createdById: input.createdById,
          },
          include: departmentCountInclude,
        });
        await auditInTx(tx, {
          actorUserId: input.createdById,
          hospitalId: input.hospitalId,
          action: 'hospital.department.create',
          resourceType: 'department',
          resourceId: created.id,
          correlationId: input.correlationId,
          outcome: 'SUCCESS',
          previousState: null,
          newState: 'ACTIVE',
        });
        return toDepartmentRow(created);
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const conflictError = await departmentUniqueViolationError(
        this.prisma,
        input.hospitalId,
        input.normalizedName,
        input.normalizedCode,
      );
      throw conflictError ?? error;
    }
  }

  async updateDepartment(input: UpdateDepartmentRepoInput): Promise<DepartmentRow> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await tx.department.findFirst({
          where: { id: input.departmentId, hospitalId: input.hospitalId },
        });
        if (!current) throw departmentNotFound();
        if (current.version !== input.expectedVersion) throw departmentVersionConflict();
        if (current.status === 'ARCHIVED') {
          throw codedRepoError(
            ERROR_CODES.DEPARTMENT_ARCHIVED,
            409,
            'This department is archived. Restore it before editing.',
          );
        }
        const claimed = await tx.department.updateMany({
          where: { id: input.departmentId, version: input.expectedVersion },
          data: { ...input.fields, version: { increment: 1 } },
        });
        if (claimed.count !== 1) throw departmentVersionConflict();
        await auditInTx(tx, {
          actorUserId: input.actorId,
          hospitalId: input.hospitalId,
          action: 'hospital.department.update',
          resourceType: 'department',
          resourceId: input.departmentId,
          correlationId: input.correlationId,
          outcome: 'SUCCESS',
          previousState: current.status,
          newState: current.status,
        });
        const fresh = await tx.department.findUniqueOrThrow({
          where: { id: input.departmentId },
          include: departmentCountInclude,
        });
        return toDepartmentRow(fresh);
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const conflictError = await departmentUniqueViolationError(
        this.prisma,
        input.hospitalId,
        input.fields.normalizedName,
        input.fields.normalizedCode,
        input.departmentId,
      );
      throw conflictError ?? error;
    }
  }

  async archiveDepartment(input: DepartmentLifecycleRepoInput): Promise<DepartmentRow> {
    return this.prisma.$transaction(async (tx) => {
      let current = await tx.department.findFirst({
        where: { id: input.departmentId, hospitalId: input.hospitalId },
      });
      if (!current) throw departmentNotFound();
      await lockDepartmentRow(tx, current.id);
      current = await tx.department.findUniqueOrThrow({ where: { id: current.id } });
      if (current.version !== input.expectedVersion) throw departmentVersionConflict();
      if (current.status !== 'ACTIVE') {
        throw codedRepoError(
          ERROR_CODES.DEPARTMENT_INVALID_TRANSITION,
          409,
          'Only an active department can be archived.',
        );
      }
      const [staffCount, pendingCount] = await Promise.all([
        tx.membershipDepartment.count({
          where: {
            departmentId: input.departmentId,
            membership: { status: { in: ['ACTIVE', 'SUSPENDED'] } },
          },
        }),
        tx.invitationDepartment.count({
          where: {
            departmentId: input.departmentId,
            invitation: { status: 'PENDING', expiresAt: { gt: input.now } },
          },
        }),
      ]);
      if (staffCount > 0 || pendingCount > 0) {
        throw codedRepoError(
          ERROR_CODES.DEPARTMENT_IN_USE,
          409,
          `This department cannot be archived yet: ${staffCount} staff assignment(s) and ${pendingCount} pending invitation(s) still reference it. Reassign staff or resolve the invitations first.`,
        );
      }
      const claimed = await tx.department.updateMany({
        where: { id: input.departmentId, version: input.expectedVersion },
        data: {
          status: 'ARCHIVED',
          archivedAt: input.now,
          archivedById: input.actorId,
          version: { increment: 1 },
        },
      });
      if (claimed.count !== 1) throw departmentVersionConflict();
      await auditInTx(tx, {
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action: 'hospital.department.archive',
        resourceType: 'department',
        resourceId: input.departmentId,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: 'ACTIVE',
        newState: 'ARCHIVED',
        reason: input.reason ?? null,
      });
      const fresh = await tx.department.findUniqueOrThrow({
        where: { id: input.departmentId },
        include: departmentCountInclude,
      });
      return toDepartmentRow(fresh);
    });
  }

  async restoreDepartment(input: DepartmentLifecycleRepoInput): Promise<DepartmentRow> {
    return this.prisma.$transaction(async (tx) => {
      let current = await tx.department.findFirst({
        where: { id: input.departmentId, hospitalId: input.hospitalId },
      });
      if (!current) throw departmentNotFound();
      await lockDepartmentRow(tx, current.id);
      current = await tx.department.findUniqueOrThrow({ where: { id: current.id } });
      if (current.version !== input.expectedVersion) throw departmentVersionConflict();
      if (current.status !== 'ARCHIVED') {
        throw codedRepoError(
          ERROR_CODES.DEPARTMENT_INVALID_TRANSITION,
          409,
          'Only an archived department can be restored.',
        );
      }
      const claimed = await tx.department.updateMany({
        where: { id: input.departmentId, version: input.expectedVersion },
        data: {
          status: 'ACTIVE',
          archivedAt: null,
          archivedById: null,
          version: { increment: 1 },
        },
      });
      if (claimed.count !== 1) throw departmentVersionConflict();
      await auditInTx(tx, {
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action: 'hospital.department.restore',
        resourceType: 'department',
        resourceId: input.departmentId,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: 'ARCHIVED',
        newState: 'ACTIVE',
        reason: input.reason ?? null,
      });
      const fresh = await tx.department.findUniqueOrThrow({
        where: { id: input.departmentId },
        include: departmentCountInclude,
      });
      return toDepartmentRow(fresh);
    });
  }

  async createAuditEntry(entry: NewAuditEntry): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorUserId: entry.actorUserId,
        hospitalId: entry.hospitalId,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
        correlationId: entry.correlationId,
        outcome: entry.outcome,
        previousState: entry.previousState ?? null,
        newState: entry.newState ?? null,
        reason: entry.reason ?? null,
      },
    });
  }

  async findUserById(userId: string): Promise<UserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    return user ? toUserRecord(user) : null;
  }

  async listAuditLogs(query: {
    hospitalId?: string;
    action?: string;
    resourceType?: string;
    resourceId?: string;
    skip: number;
    take: number;
  }): Promise<PaginatedResult<AuditLogRecord>> {
    const where = {
      ...(query.hospitalId ? { hospitalId: query.hospitalId } : {}),
      ...(query.action ? { action: query.action } : {}),
      ...(query.resourceType ? { resourceType: query.resourceType } : {}),
      ...(query.resourceId ? { resourceId: query.resourceId } : {}),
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

  // --- Phase 2.2: staff invitations ---
  async createStaffInvitation(input: CreateStaffInvitationRepoInput): Promise<StaffInvitationRow> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await expireStaleInvitations(tx, input.hospitalId, input.now);
        await assertHospitalInvitationable(tx, input.hospitalId);
        await validateInvitationDepartments(tx, input.hospitalId, input.role, input.departmentIds);
        const pending = await tx.hospitalStaffInvitation.findFirst({
          where: { pendingKey: input.pendingKey },
          select: { id: true },
        });
        if (pending) {
          throw codedRepoError(
            ERROR_CODES.INVITATION_ALREADY_PENDING,
            409,
            'An unexpired invitation for this email and role is already pending. Rotate or revoke it instead of creating a duplicate.',
          );
        }
        const invitedUser = await tx.user.findFirst({
          where: { email: { equals: input.normalizedEmail, mode: 'insensitive' } },
          select: { id: true },
        });
        if (invitedUser) {
          const existing = await tx.hospitalMembership.findUnique({
            where: {
              userId_hospitalId: { userId: invitedUser.id, hospitalId: input.hospitalId },
            },
            select: { status: true },
          });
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
        const created = await tx.hospitalStaffInvitation.create({
          data: {
            hospitalId: input.hospitalId,
            invitedEmail: input.invitedEmail,
            normalizedEmail: input.normalizedEmail,
            role: input.role,
            status: 'PENDING',
            tokenDigest: bytesOf(input.tokenDigest),
            pendingKey: input.pendingKey,
            expiresAt: input.expiresAt,
            invitedById: input.invitedById,
          },
        });
        if (input.departmentIds.length > 0) {
          await tx.invitationDepartment.createMany({
            data: input.departmentIds.map((departmentId) => ({
              invitationId: created.id,
              departmentId,
              hospitalId: input.hospitalId,
            })),
          });
        }
        await auditInTx(tx, {
          actorUserId: input.actorId,
          hospitalId: input.hospitalId,
          action: 'hospital.staffInvitation.create',
          resourceType: 'staff_invitation',
          resourceId: created.id,
          correlationId: input.correlationId,
          outcome: 'SUCCESS',
          previousState: null,
          newState: 'PENDING',
        });
        const fresh = await tx.hospitalStaffInvitation.findUniqueOrThrow({
          where: { id: created.id },
          include: invitationInclude,
        });
        return toStaffInvitationRow(fresh);
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const pending = await this.prisma.hospitalStaffInvitation.findFirst({
        where: { pendingKey: input.pendingKey },
        select: { id: true },
      });
      if (pending) {
        throw codedRepoError(
          ERROR_CODES.INVITATION_ALREADY_PENDING,
          409,
          'An unexpired invitation for this email and role is already pending. Rotate or revoke it instead of creating a duplicate.',
        );
      }
      throw error;
    }
  }

  async listStaffInvitations(
    hospitalId: string,
    query: StaffInvitationsRepoQuery,
    now: Date,
  ): Promise<PaginatedResult<StaffInvitationRow>> {
    return this.prisma.$transaction(async (tx) => {
      await expireStaleInvitations(tx, hospitalId, now);
      const where = {
        hospitalId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.search
          ? {
              normalizedEmail: {
                contains: query.search.toLowerCase(),
                mode: 'insensitive' as const,
              },
            }
          : {}),
      };
      const [total, rows] = await Promise.all([
        tx.hospitalStaffInvitation.count({ where }),
        tx.hospitalStaffInvitation.findMany({
          where,
          include: invitationInclude,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: query.skip,
          take: query.take,
        }),
      ]);
      return { total, items: rows.map(toStaffInvitationRow) };
    });
  }

  async findStaffInvitationById(
    hospitalId: string,
    invitationId: string,
  ): Promise<StaffInvitationRow | null> {
    const row = await this.prisma.hospitalStaffInvitation.findFirst({
      where: { id: invitationId, hospitalId },
      include: invitationInclude,
    });
    return row ? toStaffInvitationRow(row) : null;
  }

  async rotateStaffInvitation(input: RotateStaffInvitationRepoInput): Promise<StaffInvitationRow> {
    return this.prisma.$transaction(async (tx) => {
      let current = await tx.hospitalStaffInvitation.findFirst({
        where: { id: input.invitationId, hospitalId: input.hospitalId },
      });
      if (!current) throw invitationNotFound();
      await lockInvitationRow(tx, current.id);
      current = await tx.hospitalStaffInvitation.findUniqueOrThrow({ where: { id: current.id } });
      if (current.status === 'PENDING' && current.expiresAt <= input.now) {
        await expireInvitationRow(tx, current.id);
        throw invitationExpired();
      }
      if (current.status !== 'PENDING') throw invitationNotPending(current.status);
      if (current.version !== input.expectedVersion) throw invitationVersionConflict();
      const claimed = await tx.hospitalStaffInvitation.updateMany({
        where: { id: current.id, status: 'PENDING', version: input.expectedVersion },
        data: {
          tokenDigest: bytesOf(input.newTokenDigest),
          tokenVersion: { increment: 1 },
          version: { increment: 1 },
          expiresAt: input.newExpiresAt,
        },
      });
      if (claimed.count !== 1) throw invitationVersionConflict();
      await auditInTx(tx, {
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action: 'hospital.staffInvitation.rotate',
        resourceType: 'staff_invitation',
        resourceId: current.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: `PENDING tokenVersion=${current.tokenVersion}`,
        newState: `PENDING tokenVersion=${current.tokenVersion + 1}`,
      });
      const fresh = await tx.hospitalStaffInvitation.findUniqueOrThrow({
        where: { id: current.id },
        include: invitationInclude,
      });
      return toStaffInvitationRow(fresh);
    });
  }

  async revokeStaffInvitation(input: RevokeStaffInvitationRepoInput): Promise<StaffInvitationRow> {
    return this.prisma.$transaction(async (tx) => {
      let current = await tx.hospitalStaffInvitation.findFirst({
        where: { id: input.invitationId, hospitalId: input.hospitalId },
      });
      if (!current) throw invitationNotFound();
      await lockInvitationRow(tx, current.id);
      current = await tx.hospitalStaffInvitation.findUniqueOrThrow({ where: { id: current.id } });
      if (current.status === 'PENDING' && current.expiresAt <= input.now) {
        await expireInvitationRow(tx, current.id);
        throw invitationExpired();
      }
      if (current.status !== 'PENDING') throw invitationNotPending(current.status);
      if (current.version !== input.expectedVersion) throw invitationVersionConflict();
      const claimed = await tx.hospitalStaffInvitation.updateMany({
        where: { id: current.id, status: 'PENDING', version: input.expectedVersion },
        data: {
          status: 'REVOKED',
          pendingKey: null,
          revokedAt: input.now,
          revokedById: input.actorId,
          version: { increment: 1 },
        },
      });
      if (claimed.count !== 1) throw invitationVersionConflict();
      await auditInTx(tx, {
        actorUserId: input.actorId,
        hospitalId: input.hospitalId,
        action: 'hospital.staffInvitation.revoke',
        resourceType: 'staff_invitation',
        resourceId: current.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: 'PENDING',
        newState: 'REVOKED',
        reason: input.reason,
      });
      const fresh = await tx.hospitalStaffInvitation.findUniqueOrThrow({
        where: { id: current.id },
        include: invitationInclude,
      });
      return toStaffInvitationRow(fresh);
    });
  }

  async previewStaffInvitation(tokenDigest: Buffer) {
    const inv = await this.prisma.hospitalStaffInvitation.findUnique({
      where: { tokenDigest: bytesOf(tokenDigest) },
      include: {
        hospital: { select: { name: true } },
        departments: {
          include: { department: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!inv) throw invitationInvalid();
    if (inv.status === 'EXPIRED' || (inv.status === 'PENDING' && inv.expiresAt <= new Date())) {
      throw invitationExpired();
    }
    if (inv.status !== 'PENDING') throw invitationInvalid();
    return {
      hospitalName: inv.hospital.name,
      invitedRole: inv.role,
      departments: inv.departments.map((d) => ({ id: d.department.id, name: d.department.name })),
      expiresAt: inv.expiresAt,
    };
  }

  async acceptStaffInvitation(input: AcceptStaffInvitationRepoInput) {
    return this.prisma.$transaction(async (tx) => {
      let inv = await tx.hospitalStaffInvitation.findUnique({
        where: { tokenDigest: bytesOf(input.tokenDigest) },
        include: {
          hospital: { select: { id: true, status: true } },
          departments: { include: { department: true } },
        },
      });
      if (!inv) throw invitationInvalid();
      await lockInvitationRow(tx, inv.id);
      inv = await tx.hospitalStaffInvitation.findUniqueOrThrow({
        where: { id: inv.id },
        include: {
          hospital: { select: { id: true, status: true } },
          departments: { include: { department: true } },
        },
      });
      if (inv.status === 'PENDING' && inv.expiresAt <= input.now) {
        await expireInvitationRow(tx, inv.id);
        throw invitationExpired();
      }
      if (inv.status === 'EXPIRED') throw invitationExpired();
      if (inv.status !== 'PENDING') throw invitationInvalid();
      if (input.normalizedVerifiedEmail !== inv.normalizedEmail) {
        throw codedRepoError(
          ERROR_CODES.INVITATION_EMAIL_MISMATCH,
          403,
          'This invitation was issued for a different email address. Sign in with the invited account to accept it.',
        );
      }
      const user = await tx.user.findUnique({ where: { id: input.userId } });
      if (!user) throw invitationInvalid();
      if (user.accountStatus !== 'ACTIVE') {
        throw codedRepoError(
          ERROR_CODES.CONFLICT,
          409,
          'Your account is not active, so this invitation cannot be accepted.',
        );
      }
      assertHospitalAcceptable(inv.hospital.status);
      const inviterMembership = await tx.hospitalMembership.findUnique({
        where: {
          userId_hospitalId: { userId: inv.invitedById, hospitalId: inv.hospitalId },
        },
        select: { role: true, status: true },
      });
      const inviter = await tx.user.findUnique({
        where: { id: inv.invitedById },
        select: { accountStatus: true },
      });
      if (
        !inviter ||
        inviter.accountStatus !== 'ACTIVE' ||
        !inviterMembership ||
        inviterMembership.role !== 'HOSPITAL_ADMIN' ||
        inviterMembership.status !== 'ACTIVE'
      ) {
        throw codedRepoError(
          ERROR_CODES.INVITING_ADMIN_INELIGIBLE,
          409,
          'The administrator who issued this invitation is no longer eligible. Ask a current hospital administrator for a new invitation.',
        );
      }
      const existing = await tx.hospitalMembership.findUnique({
        where: { userId_hospitalId: { userId: input.userId, hospitalId: inv.hospitalId } },
        select: { status: true },
      });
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
      const departments = inv.departments.map((d) => d.department);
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
      const membership = await tx.hospitalMembership.create({
        data: {
          userId: input.userId,
          hospitalId: inv.hospitalId,
          role: inv.role,
          status: 'ACTIVE',
        },
      });
      if (departments.length > 0) {
        await tx.membershipDepartment.createMany({
          data: departments.map((d) => ({
            membershipId: membership.id,
            departmentId: d.id,
            hospitalId: inv.hospitalId,
          })),
        });
      }
      if (inv.role === 'DOCTOR') {
        const existingProfile = await tx.doctorProfile.findUnique({
          where: { userId_hospitalId: { userId: input.userId, hospitalId: inv.hospitalId } },
          select: { id: true },
        });
        if (!existingProfile) {
          await tx.doctorProfile.create({
            data: {
              userId: input.userId,
              hospitalId: inv.hospitalId,
              displayName: user.fullName,
              verificationStatus: 'UNVERIFIED',
            },
          });
        }
      }
      const claimed = await tx.hospitalStaffInvitation.updateMany({
        where: { id: inv.id, status: 'PENDING', tokenDigest: bytesOf(input.tokenDigest) },
        data: {
          status: 'ACCEPTED',
          pendingKey: null,
          acceptedById: input.userId,
          acceptedMembershipId: membership.id,
          acceptedAt: input.now,
          version: { increment: 1 },
        },
      });
      if (claimed.count !== 1) throw invitationNotPending('no longer pending');
      await auditInTx(tx, {
        actorUserId: input.userId,
        hospitalId: inv.hospitalId,
        action: 'hospital.staffInvitation.accept',
        resourceType: 'staff_invitation',
        resourceId: inv.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: 'PENDING',
        newState: 'ACCEPTED',
      });
      return {
        membershipId: membership.id,
        hospitalId: inv.hospitalId,
        role: inv.role,
        status: 'ACTIVE' as const,
      };
    });
  }

  async declineStaffInvitation(input: DeclineStaffInvitationRepoInput) {
    return this.prisma.$transaction(async (tx) => {
      let inv = await tx.hospitalStaffInvitation.findUnique({
        where: { tokenDigest: bytesOf(input.tokenDigest) },
        select: {
          id: true,
          hospitalId: true,
          status: true,
          expiresAt: true,
          normalizedEmail: true,
        },
      });
      if (!inv) throw invitationInvalid();
      await lockInvitationRow(tx, inv.id);
      inv = await tx.hospitalStaffInvitation.findUniqueOrThrow({
        where: { id: inv.id },
        select: {
          id: true,
          hospitalId: true,
          status: true,
          expiresAt: true,
          normalizedEmail: true,
        },
      });
      if (inv.status === 'PENDING' && inv.expiresAt <= input.now) {
        await expireInvitationRow(tx, inv.id);
        throw invitationExpired();
      }
      if (inv.status === 'EXPIRED') throw invitationExpired();
      if (inv.status !== 'PENDING') throw invitationInvalid();
      if (input.normalizedVerifiedEmail !== inv.normalizedEmail) {
        throw codedRepoError(
          ERROR_CODES.INVITATION_EMAIL_MISMATCH,
          403,
          'This invitation was issued for a different email address.',
        );
      }
      const claimed = await tx.hospitalStaffInvitation.updateMany({
        where: { id: inv.id, status: 'PENDING', tokenDigest: bytesOf(input.tokenDigest) },
        data: {
          status: 'DECLINED',
          pendingKey: null,
          declinedAt: input.now,
          version: { increment: 1 },
        },
      });
      if (claimed.count !== 1) throw invitationNotPending('no longer pending');
      await auditInTx(tx, {
        actorUserId: input.userId,
        hospitalId: inv.hospitalId,
        action: 'hospital.staffInvitation.decline',
        resourceType: 'staff_invitation',
        resourceId: inv.id,
        correlationId: input.correlationId,
        outcome: 'SUCCESS',
        previousState: 'PENDING',
        newState: 'DECLINED',
      });
      return { status: 'DECLINED' as const };
    });
  }

  // --- Phase 2.1: hospital onboarding applications ---

  async createApplication(input: {
    applicantId: string;
    fields: ApplicationFields;
    correlationId: string;
  }): Promise<HospitalApplicationRecord> {
    const created = await this.prisma.$transaction(async (tx) => {
      const application = await tx.hospitalApplication.create({
        data: {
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
        },
      });
      await tx.hospitalApplicationEvent.create({
        data: {
          applicationId: application.id,
          previousStatus: null,
          newStatus: 'DRAFT',
          actorId: input.applicantId,
          message: null,
          internalNote: null,
          version: 1,
          correlationId: input.correlationId,
        },
      });
      return application;
    });
    return toApplicationRecord(created);
  }

  async findApplicationById(applicationId: string): Promise<HospitalApplicationRecord | null> {
    const row = await this.prisma.hospitalApplication.findUnique({
      where: { id: applicationId },
    });
    return row ? toApplicationRecord(row) : null;
  }

  async listApplicationsByApplicant(
    applicantId: string,
    query: { skip: number; take: number },
  ): Promise<PaginatedResult<HospitalApplicationRecord>> {
    const where = { applicantId };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.hospitalApplication.count({ where }),
      this.prisma.hospitalApplication.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.take,
      }),
    ]);
    return { total, items: rows.map(toApplicationRecord) };
  }

  async listAdminApplications(
    query: AdminApplicationsQuery,
  ): Promise<PaginatedResult<HospitalApplicationRecord>> {
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.organizationType ? { organizationType: query.organizationType } : {}),
      ...(query.search
        ? {
            OR: [
              { organizationName: { contains: query.search, mode: 'insensitive' as const } },
              { contactEmail: { contains: query.search, mode: 'insensitive' as const } },
              { city: { contains: query.search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
      ...(query.submittedFrom || query.submittedTo
        ? {
            submittedAt: {
              ...(query.submittedFrom ? { gte: query.submittedFrom } : {}),
              ...(query.submittedTo ? { lte: query.submittedTo } : {}),
            },
          }
        : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.hospitalApplication.count({ where }),
      this.prisma.hospitalApplication.findMany({
        where,
        orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
        skip: query.skip,
        take: query.take,
      }),
    ]);
    return { total, items: rows.map(toApplicationRecord) };
  }

  async countApplicationsByStatus(): Promise<ApplicationStatusCounts> {
    const grouped = await this.prisma.hospitalApplication.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    const counts: ApplicationStatusCounts = {
      total: 0,
      draft: 0,
      submitted: 0,
      underReview: 0,
      changesRequested: 0,
      approved: 0,
      rejected: 0,
      withdrawn: 0,
    };
    for (const row of grouped) {
      const n = row._count._all;
      counts.total += n;
      switch (row.status) {
        case 'DRAFT':
          counts.draft = n;
          break;
        case 'SUBMITTED':
          counts.submitted = n;
          break;
        case 'UNDER_REVIEW':
          counts.underReview = n;
          break;
        case 'CHANGES_REQUESTED':
          counts.changesRequested = n;
          break;
        case 'APPROVED':
          counts.approved = n;
          break;
        case 'REJECTED':
          counts.rejected = n;
          break;
        case 'WITHDRAWN':
          counts.withdrawn = n;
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
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.hospitalApplication.findUnique({
        where: { id: input.applicationId },
      });
      if (!current) throw applicationNotFound();
      if (current.status !== 'DRAFT' && current.status !== 'CHANGES_REQUESTED') {
        throw codedRepoError(
          ERROR_CODES.APPLICATION_NOT_EDITABLE,
          409,
          'This application can no longer be edited in its current status.',
        );
      }
      if (current.version !== input.expectedVersion) throw versionConflict();
      const claimed = await tx.hospitalApplication.updateMany({
        where: { id: input.applicationId, version: input.expectedVersion },
        data: { ...input.fields, version: { increment: 1 } },
      });
      if (claimed.count !== 1) throw versionConflict();
      const updated = await tx.hospitalApplication.findUniqueOrThrow({
        where: { id: input.applicationId },
      });
      return toApplicationRecord(updated);
    });
  }

  async transitionApplication(
    input: ApplicationTransitionInput,
  ): Promise<HospitalApplicationRecord> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.hospitalApplication.findUnique({
        where: { id: input.applicationId },
      });
      if (!current) throw applicationNotFound();
      if (current.version !== input.expectedVersion) throw versionConflict();
      if (!canTransitionApplication(current.status, input.toStatus)) {
        throw invalidTransition(current.status, input.toStatus);
      }
      const now = new Date();
      const claimed = await tx.hospitalApplication.updateMany({
        where: {
          id: input.applicationId,
          status: current.status,
          version: input.expectedVersion,
        },
        data: {
          status: input.toStatus,
          version: { increment: 1 },
          ...(input.toStatus === 'SUBMITTED' ? { submittedAt: now } : {}),
          ...(input.reviewerId ? { reviewerId: input.reviewerId, reviewedAt: now } : {}),
        },
      });
      if (claimed.count !== 1) {
        const fresh = await tx.hospitalApplication.findUnique({
          where: { id: input.applicationId },
        });
        if (fresh && fresh.version !== input.expectedVersion) throw versionConflict();
        throw invalidTransition(fresh?.status ?? current.status, input.toStatus);
      }
      const updated = await tx.hospitalApplication.findUniqueOrThrow({
        where: { id: input.applicationId },
      });
      if (input.createRevision) {
        const last = await tx.hospitalApplicationRevision.findFirst({
          where: { applicationId: input.applicationId },
          orderBy: { revisionNumber: 'desc' },
          select: { revisionNumber: true },
        });
        await tx.hospitalApplicationRevision.create({
          data: {
            applicationId: updated.id,
            revisionNumber: (last?.revisionNumber ?? 0) + 1,
            organizationName: updated.organizationName,
            organizationType: updated.organizationType,
            otherTypeDescription: updated.otherTypeDescription,
            contactPersonName: updated.contactPersonName ?? '',
            contactEmail: updated.contactEmail ?? '',
            contactPhone: updated.contactPhone ?? '',
            addressLine1: updated.addressLine1 ?? '',
            addressLine2: updated.addressLine2,
            city: updated.city ?? '',
            stateRegion: updated.stateRegion ?? '',
            postalCode: updated.postalCode ?? '',
            country: updated.country ?? '',
            timeZone: updated.timeZone ?? '',
            website: updated.website,
            registrationReference: updated.registrationReference,
            description: updated.description,
            submittedAt: now,
          },
        });
      }
      await tx.hospitalApplicationEvent.create({
        data: {
          applicationId: input.applicationId,
          previousStatus: current.status,
          newStatus: input.toStatus,
          actorId: input.actorId,
          message: input.message ?? null,
          internalNote: input.internalNote ?? null,
          version: input.expectedVersion + 1,
          correlationId: input.correlationId,
        },
      });
      if (input.auditAction) {
        await tx.auditLog.create({
          data: {
            actorUserId: input.actorId,
            hospitalId: updated.createdHospitalId,
            action: input.auditAction,
            resourceType: 'hospital_application',
            resourceId: input.applicationId,
            correlationId: input.correlationId,
            outcome: 'SUCCESS',
            previousState: current.status,
            newState: input.toStatus,
            reason: input.message ? input.message.slice(0, 500) : null,
          },
        });
      }
      return toApplicationRecord(updated);
    });
  }

  async approveApplication(input: ApproveApplicationInput): Promise<ApproveApplicationResult> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.hospitalApplication.findUnique({
        where: { id: input.applicationId },
      });
      if (!current) throw applicationNotFound();

      // Idempotent replay: already-approved returns the existing result.
      if (current.status === 'APPROVED' && current.createdHospitalId) {
        const hospital = await tx.hospital.findUniqueOrThrow({
          where: { id: current.createdHospitalId },
        });
        return {
          application: toApplicationRecord(current),
          hospital: toHospitalRecord(hospital),
          alreadyApproved: true,
        };
      }
      if (current.status !== 'UNDER_REVIEW') {
        throw invalidTransition(current.status, 'APPROVED');
      }
      if (current.version !== input.expectedVersion) throw versionConflict();

      const applicant = await tx.user.findUnique({
        where: { id: current.applicantId },
      });
      if (!applicant || applicant.accountStatus !== 'ACTIVE') {
        throw codedRepoError(
          ERROR_CODES.ACCOUNT_INACTIVE,
          409,
          'The applicant account is not active and cannot be granted a hospital administrator membership.',
        );
      }

      if (current.registrationReference) {
        const duplicate = await tx.hospital.findFirst({
          where: { registrationReference: current.registrationReference },
          select: { id: true },
        });
        if (duplicate) {
          throw codedRepoError(
            ERROR_CODES.HOSPITAL_DUPLICATE_CONFLICT,
            409,
            'An organization with this registration reference already exists on the platform.',
          );
        }
      }

      // Atomic claim: exactly one concurrent approver can win this update.
      const now = new Date();
      const claim = await tx.hospitalApplication.updateMany({
        where: {
          id: input.applicationId,
          status: 'UNDER_REVIEW',
          version: input.expectedVersion,
        },
        data: {
          status: 'APPROVED',
          version: { increment: 1 },
          reviewedAt: now,
          reviewerId: input.reviewerId,
        },
      });
      if (claim.count !== 1) {
        const fresh = await tx.hospitalApplication.findUnique({
          where: { id: input.applicationId },
        });
        if (fresh?.status === 'APPROVED' && fresh.createdHospitalId) {
          const hospital = await tx.hospital.findUniqueOrThrow({
            where: { id: fresh.createdHospitalId },
          });
          return {
            application: toApplicationRecord(fresh),
            hospital: toHospitalRecord(hospital),
            alreadyApproved: true,
          };
        }
        if (fresh && fresh.version !== input.expectedVersion) throw versionConflict();
        throw invalidTransition(fresh?.status ?? 'UNKNOWN', 'APPROVED');
      }

      let slug: string | null = null;
      for (const candidate of slugCandidates(current.organizationName)) {
        const existing = await tx.hospital.findUnique({
          where: { slug: candidate },
          select: { id: true },
        });
        if (!existing) {
          slug = candidate;
          break;
        }
      }
      slug ??= `${slugCandidates(current.organizationName)[0]}-${Date.now().toString(36)}`;

      const hospital = await tx.hospital.create({
        data: {
          name: current.organizationName,
          slug,
          contactEmail: current.contactEmail ?? applicant.email,
          contactPhone: current.contactPhone,
          address: composeAddress(current),
          timeZone: current.timeZone ?? 'UTC',
          status: 'ACTIVE',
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
        },
      });

      await tx.hospitalMembership.create({
        data: {
          userId: current.applicantId,
          hospitalId: hospital.id,
          role: 'HOSPITAL_ADMIN',
          status: 'ACTIVE',
        },
      });

      const approved = await tx.hospitalApplication.update({
        where: { id: input.applicationId },
        data: { createdHospitalId: hospital.id },
      });

      await tx.hospitalApplicationEvent.create({
        data: {
          applicationId: input.applicationId,
          previousStatus: 'UNDER_REVIEW',
          newStatus: 'APPROVED',
          actorId: input.reviewerId,
          message: null,
          internalNote: input.internalNote ?? null,
          version: input.expectedVersion + 1,
          correlationId: input.correlationId,
        },
      });

      await tx.hospitalLifecycleEvent.create({
        data: {
          hospitalId: hospital.id,
          previousStatus: 'ONBOARDING',
          newStatus: 'ACTIVE',
          actorId: input.reviewerId,
          reason: 'Initial provisioning from approved hospital onboarding application.',
          correlationId: input.correlationId,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: input.reviewerId,
          hospitalId: hospital.id,
          action: 'hospital.application.approve',
          resourceType: 'hospital_application',
          resourceId: input.applicationId,
          correlationId: input.correlationId,
          outcome: 'SUCCESS',
          previousState: 'UNDER_REVIEW',
          newState: 'ACTIVE',
          reason:
            'Onboarding application approved; hospital and initial administrator provisioned.',
        },
      });

      return {
        application: toApplicationRecord(approved),
        hospital: toHospitalRecord(hospital),
        alreadyApproved: false,
      };
    });
  }

  async listApplicationEvents(applicationId: string): Promise<HospitalApplicationEventRecord[]> {
    const rows = await this.prisma.hospitalApplicationEvent.findMany({
      where: { applicationId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toApplicationEventRecord);
  }

  async listApplicationRevisions(
    applicationId: string,
  ): Promise<HospitalApplicationRevisionRecord[]> {
    const rows = await this.prisma.hospitalApplicationRevision.findMany({
      where: { applicationId },
      orderBy: { revisionNumber: 'asc' },
    });
    return rows.map(toApplicationRevisionRecord);
  }

  // --- Phase 2.1: hospital lifecycle ---

  async transitionHospitalLifecycle(
    input: HospitalLifecycleTransitionInput,
  ): Promise<HospitalRecord> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.hospital.findUnique({
        where: { id: input.hospitalId },
      });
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
        const eligibleAdmin = await tx.hospitalMembership.findFirst({
          where: {
            hospitalId: input.hospitalId,
            role: 'HOSPITAL_ADMIN',
            status: 'ACTIVE',
            user: { accountStatus: 'ACTIVE' },
          },
          select: { id: true },
        });
        if (!eligibleAdmin) {
          throw codedRepoError(
            ERROR_CODES.HOSPITAL_ADMIN_REQUIRED,
            409,
            'No eligible active hospital administrator exists, so this organization cannot be reactivated.',
          );
        }
      }
      const now = new Date();
      const claimed = await tx.hospital.updateMany({
        where: { id: input.hospitalId, lifecycleVersion: input.expectedVersion },
        data: {
          status: input.targetStatus,
          lifecycleVersion: { increment: 1 },
          statusChangedAt: now,
          statusChangedById: input.actorId,
        },
      });
      if (claimed.count !== 1) {
        const fresh = await tx.hospital.findUnique({
          where: { id: input.hospitalId },
        });
        if (fresh && fresh.lifecycleVersion !== input.expectedVersion) {
          throw codedRepoError(
            ERROR_CODES.HOSPITAL_VERSION_CONFLICT,
            409,
            'This hospital changed since you loaded it. Reload and try again.',
          );
        }
        throw codedRepoError(
          ERROR_CODES.INVALID_HOSPITAL_TRANSITION,
          409,
          `Hospital cannot move from ${fresh?.status ?? 'UNKNOWN'} to ${input.targetStatus}.`,
        );
      }
      await tx.hospitalLifecycleEvent.create({
        data: {
          hospitalId: input.hospitalId,
          previousStatus: current.status,
          newStatus: input.targetStatus,
          actorId: input.actorId,
          reason: input.reason,
          correlationId: input.correlationId,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: input.actorId,
          hospitalId: input.hospitalId,
          action: 'hospital.lifecycle.transition',
          resourceType: 'hospital',
          resourceId: input.hospitalId,
          correlationId: input.correlationId,
          outcome: 'SUCCESS',
          previousState: current.status,
          newState: input.targetStatus,
          reason: input.reason.slice(0, 500),
        },
      });
      const updated = await tx.hospital.findUniqueOrThrow({
        where: { id: input.hospitalId },
      });
      return toHospitalRecord(updated);
    });
  }

  async listLifecycleEvents(
    hospitalId: string,
    query: { skip: number; take: number },
  ): Promise<PaginatedResult<HospitalLifecycleEventRecord>> {
    const where = { hospitalId };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.hospitalLifecycleEvent.count({ where }),
      this.prisma.hospitalLifecycleEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.take,
      }),
    ]);
    return { total, items: rows.map((r) => toLifecycleEventRecord(r)) };
  }

  async listAllLifecycleEvents(query: {
    skip: number;
    take: number;
  }): Promise<PaginatedResult<HospitalLifecycleEventRecord>> {
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.hospitalLifecycleEvent.count(),
      this.prisma.hospitalLifecycleEvent.findMany({
        include: { hospital: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.take,
      }),
    ]);
    return { total, items: rows.map((r) => toLifecycleEventRecord(r)) };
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
  organizationType: HospitalRecord['organizationType'];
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
    organizationType: row.organizationType,
    otherTypeDescription: row.otherTypeDescription,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    city: row.city,
    stateRegion: row.stateRegion,
    postalCode: row.postalCode,
    country: row.country,
    website: row.website,
    registrationReference: row.registrationReference,
    description: row.description,
    onboardingSource: row.onboardingSource,
    approvedAt: row.approvedAt,
    approvedById: row.approvedById,
    statusChangedAt: row.statusChangedAt,
    statusChangedById: row.statusChangedById,
    lifecycleVersion: row.lifecycleVersion,
  };
}

type ApplicationRow = Omit<
  HospitalApplicationRecord,
  'organizationType' | 'status' | 'submittedAt' | 'reviewedAt'
> & {
  organizationType: HospitalApplicationRecord['organizationType'];
  status: HospitalApplicationStatus;
  submittedAt: Date | null;
  reviewedAt: Date | null;
};
function toApplicationRecord(row: ApplicationRow): HospitalApplicationRecord {
  return { ...row };
}

function toApplicationEventRecord(
  row: HospitalApplicationEventRecord,
): HospitalApplicationEventRecord {
  return { ...row };
}

function toApplicationRevisionRecord(
  row: HospitalApplicationRevisionRecord,
): HospitalApplicationRevisionRecord {
  return { ...row };
}

function toLifecycleEventRecord(
  row: HospitalLifecycleEventRecord & { hospital?: { name: string } },
): HospitalLifecycleEventRecord {
  const hospitalName = row.hospitalName ?? row.hospital?.name;
  return {
    id: row.id,
    hospitalId: row.hospitalId,
    ...(hospitalName ? { hospitalName } : {}),
    previousStatus: row.previousStatus,
    newStatus: row.newStatus,
    actorId: row.actorId,
    reason: row.reason,
    correlationId: row.correlationId,
    createdAt: row.createdAt,
  };
}

/** Composed single-line address preserved for Phase 1 profile compatibility. */
function composeAddress(app: HospitalApplicationRecord): string {
  return [
    app.addressLine1,
    app.addressLine2,
    app.city,
    app.stateRegion,
    app.postalCode,
    app.country,
  ]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(', ');
}

function applicationNotFound(): Error {
  return codedRepoError(
    ERROR_CODES.APPLICATION_NOT_FOUND,
    404,
    'Hospital application was not found.',
  );
}

function versionConflict(): Error {
  return codedRepoError(
    ERROR_CODES.APPLICATION_VERSION_CONFLICT,
    409,
    'This application changed since you loaded it. Reload and try again.',
  );
}

function invalidTransition(from: string, to: string): Error {
  return codedRepoError(
    ERROR_CODES.INVALID_APPLICATION_TRANSITION,
    409,
    `Application cannot move from ${from} to ${to}.`,
  );
}

type MembershipRow = {
  id: string;
  userId: string;
  hospitalId: string;
  role: MembershipRole;
  status: MembershipRecord['status'];
  createdAt: Date;
  updatedAt: Date;
  lifecycleVersion: number;
  suspendedAt: Date | null;
  suspendedById: string | null;
  revokedAt: Date | null;
  revokedById: string | null;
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
    lifecycleVersion: row.lifecycleVersion,
    suspendedAt: row.suspendedAt,
    suspendedById: row.suspendedById,
    revokedAt: row.revokedAt,
    revokedById: row.revokedById,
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

// ---------------------------------------------------------------------------
// Phase 2.2 helpers (Prisma adapter internals)
// ---------------------------------------------------------------------------

const staffInclude = {
  user: true,
  departments: {
    include: { department: { select: { id: true, name: true, status: true } } },
    orderBy: { createdAt: 'asc' as const },
  },
} satisfies Prisma.HospitalMembershipInclude;

const departmentCountInclude = {
  _count: {
    select: {
      memberships: {
        where: { membership: { status: { in: ['ACTIVE', 'SUSPENDED'] as const } } },
      },
    },
  },
} satisfies Prisma.DepartmentInclude;

const invitationInclude = {
  departments: {
    include: { department: { select: { id: true, name: true, status: true } } },
    orderBy: { createdAt: 'asc' as const },
  },
} satisfies Prisma.HospitalStaffInvitationInclude;

type StaffRowWithRelations = Prisma.HospitalMembershipGetPayload<{ include: typeof staffInclude }>;
type DepartmentRowWithCount = Prisma.DepartmentGetPayload<{
  include: typeof departmentCountInclude;
}>;
type InvitationRowWithRelations = Prisma.HospitalStaffInvitationGetPayload<{
  include: typeof invitationInclude;
}>;

function toStaffRow(
  row: StaffRowWithRelations,
  verification: Map<string, DoctorProfileRecord['verificationStatus']>,
): StaffRow {
  return {
    ...toMembershipRecord(row),
    user: toUserRecord(row.user),
    departments: row.departments.map((d) => ({
      id: d.department.id,
      name: d.department.name,
      status: d.department.status,
    })),
    verificationStatus: row.role === 'DOCTOR' ? (verification.get(row.userId) ?? null) : null,
  };
}

function toDepartmentRow(row: DepartmentRowWithCount): DepartmentRow {
  const { _count, ...department } = row;
  return { ...toDepartmentRecord(department), staffCount: _count.memberships };
}

function toStaffInvitationRow(row: InvitationRowWithRelations): StaffInvitationRow {
  return {
    ...toInvitationRecord(row),
    departments: row.departments.map((d) => ({
      id: d.department.id,
      name: d.department.name,
      status: d.department.status,
    })),
  };
}

function toInvitationRecord(row: InvitationRowWithRelations): StaffInvitationRecord {
  return {
    id: row.id,
    hospitalId: row.hospitalId,
    invitedEmail: row.invitedEmail,
    normalizedEmail: row.normalizedEmail,
    role: row.role,
    status: row.status,
    tokenDigest: Buffer.from(row.tokenDigest),
    pendingKey: row.pendingKey,
    tokenVersion: row.tokenVersion,
    version: row.version,
    expiresAt: row.expiresAt,
    invitedById: row.invitedById,
    acceptedById: row.acceptedById,
    acceptedMembershipId: row.acceptedMembershipId,
    acceptedAt: row.acceptedAt,
    declinedAt: row.declinedAt,
    revokedAt: row.revokedAt,
    revokedById: row.revokedById,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Prisma Bytes wants a concrete ArrayBuffer-backed view. */
function bytesOf(value: Buffer): Uint8Array<ArrayBuffer> {
  return new Uint8Array(value);
}

/**
 * Maps a department unique-index violation (P2002) to the stable
 * name/code conflict codes by re-checking committed state (the losing
 * transaction has rolled back, so the winner row is visible). Returns
 * null when neither normalized value explains the violation.
 */
async function departmentUniqueViolationError(
  client: PrismaClient,
  hospitalId: string,
  normalizedName: string | null | undefined,
  normalizedCode: string | null | undefined,
  excludeDepartmentId?: string,
): Promise<Error | null> {
  if (normalizedName) {
    const clash = await client.department.findFirst({
      where: {
        hospitalId,
        normalizedName,
        ...(excludeDepartmentId ? { id: { not: excludeDepartmentId } } : {}),
      },
      select: { id: true },
    });
    if (clash) {
      return codedRepoError(
        ERROR_CODES.DEPARTMENT_NAME_CONFLICT,
        409,
        'A department with this name already exists in this hospital.',
      );
    }
  }
  if (normalizedCode) {
    const clash = await client.department.findFirst({
      where: {
        hospitalId,
        normalizedCode,
        ...(excludeDepartmentId ? { id: { not: excludeDepartmentId } } : {}),
      },
      select: { id: true },
    });
    if (clash) {
      return codedRepoError(
        ERROR_CODES.DEPARTMENT_CODE_CONFLICT,
        409,
        'A department with this code already exists in this hospital.',
      );
    }
  }
  return null;
}

async function auditInTx(
  tx: Prisma.TransactionClient,
  entry: {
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
  },
): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorUserId: entry.actorUserId,
      hospitalId: entry.hospitalId,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      correlationId: entry.correlationId,
      outcome: entry.outcome,
      previousState: entry.previousState ?? null,
      newState: entry.newState ?? null,
      reason: entry.reason ?? null,
    },
  });
}

function departmentNotFound() {
  return codedRepoError(
    ERROR_CODES.DEPARTMENT_NOT_FOUND,
    404,
    'Department was not found in this hospital.',
  );
}
function departmentVersionConflict() {
  return codedRepoError(
    ERROR_CODES.DEPARTMENT_VERSION_CONFLICT,
    409,
    'This department changed since you loaded it. Refresh and try again.',
  );
}
function membershipNotFound() {
  return codedRepoError(
    ERROR_CODES.MEMBERSHIP_NOT_FOUND,
    404,
    'Staff membership was not found in this hospital.',
  );
}
function membershipVersionConflict() {
  return codedRepoError(
    ERROR_CODES.MEMBERSHIP_VERSION_CONFLICT,
    409,
    'This membership changed since you loaded it. Refresh and try again.',
  );
}
function invitationNotFound() {
  return codedRepoError(
    ERROR_CODES.INVITATION_NOT_FOUND,
    404,
    'Staff invitation was not found in this hospital.',
  );
}
function invitationInvalid() {
  return codedRepoError(
    ERROR_CODES.INVITATION_INVALID,
    404,
    'This invitation link is invalid or has already been used.',
  );
}
function invitationExpired() {
  return codedRepoError(
    ERROR_CODES.INVITATION_EXPIRED,
    409,
    'This invitation has expired. Ask a hospital administrator for a new invitation.',
  );
}
function invitationNotPending(status: string) {
  return codedRepoError(
    ERROR_CODES.INVITATION_NOT_PENDING,
    409,
    `This invitation is ${status} and can no longer be used.`,
  );
}
function invitationVersionConflict() {
  return codedRepoError(
    ERROR_CODES.INVITATION_VERSION_CONFLICT,
    409,
    'This invitation changed since you loaded it. Refresh and try again.',
  );
}

function assertStaffManageable(
  membership: { role: MembershipRole; userId: string },
  actorId: string,
): void {
  if (membership.role === 'HOSPITAL_ADMIN' || membership.userId === actorId) {
    throw codedRepoError(
      ERROR_CODES.STAFF_ROLE_NOT_MANAGEABLE,
      403,
      'Hospital administrator memberships cannot be modified through staff management.',
    );
  }
}

async function expireStaleInvitations(
  tx: Prisma.TransactionClient,
  hospitalId: string,
  now: Date,
): Promise<void> {
  await tx.hospitalStaffInvitation.updateMany({
    where: { hospitalId, status: 'PENDING', expiresAt: { lte: now } },
    data: { status: 'EXPIRED', pendingKey: null, version: { increment: 1 } },
  });
}

async function expireInvitationRow(
  tx: Prisma.TransactionClient,
  invitationId: string,
): Promise<void> {
  await tx.hospitalStaffInvitation.updateMany({
    where: { id: invitationId, status: 'PENDING' },
    data: { status: 'EXPIRED', pendingKey: null, version: { increment: 1 } },
  });
}

async function assertHospitalInvitationable(
  tx: Prisma.TransactionClient,
  hospitalId: string,
): Promise<void> {
  const hospital = await tx.hospital.findUnique({
    where: { id: hospitalId },
    select: { status: true },
  });
  if (!hospital) throw codedRepoError(ERROR_CODES.NOT_FOUND, 404, 'Hospital was not found.');
  assertHospitalAcceptable(hospital.status);
}

function assertHospitalAcceptable(status: string): void {
  if (status === 'SUSPENDED') {
    throw codedRepoError(
      ERROR_CODES.HOSPITAL_SUSPENDED,
      403,
      'This organization is suspended and cannot accept staff invitations right now.',
    );
  }
  if (status === 'DISABLED') {
    throw codedRepoError(
      ERROR_CODES.HOSPITAL_DISABLED,
      403,
      'This organization has been disabled and cannot accept staff invitations.',
    );
  }
}

async function validateInvitationDepartments(
  tx: Prisma.TransactionClient,
  hospitalId: string,
  role: MembershipRole,
  departmentIds: string[],
): Promise<void> {
  const unique = [...new Set(departmentIds)];
  if (role === 'DOCTOR' && unique.length === 0) {
    throw codedRepoError(
      ERROR_CODES.VALIDATION_FAILED,
      400,
      'A doctor invitation must include at least one department.',
    );
  }
  if (unique.length === 0) return;
  for (const departmentId of [...unique].sort()) {
    await lockDepartmentRow(tx, departmentId);
  }
  const departments = await tx.department.findMany({
    where: { id: { in: unique }, hospitalId },
    select: { id: true, status: true },
  });
  if (departments.length !== unique.length) {
    throw codedRepoError(
      ERROR_CODES.CROSS_TENANT_ASSIGNMENT,
      409,
      'One or more departments do not belong to this hospital.',
    );
  }
  if (departments.some((d) => d.status === 'ARCHIVED')) {
    throw codedRepoError(
      ERROR_CODES.DEPARTMENT_ARCHIVED,
      409,
      'Archived departments cannot be added to invitations. Restore the department first.',
    );
  }
}

export type { MembershipWithHospital };
