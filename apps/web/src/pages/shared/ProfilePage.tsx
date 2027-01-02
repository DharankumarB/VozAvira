import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, MailCheck } from 'lucide-react';
import { z } from 'zod';
import { Link } from 'react-router-dom';
import { useAuth } from '@/providers/AuthContext';
import { updateProfile } from '@/services/api';
import { Badge, Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';

const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'ta', label: 'Tamil (தமிழ்)' },
  { code: 'hi', label: 'Hindi (हिन्दी)' },
  { code: 'te', label: 'Telugu (తెలుగు)' },
  { code: 'kn', label: 'Kannada (ಕನ್ನಡ)' },
  { code: 'ml', label: 'Malayalam (മലയാളം)' },
  { code: 'bn', label: 'Bengali (বাংলা)' },
  { code: 'mr', label: 'Marathi (मराठी)' },
  { code: 'gu', label: 'Gujarati (ગુજરાતી)' },
];

const schema = z.object({
  fullName: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  phone: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || /^[+0-9][0-9\s().-]{5,24}$/.test(value),
      'Enter a valid phone number',
    )
    .optional(),
  preferredLanguage: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'Use a language code such as en'),
  profileImageUrl: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || /^https?:\/\/\S+$/.test(value),
      'Enter a valid URL or leave blank',
    )
    .optional(),
});
type Values = z.infer<typeof schema>;

