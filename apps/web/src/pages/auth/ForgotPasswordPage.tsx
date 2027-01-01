import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { z } from 'zod';
import { emailSchema } from '@vozavira/shared';
import { useAuth } from '@/providers/AuthContext';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { errorCode, friendlyErrorMessage } from '@/utils/authErrors';
import { AuthErrorAlert, AuthLayout, UnconfiguredNotice } from './AuthLayout';

const schema = z.object({ email: emailSchema });
type Values = z.infer<typeof schema>;

export function ForgotPasswordPage() {
  const { status, sendPasswordResetEmail } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), mode: 'onTouched' });

  const onSubmit = async (values: Values) => {
    setServerError(null);
    try {
      await sendPasswordResetEmail(values.email);
      // Always show the same confirmation (if the account exists, mail is on
      // its way) so this page cannot be used to probe registered emails.
      setSent(true);
    } catch (error) {
      // Firebase reports an unknown email as auth/user-not-found. Treat it
      // exactly like a successful send so this page cannot be used to probe
      // which email addresses are registered.
      if (errorCode(error) === 'auth/user-not-found') {
        setSent(true);
        return;
      }
      setServerError(friendlyErrorMessage(error));
    }
  };

  return (
    <AuthLayout heading="Reset your password" subheading="We will email you a secure reset link.">
      {status === 'unconfigured' ? (
        <UnconfiguredNotice />
      ) : sent ? (
        <div className="space-y-5">
          <div className="flex flex-col items-center text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-care-soft text-care-dark">
              <MailCheck className="h-7 w-7" aria-hidden="true" />
            </span>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              If an account exists for that email, a password reset link is on its way. Check your
              spam folder if it does not arrive within a few minutes.
            </p>
          </div>
          <Link
            to="/login"
            className="block text-center text-sm font-semibold text-brand-dark hover:underline dark:text-brand-light"
          >
            Back to sign in
          </Link>
        </div>
      ) : (
        <div className="space-y-5">
          <AuthErrorAlert message={serverError} />
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            <TextField
              label="Email address"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              required
              error={errors.email?.message}
              {...register('email')}
            />
            <Button type="submit" className="w-full" loading={isSubmitting} size="lg">
              Send reset link
            </Button>
          </form>
          <p className="text-center text-sm text-muted">
            Remembered it?{' '}
            <Link
              to="/login"
              className="font-semibold text-brand-dark hover:underline dark:text-brand-light"
            >
              Sign in
            </Link>
          </p>
        </div>
      )}
    </AuthLayout>
  );
}
