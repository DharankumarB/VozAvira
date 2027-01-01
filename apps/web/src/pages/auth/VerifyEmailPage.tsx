import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MailCheck, MailWarning } from 'lucide-react';
import { useAuth } from '@/providers/AuthContext';
import { Button } from '@/components/ui/Button';
import { friendlyErrorMessage } from '@/utils/authErrors';
import { homePathForProfile } from '@/utils/workspace';
import { AuthErrorAlert, AuthLayout } from './AuthLayout';

export function VerifyEmailPage() {
  const { user, profile, resendVerification, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onResend = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await resendVerification();
      setNotice('Verification email sent. Check your inbox (and spam folder).');
    } catch (resendError) {
      setError(friendlyErrorMessage(resendError));
    } finally {
      setBusy(false);
    }
  };

  const onContinue = async () => {
    setError(null);
    setBusy(true);
    try {
      const fresh = await refreshProfile();
      if (fresh?.emailVerified && profile) {
        navigate(homePathForProfile(fresh), { replace: true });
      } else if (fresh?.emailVerified) {
        navigate('/patient/overview', { replace: true });
      } else {
        setNotice(
          'Your email is not verified yet. Open the link in the email we sent, then try again.',
        );
      }
    } catch (continueError) {
      setError(friendlyErrorMessage(continueError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      heading="Verify your email"
      subheading="One quick step to unlock your full workspace."
    >
      <div className="space-y-5">
        <AuthErrorAlert message={error} />
        {notice ? (
          <div
            role="status"
            className="rounded-lg border border-care/40 bg-care-soft px-4 py-3 text-sm font-medium text-care-dark dark:text-teal-200"
          >
            {notice}
          </div>
        ) : null}
        <div className="flex flex-col items-center text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-warning-soft text-warning">
            <MailWarning className="h-7 w-7" aria-hidden="true" />
          </span>
          <p className="mt-4 text-sm leading-relaxed text-muted">
            {user?.email ? (
              <>
                We sent a verification link to{' '}
                <span className="font-semibold text-ink">{user.email}</span>. Hospital and doctor
                workspaces require a verified email; your patient profile stays available meanwhile.
              </>
            ) : (
              <>Sign in first, then verify the email address on your account.</>
            )}
          </p>
        </div>
        {user ? (
          <div className="space-y-3">
            <Button type="button" className="w-full" onClick={onContinue} loading={busy} size="lg">
              <MailCheck className="h-5 w-5" aria-hidden="true" /> I have verified — continue
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              onClick={onResend}
              disabled={busy}
            >
              Resend verification email
            </Button>
          </div>
        ) : null}
      </div>
    </AuthLayout>
  );
}
