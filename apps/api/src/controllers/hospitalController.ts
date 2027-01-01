import type { Request, Response } from 'express';
import type {
  CreateDepartmentInput,
  PaginationQuery,
  ProvisionMembershipInput,
  UpdateDepartmentInput,
  UpdateHospitalInput,
} from '@vozavira/shared';
import type { HospitalService } from '../services/hospitalService.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { isPlatformAdmin, requireAuthUser } from '../middleware/authenticate.js';
import { validatedBody, validatedParams, validatedQuery } from '../middleware/validate.js';
import { sendSuccess } from '../utils/errors.js';

interface HospitalIdParams {
  hospitalId: string;
}
interface DepartmentParams extends HospitalIdParams {
  departmentId: string;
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

    listStaff: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      const query = validatedQuery<
        PaginationQuery & { role?: 'DOCTOR' | 'RECEPTIONIST' | 'HOSPITAL_ADMIN' }
      >(req);
      const { items, meta } = await hospitalService.listStaff(
        requireAuthUser(req),
        hospitalId,
        query,
        query.role,
      );
      sendSuccess(res, items, 200, meta);
    }),

    listDepartments: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      sendSuccess(res, await hospitalService.listDepartments(hospitalId));
    }),

    createDepartment: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      const input = validatedBody<CreateDepartmentInput>(req);
      sendSuccess(
        res,
        await hospitalService.createDepartment(
          requireAuthUser(req),
          hospitalId,
          input,
          req.correlationId ?? 'unknown',
        ),
        201,
      );
    }),

    updateDepartment: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, departmentId } = validatedParams<DepartmentParams>(req);
      const input = validatedBody<UpdateDepartmentInput>(req);
      sendSuccess(
        res,
        await hospitalService.updateDepartment(
          requireAuthUser(req),
          hospitalId,
          departmentId,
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
