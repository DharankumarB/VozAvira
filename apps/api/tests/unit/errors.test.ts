import { describe, expect, it } from 'vitest';
import { AppError, isUniqueViolation, normalizeError } from '../../src/utils/errors.js';

describe('error normalization (no internal leakage)', () => {
  it('passes AppError through unchanged', () => {
    const original = new AppError(403, 'FORBIDDEN', 'nope');
    expect(normalizeError(original)).toBe(original);
  });

  it('maps Prisma P2002 to a safe 409 CONFLICT without driver details', () => {
    const prismaLike = Object.assign(
      new Error('Unique constraint failed on the fields: (`email`) at https://internal/db'),
      { code: 'P2002' },
    );
    const normalized = normalizeError(prismaLike);
    expect(normalized.status).toBe(409);
    expect(normalized.code).toBe('CONFLICT');
    expect(normalized.message).not.toContain('internal');
  });

  it('maps Prisma P2025 to 404 NOT_FOUND', () => {
    const normalized = normalizeError(
      Object.assign(new Error('Record to update not found.'), { code: 'P2025' }),
    );
    expect(normalized.status).toBe(404);
    expect(normalized.code).toBe('NOT_FOUND');
  });

  it('maps unknown errors to a generic 500 and never echoes the original message', () => {
    const secret = 'connect postgres://user:hunter2@db.internal:5432/prod failed';
    const normalized = normalizeError(new Error(secret));
    expect(normalized.status).toBe(500);
    expect(normalized.code).toBe('INTERNAL_ERROR');
    expect(normalized.message).not.toContain('hunter2');
    expect(normalized.message).not.toContain('postgres');
  });

  it('detects unique violations for idempotent-sync race handling', () => {
    expect(isUniqueViolation(Object.assign(new Error('x'), { code: 'P2002' }))).toBe(true);
    expect(isUniqueViolation(new Error('x'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });
});
