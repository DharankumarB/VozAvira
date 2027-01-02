import {
  ERROR_CODES,
  normalizeEmail,
  type CreateStaffInvitationInput,
  type PaginationQuery,
  type RevokeStaffInvitationInput,
  type RotateStaffInvitationInput,
  type StaffInvitationsQuery,
} from '@vozavira/shared';
import type { VozAviraRepository } from '../repositories/types.js';
import { offsetFor, paginationMeta, toAuditLog, toStaffInvitation } from './serializers.js';
import { AppError, isUniqueViolation, toAppError } from '../utils/errors.js';
import {
  digestInvitationToken,
  generateInvitationToken,
  pendingKeyFor,
} from '../utils/invitationToken.js';
import type { Logger } from '../utils/logger.js';
import type { AuthenticatedUser } from '../middleware/authenticate.js';

/**
 * Secure staff invitations (Phase 2.2).
 *
 * Token discipline: the raw token is generated here, its SHA-256 digest is
 * what the repository persists, and the raw value is returned exactly once
 * (creation/rotation) inside a fragment-only path. It is never logged.
 * Acceptance is bound to the Firebase-verified email of the authenticated
 * caller — never to client-supplied identity fields (the request schemas
 * are strict and contain only the token).
 */
export class StaffInvitationService {
  constructor(
    private readonly repo: VozAviraRepository,
    private readonly logger: Logger,
    private readonly ttlMs: number,
  ) {}

  private invitationNotFound(): AppError {
    return new AppError(
      404,
      ERROR_CODES.INVITATION_NOT_FOUND,
      'Staff invitation was not found in this hospital.',
    );
  }

  private mapCreateUniqueViolation(error: unknown): unknown {
    if (!isUniqueViolation(error)) return toAppError(error);
    const meta = (error as { meta?: { target?: unknown } }).meta;
    const target = JSON.stringify(meta?.target ?? '').toLowerCase();
    if (target.includes('pendingkey')) {
      return new AppError(
        409,
        ERROR_CODES.INVITATION_ALREADY_PENDING,
        'An unexpired invitation for this email and role is already pending. Rotate or revoke it instead of creating a duplicate.',
      );
    }
    return toAppError(error);
  }

  async create(
    actor: AuthenticatedUser,
    hospitalId: string,
    input: CreateStaffInvitationInput,
    correlationId: string,
  ) {
    const now = new Date();
    const { rawToken, tokenDigest } = generateInvitationToken();
    const normalizedEmail = normalizeEmail(input.email);
    try {
      const invitation = await this.repo.createStaffInvitation({
        hospitalId,
        invitedEmail: input.email,
        normalizedEmail,
        pendingKey: pendingKeyFor(hospitalId, normalizedEmail, input.role),
        role: input.role,
        departmentIds: input.departmentIds,
        invitedById: actor.userId,
        tokenDigest,
        expiresAt: new Date(now.getTime() + this.ttlMs),
        actorId: actor.userId,
        correlationId,
        now,
      });
      this.logger.info(
        { correlationId, hospitalId, invitationId: invitation.id, role: input.role },
        'Staff invitation created',
      );
      return {
        invitation: toStaffInvitation(invitation),
        invitationPath: `/staff/invitation#token=${rawToken}`,
      };
    } catch (error) {
      throw this.mapCreateUniqueViolation(error);
    }
  }

  async list(hospitalId: string, query: StaffInvitationsQuery) {
    const result = await this.repo.listStaffInvitations(
      hospitalId,
      {
        ...(query.status ? { status: query.status } : {}),
        ...(query.search ? { search: query.search } : {}),
        skip: offsetFor(query.page, query.pageSize),
        take: query.pageSize,
      },
      new Date(),
    );
    return {
      items: result.items.map(toStaffInvitation),
      meta: paginationMeta(query.page, query.pageSize, result.total),
    };
  }

  async get(hospitalId: string, invitationId: string) {
    const invitation = await this.repo.findStaffInvitationById(hospitalId, invitationId);
    if (!invitation) throw this.invitationNotFound();
    return toStaffInvitation(invitation);
  }

