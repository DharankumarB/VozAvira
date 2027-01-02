import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { PrismaVozAviraRepository } from '../../src/repositories/prismaRepository.js';
import { HospitalLifecycleService } from '../../src/services/hospitalLifecycleService.js';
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
 * Phase 2.1.2 — real-PostgreSQL rollback + concurrency acceptance suite.
 *
 * Runs the PRODUCTION services against the PRODUCTION Prisma repository on
 * a real PostgreSQL database created for this suite (and dropped after).
 * Failures are injected deterministically with test-only triggers
 * (BEFORE INSERT/UPDATE … RAISE EXCEPTION) at each write step of the
 * approval/lifecycle transactions; after each failure the suite asserts
 * the ACTUAL persisted state, proving no partial writes survive.
 *
 * Requires TEST_DATABASE_URL (fail-closed at import, see pgPhase21Utils);
 * executed by the CI `database` job (test:db:prisma). The in-memory
 * rollback tests remain supplementary and are NOT a substitute for this.
 */
const baseUrl = requireTestDatabaseUrl();
const DB_NAME = freshDatabaseName('voz212_rollback');

let prisma: PrismaClient;
let service: HospitalLifecycleService;

function reviewerActor(userId: string): AuthenticatedUser {
  // The service layer reads only `userId` on these paths (identity/aggregate
  // are populated by the auth middleware in HTTP flows; covered by the
  // Supertest suite). Cast keeps this focused on DB behavior.
  return { userId } as unknown as AuthenticatedUser;
}

interface SeededApplication {
  applicantId: string;
  reviewerId: string;
  applicationId: string;
  version: number;
}

async function seedUser(emailTag: string): Promise<{ id: string }> {
  const suffix = uniqueSuffix();
  return prisma.user.create({
    data: {
      firebaseUid: `uid-${emailTag}-${suffix}`,
      email: `${emailTag}-${suffix}@example.test`,
      fullName: `Phase212 ${emailTag}`,
      accountStatus: 'ACTIVE',
    },
    select: { id: true },
  });
}

async function seedReviewableApplication(
  opts: { organizationName?: string; registrationReference?: string } = {},
): Promise<SeededApplication> {
  const suffix = uniqueSuffix();
  const applicant = await seedUser('applicant');
  const reviewer = await seedUser('reviewer');
  const application = await prisma.hospitalApplication.create({
    data: {
      applicantId: applicant.id,
      organizationName: opts.organizationName ?? `Rollback Hospital ${suffix}`,
      organizationType: 'GENERAL_HOSPITAL',
      contactPersonName: 'Phase212 Applicant',
      contactEmail: `contact-${suffix}@example.test`,
      contactPhone: '+91 90000 00000',
      addressLine1: '1 Test Street',
      city: 'Chennai',
      stateRegion: 'Tamil Nadu',
      postalCode: '600001',
      country: 'India',
      timeZone: 'Asia/Kolkata',
      registrationReference: opts.registrationReference ?? `REG-RB-${suffix}`,
      status: 'UNDER_REVIEW',
      version: 3,
      submittedAt: new Date(),
      reviewerId: reviewer.id,
    },
    select: { id: true, version: true },
  });
  return {
    applicantId: applicant.id,
    reviewerId: reviewer.id,
    applicationId: application.id,
    version: application.version,
  };
}

async function assertApprovalRolledBack(fixture: SeededApplication, organizationName?: string) {
  const application = await prisma.hospitalApplication.findUniqueOrThrow({
    where: { id: fixture.applicationId },
  });
  expect(application.status).toBe('UNDER_REVIEW');
  expect(application.version).toBe(fixture.version);
  expect(application.createdHospitalId).toBeNull();

  const hospitals = organizationName
    ? await prisma.hospital.count({ where: { name: organizationName } })
    : await prisma.hospital.count({ where: { onboardingSource: 'APPLICATION' } });
  expect(hospitals).toBe(0);

  const memberships = await prisma.hospitalMembership.count({
    where: { userId: fixture.applicantId },
  });
  expect(memberships).toBe(0);

  const approveAudits = await prisma.auditLog.count({
    where: { action: 'hospital.application.approve', resourceId: fixture.applicationId },
  });
  expect(approveAudits).toBe(0);

  const lifecycleEvents = await prisma.hospitalLifecycleEvent.count({
    where: { actorId: fixture.reviewerId },
  });
  // No lifecycle event may exist for this (non-created) hospital: events are
  // keyed by hospital, and no hospital was created for this application.
  expect(lifecycleEvents).toBe(0);
}

