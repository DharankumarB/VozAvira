import type { Request, Response } from 'express';
import type { AuthService } from '../services/authService.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireAuthUser } from '../middleware/authenticate.js';
import { sendSuccess, unauthorized } from '../utils/errors.js';

export function createAuthController(authService: AuthService) {
  return {
    /**
     * POST /auth/sync — provisions/refreshes the patient-only application
     * identity from the verified token. Any request body is ignored by
     * design (no express.json schema is applied on this route), so clients
     * cannot smuggle role/status fields into provisioning.
     */
    sync: asyncHandler(async (req: Request, res: Response) => {
      const identity = req.verifiedIdentity;
      if (!identity) throw unauthorized();
      const profile = await authService.syncIdentity(identity, req.correlationId ?? 'unknown');
      sendSuccess(res, profile, 200);
    }),

    /** GET /auth/me — accessible to disabled/suspended/unverified accounts so the client can explain their state. */
    me: asyncHandler(async (req: Request, res: Response) => {
      const actor = requireAuthUser(req);
      const profile = await authService.getProfileByUserId(
        actor.userId,
        actor.identity.emailVerified,
      );
      sendSuccess(res, profile);
    }),
  };
}
