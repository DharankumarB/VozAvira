import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, FolderPlus, History, Pencil, RotateCcw, Search } from 'lucide-react';
import { z } from 'zod';
import type { DepartmentSummary } from '@vozavira/shared';
import { useAuth } from '@/providers/AuthContext';
import {
  archiveDepartment,
  createDepartment,
  fetchDepartmentHistory,
  fetchDepartments,
  restoreDepartment,
  updateDepartment,
} from '@/services/api';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { TextField, SelectField } from '@/components/ui/Field';
import { Dialog } from '@/components/ui/Dialog';
import { PaginationControls } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import {
  DepartmentChips,
  HistoryList,
  ReasonConfirmDialog,
  formatDateTime,
} from '@/components/hospital/staffUi';
import { friendlyErrorMessage } from '@/utils/authErrors';
import { useActiveHospital } from '@/hooks/useActiveHospital';
import { membershipForRole } from '@/utils/workspace';

const departmentFormSchema = z.object({
  name: z.string().trim().min(2, 'Department name must be at least 2 characters').max(200),
  code: z
    .string()
    .trim()
    .max(20)
    .regex(/^[A-Za-z0-9][A-Za-z0-9-_]*$/, 'Letters, numbers, hyphens and underscores only')
    .optional()
    .or(z.literal('')),
  location: z.string().trim().max(200).optional().or(z.literal('')),
  description: z.string().trim().max(1000).optional().or(z.literal('')),
});
type DepartmentValues = z.infer<typeof departmentFormSchema>;

function toNullable(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed ? trimmed : null;
}

