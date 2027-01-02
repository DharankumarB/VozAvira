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

const MIGRATION_FOLDERS = [
  '20260101000000_init_phase1',
  '20270102000000_phase21_hospital_onboarding',
  '20270103000000_phase212_registration_reference_unique',
  '20270104000000_phase22_department_staff_management',
];

function migrationSql(folder: string): string {
  return readFileSync(join(process.cwd(), 'prisma', 'migrations', folder, 'migration.sql'), 'utf8');
}

/**
 * Applies one migration the same way tests/db/pgPhase21Utils.applyMigration
 * does on real PostgreSQL (naive statement split). Proving the Phase 2.2
 * migration survives that splitter here means the CI suites' setup works.
 */
async function applyChunked(db: PGlite, folder: string): Promise<void> {
  const statements = migrationSql(folder)
    .split(/;\s*\n/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => {
      const withoutComments = chunk
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim();
      return withoutComments.length > 0;
    });
  for (const statement of statements) {
    await db.exec(statement);
  }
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

describe('Phase 2.2 migration SQL (real PostgreSQL semantics via PGlite)', () => {
  it('applies all migrations chunk-by-chunk (CI harness compatibility) and exposes the 2.2 enums', async () => {
    const db = new PGlite();
    try {
      for (const folder of MIGRATION_FOLDERS) {
        await applyChunked(db, folder);
      }
      const invitationStatuses = await db.query<{ enumlabel: string }>(
        `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'StaffInvitationStatus' ORDER BY e.enumsortorder`,
      );
      expect(invitationStatuses.rows.map((r) => r.enumlabel)).toEqual([
        'PENDING',
        'ACCEPTED',
        'DECLINED',
        'REVOKED',
        'EXPIRED',
      ]);
      const departmentStatuses = await db.query<{ enumlabel: string }>(
        `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'DepartmentStatus'`,
      );
      const labels = departmentStatuses.rows.map((r) => r.enumlabel);
      expect(labels).toContain('ARCHIVED');
      expect(labels).not.toContain('INACTIVE');
      const tables = await db.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
      );
      expect(tables.rows.map((r) => r.table_name)).toEqual(
        expect.arrayContaining([
          'HospitalStaffInvitation',
          'MembershipDepartment',
          'InvitationDepartment',
        ]),
      );
    } finally {
      await db.close();
    }
  }, 120_000);

  it('backfills normalizedName and renames INACTIVE to ARCHIVED when upgrading legacy data', async () => {
    const db = new PGlite();
    try {
      for (const folder of MIGRATION_FOLDERS.slice(0, 3)) {
        await applyChunked(db, folder);
      }
      const hospital = await db.query<{ id: string }>(
        `INSERT INTO "Hospital" (id, name, slug, "contactEmail", "updatedAt") VALUES (gen_random_uuid(), 'Legacy Hospital', 'legacy-hospital', 'l@test.io', now()) RETURNING id`,
      );
      const hospitalId = hospital.rows[0]!.id;
      await db.query(
        `INSERT INTO "Department" (id, "hospitalId", name, status, "updatedAt") VALUES (gen_random_uuid(), $1, '  Cardio   Logy ', 'ACTIVE', now())`,
        [hospitalId],
      );
      await db.query(
        `INSERT INTO "Department" (id, "hospitalId", name, status, "updatedAt") VALUES (gen_random_uuid(), $1, 'Old Ward', 'INACTIVE', now())`,
        [hospitalId],
      );

      await applyChunked(db, MIGRATION_FOLDERS[3]!);

      const departments = await db.query<{
        name: string;
        normalizedName: string;
        status: string;
        version: number;
      }>(`SELECT name, "normalizedName", status, version FROM "Department" ORDER BY name`);
      const byName = new Map(departments.rows.map((r) => [r.name, r]));
      expect(byName.get('  Cardio   Logy ')?.normalizedName).toBe('cardio logy');
      expect(byName.get('  Cardio   Logy ')?.status).toBe('ACTIVE');
      expect(byName.get('  Cardio   Logy ')?.version).toBe(1);
      expect(byName.get('Old Ward')?.status).toBe('ARCHIVED');
      expect(byName.get('Old Ward')?.normalizedName).toBe('old ward');
    } finally {
      await db.close();
    }
  }, 120_000);

  it('fails loudly (no silent merge) when legacy department names collide after normalization', async () => {
    const db = new PGlite();
    try {
      for (const folder of MIGRATION_FOLDERS.slice(0, 3)) {
        await applyChunked(db, folder);
      }
      const hospital = await db.query<{ id: string }>(
        `INSERT INTO "Hospital" (id, name, slug, "contactEmail", "updatedAt") VALUES (gen_random_uuid(), 'Collision Hospital', 'collision-hospital', 'c@test.io', now()) RETURNING id`,
      );
      const hospitalId = hospital.rows[0]!.id;
      await db.query(
        `INSERT INTO "Department" (id, "hospitalId", name, "updatedAt") VALUES (gen_random_uuid(), $1, 'Cardiology', now())`,
        [hospitalId],
      );
      await db.query(
        `INSERT INTO "Department" (id, "hospitalId", name, "updatedAt") VALUES (gen_random_uuid(), $1, ' cardiology ', now())`,
        [hospitalId],
      );
      await expect(applyChunked(db, MIGRATION_FOLDERS[3]!)).rejects.toThrow(
        /duplicate key|unique/i,
      );
    } finally {
      await db.close();
    }
  }, 120_000);

  it('enforces pendingKey uniqueness among PENDING invitations and releases it on terminal states', async () => {
    const db = new PGlite();
    try {
      for (const folder of MIGRATION_FOLDERS) {
        await applyChunked(db, folder);
      }
      const admin = await db.query<{ id: string }>(
        `INSERT INTO "User" (id, "firebaseUid", email, "fullName", "updatedAt") VALUES (gen_random_uuid(), 'uid-22-admin', 'admin22@test.io', 'Admin22', now()) RETURNING id`,
      );
      const hospital = await db.query<{ id: string }>(
        `INSERT INTO "Hospital" (id, name, slug, "contactEmail", "updatedAt") VALUES (gen_random_uuid(), 'Invite Hospital', 'invite-hospital', 'i@test.io', now()) RETURNING id`,
      );
      const adminId = admin.rows[0]!.id;
      const hospitalId = hospital.rows[0]!.id;
      const pendingKey = `${hospitalId}|doc22@test.io|DOCTOR`;
      const insertInvitation = (digestByte: string, status: string, key: string | null) =>
        db.query(
          `INSERT INTO "HospitalStaffInvitation" (id, "hospitalId", "invitedEmail", "normalizedEmail", role, status, "tokenDigest", "pendingKey", "expiresAt", "invitedById", "updatedAt")
           VALUES (gen_random_uuid(), $1, 'Doc22@Test.io', 'doc22@test.io', 'DOCTOR', $2, '\\x${digestByte}'::bytea, $3, now() + interval '3 days', $4, now())`,
          [hospitalId, status, key, adminId],
        );

      await insertInvitation('aa', 'PENDING', pendingKey);
      await expect(insertInvitation('bb', 'PENDING', pendingKey)).rejects.toThrow(
        /duplicate key|unique/i,
      );
      // A terminal row must release the key (CHECK constraint keeps them in sync).
      await db.query(
        `UPDATE "HospitalStaffInvitation" SET status = 'REVOKED', "pendingKey" = NULL WHERE "pendingKey" = $1`,
        [pendingKey],
      );
      await insertInvitation('cc', 'PENDING', pendingKey);
      // The CHECK forbids pendingKey on terminal rows and requires it while PENDING.
      await expect(
        db.query(
          `UPDATE "HospitalStaffInvitation" SET status = 'EXPIRED' WHERE status = 'PENDING'`,
        ),
      ).rejects.toThrow(/check constraint/i);
    } finally {
      await db.close();
    }
  }, 120_000);

  it('enforces composite tenant FKs on MembershipDepartment (cross-hospital assignment is impossible)', async () => {
    const db = new PGlite();
    try {
      for (const folder of MIGRATION_FOLDERS) {
        await applyChunked(db, folder);
      }
      const hospitalA = await db.query<{ id: string }>(
        `INSERT INTO "Hospital" (id, name, slug, "contactEmail", "updatedAt") VALUES (gen_random_uuid(), 'Hospital A22', 'hospital-a22', 'a@test.io', now()) RETURNING id`,
      );
      const hospitalB = await db.query<{ id: string }>(
        `INSERT INTO "Hospital" (id, name, slug, "contactEmail", "updatedAt") VALUES (gen_random_uuid(), 'Hospital B22', 'hospital-b22', 'b@test.io', now()) RETURNING id`,
      );
      const user = await db.query<{ id: string }>(
        `INSERT INTO "User" (id, "firebaseUid", email, "fullName", "updatedAt") VALUES (gen_random_uuid(), 'uid-22-doc', 'doc22b@test.io', 'Doc22', now()) RETURNING id`,
      );
      const aId = hospitalA.rows[0]!.id;
      const bId = hospitalB.rows[0]!.id;
      const userId = user.rows[0]!.id;
      const department = await db.query<{ id: string }>(
        `INSERT INTO "Department" (id, "hospitalId", name, "normalizedName", "updatedAt") VALUES (gen_random_uuid(), $1, 'Cardiology', 'cardiology', now()) RETURNING id`,
        [aId],
      );
      const membership = await db.query<{ id: string }>(
        `INSERT INTO "HospitalMembership" (id, "userId", "hospitalId", role, "updatedAt") VALUES (gen_random_uuid(), $1, $2, 'DOCTOR', now()) RETURNING id`,
        [userId, bId],
      );
      // Membership belongs to hospital B, department to hospital A: the
      // composite (departmentId, hospitalId) FK must reject the join row.
      await expect(
        db.query(
          `INSERT INTO "MembershipDepartment" (id, "membershipId", "departmentId", "hospitalId") VALUES (gen_random_uuid(), $1, $2, $3)`,
          [membership.rows[0]!.id, department.rows[0]!.id, bId],
        ),
      ).rejects.toThrow(/foreign key/i);
      // Normalized department names are unique per hospital at the DB level.
      await expect(
        db.query(
          `INSERT INTO "Department" (id, "hospitalId", name, "normalizedName", "updatedAt") VALUES (gen_random_uuid(), $1, 'CARDIOLOGY', 'cardiology', now())`,
          [aId],
        ),
      ).rejects.toThrow(/duplicate key|unique/i);
    } finally {
      await db.close();
    }
  }, 120_000);
});
