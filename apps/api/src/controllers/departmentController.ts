import type { Request, Response } from 'express';
import type {
  CreateDepartmentInput,
  DepartmentArchiveInput,
  DepartmentQuery,
  DepartmentRestoreInput,
  PaginationQuery,
  UpdateDepartmentInput,
} from '@vozavira/shared';
import type { DepartmentService } from '../services/departmentService.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireAuthUser } from '../middleware/authenticate.js';
import { validatedBody, validatedParams, validatedQuery } from '../middleware/validate.js';
import { sendSuccess } from '../utils/errors.js';

interface HospitalIdParams {
  hospitalId: string;
}
interface DepartmentParams extends HospitalIdParams {
  departmentId: string;
}

export function createDepartmentController(departmentService: DepartmentService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      const query = validatedQuery<DepartmentQuery>(req);
      const { items, meta } = await departmentService.list(hospitalId, query);
      sendSuccess(res, items, 200, meta);
    }),

    get: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, departmentId } = validatedParams<DepartmentParams>(req);
      sendSuccess(res, await departmentService.get(hospitalId, departmentId));
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      const input = validatedBody<CreateDepartmentInput>(req);
      sendSuccess(
        res,
        await departmentService.create(
          requireAuthUser(req),
          hospitalId,
          input,
          req.correlationId ?? 'unknown',
        ),
        201,
      );
    }),

    update: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, departmentId } = validatedParams<DepartmentParams>(req);
      const input = validatedBody<UpdateDepartmentInput>(req);
      sendSuccess(
        res,
        await departmentService.update(
          requireAuthUser(req),
          hospitalId,
          departmentId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),

    archive: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, departmentId } = validatedParams<DepartmentParams>(req);
      const input = validatedBody<DepartmentArchiveInput>(req);
      sendSuccess(
        res,
        await departmentService.archive(
          requireAuthUser(req),
          hospitalId,
          departmentId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),

    restore: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, departmentId } = validatedParams<DepartmentParams>(req);
      const input = validatedBody<DepartmentRestoreInput>(req);
      sendSuccess(
        res,
        await departmentService.restore(
          requireAuthUser(req),
          hospitalId,
          departmentId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),

    history: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, departmentId } = validatedParams<DepartmentParams>(req);
      const query = validatedQuery<PaginationQuery>(req);
      const { items, meta } = await departmentService.history(hospitalId, departmentId, query);
      sendSuccess(res, items, 200, meta);
    }),
  };
}
