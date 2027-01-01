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
   * Platform admins bypass membership for operational reads/provisioning.
   * They do NOT gain clinical-data access through this bypass (Phase 1 has
   * no clinical endpoints); every bypass use is permission-gated upstream.
   */
  allowPlatformAdmin?: boolean;
  /** Suspended hospitals allow reads but not writes. */
  readOnly?: boolean;
}

/**
 * Tenant isolation guard — the cross-tenant attack boundary.
 *
 * The hospital id in the URL is treated as UNTRUSTED input: access is
 * granted only after server-side verification that the authenticated user
 * holds an ACTIVE membership in THAT hospital (optionally with a required
 * role), and that the hospital itself is not disabled. A user from Hospital
 * A requesting Hospital B's id receives MEMBERSHIP_REQUIRED; nothing about
 * Hospital B's data is returned.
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
      req.hospitalContext = { hospital, membership: null };
      return next();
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
      throw new AppError(403, ERROR_CODES.HOSPITAL_INACTIVE, 'This hospital account is disabled.');
    }
    if (hospital.status === 'SUSPENDED' && !options.readOnly) {
      throw new AppError(403, ERROR_CODES.HOSPITAL_INACTIVE, 'This hospital account is suspended.');
    }

    req.hospitalContext = { hospital, membership };
    next();
  });
}