/**
 * Department management (Phase 2.2): tenant-scoped directory with search,
 * status filter and pagination; create/edit with optimistic concurrency;
 * non-destructive archive/restore guarded by the server (409 with an
 * explanation while staff assignments or pending invitations reference the
 * department); audited history. Archived departments cannot be edited or
 * assigned until restored.
 */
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
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'ARCHIVED' | ''>('');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DepartmentSummary | null>(null);
  const [detailsFor, setDetailsFor] = useState<DepartmentSummary | null>(null);
  const [historyFor, setHistoryFor] = useState<DepartmentSummary | null>(null);
  const [archiveFor, setArchiveFor] = useState<DepartmentSummary | null>(null);
  const [restoreFor, setRestoreFor] = useState<DepartmentSummary | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const departments = useQuery({
    queryKey: ['departments', hospitalId, search, statusFilter, page],
    queryFn: () =>
      fetchDepartments(hospitalId as string, {
        page,
        pageSize: 20,
        ...(search ? { search } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      }),
    enabled: Boolean(hospitalId),
    retry: false,
  });

  const history = useQuery({
    queryKey: ['department-history', hospitalId, historyFor?.id],
    queryFn: () => fetchDepartmentHistory(hospitalId as string, historyFor!.id),
    enabled: Boolean(hospitalId && historyFor),
    retry: false,
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['departments', hospitalId] });
    await queryClient.invalidateQueries({ queryKey: ['department-history', hospitalId] });
    await queryClient.invalidateQueries({ queryKey: ['staff-summary', hospitalId] });
    await queryClient.invalidateQueries({ queryKey: ['hospital', hospitalId] });
  };

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<DepartmentValues>({ resolver: zodResolver(departmentFormSchema), mode: 'onTouched' });

  const openCreate = () => {
    setEditing(null);
    reset({ name: '', code: '', location: '', description: '' });
    setServerError(null);
    setFormOpen(true);
  };

  const openEdit = (dept: DepartmentSummary) => {
    setEditing(dept);
    reset({
      name: dept.name,
      code: dept.code ?? '',
      location: dept.location ?? '',
      description: dept.description ?? '',
    });
    setServerError(null);
    setFormOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async (values: DepartmentValues) => {
      if (editing) {
        return updateDepartment(hospitalId as string, editing.id, {
          name: values.name,
          code: toNullable(values.code),
          location: toNullable(values.location),
          description: toNullable(values.description),
          expectedVersion: editing.version,
        });
      }
      return createDepartment(hospitalId as string, {
        name: values.name,
        code: toNullable(values.code),
        location: toNullable(values.location),
        description: toNullable(values.description),
      });
    },
    onSuccess: async () => {
      await invalidate();
      setFormOpen(false);
      setEditing(null);
      reset();
      setServerError(null);
      setNotice(editing ? 'Department updated.' : 'Department created.');
    },
    onError: (error) => setServerError(friendlyErrorMessage(error)),
  });

  const archiveMutation = useMutation({
    mutationFn: (input: { dept: DepartmentSummary; reason: string | null }) =>
      archiveDepartment(hospitalId as string, input.dept.id, {
        expectedVersion: input.dept.version,
        ...(input.reason ? { reason: input.reason } : {}),
      }),
    onSuccess: async () => {
      await invalidate();
      setArchiveFor(null);
      setServerError(null);
      setNotice('Department archived. It can be restored later; history is preserved.');
    },
    onError: (error) => setServerError(friendlyErrorMessage(error)),
  });

  const restoreMutation = useMutation({
    mutationFn: (input: { dept: DepartmentSummary; reason: string | null }) =>
      restoreDepartment(hospitalId as string, input.dept.id, {
        expectedVersion: input.dept.version,
        ...(input.reason ? { reason: input.reason } : {}),
      }),
    onSuccess: async () => {
      await invalidate();
      setRestoreFor(null);
      setServerError(null);
      setNotice('Department restored to ACTIVE.');
    },
    onError: (error) => setServerError(friendlyErrorMessage(error)),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Departments"
        description={
          membership
            ? `Departments at ${membership.hospitalName}. Names and codes are unique within this hospital (case-insensitive). Archiving is non-destructive.`
            : 'Hospital departments'
        }
        action={
          membership ? (
            <Button
              type="button"
              onClick={() => {
                setNotice(null);
                openCreate();
              }}
            >
              <FolderPlus className="h-4 w-4" aria-hidden="true" /> Create department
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
      {serverError && !formOpen && !archiveFor && !restoreFor ? (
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
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <TextField
                label="Search departments"
                placeholder="Search by name…"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                rightSlot={<Search className="h-4 w-4 text-muted" aria-hidden="true" />}
              />
            </div>
            <SelectField
              label="Status"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as 'ACTIVE' | 'ARCHIVED' | '');
                setPage(1);
              }}
              className="sm:w-44"
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="ARCHIVED">Archived</option>
            </SelectField>
          </div>

          {departments.isPending ? (
            <LoadingCards count={2} />
          ) : departments.isError ? (
            <ErrorState
              message={friendlyErrorMessage(departments.error)}
              onRetry={() => void departments.refetch()}
            />
          ) : departments.data.items.length === 0 ? (
            <EmptyState
              title="No departments match"
              message="Try a different search or status filter, or create the first department for this hospital."
            />
          ) : (
            <Card className="min-w-0 overflow-hidden">
              <div className="min-w-0 overflow-x-auto">
                <table className="w-full min-w-[42rem] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-lavender/60 text-xs uppercase tracking-wide text-muted dark:bg-white/5">
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Department
                      </th>
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Code · Location
                      </th>
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Staff
                      </th>
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Status
                      </th>
                      <th scope="col" className="px-5 py-3 font-semibold">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {departments.data.items.map((dept) => (
                      <tr key={dept.id} className="border-b border-line last:border-0">
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            className="font-medium text-ink hover:text-brand-dark hover:underline dark:hover:text-brand-light"
                            onClick={() => setDetailsFor(dept)}
                          >
                            {dept.name}
                          </button>
                          {dept.description ? (
                            <span className="block text-xs text-muted">{dept.description}</span>
                          ) : null}
                        </td>
                        <td className="px-5 py-3.5 text-muted">
                          {dept.code ?? '—'}
                          {dept.location ? (
                            <span className="block text-xs">{dept.location}</span>
                          ) : null}
                        </td>
                        <td className="px-5 py-3.5 text-muted">{dept.staffCount}</td>
                        <td className="px-5 py-3.5">
                          <Badge tone={dept.status === 'ACTIVE' ? 'success' : 'neutral'}>
                            {dept.status}
                          </Badge>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              disabled={dept.status === 'ARCHIVED'}
                              onClick={() => openEdit(dept)}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                            </Button>
                            {dept.status === 'ACTIVE' ? (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setServerError(null);
                                  setArchiveFor(dept);
                                }}
                              >
                                <Archive className="h-3.5 w-3.5" aria-hidden="true" /> Archive
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setServerError(null);
                                  setRestoreFor(dept);
                                }}
                              >
                                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Restore
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setHistoryFor(dept)}
                            >
                              <History className="h-3.5 w-3.5" aria-hidden="true" /> History
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="px-5 pb-4">
                <PaginationControls meta={departments.data.meta} onPageChange={setPage} />
              </div>
            </Card>
          )}
        </>
      )}

      <Dialog
        open={formOpen}
        title={editing ? `Edit ${editing.name}` : 'Create department'}
        description="Changes are version-checked and audited. Status changes use Archive/Restore."
        onClose={() => setFormOpen(false)}
      >
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            setServerError(null);
            void handleSubmit((values) => saveMutation.mutate(values))(event);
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
            label="Department name"
            required
            placeholder="e.g. Cardiology"
            error={errors.name?.message}
            {...register('name')}
          />
          <TextField
            label="Code (optional)"
            placeholder="e.g. CARD-1"
            hint="Letters, numbers, hyphens and underscores. Unique within this hospital."
            error={errors.code?.message}
            {...register('code')}
          />
          <TextField
            label="Location (optional)"
            placeholder="e.g. Block C, Floor 2"
            error={errors.location?.message}
            {...register('location')}
          />
          <TextField
            label="Description (optional)"
            placeholder="Short description"
            error={errors.description?.message}
            {...register('description')}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting || saveMutation.isPending}>
              {editing ? 'Save changes' : 'Create department'}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(detailsFor)}
        title={detailsFor?.name ?? 'Department'}
        description="Department record for this hospital. Assignments belong to individual memberships."
        onClose={() => setDetailsFor(null)}
      >
        {detailsFor ? (
          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Status</dt>
              <dd>
                <Badge tone={detailsFor.status === 'ACTIVE' ? 'success' : 'neutral'}>
                  {detailsFor.status}
                </Badge>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Code</dt>
              <dd className="text-ink">{detailsFor.code ?? '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Location</dt>
              <dd className="text-ink">{detailsFor.location ?? '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Assigned staff</dt>
              <dd className="text-ink">{detailsFor.staffCount}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Description</dt>
              <dd className="text-right text-ink">{detailsFor.description ?? '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Created</dt>
              <dd className="text-ink">{formatDateTime(detailsFor.createdAt)}</dd>
            </div>
            {detailsFor.archivedAt ? (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">Archived</dt>
                <dd className="text-ink">{formatDateTime(detailsFor.archivedAt)}</dd>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Departments in this view</dt>
              <dd>
                <DepartmentChips departments={[detailsFor]} />
              </dd>
            </div>
          </dl>
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(historyFor)}
        title={`History — ${historyFor?.name ?? ''}`}
        description="Audited department events for this hospital."
        onClose={() => setHistoryFor(null)}
      >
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
      </Dialog>

      <ReasonConfirmDialog
        open={Boolean(archiveFor)}
        title={`Archive ${archiveFor?.name ?? 'department'}?`}
        description="Archiving is non-destructive: assignments and history are preserved, but the department can no longer receive staff or invitations until restored. Archiving is blocked while assignments or pending invitations reference it."
        confirmLabel="Archive department"
        reasonRequired={false}
        pending={archiveMutation.isPending}
        error={archiveMutation.isError ? friendlyErrorMessage(archiveMutation.error) : null}
        onClose={() => setArchiveFor(null)}
        onConfirm={(reason) => {
          if (archiveFor) archiveMutation.mutate({ dept: archiveFor, reason });
        }}
      />

      <ReasonConfirmDialog
        open={Boolean(restoreFor)}
        title={`Restore ${restoreFor?.name ?? 'department'}?`}
        description="The department returns to ACTIVE after uniqueness re-validation. Assignments removed before archiving are not recreated."
        confirmLabel="Restore department"
        reasonRequired={false}
        pending={restoreMutation.isPending}
        error={restoreMutation.isError ? friendlyErrorMessage(restoreMutation.error) : null}
        onClose={() => setRestoreFor(null)}
        onConfirm={(reason) => {
          if (restoreFor) restoreMutation.mutate({ dept: restoreFor, reason });
        }}
      />
    </div>
  );
}
