import { defineConfig } from 'vitest/config';

// Default API suite: unit + HTTP integration tests with an in-memory
// repository adapter and a deterministic token verifier injected through
// createApp(). The adapter honours the same uniqueness rules as PostgreSQL
// (see tests/helpers/inMemoryRepository.ts). Tests that require the real
// database live in vitest.db.config.ts and are run separately (see TESTING.md).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    testTimeout: 20_000,
  },
});
