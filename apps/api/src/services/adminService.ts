import type { HospitalStatus, OrganizationType, PaginationQuery } from '@vozavira/shared';
import type { VozAviraRepository } from '../repositories/types.js';
import {
  offsetFor,
  paginationMeta,
  toAdminUser,
  toAuditLog,
  toHospitalSummary,
} from './serializers.js';
import type { Logger } from '../utils/logger.js';
import type { AuthProviderKind } from './authVerifier.js';

export class AdminService {
  constructor(
    private readonly repo: VozAviraRepository,
    private readonly logger: Logger,
  ) {}

  async overview() {
    return this.repo.platformOverviewCounts();
  }

  async listHospitals(
    page: PaginationQuery,
    filters: { search?: string; status?: HospitalStatus; organizationType?: OrganizationType } = {},
  ) {
    const result = await this.repo.listHospitals({
      ...(filters.search ? { search: filters.search } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.organizationType ? { organizationType: filters.organizationType } : {}),
      skip: offsetFor(page.page, page.pageSize),
      take: page.pageSize,
    });
    return {
      items: result.items.map((h) => toHospitalSummary(h)),
      meta: paginationMeta(page.page, page.pageSize, result.total),
    };
  }

  async listUsers(
    page: PaginationQuery,
    filters: { status?: 'ACTIVE' | 'SUSPENDED' | 'DISABLED'; search?: string },
  ) {
    const result = await this.repo.listUsers({
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.search ? { search: filters.search } : {}),
      skip: offsetFor(page.page, page.pageSize),
      take: page.pageSize,
    });
    return {
      items: result.items.map(toAdminUser),
      meta: paginationMeta(page.page, page.pageSize, result.total),
    };
  }

  async listAuditLogs(page: PaginationQuery, filters: { hospitalId?: string; action?: string }) {
    const result = await this.repo.listAuditLogs({
      ...(filters.hospitalId ? { hospitalId: filters.hospitalId } : {}),
      ...(filters.action ? { action: filters.action } : {}),
      skip: offsetFor(page.page, page.pageSize),
      take: page.pageSize,
    });
    return {
      items: result.items.map(toAuditLog),
      meta: paginationMeta(page.page, page.pageSize, result.total),
    };
  }

  /** Non-sensitive operational health only — no credentials, env values or topology details. */
  async systemHealth(providerKind: AuthProviderKind, environment: string, version: string) {
    const databaseOk = await this.repo.pingDatabase().catch(() => false);
    return {
      status: databaseOk ? ('ok' as const) : ('degraded' as const),
      version,
      uptimeSeconds: Math.round(process.uptime()),
      database: databaseOk ? ('connected' as const) : ('unavailable' as const),
      authProvider: providerKind,
      environment,
    };
  }
}
