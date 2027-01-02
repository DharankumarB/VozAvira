import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Activity, ArrowRight, CalendarDays, ClipboardCheck, UserPlus } from 'lucide-react';
import { useAuth } from '@/providers/AuthContext';
import { Badge, Card, CardHeader } from '@/components/ui/Card';
import { EmptyState, PageHeader } from '@/components/ui/States';
import { fetchOwnMembership } from '@/services/api';
import { DepartmentChips, MembershipStatusBadge } from '@/components/hospital/staffUi';
import { membershipForRole } from '@/utils/workspace';

const SHORTCUTS = [
  {
    to: '/receptionist/appointments',
    label: 'Appointments',
    text: 'Today’s bookings will live here.',
    icon: CalendarDays,
  },
  {
    to: '/receptionist/walk-in',
    label: 'Walk-in Registration',
    text: 'Register walk-in patients on arrival.',
    icon: UserPlus,
  },
  {
    to: '/receptionist/queue',
    label: 'Patient Queue',
    text: 'Live waiting list and routing.',
    icon: Activity,
  },
  {
    to: '/receptionist/check-in',
    label: 'Check-in',
    text: 'Confirm arrivals and start visits.',
    icon: ClipboardCheck,
  },
];

export function ReceptionistOverviewPage() {
  const { profile } = useAuth();
  const membership = membershipForRole(profile, 'RECEPTIONIST');
  const hospitalId = membership?.hospitalId ?? null;

  // Phase 2.2: own membership incl. department assignments (tenant-scoped).
  const ownMembership = useQuery({
    queryKey: ['own-membership', hospitalId],
    queryFn: () => fetchOwnMembership(hospitalId as string),
    enabled: Boolean(hospitalId),
    retry: false,
  });
  const inactiveMembership =
    !membership &&
    profile?.memberships.find((m) => m.role === 'RECEPTIONIST' && m.status !== 'ACTIVE');

  if (!profile) return null;
  const firstName = profile.fullName.split(/\s+/)[0] ?? profile.fullName;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${firstName}`}
        description="Your reception workspace. Appointment, walk-in and queue operations arrive in their dedicated phases."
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
              ? `Your receptionist membership at ${inactiveMembership.hospitalName} is suspended, so this workspace is unavailable right now. Your department assignments are retained; your patient workspace and other hospitals are unaffected.`
              : `Your receptionist membership at ${inactiveMembership.hospitalName} was revoked and cannot be restored through a new invitation in this phase.`
          }
        />
      ) : !membership ? (
        <EmptyState
          title="No hospital affiliation yet"
          message="Your receptionist account is not linked to a hospital. Ask your hospital administrator to invite you."
        />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="px-6 py-6">
              <h2 className="font-display text-lg font-bold text-ink">Hospital affiliation</h2>
              <p className="mt-3 font-medium text-ink">{membership.hospitalName}</p>
              <p className="text-sm text-muted">
                Role: Receptionist · {membership.hospitalStatus} ·{' '}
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
                  <p className="mt-1 text-sm text-muted">Unassigned</p>
                )}
              </div>
            </Card>
            <Card className="px-6 py-6">
              <h2 className="font-display text-lg font-bold text-ink">Account</h2>
              <p className="mt-3 truncate font-medium text-ink">{profile.fullName}</p>
              <p className="truncate text-sm text-muted">{profile.email}</p>
              <p className="mt-3">
                <Badge tone={profile.emailVerified ? 'success' : 'warning'}>
                  {profile.emailVerified ? 'Email verified' : 'Email not verified'}
                </Badge>
              </p>
            </Card>
            <Card className="px-6 py-6">
              <h2 className="font-display text-lg font-bold text-ink">Access boundary</h2>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                You only operate inside {membership.hospitalName}. Other hospitals’ patients and
                queues are never visible from this account.
              </p>
            </Card>
          </div>

          <Card>
            <CardHeader
              title="Front-desk operations"
              description="These modules are upcoming — nothing here books or queues patients yet."
            />
            <ul className="grid gap-3 px-5 pb-6 pt-4 sm:grid-cols-2 sm:px-6 xl:grid-cols-4">
              {SHORTCUTS.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="flex h-full flex-col rounded-xl border border-line p-4 transition-colors hover:border-brand/50"
                  >
                    <span className="flex items-center justify-between">
                      <item.icon className="h-6 w-6 text-brand" aria-hidden="true" />
                      <Badge tone="info">Upcoming</Badge>
                    </span>
                    <span className="mt-3 font-display text-base font-bold text-ink">
                      {item.label}
                    </span>
                    <span className="mt-1 text-sm text-muted">{item.text}</span>
                    <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-dark dark:text-brand-light">
                      Preview <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
