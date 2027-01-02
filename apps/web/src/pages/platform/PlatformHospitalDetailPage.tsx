import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { canTransitionHospitalLifecycle, type HospitalLifecycleStatus } from '@vozavira/shared';
import {
  fetchAdminHospital,
  fetchHospitalLifecycle,
  transitionHospitalLifecycle,
} from '@/services/api';
import { Badge, Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { Dialog } from '@/components/ui/Dialog';
import { PaginationControls } from '@/components/ui/Pagination';
import { ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { errorCode, friendlyErrorMessage } from '@/utils/authErrors';
import {
  formatDate,
  formatDateTime,
  hospitalStatusTone,
  organizationTypeLabel,
} from '@/utils/organization';

const TARGET_LABELS: Record<HospitalLifecycleStatus, string> = {
  ACTIVE: 'Reactivate hospital',
  SUSPENDED: 'Suspend hospital',
  DISABLED: 'Disable hospital',
};

const TARGET_DESCRIPTIONS: Record<HospitalLifecycleStatus, string> = {
  ACTIVE:
    'Reactivation restores access for eligible active members only. Suspended or revoked individual memberships stay suspended/revoked. DISABLED → ACTIVE is a sensitive recovery operation and is recorded.',
  SUSPENDED:
    'Ordinary hospital members immediately lose access to hospital resources. Memberships and data are preserved; platform inspection and lifecycle management remain available.',
  DISABLED:
    'Ordinary hospital members immediately lose access and profile changes are denied. Data and memberships are preserved for a possible authorized recovery.',
};

/** Platform operational hospital detail + lifecycle management (Phase 2.1). */
export function PlatformHospitalDetailPage() {
  const { hospitalId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<HospitalLifecycleStatus | null>(null);
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const hospital = useQuery({
    queryKey: ['admin-hospital', hospitalId],
    queryFn: () => fetchAdminHospital(hospitalId as string),
    enabled: Boolean(hospitalId),
    retry: false,
  });
  const lifecycle = useQuery({
    queryKey: ['admin-hospital-lifecycle', hospitalId, page],
    queryFn: () => fetchHospitalLifecycle(hospitalId as string, { page, pageSize: 10 }),
    enabled: Boolean(hospitalId),
    retry: false,
  });

  const transition = useMutation({
    mutationFn: () =>
      transitionHospitalLifecycle(hospitalId as string, {
        targetStatus: target as HospitalLifecycleStatus,
        reason: reason.trim(),
        expectedVersion: hospital.data!.lifecycleVersion,
      }),
    onSuccess: async () => {
      setNotice(
        `Hospital ${TARGET_LABELS[target as HospitalLifecycleStatus].toLowerCase()} completed and recorded.`,
      );
      setTarget(null);
      setReason('');
      setFormError(null);
      await queryClient.invalidateQueries({ queryKey: ['admin-hospital', hospitalId] });
      await queryClient.invalidateQueries({ queryKey: ['admin-hospital-lifecycle', hospitalId] });
      await queryClient.invalidateQueries({ queryKey: ['admin-hospitals'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-lifecycle-events'] });
    },
    onError: async (error) => {
      setFormError(friendlyErrorMessage(error));
      if (errorCode(error) === 'HOSPITAL_VERSION_CONFLICT') {
        await queryClient.invalidateQueries({ queryKey: ['admin-hospital', hospitalId] });
      }
    },
  });

  if (hospital.isPending) return <LoadingCards count={2} />;
  if (hospital.isError) {
    return (
      <ErrorState
        message={friendlyErrorMessage(hospital.error)}
        onRetry={() => void hospital.refetch()}
      />
    );
  }

  const data = hospital.data;
  const staffCount = Object.values(data.membershipCounts ?? {}).reduce(
    (sum, n) => sum + (n ?? 0),
    0,
  );
  const allowedTargets = (['ACTIVE', 'SUSPENDED', 'DISABLED'] as HospitalLifecycleStatus[]).filter(
    (candidate) => canTransitionHospitalLifecycle(data.status, candidate),
  );

  const submitTransition = () => {
    setFormError(null);
    if (reason.trim().length < 10) {
      setFormError('Write a meaningful reason of at least 10 characters for the audit record.');
      return;
    }
    transition.mutate();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={data.name}
        description="Operational record for this organization. Platform lifecycle controls never grant access to clinical tenant data."
        action={<Badge tone={hospitalStatusTone(data.status)}>{data.status}</Badge>}
      />

      {notice ? (
        <p
          role="status"
          className="rounded-lg border border-care/40 bg-care-soft px-4 py-3 text-sm font-medium text-care-dark dark:text-teal-200"
        >
          {notice}
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Organization"
            description="Identity captured at onboarding (legacy hospitals may show “Not recorded”)."
          />
          <dl className="grid gap-4 px-5 pb-6 pt-4 text-sm sm:px-6 sm:grid-cols-2">
            <div>
              <dt className="text-muted">Slug</dt>
              <dd className="mt-0.5 font-medium text-ink">{data.slug}</dd>
            </div>
            <div>
              <dt className="text-muted">Type</dt>
              <dd className="mt-0.5 font-medium text-ink">
                {organizationTypeLabel(data.organizationType)}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Location</dt>
              <dd className="mt-0.5 font-medium text-ink">
                {[data.city, data.stateRegion, data.country].filter(Boolean).join(', ') ||
                  data.address ||
                  '—'}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Time zone</dt>
              <dd className="mt-0.5 font-medium text-ink">{data.timeZone}</dd>
            </div>
            <div>
              <dt className="text-muted">Contact email</dt>
              <dd className="mt-0.5 break-words font-medium text-ink">{data.contactEmail}</dd>
            </div>
            <div>
              <dt className="text-muted">Contact phone</dt>
              <dd className="mt-0.5 font-medium text-ink">{data.contactPhone ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-muted">Website</dt>
              <dd className="mt-0.5 break-words font-medium text-ink">{data.website ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-muted">Registration reference</dt>
              <dd className="mt-0.5 break-words font-medium text-ink">
                {data.registrationReference ? `${data.registrationReference} (unverified)` : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Onboarded</dt>
              <dd className="mt-0.5 font-medium text-ink">
                {formatDate(data.approvedAt ?? data.createdAt)}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Onboarding source</dt>
              <dd className="mt-0.5 font-medium text-ink">
                {data.onboardingSource ?? 'Legacy (pre-Phase 2.1)'}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Authorized staff</dt>
              <dd className="mt-0.5 font-medium text-ink">{staffCount}</dd>
            </div>
            <div>
              <dt className="text-muted">Active departments</dt>
              <dd className="mt-0.5 font-medium text-ink">{data.departmentCount ?? 0}</dd>
            </div>
            <div>
              <dt className="text-muted">Lifecycle version</dt>
              <dd className="mt-0.5 font-medium text-ink">{data.lifecycleVersion}</dd>
            </div>
            <div>
              <dt className="text-muted">Last lifecycle change</dt>
              <dd className="mt-0.5 font-medium text-ink">
                {formatDateTime(data.statusChangedAt)}
              </dd>
            </div>
          </dl>
        </Card>

        <Card>
          <CardHeader
            title="Lifecycle management"
            description="Transitions take effect immediately for hospital members. Every transition requires a reason and is audit-recorded transactionally."
          />
          <div className="space-y-4 px-5 pb-6 pt-4 sm:px-6">
            {allowedTargets.length === 0 ? (
              <p className="text-sm text-muted" role="status">
                No lifecycle transitions are available from the {data.status} state.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {allowedTargets.map((candidate) => (
                  <Button
                    key={candidate}
                    type="button"
                    variant={
                      candidate === 'DISABLED'
                        ? 'danger'
                        : candidate === 'ACTIVE'
                          ? 'teal'
                          : 'secondary'
                    }
                    disabled={transition.isPending}
                    onClick={() => {
                      setFormError(null);
                      setTarget(candidate);
                    }}
                  >
                    {TARGET_LABELS[candidate]}
                  </Button>
                ))}
              </div>
            )}
            <p className="text-sm leading-relaxed text-muted">
              Hospital administrators cannot change lifecycle status. Reactivation requires at least
              one eligible active hospital administrator and never reactivates suspended or revoked
              individual memberships.
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigate('/platform/hospitals')}
            >
              ← Back to hospitals
            </Button>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Lifecycle history"
          description="Append-only record of organization status changes."
        />
        <div className="px-5 pb-6 pt-4 sm:px-6">
          {lifecycle.isPending ? (
            <LoadingCards count={1} />
          ) : lifecycle.isError ? (
            <ErrorState
              message={friendlyErrorMessage(lifecycle.error)}
              onRetry={() => void lifecycle.refetch()}
            />
          ) : lifecycle.data.items.length === 0 ? (
            <p className="text-sm text-muted">No lifecycle changes recorded for this hospital.</p>
          ) : (
            <>
              <ol className="space-y-3 text-sm">
                {lifecycle.data.items.map((event) => (
                  <li key={event.id} className="border-b border-line pb-3 last:border-0">
                    <span className="font-medium text-ink">
                      {event.previousStatus} → {event.newStatus}
                    </span>{' '}
                    <span className="text-muted">· {formatDateTime(event.createdAt)}</span>
                    <span className="block text-muted">{event.reason}</span>
                  </li>
                ))}
              </ol>
              <PaginationControls meta={lifecycle.data.meta} onPageChange={setPage} />
            </>
          )}
        </div>
      </Card>

      <Dialog
        open={target !== null}
        title={target ? TARGET_LABELS[target] : ''}
        description={target ? TARGET_DESCRIPTIONS[target] : ''}
        onClose={() => {
          setTarget(null);
          setReason('');
          setFormError(null);
        }}
      >
        <div className="space-y-4">
          {formError ? (
            <p
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:text-red-300"
            >
              {formError}
            </p>
          ) : null}
          <TextField
            label="Reason (recorded in audit history)"
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            hint="At least 10 characters. Be specific enough for a future reviewer."
            maxLength={2000}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={transition.isPending}
              onClick={() => {
                setTarget(null);
                setReason('');
                setFormError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={target === 'DISABLED' ? 'danger' : target === 'ACTIVE' ? 'teal' : 'primary'}
              loading={transition.isPending}
              disabled={transition.isPending}
              onClick={submitTransition}
            >
              Confirm {target?.toLowerCase()}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
