import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { z } from 'zod';
import type { MembershipRole } from '@vozavira/shared';
import { useAuth } from '@/providers/AuthContext';
import { fetchStaff, provisionMembership } from '@/services/api';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { Dialog } from '@/components/ui/Dialog';
import { PaginationControls } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';
import { useActiveHospital } from '@/hooks/useActiveHospital';
import { membershipForRole } from '@/utils/workspace';

const provisionSchema = z.object({
  email: z.string().email('Enter the registered user’s email address'),
});
type ProvisionValues = z.infer<typeof provisionSchema>;

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Tenant-scoped staff directory + controlled provisioning.
 * Provisioning binds an existing registered user (by email) to THIS hospital
 * with the page's role — identities/passwords are never created here, and
 * the backend re-checks that the caller administers this exact hospital.
 */
export function StaffListPage({
  role,
  title,
  description,
}: {
  role: Exclude<MembershipRole, 'HOSPITAL_ADMIN'>;
  title: string;
  description: string;
}) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const { resolveMembership } = useActiveHospital('hospital');
  const membership = useMemo(
    () => resolveMembership(profile) ?? membershipForRole(profile, 'HOSPITAL_ADMIN'),
    [profile, resolveMembership],
  );
  const hospitalId = membership?.hospitalId ?? null;
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const staff = useQuery({
    queryKey: ['staff', hospitalId, role, page],
    queryFn: () => fetchStaff(hospitalId as string, { page, pageSize: 20, role }),
    enabled: Boolean(hospitalId),
    retry: false,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProvisionValues>({ resolver: zodResolver(provisionSchema), mode: 'onTouched' });

  const provision = useMutation({
    mutationFn: (values: ProvisionValues) =>
      provisionMembership(hospitalId as string, { email: values.email, role }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['staff'] });
      await queryClient.invalidateQueries({ queryKey: ['hospital', hospitalId] });
      setDialogOpen(false);
      reset();
      setServerError(null);
      setNotice(`${role === 'DOCTOR' ? 'Doctor' : 'Receptionist'} provisioned successfully.`);
    },
    onError: (error) => setServerError(friendlyErrorMessage(error)),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        description={description}
        action={
          membership ? (
            <Button
              type="button"
              onClick={() => {
                setServerError(null);
                setDialogOpen(true);
              }}
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" /> Add{' '}
              {role === 'DOCTOR' ? 'doctor' : 'receptionist'}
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

      {!membership ? (
        <EmptyState
          title="No hospital membership yet"
          message="Staff lists belong to a hospital. You do not currently administer a hospital, so there is nothing to show."
        />
      ) : staff.isPending ? (
        <LoadingCards count={2} />
      ) : staff.isError ? (
        <ErrorState
          message={friendlyErrorMessage(staff.error)}
          onRetry={() => void staff.refetch()}
        />
      ) : staff.data.items.length === 0 ? (
        <EmptyState
          title={`No ${role === 'DOCTOR' ? 'doctors' : 'receptionists'} yet`}
          message={`Provision the first ${role === 'DOCTOR' ? 'doctor' : 'receptionist'} for ${membership.hospitalName} by their registered VozAvira email.`}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-lavender/60 text-xs uppercase tracking-wide text-muted dark:bg-white/5">
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Name
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Email
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Joined
                  </th>
                </tr>
              </thead>
              <tbody>
                {staff.data.items.map((member) => (
                  <tr key={member.membershipId} className="border-b border-line last:border-0">
                    <td className="px-5 py-3.5 font-medium text-ink">{member.fullName}</td>
                    <td className="px-5 py-3.5 text-muted">{member.email}</td>
                    <td className="px-5 py-3.5">
                      <Badge tone={member.status === 'ACTIVE' ? 'success' : 'warning'}>
                        {member.status}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-muted">{formatDate(member.joinedAt)}</td>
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

      <Dialog
        open={dialogOpen}
        title={`Provision ${role === 'DOCTOR' ? 'doctor' : 'receptionist'}`}
        description={`Links an existing registered VozAvira user to ${membership?.hospitalName ?? 'your hospital'} as ${role.replace('_', ' ')}. This action is audited.`}
        onClose={() => setDialogOpen(false)}
      >
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            setServerError(null);
            void handleSubmit((values) => provision.mutate(values))(event);
          }}
        >
          {serverError ? (
            <p
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:text-red-300"
            >
              {serverError}
            </p>
          ) : null}
          <TextField
            label="Registered user email"
            type="email"
            placeholder="name@example.com"
            required
            hint="The person must already have a VozAvira patient account. Provisioning never creates identities."
            error={errors.email?.message}
            {...register('email')}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting || provision.isPending}>
              Provision {role === 'DOCTOR' ? 'doctor' : 'receptionist'}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function HospitalDoctorsPage() {
  return (
    <StaffListPage
      role="DOCTOR"
      title="Doctors"
      description="Doctors affiliated with your hospital. New doctor profiles start UNVERIFIED until the hospital completes its controlled verification process."
    />
  );
}

export function HospitalReceptionistsPage() {
  return (
    <StaffListPage
      role="RECEPTIONIST"
      title="Receptionists"
      description="Front-desk staff for your hospital. Receptionists only ever operate inside this hospital’s workspace."
    />
  );
}
