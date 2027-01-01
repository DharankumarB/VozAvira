import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { KeyRound, LogOut, MailCheck } from 'lucide-react';
import { z } from 'zod';
import { useAuth } from '@/providers/AuthContext';
import { fetchPreferences, updatePreferences } from '@/services/api';
import { Badge, Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { CheckboxField, SelectField } from '@/components/ui/Field';
import { ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';

const schema = z.object({
  preferredLanguage: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'Use a language code such as en'),
  theme: z.enum(['SYSTEM', 'LIGHT', 'DARK']),
  emailNotifications: z.boolean(),
  inAppNotifications: z.boolean(),
});
type Values = z.infer<typeof schema>;

const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'ta', label: 'Tamil (தமிழ்)' },
  { code: 'hi', label: 'Hindi (हिन्दी)' },
  { code: 'te', label: 'Telugu (తెలుగు)' },
  { code: 'kn', label: 'Kannada (ಕನ್ನಡ)' },
  { code: 'ml', label: 'Malayalam (മലയാളം)' },
  { code: 'bn', label: 'Bengali (বাংলা)' },
  { code: 'mr', label: 'Marathi (मराठी)' },
];

export function SettingsPage() {
  const { profile, sendPasswordResetEmail, signOut, refreshProfile } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  const preferences = useQuery({ queryKey: ['preferences'], queryFn: fetchPreferences });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<Values>({ resolver: zodResolver(schema), mode: 'onTouched' });

  useEffect(() => {
    if (preferences.data) {
      reset({
        preferredLanguage: preferences.data.preferredLanguage,
        theme: preferences.data.theme,
        emailNotifications: preferences.data.emailNotifications,
        inAppNotifications: preferences.data.inAppNotifications,
      });
    }
  }, [preferences.data, reset]);

  const mutation = useMutation({
    mutationFn: (values: Values) => updatePreferences(values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['preferences'] });
      await refreshProfile();
      setNotice('Preferences saved.');
      setError(null);
    },
    onError: (saveError) => setError(friendlyErrorMessage(saveError)),
  });

  const onResetPassword = async () => {
    if (!profile) return;
    setResetNotice(null);
    try {
      await sendPasswordResetEmail(profile.email);
      setResetNotice(`Password reset email sent to ${profile.email}.`);
    } catch (resetError) {
      setResetNotice(friendlyErrorMessage(resetError));
    }
  };

  const onSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Preferences and account security for your VozAvira workspace."
      />

      {preferences.isPending ? (
        <LoadingCards count={2} />
      ) : preferences.isError ? (
        <ErrorState
          message={friendlyErrorMessage(preferences.error)}
          onRetry={() => void preferences.refetch()}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <Card>
            <CardHeader
              title="Preferences"
              description="Saved to your account and applied across devices where you sign in."
            />
            <form
              className="space-y-4 px-5 pb-6 pt-4 sm:px-6"
              noValidate
              onSubmit={(event) => {
                setNotice(null);
                void handleSubmit((values) => mutation.mutate(values))(event);
              }}
            >
              {notice ? (
                <p
                  role="status"
                  className="rounded-lg border border-care/40 bg-care-soft px-4 py-3 text-sm font-medium text-care-dark dark:text-teal-200"
                >
                  {notice}
                </p>
              ) : null}
              {error ? (
                <p
                  role="alert"
                  className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:text-red-300"
                >
                  {error}
                </p>
              ) : null}
              <SelectField
                label="Preferred language"
                error={errors.preferredLanguage?.message}
                {...register('preferredLanguage')}
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Theme"
                hint="System follows your device appearance."
                error={errors.theme?.message}
                {...register('theme')}
              >
                <option value="SYSTEM">System</option>
                <option value="LIGHT">Light</option>
                <option value="DARK">Dark</option>
              </SelectField>
              <fieldset className="space-y-3 rounded-xl border border-line p-4">
                <legend className="px-1 text-sm font-semibold text-ink">Notifications</legend>
                <CheckboxField label="Email notifications" {...register('emailNotifications')} />
                <CheckboxField label="In-app notifications" {...register('inAppNotifications')} />
                <p className="text-xs text-muted">
                  Notification delivery itself arrives with the notifications module in a later
                  phase; these toggles store your choices now.
                </p>
              </fieldset>
              <Button
                type="submit"
                loading={isSubmitting || mutation.isPending}
                disabled={!isDirty}
              >
                Save preferences
              </Button>
            </form>
          </Card>

          <div className="space-y-6">
            <Card className="px-5 py-5 sm:px-6">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand-dark dark:text-brand-light">
                <KeyRound className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="mt-3 font-display text-lg font-bold text-ink">
                Password &amp; security
              </h2>
              <p className="mt-1 text-sm text-muted">
                Passwords are managed by Firebase Authentication — VozAvira never sees or stores
                them. Use a reset email if you want to change yours.
              </p>
              <div className="mt-3 flex items-center justify-between rounded-lg bg-lavender px-3 py-2 text-sm dark:bg-white/5">
                <span className="text-muted">Email verification</span>
                {profile?.emailVerified ? (
                  <Badge tone="success">
                    <MailCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified
                  </Badge>
                ) : (
                  <Badge tone="warning">Not verified</Badge>
                )}
              </div>
              {resetNotice ? (
                <p
                  role="status"
                  className="mt-3 text-sm font-medium text-care-dark dark:text-teal-200"
                >
                  {resetNotice}
                </p>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                className="mt-4 w-full"
                onClick={() => void onResetPassword()}
              >
                Email me a password reset link
              </Button>
            </Card>

            <Card className="px-5 py-5 sm:px-6">
              <h2 className="font-display text-lg font-bold text-ink">Session</h2>
              <p className="mt-1 text-sm text-muted">
                Sign out on this device. Your session can be revoked by an administrator if needed.
              </p>
              <Button
                type="button"
                variant="danger"
                className="mt-4 w-full"
                onClick={() => void onSignOut()}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
              </Button>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
