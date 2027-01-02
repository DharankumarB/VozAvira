import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Building2, CalendarClock, MailWarning, ShieldCheck, XCircle } from 'lucide-react';
import { useAuth } from '@/providers/AuthContext';
import {
  acceptStaffInvitation,
  declineStaffInvitation,
  previewStaffInvitation,
} from '@/services/api';
import { ApiClientError } from '@/services/apiClient';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Card';
import { PageLoading } from '@/components/ui/States';
import { ReasonConfirmDialog, formatDateTime, roleLabel } from '@/components/hospital/staffUi';
import { AuthLayout } from '@/pages/auth/AuthLayout';
import { friendlyErrorMessage } from '@/utils/authErrors';

const TOKEN_PATTERN = /#token=([A-Za-z0-9_-]{40,64})/;

/**
 * Invitee acceptance (Phase 2.2). Security posture:
 * - The token arrives ONLY in the URL fragment, is captured into memory,
 *   and is immediately removed from the address bar (history.replaceState).
 *   It is never written to localStorage/sessionStorage, query params, or logs.
 * - Preview/accept/decline are POST-only with the token in the body.
 * - Acceptance binds to the Firebase-verified email of the signed-in
 *   account; the server re-validates everything transactionally.
 */
export function StaffInvitationAcceptPage() {
  const { status, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [token, setToken] = useState<string | null>(null);
  const [tokenCaptured, setTokenCaptured] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [terminal, setTerminal] = useState<'DECLINED' | 'ACCEPTED' | null>(null);
  const capturedRef = useRef(false);

  useEffect(() => {
    if (capturedRef.current) return;
    capturedRef.current = true;
    const match = window.location.hash.match(TOKEN_PATTERN);
    if (match) {
      setToken(match[1] ?? null);
      // Remove the fragment immediately so the token cannot leak via
      // history, screenshots of the URL bar, or referrers.
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    setTokenCaptured(true);
  }, []);

  const signedIn = status === 'ready' && Boolean(profile);
  const emailVerified = Boolean(profile?.emailVerified);

  const preview = useQuery({
    queryKey: ['staff-invitation-preview', token],
    queryFn: () => previewStaffInvitation(token as string),
    enabled: Boolean(token && signedIn && emailVerified && !terminal),
    retry: false,
  });

  const acceptMutation = useMutation({
    mutationFn: () => acceptStaffInvitation(token as string),
    onSuccess: async (result) => {
      setTerminal('ACCEPTED');
      await refreshProfile().catch(() => null);
      navigate(result.role === 'DOCTOR' ? '/doctor/overview' : '/receptionist/overview', {
        replace: true,
      });
    },
    onError: (error) => setActionError(friendlyErrorMessage(error)),
  });

  const declineMutation = useMutation({
    mutationFn: () => declineStaffInvitation(token as string),
    onSuccess: async () => {
      setDeclineOpen(false);
      setTerminal('DECLINED');
      await refreshProfile().catch(() => null);
    },
    onError: (error) => {
      setDeclineOpen(false);
      setActionError(friendlyErrorMessage(error));
    },
  });

  const previewErrorCode = preview.error instanceof ApiClientError ? preview.error.code : null;

  let body: React.ReactNode;
  if (!tokenCaptured || status === 'loading' || status === 'syncing') {
    body = <PageLoading label="Loading your invitation…" />;
  } else if (!token && !terminal) {
    body = (
      <div className="space-y-4">
        <XCircle className="h-10 w-10 text-danger" aria-hidden="true" />
        <h2 className="font-display text-xl font-bold text-ink">
          This invitation link is incomplete
        </h2>
        <p className="text-sm text-muted">
          The secure part of the link is missing. Ask the hospital administrator who invited you to
          resend the full invitation link, and open it exactly as provided.
        </p>
        <Link to="/login">
          <Button type="button" variant="secondary">
            Go to sign in
          </Button>
        </Link>
      </div>
    );
  } else if (terminal === 'DECLINED') {
    body = (
      <div className="space-y-4">
        <h2 className="font-display text-xl font-bold text-ink">Invitation declined</h2>
        <p className="text-sm text-muted">
          You have declined this staff invitation. The link can no longer be used. If this was a
          mistake, ask the hospital administrator for a new invitation.
        </p>
        <Link to="/dashboard">
          <Button type="button">Continue to VozAvira</Button>
        </Link>
      </div>
    );
  } else if (!signedIn) {
    body = (
      <div className="space-y-4">
        <ShieldCheck className="h-10 w-10 text-brand" aria-hidden="true" />
        <h2 className="font-display text-xl font-bold text-ink">Sign in to view your invitation</h2>
        <p className="text-sm text-muted">
          Staff invitations are bound to the email address they were issued to. Sign in (or create
          an account) with the invited email address, verify it, then open the invitation link again
          — for your security the link is never stored in this browser.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link to="/login?next=%2Fstaff%2Finvitation">
            <Button type="button">Sign in</Button>
          </Link>
          <Link to="/register">
            <Button type="button" variant="secondary">
              Create account
            </Button>
          </Link>
        </div>
      </div>
    );
  } else if (!emailVerified) {
    body = (
      <div className="space-y-4">
        <MailWarning className="h-10 w-10 text-warning" aria-hidden="true" />
        <h2 className="font-display text-xl font-bold text-ink">Verify your email first</h2>
        <p className="text-sm text-muted">
          Invitations can only be accepted from a verified email account. Verify{' '}
          <span className="font-medium text-ink">{profile?.email}</span> using the link we sent you,
          then open this invitation link again.
        </p>
        <Link to="/verify-email">
          <Button type="button">Go to email verification</Button>
        </Link>
      </div>
    );
  } else if (preview.isPending) {
    body = <PageLoading label="Checking your invitation…" />;
  } else if (preview.isError) {
    body =
      previewErrorCode === 'INVITATION_EXPIRED' ? (
        <div className="space-y-4">
          <CalendarClock className="h-10 w-10 text-warning" aria-hidden="true" />
          <h2 className="font-display text-xl font-bold text-ink">This invitation has expired</h2>
          <p className="text-sm text-muted">
            Invitation links are valid for 72 hours. Ask a hospital administrator for a new
            invitation, then open the new link.
          </p>
          <Link to="/dashboard">
            <Button type="button" variant="secondary">
              Continue to VozAvira
            </Button>
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          <XCircle className="h-10 w-10 text-danger" aria-hidden="true" />
          <h2 className="font-display text-xl font-bold text-ink">
            This invitation link is invalid
          </h2>
          <p className="text-sm text-muted">
            The link may have already been used, revoked, or rotated. Ask the hospital administrator
            for a new invitation link and open it exactly as provided.
          </p>
          <Link to="/dashboard">
            <Button type="button" variant="secondary">
              Continue to VozAvira
            </Button>
          </Link>
        </div>
      );
  } else {
    body = (
      <div className="space-y-5">
        <div className="flex items-start gap-3">
          <Building2 className="mt-0.5 h-8 w-8 shrink-0 text-brand" aria-hidden="true" />
          <div>
            <h2 className="font-display text-xl font-bold text-ink">
              You’re invited to join {preview.data.hospitalName}
            </h2>
            <p className="mt-1 text-sm text-muted">
              As a{' '}
              <span className="font-medium text-ink">{roleLabel(preview.data.invitedRole)}</span> on
              VozAvira.
            </p>
          </div>
        </div>

        <dl className="space-y-2.5 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">Departments</dt>
            <dd className="text-right text-ink">
              {preview.data.departments.length > 0 ? (
                <span className="flex flex-wrap justify-end gap-1.5">
                  {preview.data.departments.map((d) => (
                    <Badge key={d.id} tone="neutral">
                      {d.name}
                    </Badge>
                  ))}
                </span>
              ) : (
                'None assigned'
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">Expires</dt>
            <dd className="text-ink">{formatDateTime(preview.data.expiresAt)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">Invited account</dt>
            <dd className="text-ink">{profile?.email}</dd>
          </div>
        </dl>

        <p className="text-xs text-muted">
          Accepting creates your staff membership in this hospital only. For doctors, a professional
          profile starts as UNVERIFIED — membership is not credential verification.
        </p>

        {actionError ? (
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:text-red-300"
          >
            {actionError}
          </p>
        ) : null}

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            className="flex-1"
            loading={acceptMutation.isPending}
            onClick={() => {
              setActionError(null);
              acceptMutation.mutate();
            }}
          >
            Accept invitation
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={() => {
              setActionError(null);
              setDeclineOpen(true);
            }}
          >
            Decline
          </Button>
        </div>
      </div>
    );
  }

  return (
    <AuthLayout
      heading="Staff invitation"
      subheading="Care, without the wait — securely onboarded."
    >
      {body}
      <ReasonConfirmDialog
        open={declineOpen}
        title="Decline this invitation?"
        description="The invitation will be marked declined and the link will stop working. If you change your mind, ask the administrator for a new invitation."
        confirmLabel="Yes, decline"
        reasonRequired={false}
        requireConfirmation={false}
        pending={declineMutation.isPending}
        error={null}
        onClose={() => setDeclineOpen(false)}
        onConfirm={() => declineMutation.mutate()}
      />
    </AuthLayout>
  );
}
