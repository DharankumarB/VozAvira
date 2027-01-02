import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { PrismaVozAviraRepository } from '../../src/repositories/prismaRepository.js';
import { DepartmentService } from '../../src/services/departmentService.js';
import { StaffService } from '../../src/services/staffService.js';
import { StaffInvitationService } from '../../src/services/staffInvitationService.js';
import { createLogger } from '../../src/utils/logger.js';
import type { AuthenticatedUser } from '../../src/middleware/authenticate.js';
import {
  MIGRATION_PHASE1,
  MIGRATION_PHASE21,
  MIGRATION_PHASE212,
  MIGRATION_PHASE22,
  applyMigration,
  clearInjectedFailure,
  createTestDatabase,
  dropTestDatabase,
  freshDatabaseName,
  injectFailure,
  requireTestDatabaseUrl,
  uniqueSuffix,
} from './pgPhase21Utils.js';

/**
 * Phase 2.2 — real-PostgreSQL rollback acceptance suite.
 *
 * Runs the PRODUCTION services against the PRODUCTION Prisma repository on
 * a real PostgreSQL database created for this suite (and dropped after).
 * Deterministic trigger failures at each write step prove that sensitive
 * Phase 2.2 mutations (invitation acceptance, membership lifecycle,
 * department assignment/archive, invitation create/revoke) are atomic:
 * business rows, join rows and the audit row commit together or not at
 * all. Requires TEST_DATABASE_URL (fail-closed); executed by the CI
 * `database` job (test:db:prisma).
 */
const baseUrl = requireTestDatabaseUrl();
const DB_NAME = freshDatabaseName('voz22_rollback');

let prisma: PrismaClient;
let departments: DepartmentService;
let staff: StaffService;
let invitations: StaffInvitationService;

function adminActor(userId: string): AuthenticatedUser {
  return { userId } as unknown as AuthenticatedUser;
}

function inviteeActor(userId: string, email: string): AuthenticatedUser {
  return {
    userId,
    identity: {
      firebaseUid: `uid-${userId}`,
      email,
      emailVerified: true,
      fullName: 'Invitee',
      profileImageUrl: null,
      preferredLanguage: null,
    },
  } as unknown as AuthenticatedUser;
}

interface HospitalFixture {
  hospitalId: string;
  adminId: string;
  admin: AuthenticatedUser;
}

async function seedHospital(): Promise<HospitalFixture> {
  const suffix = uniqueSuffix();
  const admin = await prisma.user.create({
    data: {
      firebaseUid: `uid-admin-${suffix}`,
      email: `admin-${suffix}@example.test`,
      fullName: 'Phase22 Admin',
      accountStatus: 'ACTIVE',
    },
    select: { id: true },
  });
  const hospital = await prisma.hospital.create({
    data: {
      name: `Phase22 Hospital ${suffix}`,
      slug: `phase22-hospital-${suffix}`,
      contactEmail: `contact-${suffix}@example.test`,
      status: 'ACTIVE',
    },
    select: { id: true },
  });
  await prisma.hospitalMembership.create({
    data: { userId: admin.id, hospitalId: hospital.id, role: 'HOSPITAL_ADMIN', status: 'ACTIVE' },
  });
  return { hospitalId: hospital.id, adminId: admin.id, admin: adminActor(admin.id) };
}

async function seedDepartment(fixture: HospitalFixture, name?: string): Promise<string> {
  const suffix = uniqueSuffix();
  const created = await departments.create(
    fixture.admin,
    fixture.hospitalId,
    { name: name ?? `Dept ${suffix}` },
    `corr-seed-dept-${suffix}`,
  );
  return created.id;
}

async function seedMembership(
  fixture: HospitalFixture,
  role: 'DOCTOR' | 'RECEPTIONIST',
): Promise<{ userId: string; membershipId: string }> {
  const suffix = uniqueSuffix();
  const user = await prisma.user.create({
    data: {
      firebaseUid: `uid-staff-${suffix}`,
      email: `staff-${suffix}@example.test`,
      fullName: 'Phase22 Staff',
      accountStatus: 'ACTIVE',
    },
    select: { id: true },
  });
  const membership = await prisma.hospitalMembership.create({
    data: { userId: user.id, hospitalId: fixture.hospitalId, role, status: 'ACTIVE' },
    select: { id: true },
  });
  return { userId: user.id, membershipId: membership.id };
}

