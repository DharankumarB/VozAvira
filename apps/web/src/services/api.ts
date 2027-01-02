import type {
  AdminHospitalApplicationDetail,
  AdminUserSummary,
  ApproveApplicationResult,
  AuditLogSummary,
  AuthProfile,
  CreateHospitalApplicationInput,
  DepartmentSummary,
  DoctorProfileSummary,
  HospitalApplicationDetail,
  HospitalApplicationStats,
  HospitalApplicationSummary,
  HospitalLifecycleEventSummary,
  HospitalLifecycleTransitionInput,
  HospitalSummary,
  PlatformOverview,
  StaffMemberSummary,
  SubmitHospitalApplicationInput,
  SystemHealth,
  UpdateDoctorProfileInput,
  UpdateDepartmentInput,
  UpdateHospitalApplicationInput,
  UpdateHospitalInput,
  UpdatePreferencesInput,
  UpdateProfileInput,
  OrganizationType,
  UserPreferences,
  WithdrawHospitalApplicationInput,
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
  params: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: HospitalSummary['status'];
    organizationType?: OrganizationType;
  } = {},
) {
  return apiGetList<HospitalSummary>('/admin/hospitals', { query: params });
}

// --- Phase 2.1: hospital onboarding applications (applicant) ---

export function createHospitalApplication(
  input: CreateHospitalApplicationInput,
): Promise<HospitalApplicationSummary> {
  return apiPost<HospitalApplicationSummary>('/hospital-applications', input);
}

export function fetchMyHospitalApplications(params: { page?: number; pageSize?: number } = {}) {
  return apiGetList<HospitalApplicationSummary>('/hospital-applications/mine', {
    query: params,
  });
}

export function fetchHospitalApplication(
  applicationId: string,
): Promise<HospitalApplicationDetail> {
  return apiGet<HospitalApplicationDetail>(`/hospital-applications/${applicationId}`);
}

export function updateHospitalApplication(
  applicationId: string,
  input: UpdateHospitalApplicationInput,
): Promise<HospitalApplicationSummary> {
  return apiPatch<HospitalApplicationSummary>(`/hospital-applications/${applicationId}`, input);
}

export function submitHospitalApplication(
  applicationId: string,
  input: SubmitHospitalApplicationInput,
): Promise<HospitalApplicationSummary> {
  return apiPost<HospitalApplicationSummary>(
    `/hospital-applications/${applicationId}/submit`,
    input,
  );
}

export function withdrawHospitalApplication(
  applicationId: string,
  input: WithdrawHospitalApplicationInput,
): Promise<HospitalApplicationSummary> {
  return apiPost<HospitalApplicationSummary>(
    `/hospital-applications/${applicationId}/withdraw`,
    input,
  );
}

// --- Phase 2.1: platform review workspace + lifecycle ---

export function fetchAdminHospitalApplications(
  params: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: HospitalApplicationSummary['status'];
    organizationType?: OrganizationType;
    submittedFrom?: string;
    submittedTo?: string;
  } = {},
) {
  return apiGetList<HospitalApplicationSummary>('/admin/hospital-applications', {
    query: params,
  });
}

export function fetchAdminHospitalApplicationStats(): Promise<HospitalApplicationStats> {
  return apiGet<HospitalApplicationStats>('/admin/hospital-applications/stats');
}

export function fetchAdminHospitalApplication(
  applicationId: string,
): Promise<AdminHospitalApplicationDetail> {
  return apiGet<AdminHospitalApplicationDetail>(`/admin/hospital-applications/${applicationId}`);
}

export function beginApplicationReview(
  applicationId: string,
  input: { expectedVersion: number },
): Promise<HospitalApplicationSummary> {
  return apiPost<HospitalApplicationSummary>(
    `/admin/hospital-applications/${applicationId}/begin-review`,
    input,
  );
}

export function requestApplicationChanges(
  applicationId: string,
  input: { expectedVersion: number; message: string; internalNote?: string },
): Promise<HospitalApplicationSummary> {
  return apiPost<HospitalApplicationSummary>(
    `/admin/hospital-applications/${applicationId}/request-changes`,
    input,
  );
}

export function approveHospitalApplication(
  applicationId: string,
  input: { expectedVersion: number; internalNote?: string },
): Promise<ApproveApplicationResult> {
  return apiPost<ApproveApplicationResult>(
    `/admin/hospital-applications/${applicationId}/approve`,
    input,
  );
}

export function rejectHospitalApplication(
  applicationId: string,
  input: { expectedVersion: number; reason: string; internalNote?: string },
): Promise<HospitalApplicationSummary> {
  return apiPost<HospitalApplicationSummary>(
    `/admin/hospital-applications/${applicationId}/reject`,
    input,
  );
}

export function fetchAdminHospital(hospitalId: string): Promise<HospitalSummary> {
  return apiGet<HospitalSummary>(`/admin/hospitals/${hospitalId}`);
}

export function fetchHospitalLifecycle(
  hospitalId: string,
  params: { page?: number; pageSize?: number } = {},
) {
  return apiGetList<HospitalLifecycleEventSummary>(`/admin/hospitals/${hospitalId}/lifecycle`, {
    query: params,
  });
}

export function transitionHospitalLifecycle(
  hospitalId: string,
  input: HospitalLifecycleTransitionInput,
): Promise<HospitalSummary> {
  return apiPost<HospitalSummary>(`/admin/hospitals/${hospitalId}/lifecycle/transition`, input);
}

export function fetchAllLifecycleEvents(params: { page?: number; pageSize?: number } = {}) {
  return apiGetList<HospitalLifecycleEventSummary>('/admin/lifecycle-events', {
    query: params,
  });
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
