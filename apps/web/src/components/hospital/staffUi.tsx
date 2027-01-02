import { useEffect, useState, type ReactNode } from 'react';
import { BadgeCheck, ShieldAlert } from 'lucide-react';
import type {
  AuditLogSummary,
  DepartmentSummary,
  DoctorVerificationStatus,
  MembershipRole,
  MembershipStatus,
  StaffInvitationStatus,
} from '@vozavira/shared';
import { Badge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { CheckboxField } from '@/components/ui/Field';

/** Shared presentation helpers for the Phase 2.2 hospital staff surfaces. */

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function roleLabel(role: MembershipRole): string {
  return role === 'HOSPITAL_ADMIN'
    ? 'Hospital Admin'
    : role === 'DOCTOR'
      ? 'Doctor'
      : 'Receptionist';
}

export function MembershipStatusBadge({ status }: { status: MembershipStatus }) {
  const tone = status === 'ACTIVE' ? 'success' : status === 'SUSPENDED' ? 'warning' : 'danger';
  return <Badge tone={tone}>{status}</Badge>;
}

export function InvitationStatusBadge({ status }: { status: StaffInvitationStatus }) {
  const tone =
    status === 'PENDING'
      ? 'warning'
      : status === 'ACCEPTED'
        ? 'success'
        : status === 'EXPIRED'
          ? 'neutral'
          : 'danger';
  return <Badge tone={tone}>{status}</Badge>;
}

/**
 * Professional verification is deliberately distinct from holding a
 * membership: accepting an invitation creates the membership (and an
 * UNVERIFIED doctor profile for doctors) but never verifies credentials.
 */
export function VerificationBadge({
  status,
  withNote = false,
}: {
  status: DoctorVerificationStatus | null;
  withNote?: boolean;
}) {
  if (status === null) {
    return <span className="text-sm text-muted">Not applicable</span>;
  }
  if (status === 'VERIFIED') {
    return (
      <span className="inline-flex flex-col gap-1">
        <Badge tone="success">
          <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified
        </Badge>
        {withNote ? (
          <span className="text-xs text-muted">
            Credential verification recorded by the hospital.
          </span>
        ) : null}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-col gap-1">
      <Badge tone="warning">
        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> {status}
      </Badge>
      {withNote ? (
        <span className="text-xs text-muted">
          An active membership is not professional verification. Credential checking arrives in a
          later phase.
        </span>
      ) : null}
    </span>
  );
}

export function DepartmentChips({ departments }: { departments: Array<{ name: string }> }) {
  if (departments.length === 0) {
    return <span className="text-sm text-muted">Unassigned</span>;
  }
  return (
    <span className="flex flex-wrap gap-1.5">
      {departments.map((d) => (
        <Badge key={d.name} tone="neutral">
          {d.name}
        </Badge>
      ))}
    </span>
  );
}

export function DepartmentCheckboxList({
  departments,
  selected,
  onChange,
  emptyMessage = 'No active departments yet. Create a department first.',
}: {
  departments: DepartmentSummary[];
  selected: string[];
  onChange: (next: string[]) => void;
  emptyMessage?: string;
}) {
  if (departments.length === 0) {
    return <p className="text-sm text-muted">{emptyMessage}</p>;
  }
  const toggle = (id: string, checked: boolean) => {
    onChange(checked ? [...selected, id] : selected.filter((s) => s !== id));
  };
  return (
    <div className="space-y-2.5">
      {departments.map((dept) => (
        <CheckboxField
          key={dept.id}
          label={`${dept.name}${dept.code ? ` (${dept.code})` : ''}`}
          checked={selected.includes(dept.id)}
          onChange={(event) => toggle(dept.id, event.target.checked)}
        />
      ))}
    </div>
  );
}

interface ReasonConfirmDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  /** When false, the reason field is optional (still validated if provided). */
  reasonRequired?: boolean;
  requireConfirmation?: boolean;
  pending?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (reason: string | null) => void;
}

/**
 * Confirmation dialog for sensitive lifecycle actions: requires an explicit
 * confirmation checkbox and (by default) a recorded reason of at least 10
 * characters, which is written to the audit trail by the backend. The
 * optimistic-concurrency version is supplied by the caller.
 */
export function ReasonConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  reasonRequired = true,
  requireConfirmation = true,
  pending = false,
  error = null,
  onClose,
  onConfirm,
}: ReasonConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setConfirmed(false);
      setLocalError(null);
    }
  }, [open]);

  const reasonInvalid = reasonRequired && reason.trim().length < 10;
  const canSubmit = !pending && !reasonInvalid && (!requireConfirmation || confirmed);

  return (
    <Dialog open={open} title={title} onClose={onClose}>
      <div className="space-y-4">
        <div className="text-sm text-muted">{description}</div>
        {error || localError ? (
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:text-red-300"
          >
            {error ?? localError}
          </p>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="reason-dialog-reason" className="text-sm font-semibold text-ink">
            Reason (recorded in audit history){reasonRequired ? ' *' : ' (optional)'}
          </label>
          <textarea
            id="reason-dialog-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            maxLength={500}
            placeholder="Explain this change for the audit record (at least 10 characters)"
            aria-invalid={reasonInvalid && reason.length > 0 ? true : undefined}
            className="w-full rounded-lg border border-line bg-surface px-3.5 py-2.5 text-[0.95rem] text-ink placeholder:text-muted/70 shadow-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
          />
          {reasonRequired && reason.trim().length > 0 && reason.trim().length < 10 ? (
            <p className="text-xs font-medium text-danger">
              Give at least 10 characters so the audit record is meaningful.
            </p>
          ) : null}
        </div>
        {requireConfirmation ? (
          <CheckboxField
            label="I understand this action takes effect immediately and is recorded in the audit history."
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="button"
            loading={pending}
            disabled={!canSubmit}
            onClick={() => {
              if (reasonRequired && reason.trim().length < 10) {
                setLocalError('Please provide a reason of at least 10 characters.');
                return;
              }
              onConfirm(reason.trim() ? reason.trim() : null);
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function HistoryList({ items }: { items: AuditLogSummary[] }) {
  if (items.length === 0) {
    return <p className="text-sm text-muted">No recorded history yet.</p>;
  }
  return (
    <ol className="space-y-3">
      {items.map((entry) => (
        <li
          key={entry.id}
          className="rounded-lg border border-line bg-lavender/40 px-4 py-3 dark:bg-white/5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-ink">{entry.action}</span>
            {entry.previousState || entry.newState ? (
              <span className="text-xs text-muted">
                {entry.previousState ?? '∅'} → {entry.newState ?? '∅'}
              </span>
            ) : null}
          </div>
          {entry.reason ? <p className="mt-1 text-sm text-ink/80">{entry.reason}</p> : null}
          <p className="mt-1 text-xs text-muted">
            {formatDateTime(entry.createdAt)}
            {entry.actorUserId ? ` · actor ${entry.actorUserId.slice(0, 8)}…` : ' · system'}
            {` · ${entry.outcome}`}
          </p>
        </li>
      ))}
    </ol>
  );
}
