import type { Request, Response } from 'express';
import type {
  AdminHospitalApplicationsQuery,
  ApproveApplicationInput,
  CreateHospitalApplicationInput,
  HospitalLifecycleTransitionInput,
  PaginationQuery,
  RejectApplicationInput,
  RequestChangesInput,
  SubmitHospitalApplicationInput,
  UpdateHospitalApplicationInput,
  WithdrawHospitalApplicationInput,
} from '@vozavira/shared';
import type { HospitalApplicationService } from '../services/hospitalApplicationService.js';
import type { HospitalLifecycleService } from '../services/hospitalLifecycleService.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireAuthUser } from '../middleware/authenticate.js';
import { validatedBody, validatedParams, validatedQuery } from '../middleware/validate.js';
import { sendSuccess } from '../utils/errors.js';

interface ApplicationIdParams {
  applicationId: string;
}
interface HospitalIdParams {
  hospitalId: string;
}
interface ExpectedVersionBody {
  expectedVersion: number;
}

export function createHospitalApplicationController(service: HospitalApplicationService) {
  return {
    create: asyncHandler(async (req: Request, res: Response) => {
      const input = validatedBody<CreateHospitalApplicationInput>(req);
      sendSuccess(
        res,
        await service.createApplication(
          requireAuthUser(req),
          input,
          req.correlationId ?? 'unknown',
        ),
        201,
      );
    }),
    listMine: asyncHandler(async (req: Request, res: Response) => {
      const query = validatedQuery<PaginationQuery>(req);
      const { items, meta } = await service.listMine(requireAuthUser(req), query);
      sendSuccess(res, items, 200, meta);
    }),
    getMine: asyncHandler(async (req: Request, res: Response) => {
      const { applicationId } = validatedParams<ApplicationIdParams>(req);
      sendSuccess(res, await service.getMine(requireAuthUser(req), applicationId));
    }),
    updateMine: asyncHandler(async (req: Request, res: Response) => {
      const { applicationId } = validatedParams<ApplicationIdParams>(req);
      const input = validatedBody<UpdateHospitalApplicationInput>(req);
      sendSuccess(
        res,
        await service.updateMine(
          requireAuthUser(req),
          applicationId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),
    submit: asyncHandler(async (req: Request, res: Response) => {
      const { applicationId } = validatedParams<ApplicationIdParams>(req);
      const input = validatedBody<SubmitHospitalApplicationInput>(req);
      sendSuccess(
        res,
        await service.submit(
          requireAuthUser(req),
          applicationId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),
    withdraw: asyncHandler(async (req: Request, res: Response) => {
      const { applicationId } = validatedParams<ApplicationIdParams>(req);
      const input = validatedBody<WithdrawHospitalApplicationInput>(req);
      sendSuccess(
        res,
        await service.withdraw(
          requireAuthUser(req),
          applicationId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),
  };
}

export function createPlatformHospitalController(service: HospitalLifecycleService) {
  return {
    listApplications: asyncHandler(async (req: Request, res: Response) => {
      const query = validatedQuery<AdminHospitalApplicationsQuery>(req);
      const { items, meta } = await service.listApplications(query, query);
      sendSuccess(res, items, 200, meta);
    }),
    applicationStats: asyncHandler(async (_req: Request, res: Response) => {
      sendSuccess(res, await service.applicationStats());
    }),
    getApplication: asyncHandler(async (req: Request, res: Response) => {
      const { applicationId } = validatedParams<ApplicationIdParams>(req);
      sendSuccess(res, await service.getApplicationDetail(applicationId));
    }),
    beginReview: asyncHandler(async (req: Request, res: Response) => {
      const { applicationId } = validatedParams<ApplicationIdParams>(req);
      const input = validatedBody<ExpectedVersionBody>(req);
      sendSuccess(
        res,
        await service.beginReview(
          requireAuthUser(req),
          applicationId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),
    requestChanges: asyncHandler(async (req: Request, res: Response) => {
      const { applicationId } = validatedParams<ApplicationIdParams>(req);
      const input = validatedBody<RequestChangesInput>(req);
      sendSuccess(
        res,
        await service.requestChanges(
          requireAuthUser(req),
          applicationId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),
    approve: asyncHandler(async (req: Request, res: Response) => {
      const { applicationId } = validatedParams<ApplicationIdParams>(req);
      const input = validatedBody<ApproveApplicationInput>(req);
      sendSuccess(
        res,
        await service.approve(
          requireAuthUser(req),
          applicationId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),
    reject: asyncHandler(async (req: Request, res: Response) => {
      const { applicationId } = validatedParams<ApplicationIdParams>(req);
      const input = validatedBody<RejectApplicationInput>(req);
      sendSuccess(
        res,
        await service.reject(
          requireAuthUser(req),
          applicationId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),
    getHospital: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      sendSuccess(res, await service.getAdminHospital(hospitalId));
    }),
    listLifecycle: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      const query = validatedQuery<PaginationQuery>(req);
      const { items, meta } = await service.listLifecycle(hospitalId, query);
      sendSuccess(res, items, 200, meta);
    }),
    transitionLifecycle: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      const input = validatedBody<HospitalLifecycleTransitionInput>(req);
      sendSuccess(
        res,
        await service.transitionLifecycle(
          requireAuthUser(req),
          hospitalId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),
    listAllLifecycle: asyncHandler(async (req: Request, res: Response) => {
      const query = validatedQuery<PaginationQuery>(req);
      const { items, meta } = await service.listAllLifecycle(query);
      sendSuccess(res, items, 200, meta);
    }),
  };
}
