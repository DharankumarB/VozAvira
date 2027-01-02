/**
 * Emits a GitHub Actions notice annotation with machine-readable test
 * counts parsed from a Vitest or Playwright JSON report (D0.1 §11).
 *
 * Counts only — never prints test names, file contents, or environment
 * values, so it is safe to run in CI logs. Always exits 0: reporting must
 * never mask the underlying test step's own result.
 *
 * Usage: node scripts/report-test-counts.mjs <results.json> <label> <vitest|playwright>
 */
/* global process */
import { readFileSync } from 'node:fs';

const [file, label = 'tests', kind = 'vitest'] = process.argv.slice(2);

function notice(message) {
  process.stdout.write(`::notice title=Test counts::${message}\n`);
}

try {
  const report = JSON.parse(readFileSync(file, 'utf8'));
  if (kind === 'playwright') {
    const stats = report.stats ?? {};
    // Playwright semantics: `expected` passed first-try, `flaky` failed then
    // passed on retry (still a pass — job exits 0), `unexpected` truly failed.
    const flaky = stats.flaky ?? 0;
    const passed = (stats.expected ?? 0) + flaky;
    const failed = stats.unexpected ?? 0;
    const skipped = stats.skipped ?? 0;
    notice(
      `${label} total=${passed + failed + skipped} passed=${passed} failed=${failed} skipped=${skipped} flaky=${flaky}`,
    );
  } else {
    const passed = report.numPassedTests ?? 0;
    const failed = report.numFailedTests ?? 0;
    const skipped = (report.numPendingTests ?? 0) + (report.numTodoTests ?? 0);
    const total = report.numTotalTests ?? passed + failed + skipped;
    notice(`${label} total=${total} passed=${passed} failed=${failed} skipped=${skipped}`);
  }
} catch {
  notice(`${label} counts unavailable (no JSON report)`);
}
