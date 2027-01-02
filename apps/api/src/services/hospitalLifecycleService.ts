import {
  ERROR_CODES,
  type AdminHospitalApplicationsQuery,
  type ApproveApplicationInput,
  type HospitalLifecycleTransitionInput,
  type PaginationQuery,
  type RejectApplicationInput,
  type RequestChangesInput,
} from '@vozavira/shared';
import type { VozAviraRepository } from '../repositories/types.js';
import {
  offsetFor,
  paginationMeta,
  toAdminHospitalApplicationEvent,
  toApplicationRevision,
  toHospitalApplicationSummary,
  toHospitalLifecycleEvent,
  toHospitalSummary,
} from './serializers.js';
import { AppError, notFound, toAppError } from '../utils/errors.js';
import type { Logger } from '../utils/logger.js';
import type { AuthenticatedUser } from '../middleware/authenticate.js';

interface ExpectedVersionInput {
  expectedVersion: number;
}

/**
 * Platform-administrator hospital review + organization lifecycle (Phase 2.1).
 *
 * Authorization (PLATFORM_ADMIN permissions) is enforced by route middleware;
 * every state change additionally re-validates inside a PostgreSQL
 * transaction (version + current status + eligibility) and writes its audit
 * record in the SAME transaction — if the audit write fails, the operation
 * rolls back. Approval provisioning is all-or-nothing and idempotent.
 */
export class HospitalLifecycleService {
  constructor(
    private readonly repo: VozAviraRepository,
    private readonly logger: Logger,
  ) {}

  private applicationNotFound(): AppError {
    return new AppError(
      404,
      ERROR_CODES.APPLICATION_NOT_FOUND,
      'Hospital application was not found.',
    );
  }

  /**
   * Separation of duties: a platform admin who is also the applicant must
   * never review, request changes on, reject, or approve their own
   * application (permission checks alone cannot express this, because the
   * PATIENT baseline lets platform admins hold applications). A missing
   * application falls through so the repository raises the usual 404.
   */
  private async assertReviewerNotApplicant(
    actor: AuthenticatedUser,
    applicationId: string,
  ): Promise<void> {
    const application = await this.repo.findApplicationById(applicationId);
    if (application && application.applicantId === actor.userId) {
      throw new AppError(
        403,
        ERROR_CODES.APPLICATION_ACCESS_DENIED,
        'You cannot review your own hospital application. Another platform administrator must handle it.',
      );
    }
  }

  async listApplications(page: PaginationQuery, query: AdminHospitalApplicationsQuery) {
    const result = await this.repo.listAdminApplications({
      ...(query.status ? { status: query.status } : {}),
      ...(query.organizationType ? { organizationType: query.organizationType } : {}),
      ...(query.search ? { search: query.search } : {}),
      ...(query.submittedFrom ? { submittedFrom: new Date(query.submittedFrom) } : {}),
      ...(query.submittedTo ? { submittedTo: new Date(query.submittedTo) } : {}),
      skip: offsetFor(page.page, page.pageSize),
      take: page.pageSize,
    });
    return {
      items: result.items.map(toHospitalApplicationSummary),
      meta: paginationMeta(page.page, page.pageSize, result.total),
    };
  }

  async applicationStats() {
    return this.repo.countApplicationsByStatus();
  }

  async getApplicationDetail(applicationId: string) {
    const application = await this.repo.findApplicationById(applicationId);
    if (!application) throw this.applicationNotFound();
    const [applicant, events, revisions] = await Promise.all([
      this.repo.findUserById(application.applicantId),
      this.repo.listApplicationEvents(applicationId),
      this.repo.listApplicationRevisions(applicationId),
    ]);
    return {
      ...toHospitalApplicationSummary(application),
      reviewerId: application.reviewerId,
      applicant: applicant
        ? {
            id: applicant.id,
            email: applicant.email,
            fullName: applicant.fullName,
            accountStatus: applicant.accountStatus,
          }
        : null,
      events: events.map(toAdminHospitalApplicationEvent),
      revisions: revisions.map(toApplicationRevision),
    };
  }

  async beginReview(
    actor: AuthenticatedUser,
    applicationId: string,
    input: ExpectedVersionInput,
    correlationId: string,
  ) {
    await this.assertReviewerNotApplicant(actor, applicationId);
    try {
      const updated = await this.repo.transitionApplication({
        applicationId,
        expectedVersion: input.expectedVersion,
        toStatus: 'UNDER_REVIEW',
        actorId: actor.userId,
        correlationId,
        reviewerId: actor.userId,
        auditAction: 'hospital.application.begin_review',
      });
      return toHospitalApplicationSummary(updated);
    } catch (error) {
      throw toAppError(error);
    }
  }

