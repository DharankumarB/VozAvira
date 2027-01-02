import { useCallback, useMemo, useState } from 'react';
import type { AuthProfile, HospitalMembershipSummary, MembershipRole } from '@vozavira/shared';
import { activeMemberships, type WorkspaceKey } from '@/utils/workspace';

const STORAGE_KEY = 'vozavira.activeHospitalId';

const ROLE_FOR_WORKSPACE: Partial<Record<WorkspaceKey, MembershipRole>> = {
  doctor: 'DOCTOR',
  receptionist: 'RECEPTIONIST',
  hospital: 'HOSPITAL_ADMIN',
};

function readStoredHospitalId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Active hospital context. The selection is a UX hint only — the backend
 * re-validates the exact hospitalId against the caller's DB membership on
 * every request (tenant middleware), so tampering with localStorage cannot
 * grant cross-tenant access.
 */
export function useActiveHospital(workspace: WorkspaceKey) {
  const [storedId, setStoredId] = useState<string | null>(() => readStoredHospitalId());

  const setActiveHospitalId = useCallback((hospitalId: string | null) => {
    setStoredId(hospitalId);
    try {
      if (hospitalId) localStorage.setItem(STORAGE_KEY, hospitalId);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // storage unavailable (private mode): selection simply won't persist
    }
  }, []);

  const membershipsForWorkspace = useCallback(
    (profile: AuthProfile | null): HospitalMembershipSummary[] => {
      const role = ROLE_FOR_WORKSPACE[workspace];
      const all = activeMemberships(profile);
      return role ? all.filter((m) => m.role === role) : all;
    },
    [workspace],
  );

  const resolveMembership = useCallback(
    (profile: AuthProfile | null): HospitalMembershipSummary | null => {
      const candidates = membershipsForWorkspace(profile);
      if (candidates.length === 0) return null;
      return (
        candidates.find((m) => m.id === storedId || m.hospitalId === storedId) ??
        candidates[0] ??
        null
      );
    },
    [membershipsForWorkspace, storedId],
  );

  const membership = useMemo(() => resolveMembership(null), [resolveMembership]);

  return {
    storedHospitalId: storedId,
    setActiveHospitalId,
    membershipsForWorkspace,
    resolveMembership,
    membership,
  };
}
