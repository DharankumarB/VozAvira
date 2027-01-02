import {
  ERROR_CODES,
  normalizeDepartmentCode,
  normalizeDepartmentName,
  type CreateDepartmentInput,
  type DepartmentArchiveInput,
  type DepartmentQuery,
  type DepartmentRestoreInput,
  type PaginationQuery,
  type UpdateDepartmentInput,
} from '@vozavira/shared';
import type { VozAviraRepository } from '../repositories/types.js';
import type { DepartmentRow } from '../types/domain.js';
import { offsetFor, paginationMeta, toAuditLog, toDepartment } from './serializers.js';
import { AppError, isUniqueViolation, toAppError } from '../utils/errors.js';
import type { Logger } from '../utils/logger.js';
import type { AuthenticatedUser } from '../middleware/authenticate.js';

/**
 * Department management (Phase 2.2). All mutations are transactional in the
 * repository (optimistic version claim + audit in the same transaction).
 * Status changes happen only through archive/restore so dependency checks
 * (active assignments, pending invitations) cannot be bypassed.
 */
export class DepartmentService {
  constructor(
    private readonly repo: VozAviraRepository,
    private readonly logger: Logger,
  ) {}

  private mapUniqueViolation(error: unknown): unknown {
    if (!isUniqueViolation(error)) return toAppError(error);
    const meta = (error as { meta?: { target?: unknown } }).meta;
    const target = JSON.stringify(meta?.target ?? '').toLowerCase();
    if (target.includes('normalizedcode')) {
      return new AppError(
        409,
        ERROR_CODES.DEPARTMENT_CODE_CONFLICT,
        'A department with this code already exists in this hospital.',
      );
    }
    return new AppError(
      409,
      ERROR_CODES.DEPARTMENT_NAME_CONFLICT,
      'A department with this name already exists in this hospital.',
    );
  }

  private async requireDepartment(
    hospitalId: string,
    departmentId: string,
  ): Promise<DepartmentRow> {
    const department = await this.repo.findDepartmentById(hospitalId, departmentId);
    if (!department) {
      throw new AppError(
        404,
        ERROR_CODES.DEPARTMENT_NOT_FOUND,
        'Department was not found in this hospital.',
      );
    }
    return department;
  }

  async list(hospitalId: string, query: DepartmentQuery) {
    const result = await this.repo.listDepartmentsPage(hospitalId, {
      ...(query.search ? { search: query.search } : {}),
      ...(query.status ? { status: query.status } : {}),
      skip: offsetFor(query.page, query.pageSize),
      take: query.pageSize,
    });
    return {
      items: result.items.map(toDepartment),
      meta: paginationMeta(query.page, query.pageSize, result.total),
    };
  }

  async get(hospitalId: string, departmentId: string) {
    return toDepartment(await this.requireDepartment(hospitalId, departmentId));
  }

  async create(
    actor: AuthenticatedUser,
    hospitalId: string,
    input: CreateDepartmentInput,
    correlationId: string,
  ) {
    try {
      const created = await this.repo.createDepartment({
        hospitalId,
        name: input.name,
        normalizedName: normalizeDepartmentName(input.name),
        code: input.code ?? null,
        normalizedCode: input.code ? normalizeDepartmentCode(input.code) : null,
        description: input.description ?? null,
        location: input.location ?? null,
        createdById: actor.userId,
        correlationId,
      });
      this.logger.info(
        { correlationId, hospitalId, departmentId: created.id },
        'Department created',
      );
      return toDepartment(created);
    } catch (error) {
      throw this.mapUniqueViolation(error);
    }
  }

  async update(
    actor: AuthenticatedUser,
    hospitalId: string,
    departmentId: string,
    input: UpdateDepartmentInput,
    correlationId: string,
  ) {
    try {
      const updated = await this.repo.updateDepartment({
        hospitalId,
        departmentId,
        expectedVersion: input.expectedVersion,
        fields: {
          ...(input.name !== undefined
            ? { name: input.name, normalizedName: normalizeDepartmentName(input.name) }
            : {}),
          ...(input.code !== undefined
            ? {
                code: input.code,
                normalizedCode: input.code ? normalizeDepartmentCode(input.code) : null,
              }
            : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
        },
        actorId: actor.userId,
        correlationId,
      });
      return toDepartment(updated);
    } catch (error) {
      throw this.mapUniqueViolation(error);
    }
  }

  async archive(
    actor: AuthenticatedUser,
    hospitalId: string,
    departmentId: string,
    input: DepartmentArchiveInput,
    correlationId: string,
  ) {
    try {
      const archived = await this.repo.archiveDepartment({
        hospitalId,
        departmentId,
        expectedVersion: input.expectedVersion,
        actorId: actor.userId,
        correlationId,
        ...(input.reason ? { reason: input.reason } : { reason: null }),
        now: new Date(),
      });
      this.logger.info({ correlationId, hospitalId, departmentId }, 'Department archived');
      return toDepartment(archived);
    } catch (error) {
      throw toAppError(error);
    }
  }

  async restore(
    actor: AuthenticatedUser,
    hospitalId: string,
    departmentId: string,
    input: DepartmentRestoreInput,
    correlationId: string,
  ) {
    try {
      const restored = await this.repo.restoreDepartment({
        hospitalId,
        departmentId,
        expectedVersion: input.expectedVersion,
        actorId: actor.userId,
        correlationId,
        ...(input.reason ? { reason: input.reason } : { reason: null }),
        now: new Date(),
      });
      this.logger.info({ correlationId, hospitalId, departmentId }, 'Department restored');
      return toDepartment(restored);
    } catch (error) {
      throw this.mapUniqueViolation(error);
    }
  }

  async history(hospitalId: string, departmentId: string, page: PaginationQuery) {
    await this.requireDepartment(hospitalId, departmentId);
    const result = await this.repo.listAuditLogs({
      hospitalId,
      resourceType: 'department',
      resourceId: departmentId,
      skip: offsetFor(page.page, page.pageSize),
      take: page.pageSize,
    });
    return {
      items: result.items.map(toAuditLog),
      meta: paginationMeta(page.page, page.pageSize, result.total),
    };
  }
}
