import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import {
  MIGRATION_PHASE1,
  MIGRATION_PHASE21,
  MIGRATION_PHASE212,
  MIGRATION_PHASE22,
  applyMigration,
  createTestDatabase,
  databaseUrlFor,
  dropTestDatabase,
  freshDatabaseName,
  requireTestDatabaseUrl,
  uniqueSuffix,
} from './pgPhase21Utils.js';

/**
 * Phase 2.2 — real-PostgreSQL 2.1.2 → 2.2 upgrade migration proof.
 *
 * Applies Phase 1 + 2.1 + 2.1.2, inserts representative synthetic
 * legacy data (users, hospitals, memberships, departments incl. a
 * messy-whitespace name and an INACTIVE row, doctor profile, hospital
 * application + event, lifecycle event, audit row with state/reason),
 * records identifiers, then applies
 * `20270104000000_phase22_department_staff_management` and verifies
 * preservation, normalization backfill, lifecycle defaults, composite
 * tenant FKs, pendingKey uniqueness/CHECK semantics, loud failure on
 * legacy normalized collisions (separate throwaway database), Prisma
 * compatibility, and zero schema drift.
 *
 * Requires TEST_DATABASE_URL (fail-closed); executed by the CI
 * `database` job. Earlier migration files are never modified.
 */
const baseUrl = requireTestDatabaseUrl();
const DB_NAME = freshDatabaseName('voz22_upgrade');
const execFileAsync = promisify(execFile);

let prisma: PrismaClient;

const ids = {
  adminUser: randomUUID(),
  doctorUser: randomUUID(),
  receptionistUser: randomUUID(),
  hospitalA: randomUUID(),
  hospitalB: randomUUID(),
  membershipAdmin: randomUUID(),
  membershipDoctor: randomUUID(),
  membershipReceptionist: randomUUID(),
  departmentActive: randomUUID(),
  departmentInactive: randomUUID(),
  doctorProfile: randomUUID(),
  application: randomUUID(),
  applicationEvent: randomUUID(),
  lifecycleEvent: randomUUID(),
  audit: randomUUID(),
};

const slugA = `legacy22-general-${uniqueSuffix()}`;
const slugB = `legacy22-suspended-${uniqueSuffix()}`;

