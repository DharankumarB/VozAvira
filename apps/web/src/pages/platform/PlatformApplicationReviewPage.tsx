import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  approveHospitalApplication,
  beginApplicationReview,
  fetchAdminHospitalApplication,
  rejectHospitalApplication,
  requestApplicationChanges,
} from '@/services/api';
import { Badge, Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { errorCode, friendlyErrorMessage } from '@/utils/authErrors';
import {
  APPLICATION_STATUS_LABELS,
  applicationStatusTone,
  formatDateTime,
  organizationTypeLabel,
} from '@/utils/organization';

type DialogKind = 'changes' | 'approve' | 'reject' | null;

const MESSAGE_MIN = 10;

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="mt-0.5 break-words font-medium text-ink">{value}</dd>
    </div>
  );
}

/** Platform review workspace for one application (Phase 2.1). */
export function PlatformApplicationReviewPage() {
  const { applicationId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [message, setMessage] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const application = useQuery({
    queryKey: ['admin-application', applicationId],
    queryFn: () => fetchAdminHospitalApplication(applicationId as string),
    enabled: Boolean(applicationId),
    retry: false,
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin-application', applicationId] });
    await queryClient.invalidateQueries({ queryKey: ['admin-hospital-applications'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-application-stats'] });
  };

  const closeDialog = () => {
    setDialog(null);
    setMessage('');
    setInternalNote('');
    setFormError(null);
  };

  const onMutationError = async (error: unknown) => {
    setFormError(friendlyErrorMessage(error));
    if (errorCode(error) === 'APPLICATION_VERSION_CONFLICT') await invalidate();
  };

  const beginReview = useMutation({
    mutationFn: () =>
      beginApplicationReview(applicationId as string, {
        expectedVersion: application.data!.version,
      }),
    onSuccess: async () => {
      setNotice('Review started. The application is now under review.');
      await invalidate();
    },
    onError: (error) => void onMutationError(error),
  });

  const requestChanges = useMutation({
    mutationFn: () =>
      requestApplicationChanges(applicationId as string, {
        expectedVersion: application.data!.version,
        message: message.trim(),
        ...(internalNote.trim() ? { internalNote: internalNote.trim() } : {}),
      }),
    onSuccess: async () => {
      closeDialog();
      setNotice('Changes requested. The applicant can now see your message and resubmit.');
      await invalidate();
    },
    onError: (error) => void onMutationError(error),
  });

  const approve = useMutation({
    mutationFn: () =>
      approveHospitalApplication(applicationId as string, {
        expectedVersion: application.data!.version,
        ...(internalNote.trim() ? { internalNote: internalNote.trim() } : {}),
      }),
    onSuccess: async (result) => {
      closeDialog();
      setNotice(
        result.alreadyApproved
          ? 'This application was already approved — returning the existing hospital.'
          : 'Application approved. The hospital and its first administrator were created.',
      );
      await invalidate();
    },
    onError: (error) => void onMutationError(error),
  });

  const reject = useMutation({
    mutationFn: () =>
      rejectHospitalApplication(applicationId as string, {
        expectedVersion: application.data!.version,
        reason: message.trim(),
        ...(internalNote.trim() ? { internalNote: internalNote.trim() } : {}),
      }),
    onSuccess: async () => {
      closeDialog();
      setNotice('Application rejected with the recorded reason.');
      await invalidate();
    },
    onError: (error) => void onMutationError(error),
  });

  if (application.isPending) return <LoadingCards count={2} />;
  if (application.isError) {
    return (
      <ErrorState
        message={friendlyErrorMessage(application.error)}
        onRetry={() => void application.refetch()}
      />
    );
  }

  const app = application.data;
  const busy =
    beginReview.isPending || requestChanges.isPending || approve.isPending || reject.isPending;

  const submitDialog = () => {
    setFormError(null);
    if (dialog === 'changes' || dialog === 'reject') {
      if (message.trim().length < MESSAGE_MIN) {
        setFormError(
          `Write at least ${MESSAGE_MIN} characters so the applicant understands the ${dialog === 'reject' ? 'reason' : 'requested changes'}.`,
        );
        return;
      }
    }
    if (dialog === 'changes') requestChanges.mutate();
    if (dialog === 'reject') reject.mutate();
    if (dialog === 'approve') approve.mutate();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={app.organizationName}
        description="Review the submitted organization information. Approval creates an ACTIVE hospital and assigns the applicant as its first administrator — it is not proof of licensing or accreditation."
        action={
          <Badge tone={applicationStatusTone(app.status)}>
            {APPLICATION_STATUS_LABELS[app.status]}
          </Badge>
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
      {formError && !dialog ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:text-red-300"
        >
          {formError}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {app.status === 'SUBMITTED' ? (
          <Button
            type="button"
            loading={beginReview.isPending}
            disabled={busy}
            onClick={() => beginReview.mutate()}
          >
            Begin review
          </Button>
        ) : null}
        {app.status === 'UNDER_REVIEW' ? (
          <>
            <Button
              type="button"
              disabled={busy}
              onClick={() => {
                setFormError(null);
                setDialog('changes');
              }}
            >
              Request changes
            </Button>
            <Button
              type="button"
              variant="teal"
              disabled={busy}
              onClick={() => {
                setFormError(null);
                setDialog('approve');
              }}
            >
              Approve application
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => {
                setFormError(null);
                setDialog('reject');
              }}
            >
              Reject application
            </Button>
          </>
        ) : null}
        {app.status === 'APPROVED' && app.createdHospitalId ? (
          <Link to={`/platform/hospitals/${app.createdHospitalId}`} className="contents">
            <Button type="button" variant="teal">
              Open hospital record
            </Button>
          </Link>
        ) : null}
        <Button
          type="button"
          variant="secondary"
          onClick={() => navigate('/platform/hospital-applications')}
        >
          Back to applications
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Organization" description="As submitted by the applicant." />
          <dl className="grid gap-4 px-5 pb-6 pt-4 text-sm sm:px-6 sm:grid-cols-2">
            <DetailRow label="Organization name" value={app.organizationName} />
            <DetailRow
              label="Organization type"
              value={
                app.organizationType === 'OTHER' && app.otherTypeDescription
                  ? `Other — ${app.otherTypeDescription}`
                  : organizationTypeLabel(app.organizationType)
              }
            />
            <DetailRow label="Website" value={app.website ?? '—'} />
            <DetailRow
              label="Registration reference"
              value={app.registrationReference ? `${app.registrationReference} (unverified)` : '—'}
            />
            <DetailRow label="Description" value={app.description ?? '—'} />
            <DetailRow label="Submitted" value={formatDateTime(app.submittedAt)} />
          </dl>
        </Card>

        <Card>
          <CardHeader
            title="Location & contact"
            description="Official details for this application."
          />
          <dl className="grid gap-4 px-5 pb-6 pt-4 text-sm sm:px-6 sm:grid-cols-2">
            <DetailRow label="Address line 1" value={app.addressLine1 ?? '—'} />
            <DetailRow label="Address line 2" value={app.addressLine2 ?? '—'} />
            <DetailRow label="City" value={app.city ?? '—'} />
            <DetailRow label="State or region" value={app.stateRegion ?? '—'} />
            <DetailRow label="Postal code" value={app.postalCode ?? '—'} />
            <DetailRow label="Country" value={app.country ?? '—'} />
            <DetailRow label="Time zone" value={app.timeZone ?? '—'} />
            <DetailRow label="Contact person" value={app.contactPersonName ?? '—'} />
            <DetailRow label="Official email" value={app.contactEmail ?? '—'} />
            <DetailRow label="Official phone" value={app.contactPhone ?? '—'} />
          </dl>
        </Card>

        <Card>
          <CardHeader
            title="Applicant account"
            description="Minimum account information needed for review."
          />
          <dl className="grid gap-4 px-5 pb-6 pt-4 text-sm sm:px-6 sm:grid-cols-2">
            <DetailRow label="Applicant name" value={app.applicant?.fullName ?? '—'} />
            <DetailRow label="Applicant email" value={app.applicant?.email ?? '—'} />
            <DetailRow label="Account status" value={app.applicant?.accountStatus ?? '—'} />
            <DetailRow label="Application reference" value={app.id} />
            <DetailRow label="Version" value={String(app.version)} />
            <DetailRow label="Reviewer" value={app.reviewerId ?? 'Not assigned'} />
            <DetailRow label="Created hospital" value={app.createdHospitalId ?? 'Not created'} />
          </dl>
        </Card>

        <Card>
          <CardHeader
            title="Submission revisions"
            description="Immutable snapshots taken at each submission."
          />
          <div className="px-5 pb-6 pt-4 sm:px-6">
            {app.revisions.length === 0 ? (
              <p className="text-sm text-muted">No submissions yet.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {app.revisions.map((revision) => (
                  <li key={revision.id} className="border-b border-line pb-3 last:border-0">
                    <span className="font-medium text-ink">Revision {revision.revisionNumber}</span>{' '}
                    <span className="text-muted">· {formatDateTime(revision.submittedAt)}</span>
                    <span className="block text-muted">
                      {revision.organizationName} ·{' '}
                      {organizationTypeLabel(revision.organizationType)} · {revision.city},{' '}
                      {revision.country}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Review history"
          description="Applicant-visible messages and private operational notes are labelled separately."
        />
        <div className="px-5 pb-6 pt-4 sm:px-6">
          {app.events.length === 0 ? (
            <p className="text-sm text-muted">No history recorded.</p>
          ) : (
            <ol className="space-y-4 text-sm">
              {app.events.map((event) => (
                <li key={event.id} className="border-b border-line pb-3 last:border-0">
                  <span className="font-medium text-ink">
                    {event.previousStatus
                      ? `${APPLICATION_STATUS_LABELS[event.previousStatus]} → ${APPLICATION_STATUS_LABELS[event.newStatus]}`
                      : APPLICATION_STATUS_LABELS[event.newStatus]}
                  </span>{' '}
                  <span className="text-muted">
                    · {formatDateTime(event.createdAt)} · v{event.version}
                  </span>
                  {event.message ? (
                    <span className="block text-muted">Applicant message: {event.message}</span>
                  ) : null}
                  {event.internalNote ? (
                    <span className="block font-medium text-warning dark:text-amber-300">
                      Internal note (not shown to applicant): {event.internalNote}
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </div>
      </Card>

      <Dialog
        open={dialog !== null}
        title={
          dialog === 'approve'
            ? 'Approve this application?'
            : dialog === 'reject'
              ? 'Reject this application?'
              : 'Request changes'
        }
        description={
          dialog === 'approve'
            ? 'This creates an ACTIVE hospital organization and assigns the applicant as its initial hospital administrator. This cannot be undone from here.'
            : dialog === 'reject'
              ? 'The applicant will see your reason. No hospital or membership is created.'
              : 'The applicant will see your message, can edit the application, and resubmit.'
        }
        onClose={closeDialog}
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
          {dialog === 'changes' ? (
            <TextField
              label="Message to applicant"
              required
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              hint="Explain exactly what to correct. At least 10 characters."
              maxLength={2000}
            />
          ) : null}
          {dialog === 'reject' ? (
            <TextField
              label="Rejection reason (shown to applicant)"
              required
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              hint="Give a meaningful reason the applicant can act on. At least 10 characters."
              maxLength={2000}
            />
          ) : null}
          <TextField
            label="Internal note (optional, never shown to applicant)"
            value={internalNote}
            onChange={(event) => setInternalNote(event.target.value)}
            maxLength={2000}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={closeDialog} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={dialog === 'reject' ? 'danger' : dialog === 'approve' ? 'teal' : 'primary'}
              loading={busy}
              disabled={busy}
              onClick={submitDialog}
            >
              {dialog === 'approve'
                ? 'Approve and create hospital'
                : dialog === 'reject'
                  ? 'Reject application'
                  : 'Send change request'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
