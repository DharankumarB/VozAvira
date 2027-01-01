import type { Request, Response } from 'express';
import type { VozAviraRepository } from '../repositories/types.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { sendSuccess } from '../utils/errors.js';

export function createHealthController(repo: VozAviraRepository) {
  return {
    /** Liveness only — never touches dependencies. */
    health: (_req: Request, res: Response) => {
      sendSuccess(res, { status: 'ok', timestamp: new Date().toISOString() });
    },
    /** Readiness — verifies the database responds. 503 when it does not. */
    ready: asyncHandler(async (_req: Request, res: Response) => {
      const databaseOk = await repo.pingDatabase().catch(() => false);
      res.status(databaseOk ? 200 : 503).json({
        data: {
          status: databaseOk ? 'ready' : 'not-ready',
          database: databaseOk ? 'connected' : 'unavailable',
          timestamp: new Date().toISOString(),
        },
      });
    }),
  };
}