beforeAll(async () => {
  prisma = await createTestDatabase(baseUrl, DB_NAME);
  await applyMigration(prisma, MIGRATION_PHASE1);
  await applyMigration(prisma, MIGRATION_PHASE21);
  await applyMigration(prisma, MIGRATION_PHASE212);
  // Phase 2.2: the generated client now expects the 2.2 columns
  // (e.g. HospitalMembership.lifecycleVersion); apply the migration so
  // this suite runs against the current schema like every other suite.
  await applyMigration(prisma, MIGRATION_PHASE22);
  service = new HospitalLifecycleService(
    new PrismaVozAviraRepository(prisma),
    createLogger('silent'),
  );
}, 180_000);

afterEach(async () => {
  // Reliable cleanup: every injected trigger is dropped after each case,
  // and the whole database is dropped in afterAll.
  for (const table of [
    'Hospital',
    'HospitalMembership',
    'HospitalApplication',
    'HospitalLifecycleEvent',
    'AuditLog',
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

describe('real PostgreSQL transactional approval — failure injection rollback', () => {
  it('positive control: approval without injection commits hospital + membership + audit', async () => {
    const fixture = await seedReviewableApplication();
    const result = await service.approve(
      reviewerActor(fixture.reviewerId),
      fixture.applicationId,
      { expectedVersion: fixture.version },
      'corr-positive',
    );
    expect(result.hospital.status).toBe('ACTIVE');
    const application = await prisma.hospitalApplication.findUniqueOrThrow({
      where: { id: fixture.applicationId },
    });
    expect(application.status).toBe('APPROVED');
    expect(application.createdHospitalId).toBe(result.hospital.id);
    expect(
      await prisma.hospitalMembership.count({
        where: {
          userId: fixture.applicantId,
          hospitalId: result.hospital.id,
          role: 'HOSPITAL_ADMIN',
        },
      }),
    ).toBe(1);
    expect(
      await prisma.auditLog.count({
        where: { action: 'hospital.application.approve', resourceId: fixture.applicationId },
      }),
    ).toBe(1);
  });

  it('hospital creation failure rolls back everything', async () => {
    const fixture = await seedReviewableApplication();
    const app = await prisma.hospitalApplication.findUniqueOrThrow({
      where: { id: fixture.applicationId },
    });
    await injectFailure(prisma, { table: 'Hospital', event: 'INSERT' });
    await expect(
      service.approve(
        reviewerActor(fixture.reviewerId),
        fixture.applicationId,
        { expectedVersion: fixture.version },
        'corr-hosp',
      ),
    ).rejects.toThrow();
    await clearInjectedFailure(prisma, 'Hospital');
    await assertApprovalRolledBack(fixture, app.organizationName);
  });

  it('initial administrator membership failure rolls back the hospital too', async () => {
    const fixture = await seedReviewableApplication();
    const app = await prisma.hospitalApplication.findUniqueOrThrow({
      where: { id: fixture.applicationId },
    });
    await injectFailure(prisma, { table: 'HospitalMembership', event: 'INSERT' });
    await expect(
      service.approve(
        reviewerActor(fixture.reviewerId),
        fixture.applicationId,
        { expectedVersion: fixture.version },
        'corr-member',
      ),
    ).rejects.toThrow();
    await clearInjectedFailure(prisma, 'HospitalMembership');
    await assertApprovalRolledBack(fixture, app.organizationName);
  });

  it('application approval-update failure leaves the application UNDER_REVIEW untouched', async () => {
    const fixture = await seedReviewableApplication();
    const app = await prisma.hospitalApplication.findUniqueOrThrow({
      where: { id: fixture.applicationId },
    });
    await injectFailure(prisma, {
      table: 'HospitalApplication',
      event: 'UPDATE',
      when: `NEW."status" = 'APPROVED' AND OLD."status" = 'UNDER_REVIEW'`,
    });
    await expect(
      service.approve(
        reviewerActor(fixture.reviewerId),
        fixture.applicationId,
        { expectedVersion: fixture.version },
        'corr-claim',
      ),
    ).rejects.toThrow();
    await clearInjectedFailure(prisma, 'HospitalApplication');
    await assertApprovalRolledBack(fixture, app.organizationName);
  });

  it('lifecycle-event creation failure rolls back provisioning', async () => {
    const fixture = await seedReviewableApplication();
    const app = await prisma.hospitalApplication.findUniqueOrThrow({
      where: { id: fixture.applicationId },
    });
    await injectFailure(prisma, { table: 'HospitalLifecycleEvent', event: 'INSERT' });
    await expect(
      service.approve(
        reviewerActor(fixture.reviewerId),
        fixture.applicationId,
        { expectedVersion: fixture.version },
        'corr-lifecycle',
      ),
    ).rejects.toThrow();
    await clearInjectedFailure(prisma, 'HospitalLifecycleEvent');
    await assertApprovalRolledBack(fixture, app.organizationName);
  });

  it('required audit-record failure rolls back provisioning (no success without audit)', async () => {
    const fixture = await seedReviewableApplication();
    const app = await prisma.hospitalApplication.findUniqueOrThrow({
      where: { id: fixture.applicationId },
    });
    await injectFailure(prisma, {
      table: 'AuditLog',
      event: 'INSERT',
      when: `NEW."action" = 'hospital.application.approve'`,
    });
    await expect(
      service.approve(
        reviewerActor(fixture.reviewerId),
        fixture.applicationId,
        { expectedVersion: fixture.version },
        'corr-audit',
      ),
    ).rejects.toThrow();
    await clearInjectedFailure(prisma, 'AuditLog');
    await assertApprovalRolledBack(fixture, app.organizationName);
  });

  it('lifecycle transition audit failure leaves hospital status and version unchanged', async () => {
    const admin = await seedUser('hospital-admin');
    const hospital = await prisma.hospital.create({
      data: {
        name: `Lifecycle Rollback Hospital ${uniqueSuffix()}`,
        slug: `lifecycle-rollback-${uniqueSuffix()}`,
        contactEmail: 'lc@example.test',
        timeZone: 'Asia/Kolkata',
        status: 'ACTIVE',
        lifecycleVersion: 1,
      },
      select: { id: true },
    });
    await prisma.hospitalMembership.create({
      data: { userId: admin.id, hospitalId: hospital.id, role: 'HOSPITAL_ADMIN', status: 'ACTIVE' },
    });
    await injectFailure(prisma, {
      table: 'AuditLog',
      event: 'INSERT',
      when: `NEW."action" = 'hospital.lifecycle.transition'`,
    });
    await expect(
      service.transitionLifecycle(
        reviewerActor(admin.id),
        hospital.id,
        {
          targetStatus: 'SUSPENDED',
          reason: 'Injected audit failure during lifecycle transition test.',
          expectedVersion: 1,
        },
        'corr-lc-audit',
      ),
    ).rejects.toThrow();
    await clearInjectedFailure(prisma, 'AuditLog');

    const after = await prisma.hospital.findUniqueOrThrow({ where: { id: hospital.id } });
    expect(after.status).toBe('ACTIVE');
    expect(after.lifecycleVersion).toBe(1);
    expect(await prisma.hospitalLifecycleEvent.count({ where: { hospitalId: hospital.id } })).toBe(
      0,
    );
    expect(
      await prisma.auditLog.count({
        where: { action: 'hospital.lifecycle.transition', hospitalId: hospital.id },
      }),
    ).toBe(0);
  });

  it('lifecycle hospital-update failure leaves status, version and history unchanged', async () => {
    const admin = await seedUser('hospital-admin');
    const hospital = await prisma.hospital.create({
      data: {
        name: `Lifecycle Update Hospital ${uniqueSuffix()}`,
        slug: `lifecycle-update-${uniqueSuffix()}`,
        contactEmail: 'lc2@example.test',
        timeZone: 'Asia/Kolkata',
        status: 'ACTIVE',
        lifecycleVersion: 1,
      },
      select: { id: true },
    });
    await prisma.hospitalMembership.create({
      data: { userId: admin.id, hospitalId: hospital.id, role: 'HOSPITAL_ADMIN', status: 'ACTIVE' },
    });
    await injectFailure(prisma, {
      table: 'Hospital',
      event: 'UPDATE',
      when: `NEW."status" = 'SUSPENDED' AND OLD."status" = 'ACTIVE'`,
    });
    await expect(
      service.transitionLifecycle(
        reviewerActor(admin.id),
        hospital.id,
        {
          targetStatus: 'SUSPENDED',
          reason: 'Injected hospital-update failure during lifecycle test.',
          expectedVersion: 1,
        },
        'corr-lc-update',
      ),
    ).rejects.toThrow();
    await clearInjectedFailure(prisma, 'Hospital');

    const after = await prisma.hospital.findUniqueOrThrow({ where: { id: hospital.id } });
    expect(after.status).toBe('ACTIVE');
    expect(after.lifecycleVersion).toBe(1);
    expect(await prisma.hospitalLifecycleEvent.count({ where: { hospitalId: hospital.id } })).toBe(
      0,
    );
  });
});

describe('real PostgreSQL concurrency & duplicate handling', () => {
  it('concurrent approvals of the same application create exactly one hospital and membership', async () => {
    const fixture = await seedReviewableApplication();
    const actor = reviewerActor(fixture.reviewerId);
    const results = await Promise.allSettled([
      service.approve(
        actor,
        fixture.applicationId,
        { expectedVersion: fixture.version },
        'corr-c1',
      ),
      service.approve(
        actor,
        fixture.applicationId,
        { expectedVersion: fixture.version },
        'corr-c2',
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled').length).toBeGreaterThanOrEqual(1);

    const application = await prisma.hospitalApplication.findUniqueOrThrow({
      where: { id: fixture.applicationId },
    });
    expect(application.status).toBe('APPROVED');
    expect(application.createdHospitalId).not.toBeNull();
    expect(
      await prisma.hospital.count({ where: { id: application.createdHospitalId as string } }),
    ).toBe(1);
    expect(await prisma.hospitalMembership.count({ where: { userId: fixture.applicantId } })).toBe(
      1,
    );
  });

  it('approval racing rejection ends in exactly one consistent outcome', async () => {
    const fixture = await seedReviewableApplication();
    const actor = reviewerActor(fixture.reviewerId);
    const results = await Promise.allSettled([
      service.approve(
        actor,
        fixture.applicationId,
        { expectedVersion: fixture.version },
        'corr-r1',
      ),
      service.reject(
        actor,
        fixture.applicationId,
        {
          expectedVersion: fixture.version,
          reason: 'Racing rejection with sufficient length.',
        },
        'corr-r2',
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

    const application = await prisma.hospitalApplication.findUniqueOrThrow({
      where: { id: fixture.applicationId },
    });
    if (application.status === 'APPROVED') {
      expect(application.createdHospitalId).not.toBeNull();
      expect(
        await prisma.hospital.count({ where: { id: application.createdHospitalId as string } }),
      ).toBe(1);
    } else {
      expect(application.status).toBe('REJECTED');
      expect(application.createdHospitalId).toBeNull();
      expect(
        await prisma.hospitalMembership.count({ where: { userId: fixture.applicantId } }),
      ).toBe(0);
    }
  });

  it('approval racing request-changes ends in exactly one consistent outcome', async () => {
    const fixture = await seedReviewableApplication();
    const actor = reviewerActor(fixture.reviewerId);
    const results = await Promise.allSettled([
      service.approve(
        actor,
        fixture.applicationId,
        { expectedVersion: fixture.version },
        'corr-q1',
      ),
      service.requestChanges(
        actor,
        fixture.applicationId,
        {
          expectedVersion: fixture.version,
          message: 'Racing change request with sufficient length.',
        },
        'corr-q2',
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

    const application = await prisma.hospitalApplication.findUniqueOrThrow({
      where: { id: fixture.applicationId },
    });
    if (application.status === 'APPROVED') {
      expect(application.createdHospitalId).not.toBeNull();
    } else {
      expect(application.status).toBe('CHANGES_REQUESTED');
      expect(application.createdHospitalId).toBeNull();
      expect(
        await prisma.hospitalMembership.count({ where: { userId: fixture.applicantId } }),
      ).toBe(0);
    }
  });

  it('concurrent lifecycle transitions: exactly one wins, audit and history agree', async () => {
    const admin = await seedUser('hospital-admin');
    const hospital = await prisma.hospital.create({
      data: {
        name: `Concurrent Lifecycle ${uniqueSuffix()}`,
        slug: `concurrent-lifecycle-${uniqueSuffix()}`,
        contactEmail: 'clc@example.test',
        timeZone: 'Asia/Kolkata',
        status: 'ACTIVE',
        lifecycleVersion: 1,
      },
      select: { id: true },
    });
    await prisma.hospitalMembership.create({
      data: { userId: admin.id, hospitalId: hospital.id, role: 'HOSPITAL_ADMIN', status: 'ACTIVE' },
    });
    const actor = reviewerActor(admin.id);
    const results = await Promise.allSettled([
      service.transitionLifecycle(
        actor,
        hospital.id,
        {
          targetStatus: 'SUSPENDED',
          reason: 'Concurrent suspension with sufficient length.',
          expectedVersion: 1,
        },
        'corr-l1',
      ),
      service.transitionLifecycle(
        actor,
        hospital.id,
        {
          targetStatus: 'DISABLED',
          reason: 'Concurrent disable with sufficient length.',
          expectedVersion: 1,
        },
        'corr-l2',
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const winnerTarget = results[0]?.status === 'fulfilled' ? 'SUSPENDED' : 'DISABLED';

    const after = await prisma.hospital.findUniqueOrThrow({ where: { id: hospital.id } });
    expect(after.lifecycleVersion).toBe(2);
    expect(after.status).toBe(winnerTarget);
    expect(await prisma.hospitalLifecycleEvent.count({ where: { hospitalId: hospital.id } })).toBe(
      1,
    );
    const audits = await prisma.auditLog.findMany({
      where: { action: 'hospital.lifecycle.transition', hospitalId: hospital.id },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]?.newState).toBe(after.status);
  });

  it('stale lifecycle version is rejected without side effects', async () => {
    const admin = await seedUser('hospital-admin');
    const hospital = await prisma.hospital.create({
      data: {
        name: `Stale Lifecycle ${uniqueSuffix()}`,
        slug: `stale-lifecycle-${uniqueSuffix()}`,
        contactEmail: 'stale@example.test',
        timeZone: 'Asia/Kolkata',
        status: 'ACTIVE',
        lifecycleVersion: 4,
      },
      select: { id: true },
    });
    await prisma.hospitalMembership.create({
      data: { userId: admin.id, hospitalId: hospital.id, role: 'HOSPITAL_ADMIN', status: 'ACTIVE' },
    });
    await expect(
      service.transitionLifecycle(
        reviewerActor(admin.id),
        hospital.id,
        {
          targetStatus: 'SUSPENDED',
          reason: 'Stale version attempt with sufficient length.',
          expectedVersion: 1,
        },
        'corr-stale',
      ),
    ).rejects.toMatchObject({ code: 'HOSPITAL_VERSION_CONFLICT' });
    const after = await prisma.hospital.findUniqueOrThrow({ where: { id: hospital.id } });
    expect(after.status).toBe('ACTIVE');
    expect(after.lifecycleVersion).toBe(4);
  });

  it('concurrent identical organization names settle to two hospitals with distinct slugs, no partial state', async () => {
    const suffix = uniqueSuffix();
    const twinName = `Concurrent Twin Hospital ${suffix}`;
    const first = await seedReviewableApplication({ organizationName: twinName });
    const second = await seedReviewableApplication({ organizationName: twinName });
    const actor = reviewerActor(first.reviewerId);

    const approveWithRetry = async (fixture: SeededApplication) => {
      try {
        return await service.approve(
          actor,
          fixture.applicationId,
          { expectedVersion: fixture.version },
          'corr-twin',
        );
      } catch {
        const fresh = await prisma.hospitalApplication.findUniqueOrThrow({
          where: { id: fixture.applicationId },
        });
        if (fresh.status === 'APPROVED') return null; // idempotent winner already applied
        return service.approve(
          actor,
          fixture.applicationId,
          { expectedVersion: fresh.version },
          'corr-twin-retry',
        );
      }
    };

    await Promise.all([approveWithRetry(first), approveWithRetry(second)]);

    const hospitals = await prisma.hospital.findMany({ where: { name: twinName } });
    expect(hospitals).toHaveLength(2);
    expect(new Set(hospitals.map((h) => h.slug)).size).toBe(2);
    for (const fixture of [first, second]) {
      const application = await prisma.hospitalApplication.findUniqueOrThrow({
        where: { id: fixture.applicationId },
      });
      expect(application.status).toBe('APPROVED');
      expect(application.createdHospitalId).not.toBeNull();
      expect(hospitals.some((h) => h.id === application.createdHospitalId)).toBe(true);
      expect(
        await prisma.hospitalMembership.count({ where: { userId: fixture.applicantId } }),
      ).toBe(1);
    }
  });

  it('concurrent duplicate registration references provision at most one hospital; loser stays cleanly UNDER_REVIEW', async () => {
    const suffix = uniqueSuffix();
    const sharedRef = `REG-DUP-${suffix}`;
    const first = await seedReviewableApplication({
      organizationName: `Duplicate Ref One ${suffix}`,
      registrationReference: sharedRef,
    });
    const second = await seedReviewableApplication({
      organizationName: `Duplicate Ref Two ${suffix}`,
      registrationReference: sharedRef,
    });
    const actor = reviewerActor(first.reviewerId);

    const results = await Promise.allSettled([
      service.approve(actor, first.applicationId, { expectedVersion: first.version }, 'corr-d1'),
      service.approve(actor, second.applicationId, { expectedVersion: second.version }, 'corr-d2'),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    expect(fulfilled.length).toBe(1);

    expect(await prisma.hospital.count({ where: { registrationReference: sharedRef } })).toBe(1);

    const loser = results[0]?.status === 'fulfilled' ? second : first;
    const loserApplication = await prisma.hospitalApplication.findUniqueOrThrow({
      where: { id: loser.applicationId },
    });
    expect(loserApplication.status).toBe('UNDER_REVIEW');
    expect(loserApplication.createdHospitalId).toBeNull();
    expect(await prisma.hospitalMembership.count({ where: { userId: loser.applicantId } })).toBe(0);

    // Deterministic post-state: retrying the loser still conflicts on the reference.
    await expect(
      service.approve(
        actor,
        loser.applicationId,
        { expectedVersion: loserApplication.version },
        'corr-d-retry',
      ),
    ).rejects.toMatchObject({ code: 'HOSPITAL_DUPLICATE_CONFLICT' });
  });
});