  async requestChanges(
    actor: AuthenticatedUser,
    applicationId: string,
    input: RequestChangesInput,
    correlationId: string,
  ) {
    await this.assertReviewerNotApplicant(actor, applicationId);
    try {
      const updated = await this.repo.transitionApplication({
        applicationId,
        expectedVersion: input.expectedVersion,
        toStatus: 'CHANGES_REQUESTED',
        actorId: actor.userId,
        correlationId,
        message: input.message,
        internalNote: input.internalNote ?? null,
        reviewerId: actor.userId,
        auditAction: 'hospital.application.changes_requested',
      });
      return toHospitalApplicationSummary(updated);
    } catch (error) {
      throw toAppError(error);
    }
  }

  async reject(
    actor: AuthenticatedUser,
    applicationId: string,
    input: RejectApplicationInput,
    correlationId: string,
  ) {
    await this.assertReviewerNotApplicant(actor, applicationId);
    try {
      const updated = await this.repo.transitionApplication({
        applicationId,
        expectedVersion: input.expectedVersion,
        toStatus: 'REJECTED',
        actorId: actor.userId,
        correlationId,
        message: input.reason,
        internalNote: input.internalNote ?? null,
        reviewerId: actor.userId,
        auditAction: 'hospital.application.reject',
      });
      return toHospitalApplicationSummary(updated);
    } catch (error) {
      throw toAppError(error);
    }
  }

  /**
   * Transactional approval. A repeated approval of an already-approved
   * application returns the existing hospital (idempotent) instead of
   * creating duplicates; concurrent approvers collapse onto the winner.
   */
  async approve(
    actor: AuthenticatedUser,
    applicationId: string,
    input: ApproveApplicationInput,
    correlationId: string,
  ) {
    await this.assertReviewerNotApplicant(actor, applicationId);
    try {
      const result = await this.repo.approveApplication({
        applicationId,
        expectedVersion: input.expectedVersion,
        reviewerId: actor.userId,
        correlationId,
        internalNote: input.internalNote ?? null,
      });
      this.logger.info(
        {
          correlationId,
          applicationId,
          hospitalId: result.hospital.id,
          alreadyApproved: result.alreadyApproved,
        },
        'Hospital onboarding application approved',
      );
      return {
        application: toHospitalApplicationSummary(result.application),
        hospital: toHospitalSummary(result.hospital),
        alreadyApproved: result.alreadyApproved,
      };
    } catch (error) {
      throw toAppError(error);
    }
  }

  /** Operational hospital detail for the platform directory (no tenant data beyond counts). */
  async getAdminHospital(hospitalId: string) {
    const hospital = await this.repo.findHospitalById(hospitalId);
    if (!hospital) throw notFound('Hospital was not found.');
    const [membershipCounts, departments] = await Promise.all([
      this.repo.countMembershipsByRole(hospitalId),
      this.repo.listDepartments(hospitalId),
    ]);
    return toHospitalSummary(hospital, {
      membershipCounts,
      departmentCount: departments.filter((d) => d.status === 'ACTIVE').length,
    });
  }

  async listLifecycle(hospitalId: string, page: PaginationQuery) {
    const hospital = await this.repo.findHospitalById(hospitalId);
    if (!hospital) throw notFound('Hospital was not found.');
    const result = await this.repo.listLifecycleEvents(hospitalId, {
      skip: offsetFor(page.page, page.pageSize),
      take: page.pageSize,
    });
    return {
      items: result.items.map(toHospitalLifecycleEvent),
      meta: paginationMeta(page.page, page.pageSize, result.total),
    };
  }

  async listAllLifecycle(page: PaginationQuery) {
    const result = await this.repo.listAllLifecycleEvents({
      skip: offsetFor(page.page, page.pageSize),
      take: page.pageSize,
    });
    return {
      items: result.items.map(toHospitalLifecycleEvent),
      meta: paginationMeta(page.page, page.pageSize, result.total),
    };
  }

  async transitionLifecycle(
    actor: AuthenticatedUser,
    hospitalId: string,
    input: HospitalLifecycleTransitionInput,
    correlationId: string,
  ) {
    try {
      const updated = await this.repo.transitionHospitalLifecycle({
        hospitalId,
        expectedVersion: input.expectedVersion,
        targetStatus: input.targetStatus,
        reason: input.reason,
        actorId: actor.userId,
        correlationId,
      });
      this.logger.info(
        { correlationId, hospitalId, targetStatus: input.targetStatus },
        'Hospital lifecycle transition applied',
      );
      return toHospitalSummary(updated);
    } catch (error) {
      throw toAppError(error);
    }
  }
}
