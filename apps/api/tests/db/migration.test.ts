import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

/**
 * Migration verification against a real PostgreSQL engine (PGlite = PostgreSQL
 * compiled to WebAssembly; identical SQL/enum/constraint semantics). This
 * suite proves the committed migration.sql applies cleanly and enforces the
 * Phase 1 invariants. The Prisma-client-over-TCP suite is separate
 * (prisma.integration.test.ts) because it needs a networked PostgreSQL.
 */
function loadMigrationSql(): string {
  const migrationsDir = join(process.cwd(), 'prisma', 'migrations');
  const folders = readdirSync(migrationsDir)
    .filter((name) => /^\d{14}_/.test(name))
    .sort();
  if (folders.length === 0) throw new Error('No migration folders found');
  return folders
    .map((folder) => readFileSync(join(migrationsDir, folder, 'migration.sql'), 'utf8'))
    .join('\n');
}

describe('Phase 1 migration SQL (real PostgreSQL semantics via PGlite)', () => {
  let db: PGlite;
  let userId: string;
  let hospitalId: string;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(loadMigrationSql());
  }, 60_000);

  afterAll(async () => {
    await db.close();
  });

  it('creates all Phase 1 tables with enums', async () => {
    const tables = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
    );
    const names = tables.rows.map((r) => r.table_name);
    expect(names).toEqual(
      expect.arrayContaining([
        'User',
        'PlatformRoleAssignment',
        'PatientProfile',
        'UserPreferences',
        'Hospital',
        'HospitalMembership',
        'DoctorProfile',
        'Department',
        'AuditLog',
      ]),
    );
    const enums = await db.query<{ typname: string }>(
      `SELECT typname FROM pg_type WHERE typtype = 'e' ORDER BY typname`,
    );
    expect(enums.rows.map((r) => r.typname)).toContain('MembershipRole');
    expect(enums.rows.map((r) => r.typname)).toContain('DoctorVerificationStatus');
  });

  it('inserts a tenant graph and rejects duplicate memberships (unique user+hospital)', async () => {
    const user = await db.query<{ id: string }>(
      `INSERT INTO "User" (id, "firebaseUid", email, "fullName", "updatedAt") VALUES (gen_random_uuid(), 'uid-db-1', 'db1@test.io', 'DB One', now()) RETURNING id`,
    );
    const hospital = await db.query<{ id: string }>(
      `INSERT INTO "Hospital" (id, name, slug, "contactEmail", "updatedAt") VALUES (gen_random_uuid(), 'DB Hospital', 'db-hospital', 'h@test.io', now()) RETURNING id`,
    );
    userId = user.rows[0]!.id;
    hospitalId = hospital.rows[0]!.id;
    await db.query(
      `INSERT INTO "HospitalMembership" (id, "userId", "hospitalId", role, "updatedAt") VALUES (gen_random_uuid(), $1, $2, 'DOCTOR', now())`,
      [userId, hospitalId],
    );
    await expect(
      db.query(
        `INSERT INTO "HospitalMembership" (id, "userId", "hospitalId", role, "updatedAt") VALUES (gen_random_uuid(), $1, $2, 'DOCTOR', now())`,
        [userId, hospitalId],
      ),
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it('rejects duplicate Firebase UIDs and department names within a hospital', async () => {
    await expect(
      db.query(
        `INSERT INTO "User" (id, "firebaseUid", email, "fullName", "updatedAt") VALUES (gen_random_uuid(), 'uid-db-1', 'other@test.io', 'X', now())`,
      ),
    ).rejects.toThrow(/duplicate key|unique/i);

    await db.query(
      `INSERT INTO "Department" (id, "hospitalId", name, "normalizedName", "updatedAt") VALUES (gen_random_uuid(), $1, 'Cardiology', 'cardiology', now())`,
      [hospitalId],
    );
    await expect(
      db.query(
        `INSERT INTO "Department" (id, "hospitalId", name, "normalizedName", "updatedAt") VALUES (gen_random_uuid(), $1, 'Cardiology', 'cardiology', now())`,
        [hospitalId],
      ),
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it('enforces foreign keys (no orphaned departments or profiles)', async () => {
    await expect(
      db.query(
        `INSERT INTO "Department" (id, "hospitalId", name, "normalizedName", "updatedAt") VALUES (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'Ghost', 'ghost', now())`,
      ),
    ).rejects.toThrow(/foreign key/i);
    await expect(
      db.query(
        `INSERT INTO "DoctorProfile" (id, "userId", "hospitalId", "displayName", "updatedAt") VALUES (gen_random_uuid(), $1, $2, 'Dr', now())`,
        ['00000000-0000-0000-0000-000000000000', hospitalId],
      ),
    ).rejects.toThrow(/foreign key/i);
  });

  it('rejects invalid enum values and defaults doctors to UNVERIFIED', async () => {
    await expect(
      db.query(
        `INSERT INTO "User" (id, "firebaseUid", email, "fullName", "accountStatus", "updatedAt") VALUES (gen_random_uuid(), 'uid-db-2', 'db2@test.io', 'X', 'BOGUS', now())`,
      ),
    ).rejects.toThrow(/invalid input value for enum/i);

    await db.query(
      `INSERT INTO "DoctorProfile" (id, "userId", "hospitalId", "displayName", "updatedAt") VALUES (gen_random_uuid(), $1, $2, 'Dr DB', now())`,
      [userId, hospitalId],
    );
    const profile = await db.query<{ verificationStatus: string }>(
      `SELECT "verificationStatus" FROM "DoctorProfile" WHERE "userId" = $1`,
      [userId],
    );
    expect(profile.rows[0]?.verificationStatus).toBe('UNVERIFIED');
  });

  it('cascades memberships on user delete but SET NULLs audit actors (payload-free history)', async () => {
    await db.query(
      `INSERT INTO "AuditLog" (id, "actorUserId", "hospitalId", action, "resourceType", "correlationId", outcome) VALUES (gen_random_uuid(), $1, $2, 'hospital.update', 'hospital', 'corr-db-1', 'SUCCESS')`,
      [userId, hospitalId],
    );
    await db.query(`DELETE FROM "User" WHERE id = $1`, [userId]);

    const memberships = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM "HospitalMembership"`,
    );
    expect(memberships.rows[0]?.count).toBe(0);
    const audit = await db.query<{ actorUserId: string | null }>(
      `SELECT "actorUserId" FROM "AuditLog"`,
    );
    expect(audit.rows[0]?.actorUserId).toBeNull();
  });
});
