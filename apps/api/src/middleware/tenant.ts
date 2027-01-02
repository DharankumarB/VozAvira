import { ERROR_CODES, type MembershipRole } from '@vozavira/shared';
import type { NextFunction, Request, Response } from 'express';
import type { VozAviraRepository } from '../repositories/types.js';
import { AppError, forbidden, notFound, unauthorized } from '../utils/errors.js';
import { asyncHandler } from './asyncHandler.js';
import { isPlatformAdmin } from './authenticate.js';

interface TenantGuardOptions {
  /** Membership roles permitted. Omit to allow any ACTIVE membership. */
  roles?: readonly MembershipRole[];
  /**
   * Platform admins may use this route WITHOUT a hospital membership, but
   * only within the narrowed Phase 2.1 semantics below — never as a blanket
   * bypass (see docs/TENANT_ISOLATION.md):
   *  - read-only (inspection) routes: any lifecycle status;
   *  - write routes: ACTIVE hospitals only (approved operational management).
   * Lifecycle transitions themselves live on dedicated /admin routes guarded
   * by platform permissions, not by this tenant guard.
   */
  allowPlatformAdmin?: boolean;
  /** Marks inspection reads (platform admins may inspect suspended/disabled orgs). */
  readOnly?: boolean;
}

/**
 * Tenant isolation guard — the cross-tenant attack boundary.
 *
 * The hospital id in the URL is treated as UNTRUSTED input: access is granted
 * only after server-side verification that the authenticated user holds an
 * ACTIVE membership in THAT hospital (optionally with a required role), and
 * that the hospital lifecycle status permits the operation.
 *
 * Phase 2.1 lifecycle semantics (organization status re-resolved from the
 * database on every request, so suspension/disabling applies immediately to
 * existing sessions):
 *  - ACTIVE: members operate per role/permission; platform admins may perform
 *    approved operational management without membership.
 *  - SUSPENDED: ordinary members are denied ALL hospital-scoped routes
 *    (HOSPITAL_SUSPENDED); platform admins retain inspection reads and
 *    lifecycle management only.
 *  - DISABLED: ordinary members are denied all routes (HOSPITAL_DISABLED);
 *    platform admins retain inspection reads and lifecycle recovery only.
 *  - ONBOARDING (legacy Phase 1 provisioning state): Phase 1 member behavior
 *    is preserved; platform write-bypass is denied.
 */
export function requireHospitalAccess(repo: VozAviraRepository, options: TenantGuardOptions = {}) {
  return asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
    const actor = req.authUser;
    if (!actor) throw unauthorized();

    const hospitalId = (req.validated?.params as { hospitalId?: string } | undefined)?.hospitalId;
    if (!hospitalId)
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_FAILED,
        'hospitalId path parameter is required.',
      );

    const hospital = await repo.findHospitalById(hospitalId);
    if (!hospital) throw notFound('Hospital was not found.');

    if (options.allowPlatformAdmin && isPlatformAdmin(req)) {
      if (options.readOnly) {
        // Operational inspection: metadata/history only, any lifecycle status.
        req.hospitalContext = { hospital, membership: null };
        return next();
      }
      if (hospital.status === 'ACTIVE') {
        req.hospitalContext = { hospital, membership: null };
        return next();
      }
      if (hospital.status === 'SUSPENDED') {
        throw new AppError(
          403,
          ERROR_CODES.HOSPITAL_SUSPENDED,
          'This organization is suspended. Only platform lifecycle management is permitted.',
        );
      }
      if (hospital.status === 'DISABLED') {
        throw new AppError(
          403,
          ERROR_CODES.HOSPITAL_DISABLED,
          'This organization is disabled. Only authorized platform recovery is permitted.',
        );
      }
      throw forbidden('Platform operational writes require an active organization.');
    }

    const membership = await repo.findMembership(actor.userId, hospitalId);
    if (!membership) {
      throw new AppError(
        403,
        ERROR_CODES.MEMBERSHIP_REQUIRED,
        'You do not hold a membership in this hospital.',
      );
    }
    if (membership.status !== 'ACTIVE') {
      throw new AppError(
        403,
        ERROR_CODES.MEMBERSHIP_INACTIVE,
        'Your membership in this hospital is not active.',
      );
    }
    if (options.roles && !options.roles.includes(membership.role)) {
      throw forbidden('Your hospital role does not permit this operation.');
    }
    if (hospital.status === 'DISABLED') {
      throw new AppError(
        403,
        ERROR_CODES.HOSPITAL_DISABLED,
        'This organization has been disabled. Contact VozAvira support if you believe this is an error.',
      );
    }
    if (hospital.status === 'SUSPENDED') {
      throw new AppError(
        403,
        ERROR_CODES.HOSPITAL_SUSPENDED,
        'This organization is temporarily suspended. Contact VozAvira support if you believe this is an error.',
      );
    }

    req.hospitalContext = { hospital, membership };
    next();
  });
}
