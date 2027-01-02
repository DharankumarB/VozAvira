import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  MailPlus,
  PauseCircle,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type { MembershipRole, MembershipStatus, StaffMemberSummary } from '@vozavira/shared';
import { useAuth } from '@/providers/AuthContext';
import {
  assignStaffDepartments,
  fetchDepartments,
  fetchStaff,
  fetchStaffHistory,
  fetchStaffInvitations,
  fetchStaffMember,
  reactivateStaffMember,
  revokeStaffMember,
  suspendStaffMember,
} from '@/services/api';
import { Badge, Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { TextField, SelectField } from '@/components/ui/Field';
import { Dialog } from '@/components/ui/Dialog';
import { PaginationControls } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import {
  DepartmentCheckboxList,
  DepartmentChips,
  HistoryList,
  InvitationStatusBadge,
  MembershipStatusBadge,
  ReasonConfirmDialog,
  VerificationBadge,
  formatDate,
  formatDateTime,
  roleLabel,
} from '@/components/hospital/staffUi';
import { friendlyErrorMessage } from '@/utils/authErrors';
import { useActiveHospital } from '@/hooks/useActiveHospital';
import { membershipForRole } from '@/utils/workspace';

function useAdminHospital() {
  const { profile } = useAuth();
  const { resolveMembership } = useActiveHospital('hospital');
  const membership = useMemo(
    () => resolveMembership(profile) ?? membershipForRole(profile, 'HOSPITAL_ADMIN'),
    [profile, resolveMembership],
  );
  return { profile, membership, hospitalId: membership?.hospitalId ?? null };
}

const PAGE_SIZE = 20;

/** Doctor/receptionist directory presets read their role from the route. */
export function HospitalDoctorsPage() {
  return <StaffDirectory presetRole="DOCTOR" title="Doctors" />;
}
export function HospitalReceptionistsPage() {
  return <StaffDirectory presetRole="RECEPTIONIST" title="Receptionists" />;
}
export function HospitalStaffDirectoryPage() {
  return <StaffDirectory />;
}

function StaffDirectory({
  presetRole,
  title = 'Staff Directory',
}: {
  presetRole?: MembershipRole;
  title?: string;
}) {
  const { membership, hospitalId } = useAdminHospital();
  const [searchParams] = useSearchParams();
  const [notice, setNotice] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState(searchParams.get('search') ?? '');
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [roleFilter, setRoleFilter] = useState<string>(
    presetRole ?? searchParams.get('role') ?? '',
  );
  const [statusFilter, setStatusFilter] = useState<string>(searchParams.get('status') ?? '');
  const [departmentFilter, setDepartmentFilter] = useState<string>(
    searchParams.get('departmentId') ?? '',
  );
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const departmentOptions = useQuery({
    queryKey: ['departments', hospitalId, 'options'],
    queryFn: () => fetchDepartments(hospitalId as string, { page: 1, pageSize: 100 }),
    enabled: Boolean(hospitalId),
    retry: false,
  });

  const staff = useQuery({
    queryKey: ['staff', hospitalId, search, roleFilter, statusFilter, departmentFilter, page],
    queryFn: () =>
      fetchStaff(hospitalId as string, {
        page,
        pageSize: PAGE_SIZE,
        ...(search ? { search } : {}),
        ...(roleFilter ? { role: roleFilter as MembershipRole } : {}),
        ...(statusFilter ? { status: statusFilter as MembershipStatus } : {}),
        ...(departmentFilter ? { departmentId: departmentFilter } : {}),
      }),
    enabled: Boolean(hospitalId),
    retry: false,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        description={
          membership
            ? `Staff at ${membership.hospitalName}. Pending invitations are managed separately and are not counted as staff.`
            : 'Staff directory'
        }
        action={
          membership ? (
            <Link to="/hospital/invitations">
              <Button type="button">
                <MailPlus className="h-4 w-4" aria-hidden="true" /> Invite staff
              </Button>
            </Link>
          ) : undefined
        }
      />

      {notice ? (
        <p
          role="status"
          className="rounded-lg border border-care/40 bg-care-soft px-4 py-3 text-sm font-medium text-care-dark dark:text-teal-200"
        >
          {notice}
        </p>
      ) : null}

      {!membership ? (
        <EmptyState
          title="No hospital membership yet"
          message="Staff lists belong to a hospital. You do not currently administer a hospital, so there is nothing to show."
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <TextField
              label="Search staff"
              placeholder="Name or email…"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              rightSlot={<Search className="h-4 w-4 text-muted" aria-hidden="true" />}
            />
            <SelectField
              label="Role"
              value={roleFilter}
              disabled={Boolean(presetRole)}
              onChange={(event) => {
                setRoleFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All roles</option>
              <option value="DOCTOR">Doctors</option>
              <option value="RECEPTIONIST">Receptionists</option>
              <option value="HOSPITAL_ADMIN">Hospital admins</option>
            </SelectField>
            <SelectField
              label="Membership status"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="REVOKED">Revoked</option>
            </SelectField>
            <SelectField
              label="Department"
              value={departmentFilter}
              onChange={(event) => {
                setDepartmentFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All departments</option>
              {(departmentOptions.data?.items ?? []).map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                  {dept.status === 'ARCHIVED' ? ' (archived)' : ''}
                </option>
              ))}
            </SelectField>
          </div>

          {staff.isPending ? (
            <LoadingCards count={2} />
          ) : staff.isError ? (
            <ErrorState
              message={friendlyErrorMessage(staff.error)}
              onRetry={() => void staff.refetch()}
            />
          ) : staff.data.items.length === 0 ? (
            <EmptyState
              title="No staff match these filters"
              message="Try a different search or filter. New staff join by accepting a secure invitation."
              action={
                <Link to="/hospital/invitations">
                  <Button type="button" variant="secondary">
                    <MailPlus className="h-4 w-4" aria-hidden="true" /> Invite staff
                  </Button>
                </Link>
              }
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[46rem] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-lavender/60 text-xs uppercase tracking-wide text-muted dark:bg-white/5">
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Staff member
                      </th>
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Role
                      </th>
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Departments
                      </th>
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Status
                      </th>
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Joined
                      </th>
                      <th scope="col" className="px-5 py-3 font-semibold">
                        <span className="sr-only">Open</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {staff.data.items.map((member) => (
                      <tr key={member.membershipId} className="border-b border-line last:border-0">
                        <td className="px-5 py-3.5">
                          <Link
                            to={`/hospital/staff/${member.membershipId}`}
                            className="font-medium text-ink hover:text-brand-dark hover:underline dark:hover:text-brand-light"
                          >
                            {member.fullName}
                          </Link>
                          <span className="block text-xs text-muted">{member.email}</span>
                          {member.role === 'DOCTOR' ? (
                            <VerificationBadge status={member.verificationStatus} />
                          ) : null}
                        </td>
                        <td className="px-5 py-3.5 text-muted">{roleLabel(member.role)}</td>
                        <td className="px-5 py-3.5">
                          <DepartmentChips departments={member.departments} />
                        </td>
                        <td className="px-5 py-3.5">
                          <MembershipStatusBadge status={member.status} />
                        </td>
                        <td className="px-5 py-3.5 text-muted">{formatDate(member.joinedAt)}</td>
                        <td className="px-5 py-3.5">
                          <Link
                            to={`/hospital/staff/${member.membershipId}`}
                            className="text-sm font-semibold text-brand-dark hover:underline dark:text-brand-light"
                          >
                            View
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="px-5 pb-4">
                <PaginationControls meta={staff.data.meta} onPageChange={setPage} />
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

type TransitionKind = 'SUSPENDED' | 'REACTIVATE' | 'REVOKED';

export function HospitalStaffDetailPage() {
  const { membershipId } = useParams<{ membershipId: string }>();
  const { membership, hospitalId } = useAdminHospital();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>([]);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [transition, setTransition] = useState<TransitionKind | null>(null);

  const member = useQuery({
    queryKey: ['staff-member', hospitalId, membershipId],
    queryFn: () => fetchStaffMember(hospitalId as string, membershipId as string),
    enabled: Boolean(hospitalId && membershipId),
    retry: false,
  });

  const activeDepartments = useQuery({
    queryKey: ['departments', hospitalId, 'ACTIVE', 'options'],
    queryFn: () =>
      fetchDepartments(hospitalId as string, { page: 1, pageSize: 100, status: 'ACTIVE' }),
    enabled: Boolean(hospitalId && assignOpen),
    retry: false,
  });

  const history = useQuery({
    queryKey: ['staff-history', hospitalId, membershipId],
    queryFn: () => fetchStaffHistory(hospitalId as string, membershipId as string),
    enabled: Boolean(hospitalId && membershipId),
    retry: false,
  });

  const emailInvitations = useQuery({
    queryKey: ['staff-invitations', hospitalId, 'member-email', member.data?.email],
    queryFn: () =>
      fetchStaffInvitations(hospitalId as string, {
        page: 1,
        pageSize: 10,
        search: member.data!.email,
      }),
    enabled: Boolean(hospitalId && member.data?.email),
    retry: false,
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['staff-member', hospitalId, membershipId] });
    await queryClient.invalidateQueries({ queryKey: ['staff', hospitalId] });
    await queryClient.invalidateQueries({ queryKey: ['staff-history', hospitalId, membershipId] });
    await queryClient.invalidateQueries({ queryKey: ['staff-summary', hospitalId] });
    await queryClient.invalidateQueries({ queryKey: ['departments', hospitalId] });
  };

  const assignMutation = useMutation({
    mutationFn: () =>
      assignStaffDepartments(hospitalId as string, membershipId as string, {
        departmentIds: selectedDepartments,
        expectedVersion: member.data!.lifecycleVersion,
      }),
    onSuccess: async () => {
      await invalidate();
      setAssignOpen(false);
      setAssignError(null);
      setServerError(null);
      setNotice('Department assignments updated.');
    },
    onError: (error) => {
      setAssignError(friendlyErrorMessage(error));
      void member.refetch();
    },
  });

  const transitionMutation = useMutation({
    mutationFn: (input: { kind: TransitionKind; reason: string }) => {
      const payload = { expectedVersion: member.data!.lifecycleVersion, reason: input.reason };
      if (input.kind === 'SUSPENDED')
        return suspendStaffMember(hospitalId as string, membershipId as string, payload);
      if (input.kind === 'REVOKED')
        return revokeStaffMember(hospitalId as string, membershipId as string, payload);
      return reactivateStaffMember(hospitalId as string, membershipId as string, payload);
    },
    onSuccess: async (_data, variables) => {
      await invalidate();
      setTransition(null);
      setServerError(null);
      setNotice(
        variables.kind === 'SUSPENDED'
          ? 'Membership suspended for this hospital only. Department assignments are retained.'
          : variables.kind === 'REVOKED'
            ? 'Membership revoked. This is permanent in Phase 2.2.'
            : 'Membership reactivated.',
      );
    },
    onError: (error) => {
      setServerError(friendlyErrorMessage(error));
      void member.refetch();
    },
  });

  const openAssign = (current: StaffMemberSummary) => {
    setSelectedDepartments(current.departments.map((d) => d.id));
    setAssignError(null);
    setServerError(null);
    setAssignOpen(true);
  };

  const isAdminMembership = member.data?.role === 'HOSPITAL_ADMIN';
  const isRevoked = member.data?.status === 'REVOKED';
  const doctorWouldBeEmpty = member.data?.role === 'DOCTOR' && selectedDepartments.length === 0;

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/hospital/staff"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-dark hover:underline dark:text-brand-light"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to staff directory
        </Link>
      </div>
      <PageHeader
        title={member.data?.fullName ?? 'Staff member'}
        description={
          membership
            ? `Membership record at ${membership.hospitalName}. Changes here affect this hospital only.`
            : 'Staff member'
        }
      />

      {notice ? (
        <p
          role="status"
          className="rounded-lg border border-care/40 bg-care-soft px-4 py-3 text-sm font-medium text-care-dark dark:text-teal-200"
        >
          {notice}
        </p>
      ) : null}
      {serverError ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:text-red-300"
        >
          {serverError}
        </p>
      ) : null}

      {!membership ? (
        <EmptyState
          title="No hospital membership yet"
          message="You do not currently administer a hospital, so there is nothing to show."
        />
      ) : member.isPending ? (
        <LoadingCards count={3} />
      ) : member.isError ? (
        <ErrorState
          message={friendlyErrorMessage(member.error)}
          onRetry={() => void member.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="px-6 py-6">
              <CardHeader title="Membership" />
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted">Email</dt>
                  <dd className="font-medium text-ink">{member.data.email}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted">Role in this hospital</dt>
                  <dd>
                    <Badge tone="brand">{roleLabel(member.data.role)}</Badge>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted">Membership status</dt>
                  <dd>
                    <MembershipStatusBadge status={member.data.status} />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted">Account status</dt>
                  <dd className="text-ink">{member.data.accountStatus}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted">Joined</dt>
                  <dd className="text-ink">{formatDateTime(member.data.joinedAt)}</dd>
                </div>
                {member.data.suspendedAt ? (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted">Suspended at</dt>
                    <dd className="text-ink">{formatDateTime(member.data.suspendedAt)}</dd>
                  </div>
                ) : null}
                {member.data.revokedAt ? (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted">Revoked at</dt>
                    <dd className="text-ink">{formatDateTime(member.data.revokedAt)}</dd>
                  </div>
                ) : null}
              </dl>
              <p className="mt-4 text-xs text-muted">
                Global account status, patient workspace, other hospitals and any shared doctor
                profile are unaffected by actions on this page.
              </p>
            </Card>

            <Card className="px-6 py-6">
              <CardHeader title="Professional verification" />
              <div className="mt-4">
                <VerificationBadge status={member.data.verificationStatus} withNote />
              </div>
              <p className="mt-3 text-sm text-muted">
                Holding an active membership does not verify a doctor’s credentials. Verification
                workflows arrive in a later phase; nothing on this page changes verification status.
              </p>
            </Card>
          </div>

          <Card className="px-6 py-6">
            <CardHeader
              title="Department assignments"
              description="Assignments belong to this membership in this hospital — never to the global user account."
              action={
                !isAdminMembership && !isRevoked ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => openAssign(member.data)}
                  >
                    <SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> Manage departments
                  </Button>
                ) : undefined
              }
            />
            <div className="mt-4">
              <DepartmentChips departments={member.data.departments} />
            </div>
            {isAdminMembership ? (
              <p className="mt-3 text-sm text-muted">
                Hospital administrator memberships are not managed through staff assignments.
              </p>
            ) : null}
            {isRevoked ? (
              <p className="mt-3 text-sm text-muted">
                This membership is revoked; assignments are retained for history and cannot be
                changed.
              </p>
            ) : null}
          </Card>

          {!isAdminMembership ? (
            <Card className="px-6 py-6">
              <CardHeader
                title="Membership lifecycle"
                description="Suspension blocks this hospital immediately (existing sessions are rechecked per request) while retaining assignments. Revocation is permanent in Phase 2.2."
              />
              <div className="mt-4 flex flex-wrap gap-2">
                {member.data.status === 'ACTIVE' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setServerError(null);
                      setTransition('SUSPENDED');
                    }}
                  >
                    <PauseCircle className="h-4 w-4" aria-hidden="true" /> Suspend membership
                  </Button>
                ) : null}
                {member.data.status === 'SUSPENDED' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setServerError(null);
                      setTransition('REACTIVATE');
                    }}
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Reactivate membership
                  </Button>
                ) : null}
                {member.data.status !== 'REVOKED' ? (
                  <Button
                    type="button"
                    variant="danger"
                    onClick={() => {
                      setServerError(null);
                      setTransition('REVOKED');
                    }}
                  >
                    <Ban className="h-4 w-4" aria-hidden="true" /> Revoke membership
                  </Button>
                ) : (
                  <Badge tone="danger">REVOKED — terminal</Badge>
                )}
              </div>
            </Card>
          ) : (
            <Card className="px-6 py-6">
              <CardHeader title="Membership lifecycle" />
              <p className="mt-3 text-sm text-muted">
                Hospital administrator memberships cannot be suspended, revoked or reassigned
                through staff management, and administrators cannot modify their own membership
                here.
              </p>
            </Card>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="px-6 py-6">
              <CardHeader
                title="Invitation history"
                description="Invitations issued for this email address."
              />
              <div className="mt-4">
                {emailInvitations.isPending ? (
                  <LoadingCards count={1} />
                ) : emailInvitations.isError ? (
                  <ErrorState
                    message={friendlyErrorMessage(emailInvitations.error)}
                    onRetry={() => void emailInvitations.refetch()}
                  />
                ) : emailInvitations.data.items.length === 0 ? (
                  <p className="text-sm text-muted">No invitations recorded for this email.</p>
                ) : (
                  <ul className="space-y-2.5">
                    {emailInvitations.data.items.map((inv) => (
                      <li
                        key={inv.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-4 py-3 text-sm"
                      >
                        <span className="text-ink">
                          {roleLabel(inv.role)} · expires {formatDate(inv.expiresAt)}
                        </span>
                        <InvitationStatusBadge status={inv.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>

            <Card className="px-6 py-6">
              <CardHeader
                title="Membership history"
                description="Audited lifecycle and assignment events."
              />
              <div className="mt-4">
                {history.isPending ? (
                  <LoadingCards count={2} />
                ) : history.isError ? (
                  <ErrorState
                    message={friendlyErrorMessage(history.error)}
                    onRetry={() => void history.refetch()}
                  />
                ) : (
                  <HistoryList items={history.data.items} />
                )}
              </div>
            </Card>
          </div>
        </>
      )}

      <Dialog
        open={assignOpen}
        title={`Manage departments — ${member.data?.fullName ?? ''}`}
        description="Only active departments of this hospital can be assigned. Doctors must belong to at least one department."
        onClose={() => setAssignOpen(false)}
      >
        <div className="space-y-4">
          {assignError ? (
            <p
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:text-red-300"
            >
              {assignError}
            </p>
          ) : null}
          {activeDepartments.isPending ? (
            <LoadingCards count={1} />
          ) : activeDepartments.isError ? (
            <ErrorState
              message={friendlyErrorMessage(activeDepartments.error)}
              onRetry={() => void activeDepartments.refetch()}
            />
          ) : (
            <DepartmentCheckboxList
              departments={activeDepartments.data.items}
              selected={selectedDepartments}
              onChange={setSelectedDepartments}
            />
          )}
          {doctorWouldBeEmpty ? (
            <p role="alert" className="text-sm font-medium text-danger">
              A doctor must belong to at least one department.
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              loading={assignMutation.isPending}
              disabled={doctorWouldBeEmpty}
              onClick={() => assignMutation.mutate()}
            >
              Save assignments
            </Button>
          </div>
        </div>
      </Dialog>

      <ReasonConfirmDialog
        open={transition !== null}
        title={
          transition === 'SUSPENDED'
            ? `Suspend ${member.data?.fullName ?? 'member'}?`
            : transition === 'REVOKED'
              ? `Revoke ${member.data?.fullName ?? 'member'}?`
              : `Reactivate ${member.data?.fullName ?? 'member'}?`
        }
        description={
          transition === 'SUSPENDED'
            ? 'Access to this hospital is blocked immediately. Department assignments are retained and can be restored on reactivation. The global account, patient workspace and other hospitals are unaffected.'
            : transition === 'REVOKED'
              ? 'Revocation is permanent in Phase 2.2: the person cannot rejoin this hospital through a new invitation. The record and its history are preserved.'
              : 'The membership becomes active again with its retained department assignments, after the server re-checks account and hospital eligibility.'
        }
        confirmLabel={
          transition === 'SUSPENDED'
            ? 'Confirm suspension'
            : transition === 'REVOKED'
              ? 'Confirm revocation'
              : 'Confirm reactivation'
        }
        pending={transitionMutation.isPending}
        error={transitionMutation.isError ? friendlyErrorMessage(transitionMutation.error) : null}
        onClose={() => setTransition(null)}
        onConfirm={(reason) => {
          if (transition && reason) transitionMutation.mutate({ kind: transition, reason });
        }}
      />
    </div>
  );
}
