import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Archive,
  ArrowRight,
  Building2,
  FolderTree,
  MailPlus,
  PauseCircle,
  Stethoscope,
  Users,
} from 'lucide-react';
import { useAuth } from '@/providers/AuthContext';
import { fetchHospital, fetchStaffSummary } from '@/services/api';
import { Badge, Card, CardHeader, StatCard } from '@/components/ui/Card';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';
import {
  OrganizationRestrictedPanel,
  isRestrictedError,
} from '@/components/OrganizationRestricted';
import { useActiveHospital } from '@/hooks/useActiveHospital';
import { membershipForRole } from '@/utils/workspace';

export function HospitalOverviewPage() {
  const { profile } = useAuth();
  const { resolveMembership } = useActiveHospital('hospital');
  const membership = useMemo(
    () => resolveMembership(profile) ?? membershipForRole(profile, 'HOSPITAL_ADMIN'),
    [profile, resolveMembership],
  );
  const hospitalId = membership?.hospitalId ?? null;

  const hospital = useQuery({
    queryKey: ['hospital', hospitalId],
    queryFn: () => fetchHospital(hospitalId as string),
    enabled: Boolean(hospitalId),
    retry: false,
  });

  // Phase 2.2 live aggregates (real counts from the staff/invitation tables).
  const summary = useQuery({
    queryKey: ['staff-summary', hospitalId],
    queryFn: () => fetchStaffSummary(hospitalId as string),
    enabled: Boolean(hospitalId),
    retry: false,
  });

  if (!profile) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospital Overview"
        description={
          membership
            ? `Administration for ${membership.hospitalName}. Counts below are live membership records for this hospital only.`
            : 'Hospital administration'
        }
      />

      {!membership ? (
        <EmptyState
          title="No hospital membership yet"
          message="You do not hold a hospital administrator membership. Platform administrators provision the first hospital admin for each hospital."
        />
      ) : hospital.isPending ? (
        <LoadingCards count={4} />
      ) : hospital.isError && isRestrictedError(hospital.error) ? (
        <OrganizationRestrictedPanel error={hospital.error} />
      ) : hospital.isError ? (
        <ErrorState
          message={friendlyErrorMessage(hospital.error)}
          onRetry={() => void hospital.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Link
              to="/hospital/departments"
              className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <StatCard
                label="Active departments"
                value={String(
                  summary.data?.activeDepartments ?? hospital.data.departmentCount ?? 0,
                )}
                icon={<FolderTree className="h-5 w-5" aria-hidden="true" />}
              />
            </Link>
            <Link
              to="/hospital/departments?status=ARCHIVED"
              className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <StatCard
                label="Archived departments"
                value={String(summary.data?.archivedDepartments ?? 0)}
                icon={<Archive className="h-5 w-5" aria-hidden="true" />}
              />
            </Link>
            <Link
              to="/hospital/staff?role=DOCTOR&status=ACTIVE"
              className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <StatCard
                label="Active doctors"
                value={String(
                  summary.data?.activeDoctors ?? hospital.data.membershipCounts?.DOCTOR ?? 0,
                )}
                icon={<Stethoscope className="h-5 w-5" aria-hidden="true" />}
              />
            </Link>
            <Link
              to="/hospital/staff?role=RECEPTIONIST&status=ACTIVE"
              className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <StatCard
                label="Active receptionists"
                value={String(
                  summary.data?.activeReceptionists ??
                    hospital.data.membershipCounts?.RECEPTIONIST ??
                    0,
                )}
                icon={<Users className="h-5 w-5" aria-hidden="true" />}
              />
            </Link>
            <Link
              to="/hospital/staff?status=SUSPENDED"
              className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <StatCard
                label="Suspended memberships"
                value={String(summary.data?.suspendedStaff ?? 0)}
                icon={<PauseCircle className="h-5 w-5" aria-hidden="true" />}
              />
            </Link>
            <Link
              to="/hospital/invitations?status=PENDING"
              className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <StatCard
                label="Pending invitations"
                value={String(summary.data?.pendingInvitations ?? 0)}
                hint="Unexpired; not counted as staff"
                icon={<MailPlus className="h-5 w-5" aria-hidden="true" />}
              />
            </Link>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <Card>
              <CardHeader
                title="Hospital information"
                action={
                  <Link
                    to="/hospital/profile"
                    className="inline-flex items-center gap-1 text-sm font-semibold text-brand-dark hover:underline dark:text-brand-light"
                  >
                    Edit <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                }
              />
              <dl className="space-y-3 px-5 pb-6 pt-4 text-sm sm:px-6">
                <div className="flex items-center justify-between gap-3">
                  <dt className="flex items-center gap-2 text-muted">
                    <Building2 className="h-4 w-4" aria-hidden="true" /> Status
                  </dt>
                  <dd>
                    <Badge tone={hospital.data.status === 'ACTIVE' ? 'success' : 'warning'}>
                      {hospital.data.status}
                    </Badge>
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Contact email</dt>
                  <dd className="truncate font-medium text-ink">{hospital.data.contactEmail}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Phone</dt>
                  <dd className="font-medium text-ink">
                    {hospital.data.contactPhone ?? 'Not set'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Time zone</dt>
                  <dd className="font-medium text-ink">{hospital.data.timeZone}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Your role</dt>
                  <dd className="font-medium text-ink">Hospital Administrator</dd>
                </div>
              </dl>
            </Card>

            <Card>
              <CardHeader title="Administration shortcuts" />
              <ul className="space-y-2 px-5 pb-6 pt-4 sm:px-6">
                {[
                  { to: '/hospital/staff', label: 'Staff directory & lifecycle' },
                  { to: '/hospital/invitations', label: 'Invite staff (secure links)' },
                  { to: '/hospital/departments', label: 'Manage departments' },
                  { to: '/hospital/profile', label: 'Edit hospital profile' },
                ].map((item) => (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      className="flex min-h-11 items-center justify-between rounded-lg border border-line px-4 text-sm font-medium text-ink transition-colors hover:border-brand/50"
                    >
                      {item.label} <ArrowRight className="h-4 w-4 text-brand" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="border-t border-line px-5 py-4 text-xs leading-relaxed text-muted sm:px-6">
                Appointments, queue management and analytics are upcoming phases — they are labelled
                as such and never show simulated operational data.
              </p>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
