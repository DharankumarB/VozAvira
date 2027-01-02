import {
  ERROR_CODES,
  type AssignDepartmentsInput,
  type HospitalStaffQuery,
  type MembershipStatus,
  type MembershipTransitionInput,
  type PaginationQuery,
} from '@vozavira/shared';
import type { VozAviraRepository } from '../repositories/types.js';
import { offsetFor, paginationMeta, toAuditLog, toStaffMember } from './serializers.js';
import { AppError, toAppError } from '../utils/errors.js';
import type { Logger } from '../utils/logger.js';
import type { AuthenticatedUser } from '../middleware/authenticate.js';

/**
 * Staff directory + membership lifecycle (Phase 2.2). Ordinary hospital
 * admins may manage only DOCTOR/RECEPTIONIST memberships of their own
 * ACTIVE hospital; administrator memberships and self-modification are
 * rejected inside the repository transaction (STAFF_ROLE_NOT_MANAGEABLE).
 * Membership status is always tenant-local: suspending here never touches
 * the global account, the patient workspace, other hospitals, or the
 * shared DoctorProfile.
 */
export class StaffService {
  constructor(
    private readonly repo: VozAviraRepository,
    private readonly logger: Logger,
  ) {}

  private membershipNotFound(): AppError {
    return new AppError(
      404,
      ERROR_CODES.MEMBERSHIP_NOT_FOUND,
      'Staff membership was not found in this hospital.',
    );
  }

  async list(hospitalId: string, query: HospitalStaffQuery) {
    const result = await this.repo.listStaff(hospitalId, {
      ...(query.search ? { search: query.search } : {}),
      ...(query.role ? { role: query.role } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      skip: offsetFor(query.page, query.pageSize),
      take: query.pageSize,
    });
    return {
      items: result.items.map(toStaffMember),
      meta: paginationMeta(query.page, query.pageSize, result.total),
    };
  }

  async get(hospitalId: string, membershipId: string) {
    const staff = await this.repo.findStaffByMembershipId(hospitalId, membershipId);
    if (!staff) throw this.membershipNotFound();
    return toStaffMember(staff);
  }

  /** Dashboard counts: real database aggregates, never estimates. */
  async counts(hospitalId: string) {
    return this.repo.staffCounts(hospitalId, new Date());
  }

  /**
   * The caller's own membership in one hospital (doctor/receptionist
   * workspace). Membership status and professional verification are
   * deliberately separate fields: holding a membership never implies a
   * verified credential.
   */
  async ownMembership(actor: AuthenticatedUser, hospitalId: string) {
    const membership = await this.repo.getOwnMembership(actor.userId, hospitalId);
    if (!membership) throw this.membershipNotFound();
    const hospital = await this.repo.findHospitalById(hospitalId);
    return {
      membershipId: membership.id,
      hospitalId: membership.hospitalId,
      hospitalName: hospital?.name ?? '',
      role: membership.role,
      status: membership.status,
      lifecycleVersion: membership.lifecycleVersion,
      departments: membership.departments.map((d) => ({
        id: d.id,
        name: d.name,
        status: d.status,
      })),
      verificationStatus: membership.verificationStatus,
    };
  }

  async assignDepartments(
    actor: AuthenticatedUser,
    hospitalId: string,
    membershipId: string,
    input: AssignDepartmentsInput,
    correlationId: string,
  ) {
    try {
      const updated = await this.repo.assignDepartments({
        hospitalId,
        membershipId,
        departmentIds: input.departmentIds,
        expectedVersion: input.expectedVersion,
        actorId: actor.userId,
        correlationId,
      });
      this.logger.info(
        { correlationId, hospitalId, membershipId },
        'Staff department assignments updated',
      );
      return toStaffMember(updated);
    } catch (error) {
      throw toAppError(error);
    }
  }

  private async transition(
    actor: AuthenticatedUser,
    hospitalId: string,
    membershipId: string,
    targetStatus: Extract<MembershipStatus, 'ACTIVE' | 'SUSPENDED' | 'REVOKED'>,
    input: MembershipTransitionInput,
    correlationId: string,
  ) {
    try {
      const updated = await this.repo.transitionMembership({
        hospitalId,
        membershipId,
        expectedVersion: input.expectedVersion,
        targetStatus,
        reason: input.reason,
        actorId: actor.userId,
        correlationId,
        now: new Date(),
      });
      this.logger.info(
        { correlationId, hospitalId, membershipId, targetStatus },
        'Staff membership lifecycle transition applied',
      );
      return toStaffMember(updated);
    } catch (error) {
      throw toAppError(error);
    }
  }

  async suspend(
    actor: AuthenticatedUser,
    hospitalId: string,
    membershipId: string,
    input: MembershipTransitionInput,
    correlationId: string,
  ) {
    return this.transition(actor, hospitalId, membershipId, 'SUSPENDED', input, correlationId);
  }

  async reactivate(
    actor: AuthenticatedUser,
    hospitalId: string,
    membershipId: string,
    input: MembershipTransitionInput,
    correlationId: string,
  ) {
    return this.transition(actor, hospitalId, membershipId, 'ACTIVE', input, correlationId);
  }

  async revoke(
    actor: AuthenticatedUser,
    hospitalId: string,
    membershipId: string,
    input: MembershipTransitionInput,
    correlationId: string,
  ) {
    return this.transition(actor, hospitalId, membershipId, 'REVOKED', input, correlationId);
  }

  async history(hospitalId: string, membershipId: string, page: PaginationQuery) {
    const staff = await this.repo.findStaffByMembershipId(hospitalId, membershipId);
    if (!staff) throw this.membershipNotFound();
    const result = await this.repo.listAuditLogs({
      hospitalId,
      resourceType: 'hospital_membership',
      resourceId: membershipId,
      skip: offsetFor(page.page, page.pageSize),
      take: page.pageSize,
    });
    return {
      items: result.items.map(toAuditLog),
      meta: paginationMeta(page.page, page.pageSize, result.total),
    };
  }
}
