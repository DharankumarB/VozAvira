import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BadgeCheck, CalendarClock, Stethoscope } from 'lucide-react';
import { useAuth } from '@/providers/AuthContext';
import { fetchDoctorProfile, fetchOwnMembership } from '@/services/api';
import { Badge, Card, CardHeader } from '@/components/ui/Card';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { DepartmentChips, MembershipStatusBadge } from '@/components/hospital/staffUi';
import { friendlyErrorMessage } from '@/utils/authErrors';
import { useActiveHospital } from '@/hooks/useActiveHospital';
import { membershipForRole } from '@/utils/workspace';

export function DoctorOverviewPage() {
  const { profile } = useAuth();
  const { resolveMembership } = useActiveHospital('doctor');
  const membership = resolveMembership(profile) ?? membershipForRole(profile, 'DOCTOR');
  const hospitalId = membership?.hospitalId ?? null;

  const doctorProfile = useQuery({
    queryKey: ['doctor-profile', hospitalId],
    queryFn: () => fetchDoctorProfile(hospitalId as string),
    enabled: Boolean(hospitalId),
    retry: false,
  });

  // Phase 2.2: own membership incl. department assignments (tenant-scoped).
  // A suspended membership is rejected by the API (MEMBERSHIP_INACTIVE) and
  // rendered as an explicit restricted state below.
  const ownMembership = useQuery({
    queryKey: ['own-membership', hospitalId],
    queryFn: () => fetchOwnMembership(hospitalId as string),
    enabled: Boolean(hospitalId),
    retry: false,
  });
  const inactiveMembership =
    !membership && profile?.memberships.find((m) => m.role === 'DOCTOR' && m.status !== 'ACTIVE');

  if (!profile) return null;
  const firstName = profile.fullName.split(/\s+/)[0] ?? profile.fullName;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${firstName}`}
        description="Your doctor workspace for your hospital affiliation. Schedules and patient lists arrive with the appointments phase."
      />

      {!membership && inactiveMembership ? (
        <EmptyState
          title={
            inactiveMembership.status === 'SUSPENDED'
              ? 'Your membership is suspended'
              : 'Your membership was revoked'
          }
          message={
            inactiveMembership.status === 'SUSPENDED'
              ? `Your doctor membership at ${inactiveMembership.hospitalName} is suspended, so this workspace is unavailable right now. Your department assignments are retained. Your patient workspace and other hospitals are unaffected — contact a ${inactiveMembership.hospitalName} administrator if you believe this is an error.`
              : `Your doctor membership at ${inactiveMembership.hospitalName} was revoked. Revoked memberships cannot be restored through a new invitation in this phase. Contact the hospital if you believe this is an error.`
          }
        />
      ) : !membership ? (
        <EmptyState
          title="No hospital affiliation yet"
          message="Your doctor account is not linked to a hospital. Ask a hospital administrator to invite you — doctors cannot self-assign hospital access."
        />
      ) : doctorProfile.isPending ? (
        <LoadingCards count={2} />
      ) : doctorProfile.isError ? (
        <ErrorState
          message={friendlyErrorMessage(doctorProfile.error)}
          onRetry={() => void doctorProfile.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="px-6 py-6">
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-display text-lg font-bold text-ink">Professional profile</h2>
                <Stethoscope className="h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
              </div>
              <p className="mt-3 font-medium text-ink">{doctorProfile.data.displayName}</p>
              <p className="text-sm text-muted">
                {doctorProfile.data.specialization ?? 'Specialization not set yet'}
              </p>
              <div className="mt-3">
                {doctorProfile.data.verificationStatus === 'VERIFIED' ? (
                  <Badge tone="success">
                    <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified doctor
                  </Badge>
                ) : (
                  <Badge tone="warning">
                    Verification: {doctorProfile.data.verificationStatus}
                  </Badge>
                )}
              </div>
              <Link
                to="/doctor/profile"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-dark hover:underline dark:text-brand-light"
              >
                Edit professional profile <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Card>

            <Card className="px-6 py-6">
              <h2 className="font-display text-lg font-bold text-ink">Hospital affiliation</h2>
              <p className="mt-3 font-medium text-ink">{membership.hospitalName}</p>
              <p className="text-sm text-muted">
                Role: Doctor ·{' '}
                {ownMembership.data ? (
                  <MembershipStatusBadge status={ownMembership.data.status} />
                ) : (
                  <>Membership {membership.status}</>
                )}
              </p>
              <div className="mt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Your departments
                </p>
                {ownMembership.isPending ? (
                  <p className="mt-1 text-sm text-muted">Loading…</p>
                ) : ownMembership.data ? (
                  <div className="mt-1.5">
                    <DepartmentChips departments={ownMembership.data.departments} />
                  </div>
                ) : (
                  <p className="mt-1 text-sm text-muted">
                    Unassigned — ask an administrator to assign you.
                  </p>
                )}
              </div>
              <p className="mt-3 text-sm text-muted">
                You only see data for hospitals where you hold an active membership. Other hospitals
                are invisible to this workspace. An active membership does not verify your
                professional credentials.
              </p>
            </Card>

            <Card className="px-6 py-6">
              <h2 className="font-display text-lg font-bold text-ink">Account</h2>
              <p className="mt-3 truncate font-medium text-ink">{profile.fullName}</p>
              <p className="truncate text-sm text-muted">{profile.email}</p>
              <p className="mt-3 text-sm text-muted">
                {profile.emailVerified ? 'Email verified' : 'Email not verified yet'}
              </p>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Schedule & availability"
                description="Working hours are managed with the scheduling engine in a later phase."
              />
              <div className="px-5 pb-6 pt-4 sm:px-6">
                <p className="flex items-start gap-3 rounded-xl border border-dashed border-line px-4 py-6 text-sm text-muted">
                  <CalendarClock
                    className="mt-0.5 h-5 w-5 shrink-0 text-brand"
                    aria-hidden="true"
                  />
                  No schedule is configured yet. Availability toggles here would be misleading in
                  Phase 1, so they arrive together with real scheduling — nothing you see here
                  pretends to save.
                </p>
              </div>
            </Card>
            <Card>
              <CardHeader
                title="Appointments & patient queue"
                description="Your day list arrives with the appointments phase."
              />
              <div className="px-5 pb-6 pt-4 sm:px-6">
                <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
                  No patient data is shown in Phase 1. Consultation counts and patient lists will
                  only ever reflect real bookings.
                </p>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
