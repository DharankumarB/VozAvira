import type {
  AdminUserSummary,
  AuditLogSummary,
  AuthProfile,
  DepartmentSummary,
  DoctorProfileSummary,
  HospitalSummary,
  PlatformOverview,
  StaffMemberSummary,
  SystemHealth,
  UpdateDoctorProfileInput,
  UpdateDepartmentInput,
  UpdateHospitalInput,
  UpdatePreferencesInput,
  UpdateProfileInput,
  UserPreferences,
} from '@vozavira/shared';
import { apiGet, apiGetList, apiPatch, apiPost } from './apiClient';

/**
 * Domain API services. Every function maps to a real backend endpoint
 * (docs/API.md). Future-phase features are intentionally absent here — the
 * UI renders honest "upcoming" states instead of calling fake endpoints.
 */

export function syncProfile(): Promise<AuthProfile> {
  return apiPost<AuthProfile>('/auth/sync', {});
}

export function fetchMe(): Promise<AuthProfile> {
  return apiGet<AuthProfile>('/auth/me');
}

export function fetchProfile(): Promise<AuthProfile> {
  return apiGet<AuthProfile>('/profile');
}

export function updateProfile(input: UpdateProfileInput): Promise<AuthProfile> {
  return apiPatch<AuthProfile>('/profile', input);
}

export function fetchPreferences(): Promise<UserPreferences> {
  return apiGet<UserPreferences>('/preferences');
}

export function updatePreferences(input: UpdatePreferencesInput): Promise<UserPreferences> {
  return apiPatch<UserPreferences>('/preferences', input);
}

export function fetchMyHospitals(): Promise<HospitalSummary[]> {
  return apiGet<HospitalSummary[]>('/hospitals/mine');
}

export function fetchHospital(hospitalId: string): Promise<HospitalSummary> {
  return apiGet<HospitalSummary>(`/hospitals/${hospitalId}`);
}

export function updateHospital(
  hospitalId: string,
  input: UpdateHospitalInput,
): Promise<HospitalSummary> {
  return apiPatch<HospitalSummary>(`/hospitals/${hospitalId}`, input);
}

export function fetchStaff(
  hospitalId: string,
  params: {
    page?: number;
    pageSize?: number;
    role?: 'DOCTOR' | 'RECEPTIONIST' | 'HOSPITAL_ADMIN';
  } = {},
) {
  return apiGetList<StaffMemberSummary>(`/hospitals/${hospitalId}/staff`, { query: params });
}

export function provisionMembership(
  hospitalId: string,
  input: { email: string; role: 'DOCTOR' | 'RECEPTIONIST' | 'HOSPITAL_ADMIN' },
): Promise<StaffMemberSummary> {
  return apiPost<StaffMemberSummary>(`/hospitals/${hospitalId}/memberships`, input);
}

export function fetchDepartments(hospitalId: string): Promise<DepartmentSummary[]> {
  return apiGet<DepartmentSummary[]>(`/hospitals/${hospitalId}/departments`);
}

export function createDepartment(
  hospitalId: string,
  input: { name: string; description?: string | null },
): Promise<DepartmentSummary> {
  return apiPost<DepartmentSummary>(`/hospitals/${hospitalId}/departments`, input);
}

export function updateDepartment(
  hospitalId: string,
  departmentId: string,
  input: UpdateDepartmentInput,
): Promise<DepartmentSummary> {
  return apiPatch<DepartmentSummary>(`/hospitals/${hospitalId}/departments/${departmentId}`, input);
}

export function fetchDoctorProfile(hospitalId: string): Promise<DoctorProfileSummary> {
  return apiGet<DoctorProfileSummary>(`/doctor/hospitals/${hospitalId}/profile`);
}

export function updateDoctorProfile(
  hospitalId: string,
  input: UpdateDoctorProfileInput,
): Promise<DoctorProfileSummary> {
  return apiPatch<DoctorProfileSummary>(`/doctor/hospitals/${hospitalId}/profile`, input);
}

export function fetchAdminOverview(): Promise<PlatformOverview> {
  return apiGet<PlatformOverview>('/admin/overview');
}

export function fetchAdminHospitals(
  params: { page?: number; pageSize?: number; search?: string } = {},
) {
  return apiGetList<HospitalSummary>('/admin/hospitals', { query: params });
}

export function fetchAdminUsers(
  params: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
  } = {},
) {
  return apiGetList<AdminUserSummary>('/admin/users', { query: params });
}

export function fetchAdminAuditLogs(
  params: { page?: number; pageSize?: number; hospitalId?: string; action?: string } = {},
) {
  return apiGetList<AuditLogSummary>('/admin/audit-logs', { query: params });
}

export function fetchSystemHealth(): Promise<SystemHealth> {
  return apiGet<SystemHealth>('/admin/system-health');
}
