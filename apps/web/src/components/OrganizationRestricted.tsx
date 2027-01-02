import { Link } from 'react-router-dom';
import { Building2, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/providers/AuthContext';
import { useActiveHospital } from '@/hooks/useActiveHospital';
import { buttonClass } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { organizationRestrictionCode } from '@/utils/authErrors';

/**
 * Shown when the backend denies tenant access because the active hospital is
 * SUSPENDED or DISABLED (Phase 2.1). The restriction is hospital-scoped:
 * other active hospitals and the personal patient workspace stay available.
 */
export function OrganizationRestrictedPanel({ error }: { error: unknown }) {
  const { profile, refreshProfile } = useAuth();
  const { setActiveHospitalId } = useActiveHospital('hospital');
  const code = organizationRestrictionCode(error);
  const suspended = code === 'HOSPITAL_SUSPENDED';

  const alternatives = (profile?.memberships ?? []).filter(
    (m) => m.status === 'ACTIVE' && m.hospitalStatus === 'ACTIVE',
  );

  return (
    <Card className="px-6 py-8">
      <div className="flex flex-col items-center text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-warning-soft text-warning">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </span>
        <h2 className="mt-4 font-display text-xl font-bold text-ink">
          {suspended ? 'Organization temporarily suspended' : 'Organization disabled'}
        </h2>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
          {suspended
            ? 'The VozAvira platform has temporarily suspended this organization. Hospital workspaces are unavailable until it is reactivated. Your account and memberships are preserved — this does not affect your other hospitals or your patient workspace.'
            : 'The VozAvira platform has disabled this organization. Hospital workspaces are unavailable unless the platform restores it. Your account and memberships are preserved — this does not affect your other hospitals or your patient workspace.'}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {alternatives.length > 0 ? (
            alternatives.map((membership) => (
              <button
                key={membership.id}
                type="button"
                className={buttonClass('primary', 'md')}
                onClick={() => {
                  setActiveHospitalId(membership.hospitalId);
                  void refreshProfile();
                }}
              >
                <Building2 className="h-4 w-4" aria-hidden="true" />
                Switch to {membership.hospitalName}
              </button>
            ))
          ) : (
            <Link to="/patient/overview" className={buttonClass('primary', 'md')}>
              Go to patient workspace
            </Link>
          )}
          <Link to="/patient/overview" className={buttonClass('secondary', 'md')}>
            Patient workspace
          </Link>
        </div>
      </div>
    </Card>
  );
}

/** True when the error should render the restricted panel instead of a generic error. */
export function isRestrictedError(error: unknown): boolean {
  return organizationRestrictionCode(error) !== null;
}
