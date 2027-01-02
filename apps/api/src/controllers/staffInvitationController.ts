import type { Request, Response } from 'express';
import type {
  AcceptStaffInvitationInput,
  CreateStaffInvitationInput,
  DeclineStaffInvitationInput,
  PaginationQuery,
  RevokeStaffInvitationInput,
  RotateStaffInvitationInput,
  StaffInvitationPreviewInput,
  StaffInvitationsQuery,
} from '@vozavira/shared';
import type { StaffInvitationService } from '../services/staffInvitationService.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireAuthUser } from '../middleware/authenticate.js';
import { validatedBody, validatedParams, validatedQuery } from '../middleware/validate.js';
import { sendSuccess } from '../utils/errors.js';

interface HospitalIdParams {
  hospitalId: string;
}
interface InvitationParams extends HospitalIdParams {
  invitationId: string;
}

export function createStaffInvitationController(service: StaffInvitationService) {
  return {
    // --- hospital-admin surface (tenant-guarded in routes) ---
    create: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      const input = validatedBody<CreateStaffInvitationInput>(req);
      sendSuccess(
        res,
        await service.create(
          requireAuthUser(req),
          hospitalId,
          input,
          req.correlationId ?? 'unknown',
        ),
        201,
      );
    }),

    list: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId } = validatedParams<HospitalIdParams>(req);
      const query = validatedQuery<StaffInvitationsQuery>(req);
      const { items, meta } = await service.list(hospitalId, query);
      sendSuccess(res, items, 200, meta);
    }),

    get: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, invitationId } = validatedParams<InvitationParams>(req);
      sendSuccess(res, await service.get(hospitalId, invitationId));
    }),

    rotate: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, invitationId } = validatedParams<InvitationParams>(req);
      const input = validatedBody<RotateStaffInvitationInput>(req);
      sendSuccess(
        res,
        await service.rotate(
          requireAuthUser(req),
          hospitalId,
          invitationId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),

    revoke: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, invitationId } = validatedParams<InvitationParams>(req);
      const input = validatedBody<RevokeStaffInvitationInput>(req);
      sendSuccess(
        res,
        await service.revoke(
          requireAuthUser(req),
          hospitalId,
          invitationId,
          input,
          req.correlationId ?? 'unknown',
        ),
      );
    }),

    history: asyncHandler(async (req: Request, res: Response) => {
      const { hospitalId, invitationId } = validatedParams<InvitationParams>(req);
      const query = validatedQuery<PaginationQuery>(req);
      const { items, meta } = await service.history(hospitalId, invitationId, query);
      sendSuccess(res, items, 200, meta);
    }),

    // --- invitee surface (authenticated + verified email; token in POST body only) ---
    preview: asyncHandler(async (req: Request, res: Response) => {
      const input = validatedBody<StaffInvitationPreviewInput>(req);
      sendSuccess(res, await service.preview(requireAuthUser(req), input.token));
    }),

    accept: asyncHandler(async (req: Request, res: Response) => {
      const input = validatedBody<AcceptStaffInvitationInput>(req);
      sendSuccess(
        res,
        await service.accept(requireAuthUser(req), input.token, req.correlationId ?? 'unknown'),
        201,
      );
    }),

    decline: asyncHandler(async (req: Request, res: Response) => {
      const input = validatedBody<DeclineStaffInvitationInput>(req);
      sendSuccess(
        res,
        await service.decline(requireAuthUser(req), input.token, req.correlationId ?? 'unknown'),
      );
    }),
  };
}
