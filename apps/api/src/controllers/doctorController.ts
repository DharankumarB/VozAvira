import type { Request, Response } from 'express';
import type { UpdateDoctorProfileInput } from '@vozavira/shared';
import type { DoctorService } from '../services/doctorService.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireAuthUser } from '../middleware/authenticate.js';
import { validatedBody, validatedParams } from '../middleware/validate.js';
import { sendSuccess } from '../utils/errors.js';

export function createDoctorController(doctorService: DoctorService) {
  return {
    getProfile: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<{ hospitalId: string }>(req);
      sendSuccess(res, await doctorService.getOwnProfile(requireAuthUser(req), hospitalId));
    }),
    updateProfile: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<{ hospitalId: string }>(req);
      const input = validatedBody<UpdateDoctorProfileInput>(req);
      sendSuccess(
        res,
        await doctorService.updateOwnProfile(
          requireAuthUser(req),
          hospitalId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),
  };
}