  async rotate(
    actor: AuthenticatedUser,
    hospitalId: string,
    invitationId: string,
    input: RotateStaffInvitationInput,
    correlationId: string,
  ) {
    const now = new Date();
    const { rawToken, tokenDigest } = generateInvitationToken();
    try {
      const invitation = await this.repo.rotateStaffInvitation({
        hospitalId,
        invitationId,
        expectedVersion: input.expectedVersion,
        newTokenDigest: tokenDigest,
        newExpiresAt: new Date(now.getTime() + this.ttlMs),
        actorId: actor.userId,
        correlationId,
        now,
      });
      this.logger.info({ correlationId, hospitalId, invitationId }, 'Staff invitation rotated');
      return {
        invitation: toStaffInvitation(invitation),
        invitationPath: `/staff/invitation#token=${rawToken}`,
      };
    } catch (error) {
      throw toAppError(error);
    }
  }

  async revoke(
    actor: AuthenticatedUser,
    hospitalId: string,
    invitationId: string,
    input: RevokeStaffInvitationInput,
    correlationId: string,
  ) {
    try {
      const invitation = await this.repo.revokeStaffInvitation({
        hospitalId,
        invitationId,
        expectedVersion: input.expectedVersion,
        actorId: actor.userId,
        correlationId,
        reason: input.reason,
        now: new Date(),
      });
      this.logger.info({ correlationId, hospitalId, invitationId }, 'Staff invitation revoked');
      return toStaffInvitation(invitation);
    } catch (error) {
      throw toAppError(error);
    }
  }

  async history(hospitalId: string, invitationId: string, page: PaginationQuery) {
    const invitation = await this.repo.findStaffInvitationById(hospitalId, invitationId);
    if (!invitation) throw this.invitationNotFound();
    const result = await this.repo.listAuditLogs({
      hospitalId,
      resourceType: 'staff_invitation',
      resourceId: invitationId,
      skip: offsetFor(page.page, page.pageSize),
      take: page.pageSize,
    });
    return {
      items: result.items.map(toAuditLog),
      meta: paginationMeta(page.page, page.pageSize, result.total),
    };
  }

  // --- invitee surface (authenticated, verified email; no tenant guard) ---

  private assertVerifiedEmail(actor: AuthenticatedUser): void {
    if (!actor.identity.emailVerified) {
      throw new AppError(
        403,
        ERROR_CODES.EMAIL_VERIFICATION_REQUIRED,
        'Verify your email address before acting on an invitation.',
      );
    }
  }

  async preview(actor: AuthenticatedUser, rawToken: string) {
    this.assertVerifiedEmail(actor);
    try {
      const preview = await this.repo.previewStaffInvitation(digestInvitationToken(rawToken));
      return {
        hospitalName: preview.hospitalName,
        invitedRole: preview.invitedRole,
        departments: preview.departments,
        expiresAt: preview.expiresAt.toISOString(),
      };
    } catch (error) {
      throw toAppError(error);
    }
  }

  async accept(actor: AuthenticatedUser, rawToken: string, correlationId: string) {
    this.assertVerifiedEmail(actor);
    try {
      const result = await this.repo.acceptStaffInvitation({
        tokenDigest: digestInvitationToken(rawToken),
        userId: actor.userId,
        normalizedVerifiedEmail: normalizeEmail(actor.identity.email),
        correlationId,
        now: new Date(),
      });
      this.logger.info(
        { correlationId, hospitalId: result.hospitalId, membershipId: result.membershipId },
        'Staff invitation accepted',
      );
      return result;
    } catch (error) {
      throw toAppError(error);
    }
  }

  async decline(actor: AuthenticatedUser, rawToken: string, correlationId: string) {
    this.assertVerifiedEmail(actor);
    try {
      return await this.repo.declineStaffInvitation({
        tokenDigest: digestInvitationToken(rawToken),
        userId: actor.userId,
        normalizedVerifiedEmail: normalizeEmail(actor.identity.email),
        correlationId,
        now: new Date(),
      });
    } catch (error) {
      throw toAppError(error);
    }
  }
}
