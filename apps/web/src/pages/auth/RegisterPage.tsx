import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, MailCheck } from 'lucide-react';
import { z } from 'zod';
import { emailSchema, fullNameSchema } from '@vozavira/shared';
import { useAuth } from '@/providers/AuthContext';
import { Button } from '@/components/ui/Button';
import { CheckboxField, TextField } from '@/components/ui/Field';
import { friendlyErrorMessage } from '@/utils/authErrors';
import { homePathForProfile } from '@/utils/workspace';
import { AuthErrorAlert, AuthLayout, GoogleIcon, UnconfiguredNotice } from './AuthLayout';
import { buttonClass } from '@/components/ui/Button';

/**
 * Public registration creates PATIENT accounts only. There is deliberately
 * no role picker: doctor/receptionist/hospital-admin/platform roles are
 * provisioned server-side by authorised administrators.
 */
const registerSchema = z
  .object({
    fullName: fullNameSchema,
    email: emailSchema,
    password: z
      .string()
      .min(8, 'Use at least 8 characters')
      .regex(/^(?=.*[A-Za-z])(?=.*\d).+$/, 'Include at least one letter and one number'),
    confirmPassword: z.string().min(1, 'Confirm your password'),
    acceptTerms: z.literal(true, {
      error: 'Please accept the Terms and Privacy Policy to continue',
    }),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });
type RegisterValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const { status, profile, register: registerAccount, signInWithGoogle } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [createdEmail, setCreatedEmail] = useState<string | null>(null);
  const [submitStarted, setSubmitStarted] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({ resolver: zodResolver(registerSchema), mode: 'onTouched' });

  useEffect(() => {
    if (status === 'ready' && profile && !createdEmail && !submitStarted) {
      navigate(homePathForProfile(profile), { replace: true });
    }
  }, [status, profile, createdEmail, submitStarted, navigate]);

  const onSubmit = async (values: RegisterValues) => {
    setServerError(null);
    // Set before awaiting: provider state flips to 'ready' as soon as the
    // Firebase user exists, and the redirect effect must not win the race
    // against the "check your inbox" confirmation below.
    setSubmitStarted(true);
    try {
      await registerAccount({
        fullName: values.fullName,
        email: values.email,
        password: values.password,
      });
      setCreatedEmail(values.email);
    } catch (error) {
      setSubmitStarted(false);
      setServerError(friendlyErrorMessage(error));
    }
  };

  const onGoogle = async () => {
    setServerError(null);
    setGoogleBusy(true);
    try {
      const fresh = await signInWithGoogle();
      navigate(homePathForProfile(fresh), { replace: true });
    } catch (error) {
      setServerError(friendlyErrorMessage(error));
    } finally {
      setGoogleBusy(false);
    }
  };

  if (createdEmail) {
    return (
      <AuthLayout heading="Check your inbox" subheading="Your patient account has been created.">
        <div className="space-y-5">
          <div className="flex flex-col items-center text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-care-soft text-care-dark">
              <MailCheck className="h-7 w-7" aria-hidden="true" />
            </span>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              We sent a verification email to{' '}
              <span className="font-semibold text-ink">{createdEmail}</span>. Open it to verify your
              address — some hospital features unlock after verification. You can continue to your
              workspace now and verify from there.
            </p>
          </div>
          <button
            type="button"
            className={`${buttonClass('primary', 'lg')} w-full`}
            onClick={() => navigate('/patient/overview', { replace: true })}
          >
            Continue to my workspace
          </button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      heading="Create your account"
      subheading="Patient registration. Hospital staff accounts are provisioned by your hospital administrator."
    >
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
            <GoogleIcon /> {googleBusy ? 'Opening Google…' : 'Sign up with Google'}
          </button>

          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-line" />
            <span className="text-xs font-semibold uppercase tracking-wide text-muted">
              or register with email
            </span>
            <span className="h-px flex-1 bg-line" />
          </div>

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            <TextField
              label="Full name"
              autoComplete="name"
              placeholder="Your full name"
              required
              error={errors.fullName?.message}
              {...register('fullName')}
            />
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
              autoComplete="new-password"
              placeholder="At least 8 characters, letters + numbers"
              required
              hint="You will receive a verification email after registering."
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
            <TextField
              label="Confirm password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Repeat your password"
              required
              error={errors.confirmPassword?.message}
              {...register('confirmPassword')}
            />
            <CheckboxField
              label={
                <>
                  I agree to the{' '}
                  <Link
                    to="/terms"
                    className="font-semibold text-brand-dark hover:underline dark:text-brand-light"
                  >
                    Terms of Service
                  </Link>{' '}
                  and{' '}
                  <Link
                    to="/privacy"
                    className="font-semibold text-brand-dark hover:underline dark:text-brand-light"
                  >
                    Privacy Policy
                  </Link>
                  .
                </>
              }
              error={errors.acceptTerms?.message}
              {...register('acceptTerms')}
            />
            <Button type="submit" className="w-full" loading={isSubmitting} size="lg">
              Create patient account
            </Button>
          </form>

          <p className="text-center text-sm text-muted">
            Already have an account?{' '}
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
