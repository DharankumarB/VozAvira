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
 * Phase 2.1.2 — real-PostgreSQL Phase 1 → 2.1 upgrade migration proof.
 *
 * Applies ONLY the Phase 1 migration, inserts representative synthetic
 * legacy data (users, hospitals in ACTIVE and ONBOARDING states,
 * memberships, department, doctor profile, platform role, audit row),
 * records identifiers/relationships, then applies
 * `20270102000000_phase21_hospital_onboarding` and verifies preservation,
 * legacy defaults/nullables, absence of fabricated approvals/history,
 * Prisma-client compatibility, and zero schema drift.
 *
 * Requires TEST_DATABASE_URL (fail-closed); executed by the CI `database`
 * job. The Phase 1 migration file itself is never modified.
 */
const baseUrl = requireTestDatabaseUrl();
const DB_NAME = freshDatabaseName('voz212_upgrade');
const execFileAsync = promisify(execFile);

let prisma: PrismaClient;

const ids = {
  adminUser: randomUUID(),
  memberUser: randomUUID(),
  hospitalActive: randomUUID(),
  hospitalOnboarding: randomUUID(),
  membershipAdmin: randomUUID(),
  membershipDoctor: randomUUID(),
  department: randomUUID(),
  doctorProfile: randomUUID(),
  platformRole: randomUUID(),
  audit: randomUUID(),
  patientProfile: randomUUID(),
};

const slug = `legacy-general-${uniqueSuffix()}`;

async function insertLegacyFixture(): Promise<void> {
  const raw = (sql: string, ...params: unknown[]) => prisma.$executeRawUnsafe(sql, ...params);

  await raw(
    `INSERT INTO "User" ("id", "firebaseUid", "email", "fullName", "accountStatus", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::text, $3::text, $4::text, 'ACTIVE', now(), now())`,
    ids.adminUser,
    'uid-legacy-admin',
    'legacy.admin@example.test',
    'Legacy Admin',
  );
  await raw(
    `INSERT INTO "User" ("id", "firebaseUid", "email", "fullName", "accountStatus", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::text, $3::text, $4::text, 'ACTIVE', now(), now())`,
    ids.memberUser,
    'uid-legacy-member',
    'legacy.member@example.test',
    'Legacy Member',
  );
  await raw(
    `INSERT INTO "PatientProfile" ("id", "userId", "createdAt", "updatedAt") VALUES ($1::uuid, $2::uuid, now(), now())`,
    ids.patientProfile,
    ids.memberUser,
  );
  await raw(
    `INSERT INTO "PlatformRoleAssignment" ("id", "userId", "role", "createdAt") VALUES ($1::uuid, $2::uuid, 'PLATFORM_ADMIN', now())`,
    ids.platformRole,
    ids.adminUser,
  );
  await raw(
    `INSERT INTO "Hospital" ("id", "name", "slug", "contactEmail", "contactPhone", "address", "timeZone", "status", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, 'ACTIVE', now(), now())`,
    ids.hospitalActive,
    'Legacy General Hospital',
    slug,
    'contact@legacy.example.test',
    '+91 90000 22222',
    '42 Legacy Road, Chennai',
    'Asia/Kolkata',
  );
  await raw(
    `INSERT INTO "Hospital" ("id", "name", "slug", "contactEmail", "timeZone", "status", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::text, $3::text, $4::text, $5::text, 'ONBOARDING', now(), now())`,
    ids.hospitalOnboarding,
    'Legacy Onboarding Hospital',
    `legacy-onboarding-${uniqueSuffix()}`,
    'onboarding@legacy.example.test',
    'Asia/Kolkata',
  );
  await raw(
    `INSERT INTO "HospitalMembership" ("id", "userId", "hospitalId", "role", "status", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::uuid, $3::uuid, 'HOSPITAL_ADMIN', 'ACTIVE', now(), now())`,
    ids.membershipAdmin,
    ids.adminUser,
    ids.hospitalActive,
  );
  await raw(
    `INSERT INTO "HospitalMembership" ("id", "userId", "hospitalId", "role", "status", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::uuid, $3::uuid, 'DOCTOR', 'ACTIVE', now(), now())`,
    ids.membershipDoctor,
    ids.memberUser,
    ids.hospitalActive,
  );
  await raw(
    `INSERT INTO "Department" ("id", "hospitalId", "name", "status", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::uuid, $3::text, 'ACTIVE', now(), now())`,
    ids.department,
    ids.hospitalActive,
    'Legacy General Medicine',
  );
  await raw(
    `INSERT INTO "DoctorProfile" ("id", "userId", "hospitalId", "displayName", "verificationStatus", "createdAt", "updatedAt")
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::text, 'UNVERIFIED', now(), now())`,
    ids.doctorProfile,
    ids.memberUser,
    ids.hospitalActive,
    'Dr Legacy',
  );
  await raw(
    `INSERT INTO "AuditLog" ("id", "actorUserId", "hospitalId", "action", "resourceType", "resourceId", "correlationId", "outcome", "createdAt")
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::text, $5::text, $6::uuid, $7::text, 'SUCCESS', now())`,
    ids.audit,
    ids.adminUser,
    ids.hospitalActive,
    'hospital.create',
    'hospital',
    ids.hospitalActive,
    'legacy-correlation-1',
  );
}

