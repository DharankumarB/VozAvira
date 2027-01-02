import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Eye, MailPlus, RefreshCw, Search, XCircle } from 'lucide-react';
import type {
  InvitableRole,
  StaffInvitationLinkResult,
  StaffInvitationStatus,
  StaffInvitationSummary,
} from '@vozavira/shared';
import { useAuth } from '@/providers/AuthContext';
import {
  createStaffInvitation,
  fetchDepartments,
  fetchStaffInvitationHistory,
  fetchStaffInvitations,
  revokeStaffInvitation,
  rotateStaffInvitation,
} from '@/services/api';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { TextField, SelectField } from '@/components/ui/Field';
import { Dialog } from '@/components/ui/Dialog';
import { PaginationControls } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import {
  DepartmentCheckboxList,
  HistoryList,
  InvitationStatusBadge,
  ReasonConfirmDialog,
  formatDateTime,
  roleLabel,
} from '@/components/hospital/staffUi';
import { friendlyErrorMessage } from '@/utils/authErrors';
import { buildInvitationLink } from '@/lib/invitationLink';
import { useActiveHospital } from '@/hooks/useActiveHospital';
import { membershipForRole } from '@/utils/workspace';

/**
 * Secure staff invitations (Phase 2.2). The one-time link is shown exactly
 * once after creation/rotation; VozAvira sends no email/SMS in this phase,
 * so administrators copy and share it through their usual secure channel.
 * Pending invitations are listed separately and never counted as staff.
 */
