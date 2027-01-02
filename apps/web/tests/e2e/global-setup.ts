import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { request, type FullConfig } from '@playwright/test';
import {
  E2E_PASSWORD,
  EMULATOR_BASE,
  markEmailVerified,
  signUpOrIn,
  syncWithBackend,
  type SeedMarker,
} from './helpers';

/**
 * Seeds the staging environment for workspace e2e tests:
 *  1. Creates emulator users (REST) and marks them verified (except the
 *     dedicated unverified-doctor fixture).
 *  2. Syncs each through the real backend (POST /auth/sync).
 *  3. Grants roles/memberships directly in the test database via Prisma
 *     (the same server-side provisioning paths operators use — never HTTP).
 * If the emulator/API/database are unreachable, writes { seeded: false }
 * so landing-only specs still run and workspace specs skip with a reason —
 * unless E2E_REQUIRE_SEED=1 (CI), where a seed failure fails the run.
 */

const USERS = {
  platform: { email: 'e2e.platform@vozavira.test', name: 'E2E Platform Admin' },
  adminA: { email: 'e2e.admin.a@vozavira.test', name: 'E2E Hospital Admin A' },
  doctorA: { email: 'e2e.doctor.a@vozavira.test', name: 'Dr E2E A' },
  receptionistA: { email: 'e2e.receptionist.a@vozavira.test', name: 'E2E Receptionist A' },
  adminB: { email: 'e2e.admin.b@vozavira.test', name: 'E2E Hospital Admin B' },
  doctorB: { email: 'e2e.doctor.b@vozavira.test', name: 'Dr E2E B' },
  patient: { email: 'e2e.patient@vozavira.test', name: 'E2E Patient' },
  doctorUnverified: { email: 'e2e.doctor.unverified@vozavira.test', name: 'Dr Unverified' },
} as const;

type UserKey = keyof typeof USERS;

function writeMarker(marker: SeedMarker): void {
  writeFileSync(
    join(process.cwd(), 'tests', 'e2e', '.seeded.json'),
    JSON.stringify(marker, null, 2),
  );
}