async function seedInvitee(email: string): Promise<{ id: string }> {
  return prisma.user.create({
    data: {
      firebaseUid: `uid-invitee-${uniqueSuffix()}`,
      email,
      fullName: 'Phase22 Invitee',
      accountStatus: 'ACTIVE',
    },
    select: { id: true },
  });
}

function tokenFromPath(invitationPath: string): string {
  const fragment = invitationPath.split('#token=')[1];
  if (!fragment) throw new Error(`Invitation path has no fragment token: ${invitationPath}`);
  return fragment;
}

const REASON = 'Documented reason for rollback acceptance test.';

beforeAll(async () => {
  prisma = await createTestDatabase(baseUrl, DB_NAME);
  await applyMigration(prisma, MIGRATION_PHASE1);
  await applyMigration(prisma, MIGRATION_PHASE21);
  await applyMigration(prisma, MIGRATION_PHASE212);
  await applyMigration(prisma, MIGRATION_PHASE22);
  const repo = new PrismaVozAviraRepository(prisma);
  const logger = createLogger('silent');
  departments = new DepartmentService(repo, logger);
  staff = new StaffService(repo, logger);
  invitations = new StaffInvitationService(repo, logger, 72 * 3_600_000);
}, 180_000);

afterEach(async () => {
  for (const table of [
    'AuditLog',
    'HospitalMembership',
    'DoctorProfile',
    'MembershipDepartment',
    'HospitalStaffInvitation',
    'InvitationDepartment',
    'Department',
  ]) {
    await clearInjectedFailure(prisma, table).catch(() => undefined);
  }
});

afterAll(async () => {
  await prisma
    ?.$executeRawUnsafe('DROP FUNCTION IF EXISTS public.zz_phase212_fail()')
    .catch(() => undefined);
  await prisma?.$disconnect();
  await dropTestDatabase(baseUrl, DB_NAME);
}, 60_000);

