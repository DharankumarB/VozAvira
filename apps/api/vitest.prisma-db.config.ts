import { defineConfig } from 'vitest/config';

// Prisma-over-PostgreSQL suite (requires TEST_DATABASE_URL + migrate deploy).
// Kept separate from the default and PGlite suites so a missing test database
// can never be mistaken for a passing run. See docs/TESTING.md.
export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'tests/db/prisma.integration.test.ts',
      'tests/db/postgresPhase21Rollback.test.ts',
      'tests/db/postgresPhase21Upgrade.test.ts',
      'tests/db/postgresPhase22Rollback.test.ts',
      'tests/db/postgresPhase22Concurrency.test.ts',
      'tests/db/postgresPhase22Upgrade.test.ts',
    ],
    testTimeout: 120_000,
  },
});