async function insertLegacyFixture(client: PrismaClient): Promise<void> {
  const raw = (sql: string, ...params: unknown[]) => client.$executeRawUnsafe(sql, ...params);

  for (const [id, uid, email, name] of [
    [ids.adminUser, 'uid-legacy22-admin', 'legacy22.admin@example.test', 'Legacy22 Admin'],
    [ids.doctorUser, 'uid-legacy22-doctor', 'legacy22.doctor@example.test', 'Dr Legacy22'],
    [
      ids.receptionistUser,
      'uid-legacy22-receptionist',
      'legacy22.receptionist@example.test',
      'Legacy22 Receptionist',
    ],
  ] as const) {
    await raw(
      `INSERT INTO "User" ("id", "firebaseUid", "email", "fullName", "accountStatus", "createdAt", "updatedAt")
       VALUES ($1::uuid, $2::text, $3::text, $4::text, 'ACTIVE', now(), now())`,
      id,
      uid,
      email,
      name,
    );
  }
  await raw(
    `INSERT INTO "Hospital" ("id", "name", "slug", "contactEmail", "timeZone", "status", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::text, $3::text, $4::text, 'Asia/Kolkata', 'ACTIVE', now(), now())`,
    ids.hospitalA,
    'Legacy22 General Hospital',
    slugA,
    'contact@legacy22.example.test',
  );
  await raw(
    `INSERT INTO "Hospital" ("id", "name", "slug", "contactEmail", "timeZone", "status", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::text, $3::text, $4::text, 'Asia/Kolkata', 'SUSPENDED', now(), now())`,
    ids.hospitalB,
    'Legacy22 Suspended Hospital',
    slugB,
    'suspended@legacy22.example.test',
  );
  for (const [id, userId, role] of [
    [ids.membershipAdmin, ids.adminUser, 'HOSPITAL_ADMIN'],
    [ids.membershipDoctor, ids.doctorUser, 'DOCTOR'],
    [ids.membershipReceptionist, ids.receptionistUser, 'RECEPTIONIST'],
  ] as const) {
    await raw(
      `INSERT INTO "HospitalMembership" ("id", "userId", "hospitalId", "role", "status", "createdAt", "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::"MembershipRole", 'ACTIVE', now(), now())`,
      id,
      userId,
      ids.hospitalA,
      role,
    );
  }
  await raw(
    `INSERT INTO "Department" ("id", "hospitalId", "name", "status", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::uuid, $3::text, 'ACTIVE', now(), now())`,
    ids.departmentActive,
    ids.hospitalA,
    '  Legacy   Cardiology ',
  );
  await raw(
    `INSERT INTO "Department" ("id", "hospitalId", "name", "status", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::uuid, $3::text, 'INACTIVE', now(), now())`,
    ids.departmentInactive,
    ids.hospitalA,
    'Legacy Old Ward',
  );
  await raw(
    `INSERT INTO "DoctorProfile" ("id", "userId", "hospitalId", "displayName", "verificationStatus", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::text, 'UNVERIFIED', now(), now())`,
    ids.doctorProfile,
    ids.doctorUser,
    ids.hospitalA,
    'Dr Legacy22',
  );
  await raw(
    `INSERT INTO "HospitalApplication" ("id", "applicantId", "organizationName", "organizationType", "status", "version", "reviewerId", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::uuid, $3::text, 'GENERAL_HOSPITAL', 'UNDER_REVIEW', 3, $4::uuid, now(), now())`,
    ids.application,
    ids.doctorUser,
    'Legacy22 Applicant Hospital',
    ids.adminUser,
  );
  await raw(
    `INSERT INTO "HospitalApplicationEvent" ("id", "applicationId", "previousStatus", "newStatus", "actorId", "message", "internalNote", "version", "correlationId", "createdAt")
     VALUES ($1::uuid, $2::uuid, 'SUBMITTED', 'UNDER_REVIEW', $3::uuid, 'Please review.', 'internal-legacy-note', 2, 'legacy22-corr-event', now())`,
    ids.applicationEvent,
    ids.application,
    ids.adminUser,
  );
  await raw(
    `INSERT INTO "HospitalLifecycleEvent" ("id", "hospitalId", "previousStatus", "newStatus", "actorId", "reason", "correlationId", "createdAt")
     VALUES ($1::uuid, $2::uuid, 'ACTIVE', 'SUSPENDED', $3::uuid, $4::text, 'legacy22-corr-lifecycle', now())`,
    ids.lifecycleEvent,
    ids.hospitalB,
    ids.adminUser,
    'Legacy suspension reason for upgrade preservation.',
  );
  await raw(
    `INSERT INTO "AuditLog" ("id", "actorUserId", "hospitalId", "action", "resourceType", "resourceId", "correlationId", "outcome", "previousState", "newState", "reason", "createdAt")
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::text, $5::text, $6::uuid, $7::text, 'SUCCESS', $8::text, $9::text, $10::text, now())`,
    ids.audit,
    ids.adminUser,
    ids.hospitalB,
    'hospital.lifecycle.transition',
    'hospital',
    ids.hospitalB,
    'legacy22-corr-audit',
    'ACTIVE',
    'SUSPENDED',
    'Legacy suspension reason for upgrade preservation.',
  );
}

const LEGACY_COUNTS_SQL = `
  SELECT
    (SELECT count(*) FROM "User") AS users,
    (SELECT count(*) FROM "Hospital") AS hospitals,
    (SELECT count(*) FROM "HospitalMembership") AS memberships,
    (SELECT count(*) FROM "Department") AS departments,
    (SELECT count(*) FROM "DoctorProfile") AS doctor_profiles,
    (SELECT count(*) FROM "HospitalApplication") AS applications,
    (SELECT count(*) FROM "HospitalApplicationEvent") AS application_events,
    (SELECT count(*) FROM "HospitalLifecycleEvent") AS lifecycle_events,
    (SELECT count(*) FROM "AuditLog") AS audit_logs
`;

