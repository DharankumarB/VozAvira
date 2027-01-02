import type { Request, Response } from 'express';
import type { UpdatePreferencesInput, UpdateProfileInput } from '@vozavira/shared';
import type { ProfileService } from '../services/profileService.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireAuthUser } from '../middleware/authenticate.js';
import { validatedBody } from '../middleware/validate.js';
import { sendSuccess } from '../utils/errors.js';

export function createProfileController(profileService: ProfileService) {
  return {
    getProfile: asyncHandler(async (req: Request, res: Response) => {
      sendSuccess(res, await profileService.getProfile(requireAuthUser(req)));
    }),
    updateProfile: asyncHandler(async (req: Request, res: Response) => {
      const input = validatedBody<UpdateProfileInput>(req);
      sendSuccess(
        res,
        await profileService.updateProfile(
          requireAuthUser(req),
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),
    getPreferences: asyncHandler(async (req: Request, res: Response) => {
      sendSuccess(res, await profileService.getPreferences(requireAuthUser(req)));
    }),
    updatePreferences: asyncHandler(async (req: Request, res: Response) => {
      const input = validatedBody<UpdatePreferencesInput>(req);
      sendSuccess(
        res,
        await profileService.updatePreferences(
          requireAuthUser(req),
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),
  };
}
