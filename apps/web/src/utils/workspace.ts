import type { AppRole, AuthProfile, HospitalMembershipSummary } from '@vozavira/shared';

export type WorkspaceKey = 'patient' | 'doctor' | 'receptionist' | 'hospital' | 'platform';

export const WORKSPACE_HOME: Record<WorkspaceKey, string> = {
  patient: '/patient/overview',
  doctor: '/doctor/overview',
  receptionist: '/receptionist/overview',
  hospital: '/hospital/overview',
  platform: '/platform/overview',
};

export function hasEffectiveRole(profile: AuthProfile | null, role: AppRole): boolean {
  return profile?.effectiveRoles.includes(role) ?? false;
}

export function activeMemberships(profile: AuthProfile | null): HospitalMembershipSummary[] {
  return (profile?.memberships ?? []).filter((m) => m.status === 'ACTIVE');
}

export function membershipForRole(
  profile: AuthProfile | null,
  role: 'DOCTOR' | 'RECEPTIONIST' | 'HOSPITAL_ADMIN',
) {
  return activeMemberships(profile).find((m) => m.role === role) ?? null;
}

/** Priority: platform > hospital admin > doctor > receptionist > patient. */
export function primaryWorkspace(profile: AuthProfile): WorkspaceKey {
  if (profile.platformRoles.includes('PLATFORM_ADMIN')) return 'platform';
  if (membershipForRole(profile, 'HOSPITAL_ADMIN')) return 'hospital';
  if (membershipForRole(profile, 'DOCTOR')) return 'doctor';
  if (membershipForRole(profile, 'RECEPTIONIST')) return 'receptionist';
  return 'patient';
}

export function homePathForProfile(profile: AuthProfile): string {
  return WORKSPACE_HOME[primaryWorkspace(profile)];
}

export interface AccessibleWorkspace {
  key: WorkspaceKey;
  label: string;
  path: string;
}

export function accessibleWorkspaces(profile: AuthProfile): AccessibleWorkspace[] {
  const result: AccessibleWorkspace[] = [];
  if (profile.platformRoles.includes('PLATFORM_ADMIN')) {
    result.push({
      key: 'platform',
      label: 'Platform Administration',
      path: WORKSPACE_HOME.platform,
    });
  }
  if (membershipForRole(profile, 'HOSPITAL_ADMIN')) {
    result.push({
      key: 'hospital',
      label: 'Hospital Administration',
      path: WORKSPACE_HOME.hospital,
    });
  }
  if (membershipForRole(profile, 'DOCTOR')) {
    result.push({ key: 'doctor', label: 'Doctor Workspace', path: WORKSPACE_HOME.doctor });
  }
  if (membershipForRole(profile, 'RECEPTIONIST')) {
    result.push({
      key: 'receptionist',
      label: 'Reception Workspace',
      path: WORKSPACE_HOME.receptionist,
    });
  }
  result.push({ key: 'patient', label: 'Patient Workspace', path: WORKSPACE_HOME.patient });
  return result;
}

/** Percentage of the minimal Phase-1 profile that is complete (no clinical data involved). */
export function profileCompletion(profile: AuthProfile): { percent: number; missing: string[] } {
  const checks: Array<{ label: string; done: boolean }> = [
    { label: 'Full name', done: Boolean(profile.fullName?.trim()) },
    { label: 'Email address', done: Boolean(profile.email?.trim()) },
    { label: 'Email verified', done: profile.emailVerified },
    { label: 'Phone number', done: Boolean(profile.phone?.trim()) },
    { label: 'Preferred language', done: Boolean(profile.preferredLanguage?.trim()) },
  ];
  const missing = checks.filter((c) => !c.done).map((c) => c.label);
  return { percent: Math.round(((checks.length - missing.length) / checks.length) * 100), missing };
}

/** Only allow same-origin relative redirect targets (open-redirect guard). */
export function safeNextPath(next: string | null | undefined, fallback: string): string {
  if (!next) return fallback;
  if (!next.startsWith('/') || next.startsWith('//')) return fallback;
  return next;
}
