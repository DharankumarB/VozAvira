import type {
  CreateDepartmentInput,
  PaginationQuery,
  ProvisionMembershipInput,
  UpdateDepartmentInput,
  UpdateHospitalInput,
} from '@vozavira/shared';
import type { VozAviraRepository } from '../repositories/types.js';
import {
  offsetFor,
  paginationMeta,
  toDepartment,
  toHospitalSummary,
  toStaffMember,
} from './serializers.js';
import { writeAudit } from './audit.js';
import { conflict, isUniqueViolation, notFound } from '../utils/errors.js';
import type { Logger } from '../utils/logger.js';
import type { AuthenticatedUser } from '../middleware/authenticate.js';

export class HospitalService {
  constructor(
    private readonly repo: VozAviraRepository,
    private readonly logger: Logger,
  ) {}

  /** Hospitals where the caller holds any membership (active or not). */
  async listMine(actor: AuthenticatedUser) {
    return actor.aggregate.memberships.map((m) => toHospitalSummary(m.hospital));
  }

  async getHospital(hospitalId: string, includeCounts: boolean) {
    const hospital = await this.repo.findHospitalById(hospitalId);
    if (!hospital) throw notFound('Hospital was not found.');
    if (!includeCounts) return toHospitalSummary(hospital);
    const [membershipCounts, departments] = await Promise.all([
      this.repo.countMembershipsByRole(hospitalId),
      this.repo.listDepartments(hospitalId),
    ]);
    return toHospitalSummary(hospital, {
      membershipCounts,
      departmentCount: departments.filter((d) => d.status === 'ACTIVE').length,
    });
  }

  async updateHospital(
    actor: AuthenticatedUser,
    hospitalId: string,
    input: UpdateHospitalInput,
    correlationId: string,
  ) {
    try {
      const updated = await this.repo.updateHospital(hospitalId, {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.contactEmail !== undefined ? { contactEmail: input.contactEmail } : {}),
        ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.timeZone !== undefined ? { timeZone: input.timeZone } : {}),
        ...(input.website !== undefined ? { website: input.website } : {}),
      });
      await writeAudit(this.repo, this.logger, {
        actorUserId: actor.userId,
        hospitalId,
        action: 'hospital.update',
        resourceType: 'hospital',
        resourceId: hospitalId,
        correlationId,
        outcome: 'SUCCESS',
      });
      return toHospitalSummary(updated);
    } catch (error) {
      if (isUniqueViolation(error))
        throw conflict('A hospital with the same unique value already exists.');
      throw error;
    }
  }

  async listStaff(
    actor: AuthenticatedUser,
    hospitalId: string,
    page: PaginationQuery,
    role?: 'DOCTOR' | 'RECEPTIONIST' | 'HOSPITAL_ADMIN',
  ) {
    const result = await this.repo.listStaff(hospitalId, {
      ...(role ? { role } : {}),
      skip: offsetFor(page.page, page.pageSize),
      take: page.pageSize,
    });
    return {
      items: result.items.map(toStaffMember),
      meta: paginationMeta(page.page, page.pageSize, result.total),
    };
  }

  async listDepartments(hospitalId: string) {
    const departments = await this.repo.listDepartments(hospitalId);
    return departments.map(toDepartment);
  }

  async createDepartment(
    actor: AuthenticatedUser,
    hospitalId: string,
    input: CreateDepartmentInput,
    correlationId: string,
  ) {
    try {
      const created = await this.repo.createDepartment({
        hospitalId,
        name: input.name,
        description: input.description ?? null,
      });
      await writeAudit(this.repo, this.logger, {
        actorUserId: actor.userId,
        hospitalId,
        action: 'hospital.department.create',
        resourceType: 'department',
        resourceId: created.id,
        correlationId,
        outcome: 'SUCCESS',
      });
      return toDepartment(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('A department with this name already exists in this hospital.');
      }
      throw error;
    }
  }

  async updateDepartment(
    actor: AuthenticatedUser,
    hospitalId: string,
    departmentId: string,
    input: UpdateDepartmentInput,
    correlationId: string,
  ) {
    try {
      const updated = await this.repo.updateDepartment(hospitalId, departmentId, {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      });
      if (!updated) throw notFound('Department was not found in this hospital.');
      await writeAudit(this.repo, this.logger, {
        actorUserId: actor.userId,
        hospitalId,
        action: 'hospital.department.update',
        resourceType: 'department',
        resourceId: updated.id,
        correlationId,
        outcome: 'SUCCESS',
      });
      return toDepartment(updated);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('A department with this name already exists in this hospital.');
      }
      throw error;
    }
  }

  /**
   * Controlled staff provisioning. Authorization (platform admin, or the
   * hospital's own hospital-admin) is enforced by middleware BEFORE this
   * runs; the target must already be a registered user identified by email —
   * provisioning never creates identities or passwords.
   */
  async provisionMembership(
    actor: AuthenticatedUser,
    hospitalId: string,
    input: ProvisionMembershipInput,
    correlationId: string,
  ) {
    const hospital = await this.repo.findHospitalById(hospitalId);
    if (!hospital) throw notFound('Hospital was not found.');

    const target = await this.repo.findUserByEmail(input.email);
    if (!target) {
      throw notFound(
        'No registered VozAvira user exists with that email. Ask the person to register as a patient first, then provision the role.',
      );
    }
    if (target.accountStatus !== 'ACTIVE') {
      throw conflict('That user account is not active and cannot be provisioned.');
    }

    try {
      const membership = await this.repo.createMembership({
        userId: target.id,
        hospitalId,
        role: input.role,
      });
      await writeAudit(this.repo, this.logger, {
        actorUserId: actor.userId,
        hospitalId,
        action: 'hospital.membership.provision',
        resourceType: 'hospital_membership',
        resourceId: membership.id,
        correlationId,
        outcome: 'SUCCESS',
      });
      return {
        membershipId: membership.id,
        userId: target.id,
        email: target.email,
        fullName: target.fullName,
        role: membership.role,
        status: membership.status,
        hospitalId,
        joinedAt: membership.createdAt.toISOString(),
      };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('That user already has a membership in this hospital.');
      }
      throw error;
    }
  }
}
