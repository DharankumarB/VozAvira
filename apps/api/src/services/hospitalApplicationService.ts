import {
  hospitalApplicationRequiredFields,
  type CreateHospitalApplicationInput,
  type PaginationQuery,
  type SubmitHospitalApplicationInput,
  type UpdateHospitalApplicationInput,
  type WithdrawHospitalApplicationInput,
} from '@vozavira/shared';
import type { VozAviraRepository } from '../repositories/types.js';
import type { HospitalApplicationRecord } from '../types/domain.js';
import {
  offsetFor,
  paginationMeta,
  toHospitalApplicationEvent,
  toHospitalApplicationSummary,
} from './serializers.js';
import { writeAudit } from './audit.js';
import { AppError, toAppError, validationFailed } from '../utils/errors.js';
import { ERROR_CODES } from '@vozavira/shared';
import type { Logger } from '../utils/logger.js';
import type { AuthenticatedUser } from '../middleware/authenticate.js';

/**
 * Applicant-facing hospital onboarding applications (Phase 2.1).
 *
 * Ownership is absolute: an application is visible/editable ONLY to its
 * applicant. Other users — including platform administrators acting outside
 * the admin surface — receive APPLICATION_NOT_FOUND (404), so application
 * existence is never leaked across accounts.
 */
export class HospitalApplicationService {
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

  private async requireOwned(
    actor: AuthenticatedUser,
    applicationId: string,
  ): Promise<HospitalApplicationRecord> {
    const application = await this.repo.findApplicationById(applicationId);
    if (!application || application.applicantId !== actor.userId) {
      throw this.applicationNotFound();
    }
    return application;
  }

  async createApplication(
    actor: AuthenticatedUser,
    input: CreateHospitalApplicationInput,
    correlationId: string,
  ) {
    try {
      const created = await this.repo.createApplication({
        applicantId: actor.userId,
        fields: {
          organizationName: input.organizationName,
          organizationType: input.organizationType,
          otherTypeDescription: input.otherTypeDescription ?? null,
          contactPersonName: input.contactPersonName ?? null,
          contactEmail: input.contactEmail ?? null,
          contactPhone: input.contactPhone ?? null,
          addressLine1: input.addressLine1 ?? null,
          addressLine2: input.addressLine2 ?? null,
          city: input.city ?? null,
          stateRegion: input.stateRegion ?? null,
          postalCode: input.postalCode ?? null,
          country: input.country ?? null,
          timeZone: input.timeZone ?? null,
          website: input.website ?? null,
          registrationReference: input.registrationReference ?? null,
          description: input.description ?? null,
        },
        correlationId,
      });
      await writeAudit(this.repo, this.logger, {
        actorUserId: actor.userId,
        hospitalId: null,
        action: 'hospital.application.create',
        resourceType: 'hospital_application',
        resourceId: created.id,
        correlationId,
        outcome: 'SUCCESS',
        newState: 'DRAFT',
      });
      return toHospitalApplicationSummary(created);
    } catch (error) {
      throw toAppError(error);
    }
  }

  async listMine(actor: AuthenticatedUser, page: PaginationQuery) {
    const result = await this.repo.listApplicationsByApplicant(actor.userId, {
      skip: offsetFor(page.page, page.pageSize),
      take: page.pageSize,
    });
    return {
      items: result.items.map(toHospitalApplicationSummary),
      meta: paginationMeta(page.page, page.pageSize, result.total),
    };
  }

  async getMine(actor: AuthenticatedUser, applicationId: string) {
    const application = await this.requireOwned(actor, applicationId);
    const events = await this.repo.listApplicationEvents(applicationId);
    return {
      ...toHospitalApplicationSummary(application),
      events: events.map(toHospitalApplicationEvent),
    };
  }

  async updateMine(
    actor: AuthenticatedUser,
    applicationId: string,
    input: UpdateHospitalApplicationInput,
    correlationId: string,
  ) {
    await this.requireOwned(actor, applicationId);
    const { expectedVersion, ...rawFields } = input;
    // Strip absent (undefined) keys: only explicitly provided fields update.
    const fields = Object.fromEntries(
      Object.entries(rawFields).filter(([, value]) => value !== undefined),
    );
    try {
      const updated = await this.repo.updateApplicationFields({
        applicationId,
        expectedVersion,
        fields,
      });
      await writeAudit(this.repo, this.logger, {
        actorUserId: actor.userId,
        hospitalId: null,
        action: 'hospital.application.update',
        resourceType: 'hospital_application',
        resourceId: applicationId,
        correlationId,
        outcome: 'SUCCESS',
        previousState: updated.status,
        newState: updated.status,
      });
      return toHospitalApplicationSummary(updated);
    } catch (error) {
      throw toAppError(error);
    }
  }

  /** Completeness gate: a draft may be partial, a submission may not. */
  private assertComplete(application: HospitalApplicationRecord): void {
    const missing: string[] = [];
    for (const field of hospitalApplicationRequiredFields) {
      const value = application[field];
      if (typeof value !== 'string' || value.trim() === '') missing.push(field);
    }
    if (
      application.organizationType === 'OTHER' &&
      (!application.otherTypeDescription || application.otherTypeDescription.trim() === '')
    ) {
      missing.push('otherTypeDescription');
    }
    if (missing.length > 0) {
      throw validationFailed(
        'Complete every required field before submitting the application.',
        missing.map((field) => ({ path: field, message: 'This field is required to submit' })),
      );
    }
  }

  async submit(
    actor: AuthenticatedUser,
    applicationId: string,
    input: SubmitHospitalApplicationInput,
    correlationId: string,
  ) {
    const application = await this.requireOwned(actor, applicationId);
    this.assertComplete(application);
    try {
      const updated = await this.repo.transitionApplication({
        applicationId,
        expectedVersion: input.expectedVersion,
        toStatus: 'SUBMITTED',
        actorId: actor.userId,
        correlationId,
        auditAction: 'hospital.application.submit',
        createRevision: true,
      });
      return toHospitalApplicationSummary(updated);
    } catch (error) {
      throw toAppError(error);
    }
  }

  async withdraw(
    actor: AuthenticatedUser,
    applicationId: string,
    input: WithdrawHospitalApplicationInput,
    correlationId: string,
  ) {
    await this.requireOwned(actor, applicationId);
    try {
      const updated = await this.repo.transitionApplication({
        applicationId,
        expectedVersion: input.expectedVersion,
        toStatus: 'WITHDRAWN',
        actorId: actor.userId,
        correlationId,
        message: input.reason ?? null,
        auditAction: 'hospital.application.withdraw',
      });
      return toHospitalApplicationSummary(updated);
    } catch (error) {
      throw toAppError(error);
    }
  }
}
