import { defineConfig } from 'vitest/config';

// Real-PostgreSQL migration suite (PGlite). Applies the committed migration
// SQL and verifies constraints. No external database needed; run via
// `npm run test:db`. The Prisma-over-TCP suite lives in
// vitest.prisma-db.config.ts and requires TEST_DATABASE_URL. See docs/TESTING.md.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/db/migration.test.ts'],
    testTimeout: 60_000,
  },
});
