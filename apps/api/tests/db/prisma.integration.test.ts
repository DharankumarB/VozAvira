import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';

/**
 * Prisma-over-networked-PostgreSQL integration suite.
 *
 * Prerequisites (CI provides these; see docs/TESTING.md):
 *   - TEST_DATABASE_URL pointing at an ISOLATED throwaway PostgreSQL database
 *   - `prisma migrate deploy` applied to it
 * Run: npm run test:db:prisma
 * This suite is intentionally separate from the default suite: it must never
 * be pointed at a development or production database.
 */
const url = process.env.TEST_DATABASE_URL;
if (!url) {
  throw new Error(
    'TEST_DATABASE_URL is not set. Refusing to guess a database: point it at an isolated PostgreSQL test database, run `prisma migrate deploy`, then re-run.',
  );
}

const prisma = new PrismaClient({ datasources: { db: { url } } });

async function clean() {
  await prisma.$transaction([
    prisma.auditLog.deleteMany({}),
    prisma.department.deleteMany({}),
    prisma.doctorProfile.deleteMany({}),
    prisma.hospitalMembership.deleteMany({}),
    prisma.platformRoleAssignment.deleteMany({}),
    prisma.userPreferences.deleteMany({}),
    prisma.patientProfile.deleteMany({}),
    prisma.hospital.deleteMany({}),
    prisma.user.deleteMany({}),
  ]);
}

describe('Prisma client against real PostgreSQL (isolated test DB)', () => {
  let userId: string;
  let hospitalId: string;

  beforeAll(async () => {
    await clean();
  }, 60_000);

  afterAll(async () => {
    await clean().catch(() => undefined);
    await prisma.$disconnect();
  });

  it('creates a tenant graph transactionally and reads it back', async () => {
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { firebaseUid: 'uid-prisma-1', email: 'prisma1@test.io', fullName: 'Prisma One' },
      });
      await tx.patientProfile.create({ data: { userId: user.id } });
      await tx.userPreferences.create({ data: { userId: user.id } });
      const hospital = await tx.hospital.create({
        data: {
          name: 'Prisma Hospital',
          slug: 'prisma-hospital',
          contactEmail: 'h@test.io',
          status: 'ACTIVE',
        },
      });
      const membership = await tx.hospitalMembership.create({
        data: { userId: user.id, hospitalId: hospital.id, role: 'DOCTOR' },
      });
      await tx.doctorProfile.create({
        data: { userId: user.id, hospitalId: hospital.id, displayName: 'Dr Prisma' },
      });
      return { user, hospital, membership };
    });
    userId = created.user.id;
    hospitalId = created.hospital.id;

    const aggregate = await prisma.user.findUnique({
      where: { id: userId },
      include: { memberships: { include: { hospital: true } }, doctorProfiles: true },
    });
    expect(aggregate?.memberships).toHaveLength(1);
    expect(aggregate?.memberships[0]?.hospital.slug).toBe('prisma-hospital');
    expect(aggregate?.doctorProfiles[0]?.verificationStatus).toBe('UNVERIFIED');
  });

  it('enforces the unique membership constraint at the database level (P2002)', async () => {
    await expect(
      prisma.hospitalMembership.create({
        data: { userId, hospitalId, role: 'RECEPTIONIST' },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('keeps tenants isolated in queries (membership join cannot cross hospitals)', async () => {
    const other = await prisma.hospital.create({
      data: {
        name: 'Other Hospital',
        slug: 'other-hospital',
        contactEmail: 'o@test.io',
        status: 'ACTIVE',
      },
    });
    const memberships = await prisma.hospitalMembership.findMany({
      where: { userId, hospitalId: other.id },
    });
    expect(memberships).toHaveLength(0);
  });

  it('cascades memberships but preserves anonymized audit history on user delete', async () => {
    await prisma.auditLog.create({
      data: {
        actorUserId: userId,
        hospitalId,
        action: 'hospital.update',
        resourceType: 'hospital',
        correlationId: 'corr-prisma-1',
        outcome: 'SUCCESS',
      },
    });
    await prisma.user.delete({ where: { id: userId } });

    const memberships = await prisma.hospitalMembership.findMany({ where: { userId } });
    expect(memberships).toHaveLength(0);
    const audit = await prisma.auditLog.findFirst({ where: { correlationId: 'corr-prisma-1' } });
    expect(audit?.actorUserId).toBeNull();
  });
});
