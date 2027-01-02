import type { PrismaClient } from '@prisma/client';
import {
  canTransitionApplication,
  canTransitionHospitalLifecycle,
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
import { codedRepoError } from '../utils/errors.js';
import { slugCandidates } from '../utils/slug.js';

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
