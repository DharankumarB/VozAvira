import type { Request, Response } from 'express';
import type {
  AssignDepartmentsInput,
  HospitalStaffQuery,
  MembershipTransitionInput,
  PaginationQuery,
} from '@vozavira/shared';
import type { StaffService } from '../services/staffService.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireAuthUser } from '../middleware/authenticate.js';
import { validatedBody, validatedParams, validatedQuery } from '../middleware/validate.js';
import { sendSuccess } from '../utils/errors.js';

interface HospitalIdParams {
  hospitalId: string;
}
interface MembershipParams extends HospitalIdParams {
  membershipId: string;
}

export function createStaffController(staffService: StaffService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      const query = validatedQuery<HospitalStaffQuery>(req);
      const { items, meta } = await staffService.list(hospitalId, query);
      sendSuccess(res, items, 200, meta);
    }),

    summary: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      sendSuccess(res, await staffService.counts(hospitalId));
    }),

    get: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, membershipId } = validatedParams<MembershipParams>(req);
      sendSuccess(res, await staffService.get(hospitalId, membershipId));
    }),

    own: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      sendSuccess(res, await staffService.ownMembership(requireAuthUser(req), hospitalId));
    }),

    assignDepartments: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, membershipId } = validatedParams<MembershipParams>(req);
      const input = validatedBody<AssignDepartmentsInput>(req);
      sendSuccess(
        res,
        await staffService.assignDepartments(
          requireAuthUser(req),
          hospitalId,
          membershipId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),

    suspend: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, membershipId } = validatedParams<MembershipParams>(req);
      const input = validatedBody<MembershipTransitionInput>(req);
      sendSuccess(
        res,
        await staffService.suspend(
          requireAuthUser(req),
          hospitalId,
          membershipId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),

    reactivate: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, membershipId } = validatedParams<MembershipParams>(req);
      const input = validatedBody<MembershipTransitionInput>(req);
      sendSuccess(
        res,
        await staffService.reactivate(
          requireAuthUser(req),
          hospitalId,
          membershipId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),

    revoke: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, membershipId } = validatedParams<MembershipParams>(req);
      const input = validatedBody<MembershipTransitionInput>(req);
      sendSuccess(
        res,
        await staffService.revoke(
          requireAuthUser(req),
          hospitalId,
          membershipId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),

    history: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, membershipId } = validatedParams<MembershipParams>(req);
      const query = validatedQuery<PaginationQuery>(req);
      const { items, meta } = await staffService.history(hospitalId, membershipId, query);
      sendSuccess(res, items, 200, meta);
    }),
  };
}
