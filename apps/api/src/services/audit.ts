import type { VozAviraRepository } from '../repositories/types.js';
import type { NewAuditEntry } from '../types/domain.js';
import type { Logger } from '../utils/logger.js';

/**
 * Best-effort audit writer for security-sensitive operations. Failures are
 * logged (with correlation id) but never leak internals to the client and
 * never silently succeed — the log line is the compensating signal reviewed
 * in operations. Entries contain no payloads, tokens or clinical data.
 */
export async function writeAudit(
  repo: VozAviraRepository,
  logger: Logger,
  entry: NewAuditEntry,
): Promise<void> {
  try {
    await repo.createAuditEntry(entry);
  } catch (error) {
    logger.error(
      { err: error, correlationId: entry.correlationId, action: entry.action },
      'Failed to write audit entry',
    );
  }
}
