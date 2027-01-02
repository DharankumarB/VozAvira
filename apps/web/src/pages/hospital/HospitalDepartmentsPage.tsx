import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderPlus, Power } from 'lucide-react';
import { z } from 'zod';
import { useAuth } from '@/providers/AuthContext';
import { createDepartment, fetchDepartments, updateDepartment } from '@/services/api';
import { Badge, Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';
import { useActiveHospital } from '@/hooks/useActiveHospital';
import { membershipForRole } from '@/utils/workspace';

const schema = z.object({
  name: z.string().trim().min(2, 'Department name must be at least 2 characters').max(200),
  description: z.string().trim().max(1000).optional(),
});
type Values = z.infer<typeof schema>;

export function HospitalDepartmentsPage() {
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

  const departments = useQuery({
    queryKey: ['departments', hospitalId],
    queryFn: () => fetchDepartments(hospitalId as string),
    enabled: Boolean(hospitalId),
    retry: false,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), mode: 'onTouched' });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['departments', hospitalId] });
    await queryClient.invalidateQueries({ queryKey: ['hospital', hospitalId] });
  };

  const createMutation = useMutation({
    mutationFn: (values: Values) =>
      createDepartment(hospitalId as string, {
        name: values.name,
        description: values.description ? values.description : null,
      }),
    onSuccess: async () => {
      await invalidate();
      reset();
      setServerError(null);
      setNotice('Department created.');
    },
    onError: (error) => setServerError(friendlyErrorMessage(error)),
  });

  const toggleMutation = useMutation({
    mutationFn: (input: { departmentId: string; status: 'ACTIVE' | 'INACTIVE' }) =>
      updateDepartment(hospitalId as string, input.departmentId, { status: input.status }),
    onSuccess: async () => {
      await invalidate();
      setServerError(null);
      setNotice('Department updated.');
    },
    onError: (error) => setServerError(friendlyErrorMessage(error)),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Departments"
        description={
          membership
            ? `Departments at ${membership.hospitalName}. Names are unique within this hospital.`
            : 'Hospital departments'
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
          message="Departments belong to a hospital. You do not currently administer a hospital, so there is nothing to show."
        />
      ) : departments.isPending ? (
        <LoadingCards count={2} />
      ) : departments.isError ? (
        <ErrorState
          message={friendlyErrorMessage(departments.error)}
          onRetry={() => void departments.refetch()}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <Card className="overflow-hidden">
            {departments.data.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <p className="font-medium text-ink">No departments yet</p>
                <p className="mt-1 text-sm text-muted">
                  Create the hospital’s first department using the form.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[30rem] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-lavender/60 text-xs uppercase tracking-wide text-muted dark:bg-white/5">
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Department
                      </th>
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Description
                      </th>
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Status
                      </th>
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {departments.data.map((dept) => (
                      <tr key={dept.id} className="border-b border-line last:border-0">
                        <td className="px-5 py-3.5 font-medium text-ink">{dept.name}</td>
                        <td className="px-5 py-3.5 text-muted">{dept.description ?? '—'}</td>
                        <td className="px-5 py-3.5">
                          <Badge tone={dept.status === 'ACTIVE' ? 'success' : 'neutral'}>
                            {dept.status}
                          </Badge>
                        </td>
                        <td className="px-5 py-3.5">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            loading={
                              toggleMutation.isPending &&
                              toggleMutation.variables?.departmentId === dept.id
                            }
                            onClick={() =>
                              toggleMutation.mutate({
                                departmentId: dept.id,
                                status: dept.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                              })
                            }
                          >
                            <Power className="h-4 w-4" aria-hidden="true" />
                            {dept.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Create department"
              description="Creation is audited under your hospital."
            />
            <form
              className="space-y-4 px-5 pb-6 pt-4 sm:px-6"
              noValidate
              onSubmit={(event) => {
                setNotice(null);
                void handleSubmit((values) => createMutation.mutate(values))(event);
              }}
            >
              <TextField
                label="Department name"
                required
                placeholder="e.g. Cardiology"
                error={errors.name?.message}
                {...register('name')}
              />
              <TextField
                label="Description (optional)"
                placeholder="Short description"
                error={errors.description?.message}
                {...register('description')}
              />
              <Button type="submit" loading={isSubmitting || createMutation.isPending}>
                <FolderPlus className="h-4 w-4" aria-hidden="true" /> Create department
              </Button>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
