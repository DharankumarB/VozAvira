import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { z } from 'zod';
import { useAuth } from '@/providers/AuthContext';
import { Button, buttonClass } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { friendlyErrorMessage } from '@/utils/authErrors';
import { homePathForProfile, safeNextPath } from '@/utils/workspace';
import { AuthErrorAlert, AuthLayout, GoogleIcon, UnconfiguredNotice } from './AuthLayout';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});
type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { status, profile, signIn, signInWithGoogle } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = searchParams.get('next');
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema), mode: 'onTouched' });

  // Already signed in: go straight to the right workspace.
  useEffect(() => {
    if (status === 'ready' && profile) {
      navigate(safeNextPath(next, homePathForProfile(profile)), { replace: true });
    }
  }, [status, profile, next, navigate]);

  const onSubmit = async (values: LoginValues) => {
    setServerError(null);
    try {
      const fresh = await signIn(values.email, values.password);
      navigate(safeNextPath(next, homePathForProfile(fresh)), { replace: true });
    } catch (error) {
      setServerError(friendlyErrorMessage(error));
    }
  };

  const onGoogle = async () => {
    setServerError(null);
    setGoogleBusy(true);
    try {
      const fresh = await signInWithGoogle();
      navigate(safeNextPath(next, homePathForProfile(fresh)), { replace: true });
    } catch (error) {
      setServerError(friendlyErrorMessage(error));
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <AuthLayout heading="Welcome back" subheading="Sign in to your VozAvira workspace.">
      {status === 'unconfigured' ? (
        <UnconfiguredNotice />
      ) : (
        <div className="space-y-5">
          <AuthErrorAlert message={serverError} />

          <button
            type="button"
            onClick={onGoogle}
            disabled={googleBusy}
            className={`${buttonClass('secondary', 'md')} w-full`}
          >
            <GoogleIcon /> {googleBusy ? 'Opening Google…' : 'Continue with Google'}
          </button>

          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-line" />
            <span className="text-xs font-semibold uppercase tracking-wide text-muted">
              or continue with email
            </span>
            <span className="h-px flex-1 bg-line" />
          </div>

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
            <TextField
              label="Password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Your password"
              required
              error={errors.password?.message}
              rightSlot={
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-muted transition-colors hover:text-ink"
                >
                  {showPassword ? (
                    <EyeOff className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-5 w-5" aria-hidden="true" />
                  )}
                </button>
              }
              {...register('password')}
            />
            <div className="flex justify-end">
              <Link
                to="/forgot-password"
                className="text-sm font-semibold text-brand-dark hover:underline dark:text-brand-light"
              >
                Forgot password?
              </Link>
            </div>
            <Button type="submit" className="w-full" loading={isSubmitting} size="lg">
              Sign In
            </Button>
          </form>

          <p className="text-center text-sm text-muted">
            New to VozAvira?{' '}
            <Link
              to="/register"
              className="font-semibold text-brand-dark hover:underline dark:text-brand-light"
            >
              Create a patient account
            </Link>
          </p>
        </div>
      )}
    </AuthLayout>
  );
}
