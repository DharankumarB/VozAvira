import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { PrismaVozAviraRepository } from '../../src/repositories/prismaRepository.js';
import { DepartmentService } from '../../src/services/departmentService.js';
import { StaffService } from '../../src/services/staffService.js';
import { StaffInvitationService } from '../../src/services/staffInvitationService.js';
import { HospitalLifecycleService } from '../../src/services/hospitalLifecycleService.js';
import { createLogger } from '../../src/utils/logger.js';
import type { AuthenticatedUser } from '../../src/middleware/authenticate.js';
import {
  MIGRATION_PHASE1,
  MIGRATION_PHASE21,
  MIGRATION_PHASE212,
  MIGRATION_PHASE22,
  applyMigration,
  createTestDatabase,
  dropTestDatabase,
  freshDatabaseName,
  requireTestDatabaseUrl,
  uniqueSuffix,
} from './pgPhase21Utils.js';

/**
 * Phase 2.2 — real-PostgreSQL concurrency acceptance suite.
 *
 * Fires paired mutations at the same rows from the PRODUCTION services
 * against the PRODUCTION Prisma repository and asserts the persisted
 * invariants: exactly one winner, no duplicated memberships, no
 * archived-but-referenced departments, terminal invitation states are
 * never double-consumed. Requires TEST_DATABASE_URL (fail-closed);
 * executed by the CI `database` job (test:db:prisma).
 */
const baseUrl = requireTestDatabaseUrl();
const DB_NAME = freshDatabaseName('voz22_concurrency');

let prisma: PrismaClient;
let departments: DepartmentService;
let staff: StaffService;
let invitations: StaffInvitationService;
let lifecycle: HospitalLifecycleService;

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

function expectExactlyOneFulfilled<T>(
  results: PromiseSettledResult<T>[],
): PromiseFulfilledResult<T> {
  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  expect(rejected).toHaveLength(1);
  expect(fulfilled).toHaveLength(1);
  return fulfilled[0] as PromiseFulfilledResult<T>;
}

function errorCodeOf(result: PromiseSettledResult<unknown>): string {
  expect(result.status).toBe('rejected');
  const reason = (result as PromiseRejectedResult).reason as { code?: unknown };
  return String(reason.code ?? '');
}

const REASON = 'Documented reason for concurrency acceptance test.';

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
  lifecycle = new HospitalLifecycleService(repo, logger);
}, 180_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await dropTestDatabase(baseUrl, DB_NAME);
}, 60_000);

