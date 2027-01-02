import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import * as matchers from '@testing-library/jest-dom/matchers';
import { afterEach, expect } from 'vitest';

/**
 * Registers jest-dom matchers explicitly. Vitest 5's `expect` is a distinct
 * instance from any `expect` resolved through CJS side-effect imports, so
 * the standalone matchers entry + explicit extend is the reliable path.
 */
expect.extend(matchers);

afterEach(() => {
  cleanup();
});
