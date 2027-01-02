import type { HospitalApplicationStatus, HospitalStatus, OrganizationType } from '@vozavira/shared';

export const ORGANIZATION_TYPE_LABELS: Record<OrganizationType, string> = {
  GENERAL_HOSPITAL: 'General hospital',
  MULTISPECIALITY_HOSPITAL: 'Multispeciality hospital',
  SPECIALTY_HOSPITAL: 'Specialty hospital',
  INDEPENDENT_CLINIC: 'Independent clinic',
  DENTAL_CLINIC: 'Dental clinic',
  DIAGNOSTIC_CENTRE: 'Diagnostic centre',
  OTHER: 'Other healthcare organization',
};

export function organizationTypeLabel(type: OrganizationType | null | undefined): string {
  if (!type) return 'Not recorded (legacy)';
  return ORGANIZATION_TYPE_LABELS[type];
}

export const APPLICATION_STATUS_LABELS: Record<HospitalApplicationStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under review',
  CHANGES_REQUESTED: 'Changes requested',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
};

export type BadgeTone = 'brand' | 'teal' | 'success' | 'warning' | 'danger' | 'neutral' | 'info';

export function applicationStatusTone(status: HospitalApplicationStatus): BadgeTone {
  switch (status) {
    case 'APPROVED':
      return 'success';
    case 'REJECTED':
      return 'danger';
    case 'CHANGES_REQUESTED':
      return 'warning';
    case 'UNDER_REVIEW':
      return 'info';
    case 'SUBMITTED':
      return 'brand';
    case 'WITHDRAWN':
      return 'neutral';
    default:
      return 'neutral';
  }
}

export function hospitalStatusTone(status: HospitalStatus): BadgeTone {
  switch (status) {
    case 'ACTIVE':
      return 'success';
    case 'SUSPENDED':
      return 'warning';
    case 'DISABLED':
      return 'danger';
    default:
      return 'info';
  }
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
