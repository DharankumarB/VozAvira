import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';

/**
 * Utilities for the Phase 2.1.2 real-PostgreSQL acceptance suites.
 *
 * Fail-closed by design: without TEST_DATABASE_URL the suite throws at
 * import time (same convention as prisma.integration.test.ts), so a
 * missing database can never masquerade as a passing run. Each suite
 * creates its OWN throwaway database as a sibling of TEST_DATABASE_URL's
 * database and drops it afterwards; the base database is never mutated
 * beyond CREATE/DROP DATABASE. The base user must be able to create
 * databases (true for the CI service user).
 */

export const MIGRATION_PHASE1 = '20260101000000_init_phase1';
export const MIGRATION_PHASE21 = '20270102000000_phase21_hospital_onboarding';
export const MIGRATION_PHASE212 = '20270103000000_phase212_registration_reference_unique';
export const MIGRATION_PHASE22 = '20270104000000_phase22_department_staff_management';

export function requireTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. The Phase 2.1.2 PostgreSQL acceptance suites refuse to guess a database: point it at an isolated PostgreSQL (e.g. the CI service), then re-run.',
    );
  }
  return url;
}

export function freshDatabaseName(prefix: string): string {
  const rand = `${Date.now().toString(36)}${Math.floor(Math.random() * 1_000_000)
    .toString(36)
    .padStart(4, '0')}`;
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_]/g, '_');
}

export function databaseUrlFor(baseUrl: string, databaseName: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

export async function createTestDatabase(
  baseUrl: string,
  databaseName: string,
): Promise<PrismaClient> {
  const admin = new PrismaClient({ datasources: { db: { url: baseUrl } } });
  try {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${databaseName}"`);
  } finally {
    await admin.$disconnect();
  }
  return new PrismaClient({ datasources: { db: { url: databaseUrlFor(baseUrl, databaseName) } } });
}

export async function dropTestDatabase(baseUrl: string, databaseName: string): Promise<void> {
  const admin = new PrismaClient({ datasources: { db: { url: baseUrl } } });
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
  } finally {
    await admin.$disconnect();
  }
}

/**
 * Applies one committed migration.sql by executing its statements
 * sequentially. The committed Prisma-generated migrations contain no
 * dollar-quoted bodies and no semicolons inside string literals (verified
 * in review), so splitting on statement terminators is deterministic here;
 * any unexpected chunk fails the suite loudly instead of passing silently.
 */
export async function applyMigration(prisma: PrismaClient, folder: string): Promise<void> {
  const sql = readFileSync(
    join(process.cwd(), 'prisma', 'migrations', folder, 'migration.sql'),
    'utf8',
  );
  const statements = sql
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
    await prisma.$executeRawUnsafe(statement);
  }
}

/** Creates the test-only failure-injection trigger (dropped by clearInjectedFailure). */
export async function injectFailure(
  prisma: PrismaClient,
  opts: { table: string; event: 'INSERT' | 'UPDATE'; when?: string },
): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE OR REPLACE FUNCTION public.zz_phase212_fail() RETURNS trigger
    AS $fn$ BEGIN RAISE EXCEPTION 'Phase 2.1.2 injected failure'; END; $fn$
    LANGUAGE plpgsql
  `);
  await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS zz_phase212_fail ON "${opts.table}"`);
  const whenClause = opts.when ? ` WHEN (${opts.when})` : '';
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER zz_phase212_fail BEFORE ${opts.event} ON "${opts.table}" FOR EACH ROW${whenClause} EXECUTE FUNCTION public.zz_phase212_fail()`,
  );
}

export async function clearInjectedFailure(prisma: PrismaClient, table: string): Promise<void> {
  await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS zz_phase212_fail ON "${table}"`);
}

export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 1_000_000)
    .toString(36)
    .padStart(4, '0')}`;
}