export function HospitalInvitationsPage() {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const { resolveMembership } = useActiveHospital('hospital');
  const membership = useMemo(
    () => resolveMembership(profile) ?? membershipForRole(profile, 'HOSPITAL_ADMIN'),
    [profile, resolveMembership],
  );
  const hospitalId = membership?.hospitalId ?? null;

  const [notice, setNotice] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<InvitableRole>('DOCTOR');
  const [inviteDepartments, setInviteDepartments] = useState<string[]>([]);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [linkResult, setLinkResult] = useState<
    (StaffInvitationLinkResult & { rotated?: boolean }) | null
  >(null);
  const [copied, setCopied] = useState(false);
  const [detailsFor, setDetailsFor] = useState<StaffInvitationSummary | null>(null);
  const [revokeFor, setRevokeFor] = useState<StaffInvitationSummary | null>(null);
  const [rotateFor, setRotateFor] = useState<StaffInvitationSummary | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const pending = useQuery({
    queryKey: ['staff-invitations', hospitalId, 'PENDING', 'page-1'],
    queryFn: () =>
      fetchStaffInvitations(hospitalId as string, { page: 1, pageSize: 100, status: 'PENDING' }),
    enabled: Boolean(hospitalId),
    retry: false,
  });

  const invitations = useQuery({
    queryKey: ['staff-invitations', hospitalId, statusFilter, search, page],
    queryFn: () =>
      fetchStaffInvitations(hospitalId as string, {
        page,
        pageSize: 20,
        ...(statusFilter ? { status: statusFilter as StaffInvitationStatus } : {}),
        ...(search ? { search } : {}),
      }),
    enabled: Boolean(hospitalId),
    retry: false,
  });

  const activeDepartments = useQuery({
    queryKey: ['departments', hospitalId, 'ACTIVE', 'invite-options'],
    queryFn: () =>
      fetchDepartments(hospitalId as string, { page: 1, pageSize: 100, status: 'ACTIVE' }),
    enabled: Boolean(hospitalId && inviteOpen),
    retry: false,
  });

  const detailsHistory = useQuery({
    queryKey: ['staff-invitation-history', hospitalId, detailsFor?.id],
    queryFn: () => fetchStaffInvitationHistory(hospitalId as string, detailsFor!.id),
    enabled: Boolean(hospitalId && detailsFor),
    retry: false,
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['staff-invitations', hospitalId] });
    await queryClient.invalidateQueries({ queryKey: ['staff-summary', hospitalId] });
    await queryClient.invalidateQueries({ queryKey: ['departments', hospitalId] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      createStaffInvitation(hospitalId as string, {
        email: inviteEmail.trim(),
        role: inviteRole,
        departmentIds: inviteDepartments,
      }),
    onSuccess: async (result) => {
      await invalidate();
      setInviteOpen(false);
      setInviteEmail('');
      setInviteDepartments([]);
      setInviteError(null);
      setCopied(false);
      setLinkResult(result);
    },
    onError: (error) => setInviteError(friendlyErrorMessage(error)),
  });

  const rotateMutation = useMutation({
    mutationFn: (invitation: StaffInvitationSummary) =>
      rotateStaffInvitation(hospitalId as string, invitation.id, {
        expectedVersion: invitation.version,
      }),
    onSuccess: async (result) => {
      await invalidate();
      setRotateFor(null);
      setCopied(false);
      setLinkResult({ ...result, rotated: true });
    },
    onError: (error) => setServerError(friendlyErrorMessage(error)),
  });

  const revokeMutation = useMutation({
    mutationFn: (input: { invitation: StaffInvitationSummary; reason: string }) =>
      revokeStaffInvitation(hospitalId as string, input.invitation.id, {
        expectedVersion: input.invitation.version,
        reason: input.reason,
      }),
    onSuccess: async () => {
      await invalidate();
      setRevokeFor(null);
      setServerError(null);
      setNotice('Invitation revoked. The link no longer works.');
    },
    onError: (error) => setServerError(friendlyErrorMessage(error)),
  });

  const doctorNeedsDepartment = inviteRole === 'DOCTOR' && inviteDepartments.length === 0;
  // Trusted-origin pinning (D0.1 §7): when VITE_PUBLIC_APP_ORIGIN is set for
  // this environment, links always point at that frontend origin — never at
  // whatever deployment the admin happens to be using.
  const absoluteLink = linkResult
    ? buildInvitationLink(
        linkResult.invitationPath,
        window.location.origin,
        import.meta.env.VITE_PUBLIC_APP_ORIGIN,
      )
    : '';

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(absoluteLink);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const openInvite = () => {
    setInviteError(null);
    setInviteEmail('');
    setInviteRole('DOCTOR');
    setInviteDepartments([]);
    setInviteOpen(true);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff Invitations"
        description={
          membership
            ? `Secure one-time invitation links for ${membership.hospitalName}. Links expire after 72 hours and are bound to the invited email. VozAvira does not send email or SMS — copy each link and share it through your usual secure channel.`
            : 'Staff invitations'
        }
        action={
          membership ? (
            <Button type="button" onClick={openInvite}>
              <MailPlus className="h-4 w-4" aria-hidden="true" /> Invite staff member
            </Button>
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
          message="Invitations belong to a hospital. You do not currently administer a hospital, so there is nothing to show."
        />
      ) : (
        <>
          <section aria-labelledby="pending-invitations-heading" className="space-y-3">
            <h2
              id="pending-invitations-heading"
              className="font-display text-lg font-bold text-ink"
            >
              Pending invitations
            </h2>
            <p className="text-sm text-muted">
              Awaiting acceptance. Pending invitations are not staff members and are not included in
              staff counts.
            </p>
            {pending.isPending ? (
              <LoadingCards count={1} />
            ) : pending.isError ? (
              <ErrorState
                message={friendlyErrorMessage(pending.error)}
                onRetry={() => void pending.refetch()}
              />
            ) : pending.data.items.length === 0 ? (
              <EmptyState
                title="No pending invitations"
                message="Create an invitation to securely onboard a doctor or receptionist."
              />
            ) : (
              <div className="grid gap-4 xl:grid-cols-2">
                {pending.data.items.map((inv) => (
                  <Card key={inv.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-ink">{inv.invitedEmail}</p>
                        <p className="text-sm text-muted">
                          {roleLabel(inv.role)} · expires {formatDateTime(inv.expiresAt)}
                        </p>
                      </div>
                      <InvitationStatusBadge status={inv.status} />
                    </div>
                    <p className="mt-2 text-sm text-muted">
                      Departments:{' '}
                      {inv.departments.length > 0
                        ? inv.departments.map((d) => d.name).join(', ')
                        : 'None assigned'}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setServerError(null);
                          setRotateFor(inv);
                        }}
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Rotate link
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setServerError(null);
                          setRevokeFor(inv);
                        }}
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Revoke
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setDetailsFor(inv)}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Details
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="all-invitations-heading" className="space-y-3">
            <h2 id="all-invitations-heading" className="font-display text-lg font-bold text-ink">
              All invitations
            </h2>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <TextField
                  label="Search by email"
                  placeholder="name@example.com"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  rightSlot={<Search className="h-4 w-4 text-muted" aria-hidden="true" />}
                />
              </div>
              <SelectField
                label="Status"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value);
                  setPage(1);
                }}
                className="sm:w-48"
              >
                <option value="">All statuses</option>
                <option value="PENDING">Pending</option>
                <option value="ACCEPTED">Accepted</option>
                <option value="DECLINED">Declined</option>
                <option value="REVOKED">Revoked</option>
                <option value="EXPIRED">Expired</option>
              </SelectField>
            </div>

            {invitations.isPending ? (
              <LoadingCards count={2} />
            ) : invitations.isError ? (
              <ErrorState
                message={friendlyErrorMessage(invitations.error)}
                onRetry={() => void invitations.refetch()}
              />
            ) : invitations.data.items.length === 0 ? (
              <EmptyState
                title="No invitations match"
                message="Try a different search or status filter."
              />
            ) : (
              <Card className="min-w-0 overflow-hidden">
                <div className="min-w-0 overflow-x-auto">
                  <table className="w-full min-w-[40rem] text-left text-sm">
                    <thead>
                      <tr className="border-b border-line bg-lavender/60 text-xs uppercase tracking-wide text-muted dark:bg-white/5">
                        <th scope="col" className="px-5 py-3 font-semibold">
                          Invited email
                        </th>
                        <th scope="col" className="px-5 py-3 font-semibold">
                          Role
                        </th>
                        <th scope="col" className="px-5 py-3 font-semibold">
                          Status
                        </th>
                        <th scope="col" className="px-5 py-3 font-semibold">
                          Expires
                        </th>
                        <th scope="col" className="px-5 py-3 font-semibold">
                          Created
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {invitations.data.items.map((inv) => (
                        <tr key={inv.id} className="border-b border-line last:border-0">
                          <td className="px-5 py-3.5">
                            <button
                              type="button"
                              className="font-medium text-ink hover:text-brand-dark hover:underline dark:hover:text-brand-light"
                              onClick={() => setDetailsFor(inv)}
                            >
                              {inv.invitedEmail}
                            </button>
                          </td>
                          <td className="px-5 py-3.5 text-muted">{roleLabel(inv.role)}</td>
                          <td className="px-5 py-3.5">
                            <InvitationStatusBadge status={inv.status} />
                          </td>
                          <td className="px-5 py-3.5 text-muted">
                            {formatDateTime(inv.expiresAt)}
                          </td>
                          <td className="px-5 py-3.5 text-muted">
                            {formatDateTime(inv.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="px-5 pb-4">
                  <PaginationControls meta={invitations.data.meta} onPageChange={setPage} />
                </div>
              </Card>
            )}
          </section>
        </>
      )}

      <Dialog
        open={inviteOpen}
        title="Invite staff member"
        description="Creates a secure one-time link bound to this email address. You will copy and share the link yourself — no email is sent."
        onClose={() => setInviteOpen(false)}
      >
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setInviteError(null);
            if (doctorNeedsDepartment) {
              setInviteError('A doctor invitation must include at least one department.');
              return;
            }
            createMutation.mutate();
          }}
        >
          {inviteError ? (
            <p
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:text-red-300"
            >
              {inviteError}
            </p>
          ) : null}
          <TextField
            label="Invited email address"
            type="email"
            required
            placeholder="name@example.com"
            hint="The invitee must sign in with a verified account using exactly this email."
            value={inviteEmail}
            onChange={(event) => setInviteEmail(event.target.value)}
          />
          <SelectField
            label="Role"
            required
            value={inviteRole}
            onChange={(event) => setInviteRole(event.target.value as InvitableRole)}
          >
            <option value="DOCTOR">Doctor</option>
            <option value="RECEPTIONIST">Receptionist</option>
          </SelectField>
          <div>
            <span className="mb-2 block text-sm font-semibold text-ink">
              Departments{inviteRole === 'DOCTOR' ? ' *' : ' (optional)'}
            </span>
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
                selected={inviteDepartments}
                onChange={setInviteDepartments}
                emptyMessage="No active departments yet. Create a department before inviting doctors."
              />
            )}
            {doctorNeedsDepartment ? (
              <p className="mt-2 text-xs font-medium text-danger">
                Doctors join at least one department when they accept.
              </p>
            ) : null}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={createMutation.isPending}
              disabled={!inviteEmail.trim() || doctorNeedsDepartment}
            >
              Create invitation link
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(linkResult)}
        title={linkResult?.rotated ? 'Invitation link rotated' : 'Invitation link created'}
        onClose={() => setLinkResult(null)}
      >
        <div className="space-y-4">
          <p className="text-sm text-ink">
            {linkResult?.rotated
              ? 'The previous link no longer works. Copy and share the new secure link with the intended staff member.'
              : 'Invitation created. Copy and share the secure link with the intended staff member.'}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              readOnly
              value={absoluteLink}
              aria-label="Invitation link"
              onFocus={(event) => event.target.select()}
              className="min-h-11 flex-1 rounded-lg border border-line bg-lavender/60 px-3.5 text-sm text-ink dark:bg-white/5"
            />
            <Button type="button" onClick={() => void copyLink()}>
              {copied ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" /> Copy link
                </>
              )}
            </Button>
          </div>
          <p className="text-xs text-muted">
            This link is shown only now and expires at{' '}
            {formatDateTime(linkResult?.invitation.expiresAt)}. It works once, only for{' '}
            {linkResult?.invitation.invitedEmail} after they sign in with a verified account.
            VozAvira does not email or text it — share it through your usual secure channel. If
            lost, rotate the invitation to issue a fresh link.
          </p>
          <div className="flex justify-end">
            <Button type="button" variant="secondary" onClick={() => setLinkResult(null)}>
              Done
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(detailsFor)}
        title="Invitation details"
        {...(detailsFor?.invitedEmail ? { description: detailsFor.invitedEmail } : {})}
        onClose={() => setDetailsFor(null)}
      >
        {detailsFor ? (
          <div className="space-y-4">
            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">Status</dt>
                <dd>
                  <InvitationStatusBadge status={detailsFor.status} />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">Role</dt>
                <dd className="text-ink">{roleLabel(detailsFor.role)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">Departments</dt>
                <dd className="text-right text-ink">
                  {detailsFor.departments.length > 0
                    ? detailsFor.departments.map((d) => d.name).join(', ')
                    : 'None'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">Expires</dt>
                <dd className="text-ink">{formatDateTime(detailsFor.expiresAt)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">Created</dt>
                <dd className="text-ink">{formatDateTime(detailsFor.createdAt)}</dd>
              </div>
              {detailsFor.acceptedAt ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted">Accepted</dt>
                  <dd className="text-ink">{formatDateTime(detailsFor.acceptedAt)}</dd>
                </div>
              ) : null}
            </dl>
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink">History</h3>
              {detailsHistory.isPending ? (
                <LoadingCards count={1} />
              ) : detailsHistory.isError ? (
                <ErrorState
                  message={friendlyErrorMessage(detailsHistory.error)}
                  onRetry={() => void detailsHistory.refetch()}
                />
              ) : (
                <HistoryList items={detailsHistory.data.items} />
              )}
            </div>
          </div>
        ) : null}
      </Dialog>

      <ReasonConfirmDialog
        open={Boolean(rotateFor)}
        title={`Rotate link for ${rotateFor?.invitedEmail ?? ''}?`}
        description="The current link stops working immediately and a new one-time link is issued with a fresh 72-hour expiry. Share the new link securely; the old one cannot be recovered."
        confirmLabel="Rotate link"
        reasonRequired={false}
        pending={rotateMutation.isPending}
        error={null}
        onClose={() => setRotateFor(null)}
        onConfirm={() => {
          if (rotateFor) rotateMutation.mutate(rotateFor);
        }}
      />

      <ReasonConfirmDialog
        open={Boolean(revokeFor)}
        title={`Revoke invitation for ${revokeFor?.invitedEmail ?? ''}?`}
        description="The invitation link stops working immediately. This cannot be undone — issue a new invitation if needed."
        confirmLabel="Revoke invitation"
        pending={revokeMutation.isPending}
        error={revokeMutation.isError ? friendlyErrorMessage(revokeMutation.error) : null}
        onClose={() => setRevokeFor(null)}
        onConfirm={(reason) => {
          if (revokeFor && reason) revokeMutation.mutate({ invitation: revokeFor, reason });
        }}
      />
    </div>
  );
}
