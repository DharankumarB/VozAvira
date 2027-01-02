import type { Request, Response } from 'express';
import type { PaginationQuery } from '@vozavira/shared';
import type { AdminService } from '../services/adminService.js';
import type { AppConfig } from '../config/env.js';
import type { AuthVerifier } from '../services/authVerifier.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { validatedQuery } from '../middleware/validate.js';
import { sendSuccess } from '../utils/errors.js';

export const API_VERSION = '0.1.0';

export function createAdminController(
  adminService: AdminService,
  config: AppConfig,
  authVerifier: AuthVerifier,
) {
  return {
    overview: asyncHandler(async (_req: Request, res: Response) => {
      sendSuccess(res, await adminService.overview());
    }),
    hospitals: asyncHandler(async (req: Request, res: Response) => {
      const query = validatedQuery<
        PaginationQuery & {
          search?: string;
          status?: 'ONBOARDING' | 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
          organizationType?: import('@vozavira/shared').OrganizationType;
        }
      >(req);
      const { items, meta } = await adminService.listHospitals(query, {
        ...(query.search ? { search: query.search } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.organizationType ? { organizationType: query.organizationType } : {}),
      });
      sendSuccess(res, items, 200, meta);
    }),
    users: asyncHandler(async (req: Request, res: Response) => {
      const query = validatedQuery<
        PaginationQuery & { status?: 'ACTIVE' | 'SUSPENDED' | 'DISABLED'; search?: string }
      >(req);
      const { items, meta } = await adminService.listUsers(query, {
        ...(query.status ? { status: query.status } : {}),
        ...(query.search ? { search: query.search } : {}),
      });
      sendSuccess(res, items, 200, meta);
    }),
    auditLogs: asyncHandler(async (req: Request, res: Response) => {
      const query = validatedQuery<PaginationQuery & { hospitalId?: string; action?: string }>(req);
      const { items, meta } = await adminService.listAuditLogs(query, {
        ...(query.hospitalId ? { hospitalId: query.hospitalId } : {}),
        ...(query.action ? { action: query.action } : {}),
      });
      sendSuccess(res, items, 200, meta);
    }),
    systemHealth: asyncHandler(async (_req: Request, res: Response) => {
      sendSuccess(
        res,
        await adminService.systemHealth(authVerifier.providerKind, config.nodeEnv, API_VERSION),
      );
    }),
  };
}