interface LegacyHospitalRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  contactEmail: string;
}

const LEGACY_COUNTS_SQL = `
  SELECT
    (SELECT count(*) FROM "User") AS users,
    (SELECT count(*) FROM "Hospital") AS hospitals,
    (SELECT count(*) FROM "HospitalMembership") AS memberships,
    (SELECT count(*) FROM "Department") AS departments,
    (SELECT count(*) FROM "DoctorProfile") AS doctor_profiles,
    (SELECT count(*) FROM "PlatformRoleAssignment") AS platform_roles,
    (SELECT count(*) FROM "PatientProfile") AS patient_profiles,
    (SELECT count(*) FROM "AuditLog") AS audit_logs
`;

beforeAll(async () => {
  prisma = await createTestDatabase(baseUrl, DB_NAME);
  await applyMigration(prisma, MIGRATION_PHASE1);
  await insertLegacyFixture();
}, 180_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await dropTestDatabase(baseUrl, DB_NAME);
}, 60_000);

describe('Phase 1 → 2.1 upgrade migration on real PostgreSQL', () => {
  it('applies the Phase 2.1 migration over populated Phase 1 data without error', async () => {
    await applyMigration(prisma, MIGRATION_PHASE21);
    await applyMigration(prisma, MIGRATION_PHASE212);
    // Phase 2.2 migration on top: legacy-data preservation assertions
    // below must hold through the CURRENT schema (see the drift check).
    await applyMigration(prisma, MIGRATION_PHASE22);
    const tables = await prisma.$queryRawUnsafe<Array<{ tablename: string }>>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN
       ('HospitalApplication', 'HospitalApplicationEvent', 'HospitalApplicationRevision', 'HospitalLifecycleEvent')
       ORDER BY tablename`,
    );
    expect(tables.map((t) => t.tablename)).toEqual([
      'HospitalApplication',
      'HospitalApplicationEvent',
      'HospitalApplicationRevision',
      'HospitalLifecycleEvent',
    ]);
  }, 120_000);

  it('preserves every legacy record with identical identifiers and values', async () => {
    const counts = await prisma.$queryRawUnsafe<Array<Record<string, bigint>>>(LEGACY_COUNTS_SQL);
    expect(counts[0]).toMatchObject({
      users: 2n,
      hospitals: 2n,
      memberships: 2n,
      departments: 1n,
      doctor_profiles: 1n,
      platform_roles: 1n,
      patient_profiles: 1n,
      audit_logs: 1n,
    });

    const active = await prisma.$queryRawUnsafe<LegacyHospitalRow[]>(
      `SELECT "id", "name", "slug", "status"::text AS "status", "contactEmail" FROM "Hospital" WHERE "id" = $1::uuid`,
      ids.hospitalActive,
    );
    expect(active[0]).toMatchObject({
      id: ids.hospitalActive,
      name: 'Legacy General Hospital',
      slug,
      status: 'ACTIVE',
      contactEmail: 'contact@legacy.example.test',
    });

    const onboarding = await prisma.$queryRawUnsafe<Array<{ status: string }>>(
      `SELECT "status"::text AS "status" FROM "Hospital" WHERE "id" = $1::uuid`,
      ids.hospitalOnboarding,
    );
    expect(onboarding[0]?.status).toBe('ONBOARDING');
  });

  it('legacy hospital columns default correctly: new fields null, lifecycleVersion 1, no fabricated approvals', async () => {
    const rows = (await prisma.$queryRawUnsafe(
      `SELECT "organizationType", "otherTypeDescription", "addressLine1", "addressLine2", "city",
              "stateRegion", "postalCode", "country", "website", "registrationReference", "description",
              "onboardingSource", "approvedAt", "approvedById", "statusChangedAt", "statusChangedById",
              "lifecycleVersion"
       FROM "Hospital" WHERE "id" = $1::uuid`,
      ids.hospitalActive,
    )) as Array<Record<string, unknown>>;
    const row = rows[0] ?? {};
    for (const column of [
      'organizationType',
      'otherTypeDescription',
      'addressLine1',
      'addressLine2',
      'city',
      'stateRegion',
      'postalCode',
      'country',
      'website',
      'registrationReference',
      'description',
      'onboardingSource',
      'approvedAt',
      'approvedById',
      'statusChangedAt',
      'statusChangedById',
    ]) {
      expect(row[column], column).toBeNull();
    }
    expect(row.lifecycleVersion).toBe(1);

    const fabricated = await prisma.$queryRawUnsafe<Array<Record<string, bigint>>>(
      `SELECT
         (SELECT count(*) FROM "HospitalApplication") AS applications,
         (SELECT count(*) FROM "HospitalApplicationEvent") AS events,
         (SELECT count(*) FROM "HospitalApplicationRevision") AS revisions,
         (SELECT count(*) FROM "HospitalLifecycleEvent") AS lifecycle_events`,
    );
    expect(fabricated[0]).toMatchObject({
      applications: 0n,
      events: 0n,
      revisions: 0n,
      lifecycle_events: 0n,
    });

    const audit = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT "action", "previousState", "newState", "reason" FROM "AuditLog" WHERE "id" = $1::uuid`,
      ids.audit,
    );
    expect(audit[0]).toMatchObject({
      action: 'hospital.create',
      previousState: null,
      newState: null,
      reason: null,
    });
  });

  it('relationships survive the upgrade (membership → hospital/user joins intact)', async () => {
    const joined = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT m."role"::text AS "role", m."status"::text AS "status", h."name" AS "hospitalName", u."email" AS "userEmail"
       FROM "HospitalMembership" m
       JOIN "Hospital" h ON h."id" = m."hospitalId"
       JOIN "User" u ON u."id" = m."userId"
       WHERE m."id" = $1::uuid`,
      ids.membershipDoctor,
    );
    expect(joined[0]).toMatchObject({
      role: 'DOCTOR',
      status: 'ACTIVE',
      hospitalName: 'Legacy General Hospital',
      userEmail: 'legacy.member@example.test',
    });
  });

  it('Prisma client queries and writes work against the migrated records', async () => {
    const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: ids.hospitalActive } });
    expect(hospital.slug).toBe(slug);
    expect(hospital.organizationType).toBeNull();
    expect(hospital.lifecycleVersion).toBe(1);
    expect(hospital.onboardingSource).toBeNull();

    const user = await prisma.user.findUniqueOrThrow({ where: { id: ids.memberUser } });
    expect(user.email).toBe('legacy.member@example.test');

    const application = await prisma.hospitalApplication.create({
      data: {
        applicantId: ids.memberUser,
        organizationName: 'Post-Upgrade Hospital',
        organizationType: 'GENERAL_HOSPITAL',
      },
      select: { id: true, status: true, version: true },
    });
    expect(application.status).toBe('DRAFT');
    expect(application.version).toBe(1);

    await prisma.hospital.update({
      where: { id: ids.hospitalActive },
      data: { organizationType: 'GENERAL_HOSPITAL', website: 'https://legacy.example.test' },
    });
    const updated = await prisma.hospital.findUniqueOrThrow({ where: { id: ids.hospitalActive } });
    expect(updated.organizationType).toBe('GENERAL_HOSPITAL');
  });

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
    // Exit-code mode: empty diff output (modulo CLI notices) means no drift.
    expect(output).not.toMatch(/^ALTER TABLE|^CREATE TABLE|^DROP /m);
  }, 240_000);
});