describe('real PostgreSQL Phase 2.2 concurrency invariants', () => {
  it('double acceptance of one token creates exactly one membership', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const email = `doctor-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'DOCTOR', departmentIds: [departmentId] },
      'corr-double-accept-seed',
    );
    const token = tokenFromPath(created.invitationPath);
    const actor = inviteeActor(invitee.id, email);

    const results = await Promise.allSettled([
      invitations.accept(actor, token, 'corr-double-accept-1'),
      invitations.accept(actor, token, 'corr-double-accept-2'),
    ]);
    const winner = expectExactlyOneFulfilled(results);
    const loser = results.find((r) => r.status === 'rejected')!;
    expect(['INVITATION_INVALID', 'INVITATION_NOT_PENDING']).toContain(errorCodeOf(loser));
    expect(winner.value.status).toBe('ACTIVE');

    expect(
      await prisma.hospitalMembership.count({
        where: { userId: invitee.id, hospitalId: fixture.hospitalId },
      }),
    ).toBe(1);
    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    expect(invitation.status).toBe('ACCEPTED');
    expect(invitation.acceptedMembershipId).toBe(winner.value.membershipId);
  });

  it('accept vs decline race ends in exactly one consistent terminal state', async () => {
    const fixture = await seedHospital();
    const email = `reception-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'RECEPTIONIST', departmentIds: [] },
      'corr-accept-decline-seed',
    );
    const token = tokenFromPath(created.invitationPath);
    const actor = inviteeActor(invitee.id, email);

    const results = await Promise.allSettled([
      invitations.accept(actor, token, 'corr-accept-decline-accept'),
      invitations.decline(actor, token, 'corr-accept-decline-decline'),
    ]);
    expectExactlyOneFulfilled(results);

    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    const membershipCount = await prisma.hospitalMembership.count({
      where: { userId: invitee.id, hospitalId: fixture.hospitalId },
    });
    if (invitation.status === 'ACCEPTED') {
      expect(membershipCount).toBe(1);
      expect(invitation.pendingKey).toBeNull();
    } else {
      expect(invitation.status).toBe('DECLINED');
      expect(membershipCount).toBe(0);
      expect(invitation.pendingKey).toBeNull();
    }
  });

  it('accept vs rotate race never creates a membership from a rotated-away token', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const email = `doctor-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'DOCTOR', departmentIds: [departmentId] },
      'corr-accept-rotate-seed',
    );
    const oldToken = tokenFromPath(created.invitationPath);
    const actor = inviteeActor(invitee.id, email);

    const results = await Promise.allSettled([
      invitations.accept(actor, oldToken, 'corr-accept-rotate-accept'),
      invitations.rotate(
        fixture.admin,
        fixture.hospitalId,
        created.invitation.id,
        { expectedVersion: created.invitation.version },
        'corr-accept-rotate-rotate',
      ),
    ]);

    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    const membershipCount = await prisma.hospitalMembership.count({
      where: { userId: invitee.id, hospitalId: fixture.hospitalId },
    });
    expect(membershipCount).toBeLessThanOrEqual(1);

    const rotateResult = results[1]!;
    if (invitation.status === 'ACCEPTED') {
      // Accept claimed the row first; rotation must have been rejected.
      expect(rotateResult.status).toBe('rejected');
      expect(membershipCount).toBe(1);
    } else {
      // Rotation won: the old token is dead, the invitation is still
      // PENDING under its new token, and no membership exists yet.
      expect(invitation.status).toBe('PENDING');
      expect(membershipCount).toBe(0);
      expect(rotateResult.status).toBe('fulfilled');
      const newToken = tokenFromPath(
        (rotateResult as PromiseFulfilledResult<Awaited<ReturnType<typeof invitations.rotate>>>)
          .value.invitationPath,
      );
      await expect(
        invitations.accept(actor, oldToken, 'corr-accept-rotate-old'),
      ).rejects.toMatchObject({ code: 'INVITATION_INVALID' });
      const accepted = await invitations.accept(actor, newToken, 'corr-accept-rotate-new');
      expect(accepted.status).toBe('ACTIVE');
      expect(
        await prisma.hospitalMembership.count({
          where: { userId: invitee.id, hospitalId: fixture.hospitalId },
        }),
      ).toBe(1);
    }
  });

  it('double suspend with the same expectedVersion applies exactly once', async () => {
    const fixture = await seedHospital();
    const { membershipId } = await seedMembership(fixture, 'RECEPTIONIST');

    const results = await Promise.allSettled([
      staff.suspend(
        fixture.admin,
        fixture.hospitalId,
        membershipId,
        { expectedVersion: 1, reason: REASON },
        'corr-double-suspend-1',
      ),
      staff.suspend(
        fixture.admin,
        fixture.hospitalId,
        membershipId,
        { expectedVersion: 1, reason: REASON },
        'corr-double-suspend-2',
      ),
    ]);
    expectExactlyOneFulfilled(results);
    const loser = results.find((r) => r.status === 'rejected')!;
    expect(errorCodeOf(loser)).toBe('MEMBERSHIP_VERSION_CONFLICT');

    const membership = await prisma.hospitalMembership.findUniqueOrThrow({
      where: { id: membershipId },
    });
    expect(membership.status).toBe('SUSPENDED');
    expect(membership.lifecycleVersion).toBe(2);
  });

  it('suspend vs revoke race applies exactly one terminal transition', async () => {
    const fixture = await seedHospital();
    const { membershipId } = await seedMembership(fixture, 'RECEPTIONIST');

    const results = await Promise.allSettled([
      staff.suspend(
        fixture.admin,
        fixture.hospitalId,
        membershipId,
        { expectedVersion: 1, reason: REASON },
        'corr-suspend-revoke-suspend',
      ),
      staff.revoke(
        fixture.admin,
        fixture.hospitalId,
        membershipId,
        { expectedVersion: 1, reason: REASON },
        'corr-suspend-revoke-revoke',
      ),
    ]);
    expectExactlyOneFulfilled(results);

    const membership = await prisma.hospitalMembership.findUniqueOrThrow({
      where: { id: membershipId },
    });
    expect(membership.lifecycleVersion).toBe(2);
    if (results[0]!.status === 'fulfilled') {
      expect(membership.status).toBe('SUSPENDED');
      expect(membership.revokedAt).toBeNull();
    } else {
      expect(membership.status).toBe('REVOKED');
      expect(membership.revokedAt).not.toBeNull();
    }
  });

  it('concurrent duplicate department creation yields one row and a stable conflict code', async () => {
    const fixture = await seedHospital();
    const suffix = uniqueSuffix();

    const results = await Promise.allSettled([
      departments.create(
        fixture.admin,
        fixture.hospitalId,
        { name: `Cardio ${suffix}` },
        'corr-dup-dept-1',
      ),
      departments.create(
        fixture.admin,
        fixture.hospitalId,
        { name: `  CARDIO   ${suffix} ` },
        'corr-dup-dept-2',
      ),
    ]);
    expectExactlyOneFulfilled(results);
    const loser = results.find((r) => r.status === 'rejected')!;
    expect(errorCodeOf(loser)).toBe('DEPARTMENT_NAME_CONFLICT');
    expect(await prisma.department.count({ where: { hospitalId: fixture.hospitalId } })).toBe(1);
  });

  it('concurrent duplicate invitation creation yields one pending row', async () => {
    const fixture = await seedHospital();
    const email = `dup-${uniqueSuffix()}@example.test`;

    const results = await Promise.allSettled([
      invitations.create(
        fixture.admin,
        fixture.hospitalId,
        { email, role: 'RECEPTIONIST', departmentIds: [] },
        'corr-dup-invite-1',
      ),
      invitations.create(
        fixture.admin,
        fixture.hospitalId,
        { email, role: 'RECEPTIONIST', departmentIds: [] },
        'corr-dup-invite-2',
      ),
    ]);
    expectExactlyOneFulfilled(results);
    const loser = results.find((r) => r.status === 'rejected')!;
    expect(errorCodeOf(loser)).toBe('INVITATION_ALREADY_PENDING');
    expect(
      await prisma.hospitalStaffInvitation.count({
        where: { hospitalId: fixture.hospitalId, status: 'PENDING' },
      }),
    ).toBe(1);
  });

  it('archive vs assignment race never leaves an archived department with staff assigned', async () => {
    const fixture = await seedHospital();
    const deptA = await seedDepartment(fixture);
    const deptB = await seedDepartment(fixture);
    const { membershipId } = await seedMembership(fixture, 'RECEPTIONIST');
    await prisma.membershipDepartment.create({
      data: { membershipId, departmentId: deptA, hospitalId: fixture.hospitalId },
    });

    const results = await Promise.allSettled([
      staff.assignDepartments(
        fixture.admin,
        fixture.hospitalId,
        membershipId,
        { departmentIds: [deptB], expectedVersion: 1 },
        'corr-archive-assign',
      ),
      departments.archive(
        fixture.admin,
        fixture.hospitalId,
        deptB,
        { expectedVersion: 1, reason: REASON },
        'corr-archive-assign-archive',
      ),
    ]);
    expectExactlyOneFulfilled(results);

    const departmentB = await prisma.department.findUniqueOrThrow({ where: { id: deptB } });
    const assignedToB = await prisma.membershipDepartment.count({
      where: { membershipId, departmentId: deptB },
    });
    expect(departmentB.status === 'ARCHIVED' && assignedToB > 0).toBe(false);
    if (results[0]!.status === 'fulfilled') {
      expect(departmentB.status).toBe('ACTIVE');
      expect(assignedToB).toBe(1);
    } else {
      expect(departmentB.status).toBe('ARCHIVED');
      expect(assignedToB).toBe(0);
      expect(
        await prisma.membershipDepartment.count({
          where: { membershipId, departmentId: deptA },
        }),
      ).toBe(1);
    }
  });

  it('archive vs invitation-create race never leaves an archived department referenced by a pending invitation', async () => {
    const fixture = await seedHospital();
    const deptB = await seedDepartment(fixture);
    const email = `race-${uniqueSuffix()}@example.test`;

    const results = await Promise.allSettled([
      invitations.create(
        fixture.admin,
        fixture.hospitalId,
        { email, role: 'RECEPTIONIST', departmentIds: [deptB] },
        'corr-archive-invite-create',
      ),
      departments.archive(
        fixture.admin,
        fixture.hospitalId,
        deptB,
        { expectedVersion: 1, reason: REASON },
        'corr-archive-invite-archive',
      ),
    ]);
    expectExactlyOneFulfilled(results);

    const departmentB = await prisma.department.findUniqueOrThrow({ where: { id: deptB } });
    const pendingRefs = await prisma.invitationDepartment.count({
      where: { departmentId: deptB, invitation: { status: 'PENDING' } },
    });
    expect(departmentB.status === 'ARCHIVED' && pendingRefs > 0).toBe(false);
  });

  it('double rotate with the same expectedVersion applies exactly once', async () => {
    const fixture = await seedHospital();
    const email = `rotate-${uniqueSuffix()}@example.test`;
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'RECEPTIONIST', departmentIds: [] },
      'corr-double-rotate-seed',
    );

    const results = await Promise.allSettled([
      invitations.rotate(
        fixture.admin,
        fixture.hospitalId,
        created.invitation.id,
        { expectedVersion: created.invitation.version },
        'corr-double-rotate-1',
      ),
      invitations.rotate(
        fixture.admin,
        fixture.hospitalId,
        created.invitation.id,
        { expectedVersion: created.invitation.version },
        'corr-double-rotate-2',
      ),
    ]);
    expectExactlyOneFulfilled(results);
    const loser = results.find((r) => r.status === 'rejected')!;
    expect(errorCodeOf(loser)).toBe('INVITATION_VERSION_CONFLICT');

    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    expect(invitation.version).toBe(created.invitation.version + 1);
    expect(invitation.tokenVersion).toBe(2);
  });

  it('accept vs invitation revocation race ends in exactly one consistent terminal state', async () => {
    const fixture = await seedHospital();
    const email = `accept-revoke-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'RECEPTIONIST', departmentIds: [] },
      'corr-accept-vs-revoke-seed',
    );
    const token = tokenFromPath(created.invitationPath);

    const results = await Promise.allSettled([
      invitations.accept(inviteeActor(invitee.id, email), token, 'corr-accept-vs-revoke-accept'),
      invitations.revoke(
        fixture.admin,
        fixture.hospitalId,
        created.invitation.id,
        { expectedVersion: created.invitation.version, reason: REASON },
        'corr-accept-vs-revoke-revoke',
      ),
    ]);
    expectExactlyOneFulfilled(results);
    const loser = results.find((r) => r.status === 'rejected')!;
    expect(['INVITATION_INVALID', 'INVITATION_NOT_PENDING']).toContain(errorCodeOf(loser));

    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    const membershipCount = await prisma.hospitalMembership.count({
      where: { userId: invitee.id, hospitalId: fixture.hospitalId },
    });
    if (invitation.status === 'ACCEPTED') {
      expect(membershipCount).toBe(1);
    } else {
      expect(invitation.status).toBe('REVOKED');
      expect(membershipCount).toBe(0);
    }
    expect(invitation.pendingKey).toBeNull();
  });

  it('accept vs hospital suspension race never provisions into a suspended hospital', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const email = `accept-suspend-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'DOCTOR', departmentIds: [departmentId] },
      'corr-accept-vs-suspend-seed',
    );
    const token = tokenFromPath(created.invitationPath);

    const results = await Promise.allSettled([
      invitations.accept(inviteeActor(invitee.id, email), token, 'corr-accept-vs-suspend-accept'),
      lifecycle.transitionLifecycle(
        adminActor(fixture.adminId),
        fixture.hospitalId,
        { targetStatus: 'SUSPENDED', reason: REASON, expectedVersion: 1 },
        'corr-accept-vs-suspend-suspend',
      ),
    ]);

    const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: fixture.hospitalId } });
    expect(hospital.status).toBe('SUSPENDED');
    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    const membershipCount = await prisma.hospitalMembership.count({
      where: { userId: invitee.id, hospitalId: fixture.hospitalId },
    });
    if (results[0]!.status === 'fulfilled') {
      // Acceptance committed before the suspension landed.
      expect(invitation.status).toBe('ACCEPTED');
      expect(membershipCount).toBe(1);
    } else {
      expect(errorCodeOf(results[0]!)).toBe('HOSPITAL_SUSPENDED');
      expect(invitation.status).toBe('PENDING');
      expect(invitation.pendingKey).not.toBeNull();
      expect(membershipCount).toBe(0);
    }
  });

  it('accept vs inviter authority loss never provisions without an eligible inviter', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const email = `accept-inviter-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'DOCTOR', departmentIds: [departmentId] },
      'corr-accept-vs-inviter-seed',
    );
    const token = tokenFromPath(created.invitationPath);

    // Operator-side authority loss (no API suspends admin memberships by
    // design): flip the inviter's membership mid-flight as an operator would.
    const results = await Promise.allSettled([
      invitations.accept(inviteeActor(invitee.id, email), token, 'corr-accept-vs-inviter-accept'),
      prisma.hospitalMembership.update({
        where: { userId_hospitalId: { userId: fixture.adminId, hospitalId: fixture.hospitalId } },
        data: { status: 'SUSPENDED' },
      }),
    ]);

    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    const membershipCount = await prisma.hospitalMembership.count({
      where: { userId: invitee.id, hospitalId: fixture.hospitalId },
    });
    if (results[0]!.status === 'fulfilled') {
      expect(invitation.status).toBe('ACCEPTED');
      expect(membershipCount).toBe(1);
    } else {
      expect(errorCodeOf(results[0]!)).toBe('INVITING_ADMIN_INELIGIBLE');
      expect(invitation.status).toBe('PENDING');
      expect(invitation.pendingKey).not.toBeNull();
      expect(membershipCount).toBe(0);
      expect(
        await prisma.doctorProfile.count({
          where: { userId: invitee.id, hospitalId: fixture.hospitalId },
        }),
      ).toBe(0);
    }
  });

  it('accept vs department archive race: archive is always blocked, acceptance always lands', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const email = `accept-archive-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'DOCTOR', departmentIds: [departmentId] },
      'corr-accept-vs-archive-seed',
    );
    const token = tokenFromPath(created.invitationPath);

    const results = await Promise.allSettled([
      invitations.accept(inviteeActor(invitee.id, email), token, 'corr-accept-vs-archive-accept'),
      departments.archive(
        fixture.admin,
        fixture.hospitalId,
        departmentId,
        { expectedVersion: 1, reason: REASON },
        'corr-accept-vs-archive-archive',
      ),
    ]);

    expect(results[0]!.status).toBe('fulfilled');
    expect(results[1]!.status).toBe('rejected');
    expect(errorCodeOf(results[1]!)).toBe('DEPARTMENT_IN_USE');
    const department = await prisma.department.findUniqueOrThrow({ where: { id: departmentId } });
    expect(department.status).toBe('ACTIVE');
    const membership = await prisma.hospitalMembership.findUniqueOrThrow({
      where: { userId_hospitalId: { userId: invitee.id, hospitalId: fixture.hospitalId } },
    });
    expect(
      await prisma.membershipDepartment.count({
        where: { membershipId: membership.id, departmentId },
      }),
    ).toBe(1);
  });

  it('concurrent accepts of two role invitations for one person create one membership and at most one profile', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const email = `dual-role-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const doctorInvite = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'DOCTOR', departmentIds: [departmentId] },
      'corr-dual-doctor-seed',
    );
    const receptionistInvite = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'RECEPTIONIST', departmentIds: [] },
      'corr-dual-receptionist-seed',
    );
    const actor = inviteeActor(invitee.id, email);

    const results = await Promise.allSettled([
      invitations.accept(actor, tokenFromPath(doctorInvite.invitationPath), 'corr-dual-doctor'),
      invitations.accept(
        actor,
        tokenFromPath(receptionistInvite.invitationPath),
        'corr-dual-receptionist',
      ),
    ]);
    expectExactlyOneFulfilled(results);

    const memberships = await prisma.hospitalMembership.findMany({
      where: { userId: invitee.id, hospitalId: fixture.hospitalId },
    });
    expect(memberships).toHaveLength(1);
    const profiles = await prisma.doctorProfile.count({
      where: { userId: invitee.id, hospitalId: fixture.hospitalId },
    });
    expect(profiles).toBe(memberships[0]!.role === 'DOCTOR' ? 1 : 0);
  });

  it('stale membership versions are rejected without side effects after a transition', async () => {
    const fixture = await seedHospital();
    const departmentId = await seedDepartment(fixture);
    const { membershipId } = await seedMembership(fixture, 'RECEPTIONIST');
    await staff.suspend(
      fixture.admin,
      fixture.hospitalId,
      membershipId,
      { expectedVersion: 1, reason: REASON },
      'corr-stale-seed-suspend',
    );

    await expect(
      staff.assignDepartments(
        fixture.admin,
        fixture.hospitalId,
        membershipId,
        { departmentIds: [departmentId], expectedVersion: 1 },
        'corr-stale-assign',
      ),
    ).rejects.toMatchObject({ code: 'MEMBERSHIP_VERSION_CONFLICT' });
    await expect(
      staff.reactivate(
        fixture.admin,
        fixture.hospitalId,
        membershipId,
        { expectedVersion: 1, reason: REASON },
        'corr-stale-reactivate',
      ),
    ).rejects.toMatchObject({ code: 'MEMBERSHIP_VERSION_CONFLICT' });

    const membership = await prisma.hospitalMembership.findUniqueOrThrow({
      where: { id: membershipId },
    });
    expect(membership.status).toBe('SUSPENDED');
    expect(membership.lifecycleVersion).toBe(2);
    expect(await prisma.membershipDepartment.count({ where: { membershipId } })).toBe(0);

    // The current version still works — the membership is not wedged.
    const reactivated = await staff.reactivate(
      fixture.admin,
      fixture.hospitalId,
      membershipId,
      { expectedVersion: 2, reason: REASON },
      'corr-stale-recover',
    );
    expect(reactivated.status).toBe('ACTIVE');
  });

  it('concurrent accepts of an expired invitation both fail EXPIRED and release the pending key', async () => {
    const fixture = await seedHospital();
    const email = `expired-race-${uniqueSuffix()}@example.test`;
    const invitee = await seedInvitee(email);
    const created = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'RECEPTIONIST', departmentIds: [] },
      'corr-expired-seed',
    );
    const token = tokenFromPath(created.invitationPath);
    await prisma.hospitalStaffInvitation.update({
      where: { id: created.invitation.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const actor = inviteeActor(invitee.id, email);

    const results = await Promise.allSettled([
      invitations.accept(actor, token, 'corr-expired-1'),
      invitations.accept(actor, token, 'corr-expired-2'),
    ]);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    for (const result of results) {
      expect(errorCodeOf(result)).toBe('INVITATION_EXPIRED');
    }

    // Both accepts rolled back (the in-transaction expiry flip is undone
    // with the throw), so the row is still PENDING-but-expired by the
    // clock and no membership exists. The next create expires it
    // transactionally and releases the pending key.
    const invitation = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    expect(invitation.status).toBe('PENDING');
    expect(
      await prisma.hospitalMembership.count({
        where: { userId: invitee.id, hospitalId: fixture.hospitalId },
      }),
    ).toBe(0);

    // The pending slot is free: a fresh invitation for the same email succeeds.
    const fresh = await invitations.create(
      fixture.admin,
      fixture.hospitalId,
      { email, role: 'RECEPTIONIST', departmentIds: [] },
      'corr-expired-fresh',
    );
    expect(fresh.invitation.status).toBe('PENDING');
    const expiredRow = await prisma.hospitalStaffInvitation.findUniqueOrThrow({
      where: { id: created.invitation.id },
    });
    expect(expiredRow.status).toBe('EXPIRED');
    expect(expiredRow.pendingKey).toBeNull();
  });
});
