import { ERROR_CODES, type ErrorCode, type PaginationMeta } from '@vozavira/shared';
import type { Response } from 'express';

/** Application error with a stable machine-readable code. */
export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export const unauthorized = (message = 'Authentication required.') =>
  new AppError(401, ERROR_CODES.UNAUTHENTICATED, message);
export const tokenExpired = () =>
  new AppError(401, ERROR_CODES.TOKEN_EXPIRED, 'Your session has expired. Please sign in again.');
export const tokenInvalid = () =>
  new AppError(401, ERROR_CODES.TOKEN_INVALID, 'Your session is invalid. Please sign in again.');
export const tokenRevoked = () =>
  new AppError(
    401,
    ERROR_CODES.TOKEN_REVOKED,
    'Your session has been revoked. Please sign in again.',
  );
export const forbidden = (message = 'You do not have permission to perform this action.') =>
  new AppError(403, ERROR_CODES.FORBIDDEN, message);
export const notFound = (message = 'The requested resource was not found.') =>
  new AppError(404, ERROR_CODES.NOT_FOUND, message);
export const conflict = (message: string) => new AppError(409, ERROR_CODES.CONFLICT, message);
export const validationFailed = (message: string, details?: unknown) =>
  new AppError(400, ERROR_CODES.VALIDATION_FAILED, message, details);
export const serviceUnavailable = (message = 'A required service is unavailable.') =>
  new AppError(503, ERROR_CODES.SERVICE_UNAVAILABLE, message);

export function sendSuccess<T>(res: Response, data: T, status = 200, meta?: PaginationMeta): void {
  res.status(status).json(meta ? { data, meta } : { data });
}

export function sendError(res: Response, error: AppError, correlationId: string): void {
  const body: Record<string, unknown> = {
    error: {
      code: error.code,
      message: error.message,
      correlationId,
      ...(error.details !== undefined ? { details: error.details } : {}),
    },
  };
  res.status(error.status).json(body);
}

/**
 * Normalizes unknown thrown values into a safe AppError. Production stack
 * traces and provider internals are NEVER sent to clients; the caller logs
 * the original error server-side under the correlation id.
 */
export function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  const candidate = error as { code?: unknown; name?: unknown } | null;
  if (candidate && typeof candidate === 'object') {
    // Prisma known request errors (matched by code, no client dependency here).
    if (candidate.code === 'P2002')
      return conflict('A record with the same unique value already exists.');
    if (candidate.code === 'P2025') return notFound();
    if (candidate.code === 'P2003')
      return conflict('The referenced record does not exist or is still in use.');
  }
  return new AppError(
    500,
    ERROR_CODES.INTERNAL_ERROR,
    'An unexpected error occurred. Please try again.',
  );
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    error !== null && typeof error === 'object' && (error as { code?: unknown }).code === 'P2002'
  );
}

/**
 * Repository-layer coded error (Phase 2.1 transactional operations). Keeps
 * the repository free of HTTP types while letting services map failures to
 * stable AppErrors via `toAppError`.
 */
export function codedRepoError(
  code: ErrorCode,
  status: number,
  message: string,
): Error & { code: ErrorCode; status: number } {
  return Object.assign(new Error(message), { code, status });
}

/** Maps a coded repository error onto an AppError; anything else passes through. */
export function toAppError(error: unknown): unknown {
  if (error instanceof AppError) return error;
  if (error !== null && typeof error === 'object') {
    const candidate = error as { code?: unknown; status?: unknown; message?: unknown };
    const knownCodes = new Set<string>(Object.values(ERROR_CODES));
    if (
      typeof candidate.code === 'string' &&
      knownCodes.has(candidate.code) &&
      typeof candidate.status === 'number' &&
      typeof candidate.message === 'string'
    ) {
      return new AppError(candidate.status, candidate.code as ErrorCode, candidate.message);
    }
  }
  return error;
}