beforeAll(async () => {
  prisma = await createTestDatabase(baseUrl, DB_NAME);
  await applyMigration(prisma, MIGRATION_PHASE1);
  await applyMigration(prisma, MIGRATION_PHASE21);
  await applyMigration(prisma, MIGRATION_PHASE212);
  await insertLegacyFixture(prisma);
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await dropTestDatabase(baseUrl, DB_NAME);
}, 60_000);

describe('Phase 2.1.2 → 2.2 upgrade migration on real PostgreSQL', () => {
  it('applies the Phase 2.2 migration over populated 2.1.2 data without error', async () => {
    await applyMigration(prisma, MIGRATION_PHASE22);
    const tables = await prisma.$queryRawUnsafe<Array<{ tablename: string }>>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN
       ('HospitalStaffInvitation', 'MembershipDepartment', 'InvitationDepartment')
       ORDER BY tablename`,
    );
    expect(tables.map((t) => t.tablename)).toEqual([
      'HospitalStaffInvitation',
      'InvitationDepartment',
      'MembershipDepartment',
    ]);
  }, 120_000);

  it('preserves every legacy record with identical identifiers and counts', async () => {
    const counts = await prisma.$queryRawUnsafe<Array<Record<string, bigint>>>(LEGACY_COUNTS_SQL);
    expect(counts[0]).toMatchObject({
      users: 3n,
      hospitals: 2n,
      memberships: 3n,
      departments: 2n,
      doctor_profiles: 1n,
      applications: 1n,
      application_events: 1n,
      lifecycle_events: 1n,
      audit_logs: 1n,
    });

    const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: ids.hospitalA } });
    expect(hospital).toMatchObject({
      name: 'Legacy22 General Hospital',
      slug: slugA,
      status: 'ACTIVE',
      lifecycleVersion: 1,
    });

    const application = await prisma.hospitalApplication.findUniqueOrThrow({
      where: { id: ids.application },
    });
    expect(application).toMatchObject({
      applicantId: ids.doctorUser,
      organizationName: 'Legacy22 Applicant Hospital',
      status: 'UNDER_REVIEW',
      version: 3,
      reviewerId: ids.adminUser,
    });

    const event = await prisma.hospitalApplicationEvent.findUniqueOrThrow({
      where: { id: ids.applicationEvent },
    });
    expect(event).toMatchObject({
      previousStatus: 'SUBMITTED',
      newStatus: 'UNDER_REVIEW',
      message: 'Please review.',
      internalNote: 'internal-legacy-note',
      version: 2,
    });

    const lifecycle = await prisma.hospitalLifecycleEvent.findUniqueOrThrow({
      where: { id: ids.lifecycleEvent },
    });
    expect(lifecycle).toMatchObject({
      hospitalId: ids.hospitalB,
      previousStatus: 'ACTIVE',
      newStatus: 'SUSPENDED',
      actorId: ids.adminUser,
    });

    const audit = await prisma.auditLog.findUniqueOrThrow({ where: { id: ids.audit } });
    expect(audit).toMatchObject({
      action: 'hospital.lifecycle.transition',
      previousState: 'ACTIVE',
      newState: 'SUSPENDED',
      reason: 'Legacy suspension reason for upgrade preservation.',
    });
  });

  it('backfills department normalization and renames INACTIVE to ARCHIVED', async () => {
    const active = await prisma.department.findUniqueOrThrow({
      where: { id: ids.departmentActive },
    });
    expect(active.name).toBe('  Legacy   Cardiology ');
    expect(active.normalizedName).toBe('legacy cardiology');
    expect(active.code).toBeNull();
    expect(active.normalizedCode).toBeNull();
    expect(active.status).toBe('ACTIVE');
    expect(active.version).toBe(1);
    expect(active.createdById).toBeNull();
    expect(active.archivedAt).toBeNull();

    const legacy = await prisma.department.findUniqueOrThrow({
      where: { id: ids.departmentInactive },
    });
    expect(legacy.status).toBe('ARCHIVED');
    expect(legacy.normalizedName).toBe('legacy old ward');
    expect(legacy.version).toBe(1);
  });

  it('membership lifecycle columns default without rewriting legacy memberships', async () => {
    const memberships = await prisma.hospitalMembership.findMany({
      where: { hospitalId: ids.hospitalA },
    });
    expect(memberships).toHaveLength(3);
    for (const membership of memberships) {
      expect(membership.status).toBe('ACTIVE');
      expect(membership.lifecycleVersion).toBe(1);
      expect(membership.suspendedAt).toBeNull();
      expect(membership.suspendedById).toBeNull();
      expect(membership.revokedAt).toBeNull();
      expect(membership.revokedById).toBeNull();
    }
    const profile = await prisma.doctorProfile.findUniqueOrThrow({
      where: { id: ids.doctorProfile },
    });
    expect(profile.verificationStatus).toBe('UNVERIFIED');
  });

  it('relationships survive the upgrade (joins across all preserved graphs)', async () => {
    const joined = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT m."role"::text AS "role", h."name" AS "hospitalName", u."email" AS "userEmail",
              d."normalizedName" AS "department"
       FROM "HospitalMembership" m
       JOIN "Hospital" h ON h."id" = m."hospitalId"
       JOIN "User" u ON u."id" = m."userId"
       JOIN "Department" d ON d."id" = $2::uuid
       WHERE m."id" = $1::uuid`,
      ids.membershipDoctor,
      ids.departmentActive,
    );
    expect(joined[0]).toMatchObject({
      role: 'DOCTOR',
      hospitalName: 'Legacy22 General Hospital',
      userEmail: 'legacy22.doctor@example.test',
      department: 'legacy cardiology',
    });
  });

  it('composite tenant FKs reject cross-hospital assignment rows', async () => {
    const deptB = await prisma.department.create({
      data: {
        hospitalId: ids.hospitalB,
        name: 'Other Hospital Dept',
        normalizedName: 'other hospital dept',
      },
      select: { id: true },
    });
    await expect(
      prisma.membershipDepartment.create({
        data: {
          membershipId: ids.membershipDoctor,
          departmentId: deptB.id,
          hospitalId: ids.hospitalB,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('pendingKey uniqueness and CHECK sync hold on the upgraded schema', async () => {
    const pendingKey = `${ids.hospitalA}|legacy22.invitee@example.test|DOCTOR`;
    const raw = (sql: string, ...params: unknown[]) => prisma.$executeRawUnsafe(sql, ...params);
    const insertPending = (digestHex: string) =>
      raw(
        `INSERT INTO "HospitalStaffInvitation"
           ("id", "hospitalId", "invitedEmail", "normalizedEmail", "role", "status", "tokenDigest", "pendingKey", "expiresAt", "invitedById", "createdAt", "updatedAt")
         VALUES ($1::uuid, $2::uuid, 'Legacy22.Invitee@Example.Test', 'legacy22.invitee@example.test', 'DOCTOR', 'PENDING', decode($3, 'hex'), $4, now() + interval '3 days', $5::uuid, now(), now())`,
        randomUUID(),
        ids.hospitalA,
        digestHex,
        pendingKey,
        ids.adminUser,
      );

    await insertPending('aa'.repeat(32));
    await expect(insertPending('bb'.repeat(32))).rejects.toThrow(/duplicat|already exists|unique/i);
    // CHECK: pendingKey must stay in sync with PENDING status.
    await expect(
      raw(
        `UPDATE "HospitalStaffInvitation" SET "pendingKey" = NULL WHERE "pendingKey" = $1`,
        pendingKey,
      ),
    ).rejects.toThrow(/check constraint/i);
    await raw(
      `UPDATE "HospitalStaffInvitation" SET "status" = 'EXPIRED', "pendingKey" = NULL WHERE "pendingKey" = $1`,
      pendingKey,
    );
    await insertPending('cc'.repeat(32));
  });

  it('Prisma client reads/writes the new Phase 2.2 structures post-upgrade', async () => {
    const department = await prisma.department.findUniqueOrThrow({
      where: {
        hospitalId_normalizedName: {
          hospitalId: ids.hospitalA,
          normalizedName: 'legacy cardiology',
        },
      },
    });
    expect(department.id).toBe(ids.departmentActive);

    const invitation = await prisma.hospitalStaffInvitation.create({
      data: {
        hospitalId: ids.hospitalA,
        invitedEmail: 'prisma22@example.test',
        normalizedEmail: 'prisma22@example.test',
        role: 'RECEPTIONIST',
        tokenDigest: Buffer.alloc(32, 9),
        pendingKey: `${ids.hospitalA}|prisma22@example.test|RECEPTIONIST`,
        expiresAt: new Date(Date.now() + 72 * 3_600_000),
        invitedById: ids.adminUser,
      },
      select: { id: true, status: true, tokenVersion: true, version: true },
    });
    expect(invitation).toMatchObject({ status: 'PENDING', tokenVersion: 1, version: 1 });

    const join = await prisma.membershipDepartment.create({
      data: {
        membershipId: ids.membershipDoctor,
        departmentId: ids.departmentActive,
        hospitalId: ids.hospitalA,
      },
      select: { id: true },
    });
    expect(join.id).toBeTruthy();
  });

  it('legacy normalized collisions fail the migration loudly in a separate database', async () => {
    const collisionDbName = freshDatabaseName('voz22_upgrade_collision');
    const collisionPrisma = await createTestDatabase(baseUrl, collisionDbName);
    try {
      await applyMigration(collisionPrisma, MIGRATION_PHASE1);
      await applyMigration(collisionPrisma, MIGRATION_PHASE21);
      await applyMigration(collisionPrisma, MIGRATION_PHASE212);
      const hospital = await collisionPrisma.hospital.create({
        data: {
          name: 'Collision Hospital',
          slug: `collision-${uniqueSuffix()}`,
          contactEmail: 'collision@example.test',
          status: 'ACTIVE',
        },
        select: { id: true },
      });
      await collisionPrisma.$executeRawUnsafe(
        `INSERT INTO "Department" ("id", "hospitalId", "name", "status", "createdAt", "updatedAt")
         VALUES (gen_random_uuid(), $1::uuid, 'Cardiology', 'ACTIVE', now(), now())`,
        hospital.id,
      );
      await collisionPrisma.$executeRawUnsafe(
        `INSERT INTO "Department" ("id", "hospitalId", "name", "status", "createdAt", "updatedAt")
         VALUES (gen_random_uuid(), $1::uuid, ' cardiology ', 'ACTIVE', now(), now())`,
        hospital.id,
      );
      await expect(applyMigration(collisionPrisma, MIGRATION_PHASE22)).rejects.toThrow(
        /duplicat|already exists|unique/i,
      );
    } finally {
      await collisionPrisma.$disconnect();
      await dropTestDatabase(baseUrl, collisionDbName);
    }
  }, 240_000);

  it('schema drift check: upgraded database matches schema.prisma exactly', async () => {
    const url = databaseUrlFor(baseUrl, DB_NAME);
    const { stdout, stderr } = await execFileAsync(
      'npx',
      [
        'prisma',
        'migrate',
        'diff',
        '--from-url',
        url,
        '--to-schema-datamodel',
        'prisma/schema.prisma',
        '--exit-code',
      ],
      {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: url },
        timeout: 180_000,
      },
    );
    const output = `${stdout}\n${stderr}`.trim();
    expect(output).not.toMatch(/^ALTER TABLE|^CREATE TABLE|^DROP /m);
  }, 240_000);
});
