import type { Request, Response } from 'express';
import type { ProvisionMembershipInput, UpdateHospitalInput } from '@vozavira/shared';
import type { HospitalService } from '../services/hospitalService.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { isPlatformAdmin, requireAuthUser } from '../middleware/authenticate.js';
import { validatedBody, validatedParams, validatedQuery } from '../middleware/validate.js';
import { sendSuccess } from '../utils/errors.js';

interface HospitalIdParams {
  hospitalId: string;
}

export function createHospitalController(hospitalService: HospitalService) {
  return {
    listMine: asyncHandler(async (req: Request, res: Response) => {
      sendSuccess(res, await hospitalService.listMine(requireAuthUser(req)));
    }),

    getHospital: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      const membership = req.hospitalContext?.membership;
      const includeCounts = isPlatformAdmin(req) || membership?.role === 'HOSPITAL_ADMIN';
      sendSuccess(res, await hospitalService.getHospital(hospitalId, includeCounts));
    }),

    updateHospital: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      const input = validatedBody<UpdateHospitalInput>(req);
      sendSuccess(
        res,
        await hospitalService.updateHospital(
          requireAuthUser(req),
          hospitalId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),

    provisionMembership: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      const input = validatedBody<ProvisionMembershipInput>(req);
      sendSuccess(
        res,
        await hospitalService.provisionMembership(
          requireAuthUser(req),
          hospitalId,
          input,
          req.correlationId ?? 'unknown',
        ),
        201,
      );
    }),
  };
}