export default async function globalSetup(_config: FullConfig): Promise<void> {
  const api = await request.newContext();
  try {
    const health = await api.get(`${EMULATOR_BASE}/.json`).catch(() => null);
    if (!health || health.status() >= 500) {
      throw new Error(`Auth emulator unreachable at ${EMULATOR_BASE}`);
    }

    const profiles: Partial<Record<UserKey, { id: string }>> = {};
    for (const [key, user] of Object.entries(USERS)) {
      const { idToken, localId } = await signUpOrIn(api, user.email, E2E_PASSWORD);
      let token = idToken;
      if (key !== 'doctorUnverified') {
        await markEmailVerified(api, localId);
        // Sign in again so the token used for sync carries email_verified=true
        // (claims are baked in at issuance; the pre-update token does not).
        token = (await signUpOrIn(api, user.email, E2E_PASSWORD)).idToken;
      }
      const profile = await syncWithBackend(api, token);
      profiles[key as UserKey] = { id: String(profile.id) };
    }

    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error('DATABASE_URL is required for e2e seeding');

    // Imported dynamically so landing-only runs without Prisma generated
    // clients in this workspace still execute.
    const { PrismaClient } = await import('@prisma/client');
    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    try {
      const hospitalA = await prisma.hospital.upsert({
        where: { slug: 'e2e-city-general' },
        update: { status: 'ACTIVE' },
        create: {
          name: 'E2E City General',
          slug: 'e2e-city-general',
          contactEmail: 'contact@e2e-city-general.test',
          address: '1 E2E Street',
          timeZone: 'Asia/Kolkata',
          status: 'ACTIVE',
        },
      });
      const hospitalB = await prisma.hospital.upsert({
        where: { slug: 'e2e-river-specialty' },
        update: { status: 'ACTIVE' },
        create: {
          name: 'E2E River Specialty',
          slug: 'e2e-river-specialty',
          contactEmail: 'contact@e2e-river-specialty.test',
          address: '2 E2E Avenue',
          timeZone: 'Asia/Kolkata',
          status: 'ACTIVE',
        },
      });

      const grantPlatform = profiles.platform?.id;
      if (grantPlatform) {
        await prisma.platformRoleAssignment.upsert({
          where: { userId_role: { userId: grantPlatform, role: 'PLATFORM_ADMIN' } },
          update: {},
          create: { userId: grantPlatform, role: 'PLATFORM_ADMIN' },
        });
      }

      const memberships: Array<{
        userKey: UserKey;
        hospitalId: string;
        role: 'DOCTOR' | 'RECEPTIONIST' | 'HOSPITAL_ADMIN';
      }> = [
        { userKey: 'adminA', hospitalId: hospitalA.id, role: 'HOSPITAL_ADMIN' },
        { userKey: 'doctorA', hospitalId: hospitalA.id, role: 'DOCTOR' },
        { userKey: 'receptionistA', hospitalId: hospitalA.id, role: 'RECEPTIONIST' },
        { userKey: 'doctorUnverified', hospitalId: hospitalA.id, role: 'DOCTOR' },
        { userKey: 'adminB', hospitalId: hospitalB.id, role: 'HOSPITAL_ADMIN' },
        { userKey: 'doctorB', hospitalId: hospitalB.id, role: 'DOCTOR' },
      ];
      for (const entry of memberships) {
        const userId = profiles[entry.userKey]?.id;
        if (!userId) continue;
        await prisma.hospitalMembership.upsert({
          where: { userId_hospitalId: { userId, hospitalId: entry.hospitalId } },
          update: { role: entry.role, status: 'ACTIVE' },
          create: { userId, hospitalId: entry.hospitalId, role: entry.role, status: 'ACTIVE' },
        });
        if (entry.role === 'DOCTOR') {
          await prisma.doctorProfile.upsert({
            where: { userId_hospitalId: { userId, hospitalId: entry.hospitalId } },
            update: {},
            create: {
              userId,
              hospitalId: entry.hospitalId,
              displayName: USERS[entry.userKey].name,
              specialization: 'General Medicine (e2e)',
              verificationStatus: 'UNVERIFIED',
            },
          });
        }
      }

      await prisma.department.upsert({
        where: {
          hospitalId_normalizedName: {
            hospitalId: hospitalA.id,
            normalizedName: 'e2e general medicine',
          },
        },
        update: {},
        create: {
          hospitalId: hospitalA.id,
          name: 'E2E General Medicine',
          normalizedName: 'e2e general medicine',
          status: 'ACTIVE',
        },
      });

      writeMarker({
        seeded: true,
        users: Object.fromEntries(
          Object.values(USERS).map((user) => [
            user.email,
            { email: user.email, password: E2E_PASSWORD },
          ]),
        ) as NonNullable<SeedMarker['users']>,
        hospitals: {
          aId: hospitalA.id,
          aSlug: hospitalA.slug,
          bId: hospitalB.id,
          bSlug: hospitalB.slug,
        },
      });
    } finally {
      await prisma.$disconnect();
    }
  } catch (error) {
    // Landing/auth/responsive specs remain runnable; workspace specs skip.
    console.warn(
      `[e2e global-setup] staging seed skipped: ${error instanceof Error ? error.message : String(error)}`,
    );
    writeMarker({
      seeded: false,
      reason: error instanceof Error ? error.message : 'unknown seed failure',
    });
    if (process.env.E2E_REQUIRE_SEED === '1') {
      // CI provisions the emulator, API and database above, so a seed
      // failure there is a real test failure — never a silent skip of the
      // workspace journeys.
      throw error instanceof Error ? error : new Error(String(error));
    }
  } finally {
    await api.dispose();
  }
}
