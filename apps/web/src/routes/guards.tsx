import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { AppRole } from '@vozavira/shared';
import { useAuth } from '@/providers/AuthContext';
import { PageLoading, ErrorState } from '@/components/ui/States';
import { buttonClass } from '@/components/ui/Button';
import { hasEffectiveRole } from '@/utils/workspace';
import { Link } from 'react-router-dom';

/**
 * Frontend route guards are a UX layer only — the backend re-verifies the
 * Firebase token and re-resolves roles/memberships from the database on
 * every API request (see apps/api middleware). A bypassed guard still gets
 * zero data from the API.
 */
export function RequireAuth({
  children,
  roles,
  requireVerified = false,
  allowDisabled = false,
}: {
  children: ReactNode;
  roles?: AppRole[] | undefined;
  requireVerified?: boolean | undefined;
  allowDisabled?: boolean | undefined;
}) {
  const { status, profile, error, signOut } = useAuth();
  const location = useLocation();

  if (status === 'loading' || status === 'syncing') {
    return <PageLoading />;
  }
  if (status === 'unconfigured' || status === 'unauthenticated') {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  if (status === 'error') {
    return (
      <main className="mx-auto max-w-shell px-4 py-16 sm:px-6 lg:px-8">
        <ErrorState
          title="We could not finish signing you in"
          message={
            error ?? 'The server could not verify your session. Please sign out and sign in again.'
          }
          onRetry={() => void signOut()}
        />
        <div className="mt-6 text-center">
          <Link
            to="/login"
            className={buttonClass('secondary', 'md')}
            onClick={() => void signOut()}
          >
            Back to sign in
          </Link>
        </div>
      </main>
    );
  }

  if (!profile) return <PageLoading />;

  if (!allowDisabled && profile.accountStatus === 'DISABLED') {
    return <Navigate to="/account-disabled" replace />;
  }

  if (requireVerified && !profile.emailVerified) {
    return <Navigate to="/verify-email" replace />;
  }

  if (roles && roles.length > 0 && !roles.some((role) => hasEffectiveRole(profile, role))) {
    return <Navigate to="/403" replace />;
  }

  return <>{children}</>;
}

/**
 * Guest-only pages (login/register) handle the already-signed-in redirect
 * themselves via useAuth; this wrapper simply guarantees children render
 * without an auth requirement.
 */
export function GuestOnly({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