describe('real PostgreSQL Phase 2.2 transactional rollback', () => {
  it('positive control: acceptance commits membership + profile + joins + audit atomically', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const email = `doctor-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);

    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'DOCTOR', departmentIds: [departmentId] },
      'corr-accept-ok',
    );
    const result = await invitations.accept(
      inviteeActor(invitee.id, email),
      tokenFromPath(created.invitationPath),
      'corr-accept-ok-2',
    );

    expect(result.status).toBe('ACTIVE');
    expect(result.role).toBe('DOCTOR');
    const membership = await prisma.hospitalMembership.findUniqueOrThrow({
      where: { id: result.membershipId },
    });
    expect(membership.status).toBe('ACTIVE');
    expect(membership.lifecycleVersion).toBe(1);
    const profile = await prisma.doctorProfile.findUniqueOrThrow({
      where: { userId_hospitalId: { userId: invitee.id, hospitalId: fixture.hospitalId } },
    });
    // Membership activation must never be confused with credential verification.
    expect(profile.verificationStatus).toBe('UNVERIFIED');
    expect(
      await prisma.membershipDepartment.count({ where: { membershipId: result.membershipId } }),
    ).toBe(1);
    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    expect(invitation.status).toBe('ACCEPTED');
    expect(invitation.pendingKey).toBeNull();
    expect(invitation.acceptedMembershipId).toBe(result.membershipId);
    expect(
      await prisma.auditLog.count({
        where: { action: 'hospital.staffInvitation.accept', resourceId: created.invitation.id },
      }),
    ).toBe(1);
  });

  it('accept rolls back fully when the audit insert fails (membership, profile, joins, claim)', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const email = `doctor-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'DOCTOR', departmentIds: [departmentId] },
      'corr-accept-audit-fail',
    );

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      invitations.accept(
        inviteeActor(invitee.id, email),
        tokenFromPath(created.invitationPath),
        'corr-accept-audit-fail-2',
      ),
    ).rejects.toBeTruthy();

    expect(
      await prisma.hospitalMembership.count({
        where: { userId: invitee.id, hospitalId: fixture.hospitalId },
      }),
    ).toBe(0);
    expect(
      await prisma.doctorProfile.count({
        where: { userId: invitee.id, hospitalId: fixture.hospitalId },
      }),
    ).toBe(0);
    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    expect(invitation.status).toBe('PENDING');
    expect(invitation.pendingKey).not.toBeNull();
    expect(invitation.acceptedMembershipId).toBeNull();
    expect(await prisma.membershipDepartment.count({ where: { departmentId } })).toBe(0);
  });

  it('accept rolls back fully when the membership insert fails (invitation stays usable)', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const email = `doctor-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'DOCTOR', departmentIds: [departmentId] },
      'corr-accept-member-fail',
    );

    await injectFailure(prisma, { table: 'HospitalMembership', event: 'INSERT' });
    await expect(
      invitations.accept(
        inviteeActor(invitee.id, email),
        tokenFromPath(created.invitationPath),
        'corr-accept-member-fail-2',
      ),
    ).rejects.toBeTruthy();

    expect(
      await prisma.doctorProfile.count({
        where: { userId: invitee.id, hospitalId: fixture.hospitalId },
      }),
    ).toBe(0);
    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    expect(invitation.status).toBe('PENDING');
    expect(invitation.pendingKey).not.toBeNull();
  });

  it('suspend rolls back when the audit insert fails (status and version unchanged)', async () => {
    const fixture = await seedHospital();
    const { membershipId } = await seedMembership(fixture, 'RECEPTIONIST');

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      staff.suspend(
        fixture.admin,
        fixture.hospitalId,
        membershipId,
        {
          expectedVersion: 1,
          reason: REASON,
        },
        'corr-suspend-fail',
      ),
    ).rejects.toBeTruthy();

    const membership = await prisma.hospitalMembership.findUniqueOrThrow({
      where: { id: membershipId },
    });
    expect(membership.status).toBe('ACTIVE');
    expect(membership.lifecycleVersion).toBe(1);
    expect(membership.suspendedAt).toBeNull();
  });

  it('department assignment rolls back when the audit insert fails (prior joins intact)', async () => {
    const fixture = await seedHospital();
    const deptA = await seedDepartment(fixture);
    const deptB = await seedDepartment(fixture);
    const { membershipId } = await seedMembership(fixture, 'RECEPTIONIST');
    await prisma.membershipDepartment.create({
      data: { membershipId, departmentId: deptA, hospitalId: fixture.hospitalId },
    });

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      staff.assignDepartments(
        fixture.admin,
        fixture.hospitalId,
        membershipId,
        { departmentIds: [deptB], expectedVersion: 1 },
        'corr-assign-fail',
      ),
    ).rejects.toBeTruthy();

    const joins = await prisma.membershipDepartment.findMany({
      where: { membershipId },
      select: { departmentId: true },
    });
    expect(joins.map((j) => j.departmentId)).toEqual([deptA]);
    const membership = await prisma.hospitalMembership.findUniqueOrThrow({
      where: { id: membershipId },
    });
    expect(membership.lifecycleVersion).toBe(1);
  });

  it('archive rolls back when the audit insert fails (department stays ACTIVE)', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      departments.archive(
        fixture.admin,
        fixture.hospitalId,
        departmentId,
        { expectedVersion: 1, reason: REASON },
        'corr-archive-fail',
      ),
    ).rejects.toBeTruthy();

    const department = await prisma.department.findUniqueOrThrow({ where: { id: departmentId } });
    expect(department.status).toBe('ACTIVE');
    expect(department.version).toBe(1);
    expect(department.archivedAt).toBeNull();
  });

  it('restore rolls back when the audit insert fails (department stays ARCHIVED)', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const archived = await departments.archive(
      fixture.admin,
      fixture.hospitalId,
      departmentId,
      { expectedVersion: 1, reason: REASON },
      'corr-restore-seed-archive',
    );
    expect(archived.status).toBe('ARCHIVED');
    expect(archived.version).toBe(2);

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      departments.restore(
        fixture.admin,
        fixture.hospitalId,
        departmentId,
        { expectedVersion: 2, reason: REASON },
        'corr-restore-fail',
      ),
    ).rejects.toBeTruthy();

    const department = await prisma.department.findUniqueOrThrow({ where: { id: departmentId } });
    expect(department.status).toBe('ARCHIVED');
    expect(department.version).toBe(2);
    expect(department.archivedAt).not.toBeNull();
  });

  it('invitation creation rolls back when the audit insert fails (no pendingKey residue)', async () => {
    const fixture = await seedHospital();
    const email = `reception-${uniqueSuffix()}@example.test`;

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      invitations.create(
        fixture.admin,
        fixture.hospitalId,
        { email, role: 'RECEPTIONIST', departmentIds: [] },
        'corr-invite-fail',
      ),
    ).rejects.toBeTruthy();
    await clearInjectedFailure(prisma, 'AuditLog');

    expect(
      await prisma.hospitalStaffInvitation.count({
        where: { hospitalId: fixture.hospitalId, normalizedEmail: email },
      }),
    ).toBe(0);

    // The pendingKey was released with the rollback: creation now succeeds.
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'RECEPTIONIST', departmentIds: [] },
      'corr-invite-ok-after-fail',
    );
    expect(created.invitation.status).toBe('PENDING');
  });

  it('invitation revoke rolls back when the audit insert fails (invitation stays PENDING)', async () => {
    const fixture = await seedHospital();
    const email = `reception-${uniqueSuffix()}@example.test`;
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'RECEPTIONIST', departmentIds: [] },
      'corr-revoke-seed',
    );

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      invitations.revoke(
        fixture.admin,
        fixture.hospitalId,
        created.invitation.id,
        { expectedVersion: created.invitation.version, reason: REASON },
        'corr-revoke-fail',
      ),
    ).rejects.toBeTruthy();

    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    expect(invitation.status).toBe('PENDING');
    expect(invitation.pendingKey).not.toBeNull();
    expect(invitation.version).toBe(created.invitation.version);
  });

  it('invitation decline rolls back when the audit insert fails (stays PENDING and usable)', async () => {
    const fixture = await seedHospital();
    const email = `decline-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'RECEPTIONIST', departmentIds: [] },
      'corr-decline-seed',
    );

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      invitations.decline(
        inviteeActor(invitee.id, email),
        tokenFromPath(created.invitationPath),
        'corr-decline-fail',
      ),
    ).rejects.toBeTruthy();

    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    expect(invitation.status).toBe('PENDING');
    expect(invitation.pendingKey).not.toBeNull();
    expect(invitation.declinedAt).toBeNull();
    expect(invitation.version).toBe(created.invitation.version);

    // The rolled-back decline left the invitation fully usable.
    await clearInjectedFailure(prisma, 'AuditLog');
    const declined = await invitations.decline(
      inviteeActor(invitee.id, email),
      tokenFromPath(created.invitationPath),
      'corr-decline-ok-after-fail',
    );
    expect(declined.status).toBe('DECLINED');
  });

  it('department creation rolls back when the audit insert fails (no department row)', async () => {
    const fixture = await seedHospital();
    const name = `RollbackDept ${uniqueSuffix()}`;

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      departments.create(fixture.admin, fixture.hospitalId, { name }, 'corr-dept-create-fail'),
    ).rejects.toBeTruthy();

    expect(
      await prisma.department.count({
        where: { hospitalId: fixture.hospitalId, normalizedName: name.toLowerCase() },
      }),
    ).toBe(0);
  });

  it('department update rolls back when the audit insert fails (name and version unchanged)', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const before = await prisma.department.findUniqueOrThrow({ where: { id: departmentId } });

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      departments.update(
        fixture.admin,
        fixture.hospitalId,
        departmentId,
        { name: `Renamed ${uniqueSuffix()}`, expectedVersion: 1 },
        'corr-dept-update-fail',
      ),
    ).rejects.toBeTruthy();

    const after = await prisma.department.findUniqueOrThrow({ where: { id: departmentId } });
    expect(after.name).toBe(before.name);
    expect(after.normalizedName).toBe(before.normalizedName);
    expect(after.version).toBe(1);
  });

  it('invitation rotation rolls back when the audit insert fails (digest and versions unchanged)', async () => {
    const fixture = await seedHospital();
    const email = `rotate-${uniqueSuffix()}@example.test`;
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'RECEPTIONIST', departmentIds: [] },
      'corr-rotate-seed',
    );
    const before = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      invitations.rotate(
        fixture.admin,
        fixture.hospitalId,
        created.invitation.id,
        { expectedVersion: created.invitation.version },
        'corr-rotate-fail',
      ),
    ).rejects.toBeTruthy();

    const after = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    expect(Buffer.from(after.tokenDigest).equals(Buffer.from(before.tokenDigest))).toBe(true);
    expect(after.version).toBe(before.version);
    expect(after.tokenVersion).toBe(before.tokenVersion);
    expect(after.status).toBe('PENDING');
    expect(after.pendingKey).toBe(before.pendingKey);
  });

  it('department assignment rolls back when the join insert fails (prior joins intact)', async () => {
    const fixture = await seedHospital();
    const deptA = await seedDepartment(fixture);
    const deptB = await seedDepartment(fixture);
    const { membershipId } = await seedMembership(fixture, 'RECEPTIONIST');
    await prisma.membershipDepartment.create({
      data: { membershipId, departmentId: deptA, hospitalId: fixture.hospitalId },
    });

    await injectFailure(prisma, { table: 'MembershipDepartment', event: 'INSERT' });
    await expect(
      staff.assignDepartments(
        fixture.admin,
        fixture.hospitalId,
        membershipId,
        { departmentIds: [deptB], expectedVersion: 1 },
        'corr-assign-join-fail',
      ),
    ).rejects.toBeTruthy();

    const joins = await prisma.membershipDepartment.findMany({
      where: { membershipId },
      select: { departmentId: true },
    });
    expect(joins.map((j) => j.departmentId)).toEqual([deptA]);
    const membership = await prisma.hospitalMembership.findUniqueOrThrow({
      where: { id: membershipId },
    });
    expect(membership.lifecycleVersion).toBe(1);
  });

  it('acceptance rolls back when doctor profile initialization fails (no membership, invitation usable)', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const email = `doctor-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'DOCTOR', departmentIds: [departmentId] },
      'corr-accept-profile-fail-seed',
    );

    await injectFailure(prisma, { table: 'DoctorProfile', event: 'INSERT' });
    await expect(
      invitations.accept(
        inviteeActor(invitee.id, email),
        tokenFromPath(created.invitationPath),
        'corr-accept-profile-fail',
      ),
    ).rejects.toBeTruthy();

    expect(
      await prisma.hospitalMembership.count({
        where: { userId: invitee.id, hospitalId: fixture.hospitalId },
      }),
    ).toBe(0);
    expect(await prisma.membershipDepartment.count({ where: { departmentId } })).toBe(0);
    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    expect(invitation.status).toBe('PENDING');
    expect(invitation.pendingKey).not.toBeNull();
  });

  it('acceptance rolls back when the invitation state update fails (claim is atomic with provisioning)', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const email = `doctor-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'DOCTOR', departmentIds: [departmentId] },
      'corr-accept-claim-fail-seed',
    );
    const before = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });

    await injectFailure(prisma, { table: 'HospitalStaffInvitation', event: 'UPDATE' });
    await expect(
      invitations.accept(
        inviteeActor(invitee.id, email),
        tokenFromPath(created.invitationPath),
        'corr-accept-claim-fail',
      ),
    ).rejects.toBeTruthy();

    expect(
      await prisma.hospitalMembership.count({
        where: { userId: invitee.id, hospitalId: fixture.hospitalId },
      }),
    ).toBe(0);
    expect(
      await prisma.doctorProfile.count({
        where: { userId: invitee.id, hospitalId: fixture.hospitalId },
      }),
    ).toBe(0);
    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    expect(invitation.status).toBe('PENDING');
    expect(invitation.pendingKey).toBe(before.pendingKey);
    expect(invitation.version).toBe(before.version);
    expect(invitation.acceptedMembershipId).toBeNull();
  });

  it('reactivation rolls back when the audit insert fails (membership stays SUSPENDED)', async () => {
    const fixture = await seedHospital();
    const { membershipId } = await seedMembership(fixture, 'RECEPTIONIST');
    await staff.suspend(
      fixture.admin,
      fixture.hospitalId,
      membershipId,
      { expectedVersion: 1, reason: REASON },
      'corr-reactivate-seed-suspend',
    );

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      staff.reactivate(
        fixture.admin,
        fixture.hospitalId,
        membershipId,
        { expectedVersion: 2, reason: REASON },
        'corr-reactivate-fail',
      ),
    ).rejects.toBeTruthy();

    const membership = await prisma.hospitalMembership.findUniqueOrThrow({
      where: { id: membershipId },
    });
    expect(membership.status).toBe('SUSPENDED');
    expect(membership.lifecycleVersion).toBe(2);
    expect(membership.suspendedAt).not.toBeNull();
  });

  it('revocation rolls back when the audit insert fails (membership stays ACTIVE)', async () => {
    const fixture = await seedHospital();
    const { membershipId } = await seedMembership(fixture, 'RECEPTIONIST');

    await injectFailure(prisma, { table: 'AuditLog', event: 'INSERT' });
    await expect(
      staff.revoke(
        fixture.admin,
        fixture.hospitalId,
        membershipId,
        { expectedVersion: 1, reason: REASON },
        'corr-revoke-member-fail',
      ),
    ).rejects.toBeTruthy();

    const membership = await prisma.hospitalMembership.findUniqueOrThrow({
      where: { id: membershipId },
    });
    expect(membership.status).toBe('ACTIVE');
    expect(membership.lifecycleVersion).toBe(1);
    expect(membership.revokedAt).toBeNull();
  });
});