export function ProfilePage() {
  const { profile, refreshProfile } = useAuth();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<Values>({ resolver: zodResolver(schema), mode: 'onTouched' });

  // Seed the form from the server profile, but never wipe in-progress edits
  // when a background profile refresh lands (auth-state can re-emit the same
  // user with a fresh profile object while the user is typing). Fields stay
  // disabled until the first seed has run, so an edit cannot race the seed
  // effect; later refreshes compare LIVE form values (not the isDirty
  // captured when the effect was scheduled) before deciding to re-seed.
  const seededForUserRef = useRef<string | null>(null);
  const seededValuesRef = useRef<Values | null>(null);
  const [formSeeded, setFormSeeded] = useState(false);
  useEffect(() => {
    if (!profile) return;
    const next: Values = {
      fullName: profile.fullName,
      phone: profile.phone ?? '',
      preferredLanguage: profile.preferredLanguage,
      profileImageUrl: profile.profileImageUrl ?? '',
    };
    const isNewUser = seededForUserRef.current !== profile.id;
    const lastSeeded = seededValuesRef.current;
    const current = getValues();
    const userEdited =
      lastSeeded !== null &&
      (current.fullName !== lastSeeded.fullName ||
        current.phone !== lastSeeded.phone ||
        current.preferredLanguage !== lastSeeded.preferredLanguage ||
        current.profileImageUrl !== lastSeeded.profileImageUrl);
    if (userEdited && !isNewUser) {
      setFormSeeded(true);
      return;
    }
    seededForUserRef.current = profile.id;
    seededValuesRef.current = next;
    reset(next);
    setFormSeeded(true);
  }, [profile, reset, getValues]);

  const mutation = useMutation({
    mutationFn: (values: Values) =>
      updateProfile({
        fullName: values.fullName,
        phone: values.phone ? values.phone : null,
        preferredLanguage: values.preferredLanguage,
        profileImageUrl: values.profileImageUrl ? values.profileImageUrl : null,
      }),
    onSuccess: async (saved) => {
      // Saved values become the new clean defaults, then refresh the shared
      // profile state (the effect above re-seeds because the form is clean).
      const savedValues: Values = {
        fullName: saved.fullName,
        phone: saved.phone ?? '',
        preferredLanguage: saved.preferredLanguage,
        profileImageUrl: saved.profileImageUrl ?? '',
      };
      seededValuesRef.current = savedValues;
      reset(savedValues);
      await refreshProfile();
      await queryClient.invalidateQueries({ queryKey: ['auth-profile'] });
      setNotice('Profile saved.');
      setServerError(null);
    },
    onError: (error) => setServerError(friendlyErrorMessage(error)),
  });

  if (!profile) return null;

  const languageOptions = LANGUAGES.some((l) => l.code === profile.preferredLanguage)
    ? LANGUAGES
    : [...LANGUAGES, { code: profile.preferredLanguage, label: profile.preferredLanguage }];

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Profile"
        description="Your personal details. Email is managed by your sign-in provider and cannot be changed here."
      />

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardHeader
            title="Personal information"
            description="Only these fields can be edited — roles and account status are managed by administrators."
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
            {serverError ? (
              <p
                role="alert"
                className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:text-red-300"
              >
                {serverError}
              </p>
            ) : null}

            <TextField
              label="Full name"
              required
              error={errors.fullName?.message}
              autoComplete="name"
              disabled={!formSeeded}
              {...register('fullName')}
            />
            <TextField
              label="Email address"
              value={profile.email}
              readOnly
              hint="Managed by your sign-in provider (Firebase Authentication)."
              autoComplete="email"
            />
            <TextField
              label="Phone number (optional)"
              type="tel"
              placeholder="+91 90000 12345"
              error={errors.phone?.message}
              autoComplete="tel"
              disabled={!formSeeded}
              {...register('phone')}
            />
            <SelectField
              label="Preferred language"
              error={errors.preferredLanguage?.message}
              disabled={!formSeeded}
              {...register('preferredLanguage')}
            >
              {languageOptions.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Profile photo URL (optional)"
              type="url"
              placeholder="https://…"
              hint="Leave blank to remove your photo."
              error={errors.profileImageUrl?.message}
              disabled={!formSeeded}
              {...register('profileImageUrl')}
            />
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="submit"
                loading={isSubmitting || mutation.isPending}
                disabled={!isDirty || !formSeeded}
              >
                Save changes
              </Button>
              {!isDirty ? (
                <span className="text-sm text-muted">Make a change to enable saving.</span>
              ) : null}
            </div>
          </form>
        </Card>

        <div className="space-y-6">
          <Card className="px-5 py-5 sm:px-6">
            <h2 className="font-display text-lg font-bold text-ink">Account status</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">Verification</dt>
                <dd>
                  {profile.emailVerified ? (
                    <Badge tone="success">
                      <MailCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified
                    </Badge>
                  ) : (
                    <Badge tone="warning">Not verified</Badge>
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">Account</dt>
                <dd>
                  <Badge tone={profile.accountStatus === 'ACTIVE' ? 'success' : 'danger'}>
                    {profile.accountStatus}
                  </Badge>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">Member since</dt>
                <dd className="font-medium text-ink">
                  {new Date(profile.createdAt).toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </dd>
              </div>
            </dl>
            {!profile.emailVerified ? (
              <Link
                to="/verify-email"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-dark hover:underline dark:text-brand-light"
              >
                <BadgeCheck className="h-4 w-4" aria-hidden="true" /> Verify your email
              </Link>
            ) : null}
          </Card>

          <Card className="px-5 py-5 sm:px-6">
            <h2 className="font-display text-lg font-bold text-ink">Your roles</h2>
            <p className="mt-1 text-sm text-muted">
              Resolved by the server on every request — they cannot be changed from here.
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {profile.effectiveRoles.map((role) => (
                <li key={role}>
                  <Badge tone="brand">{role.replace('_', ' ')}</Badge>
                </li>
              ))}
            </ul>
            {profile.memberships.length > 0 ? (
              <ul className="mt-4 space-y-2 text-sm">
                {profile.memberships.map((m) => (
                  <li
                    key={m.id}
                    className="flex items-center justify-between gap-3 rounded-lg bg-lavender px-3 py-2 dark:bg-white/5"
                  >
                    <span className="min-w-0 truncate font-medium text-ink">{m.hospitalName}</span>
                    <span className="shrink-0 text-xs font-semibold text-muted">
                      {m.role.replace('_', ' ')} · {m.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  );
}
