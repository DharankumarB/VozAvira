import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/providers/AuthContext';
import { fetchHospital, updateHospital } from '@/services/api';
import { Badge, Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';
import {
  OrganizationRestrictedPanel,
  isRestrictedError,
} from '@/components/OrganizationRestricted';
import { formatDate, hospitalStatusTone, organizationTypeLabel } from '@/utils/organization';
import { useActiveHospital } from '@/hooks/useActiveHospital';
import { membershipForRole } from '@/utils/workspace';

const TIME_ZONES = [
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Los_Angeles',
  'Australia/Sydney',
  'UTC',
];

const schema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(200),
  contactEmail: z.string().trim().email('Enter a valid contact email').max(254),
  contactPhone: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || /^[+0-9][0-9\s().-]{5,24}$/.test(value),
      'Enter a valid phone number',
    )
    .optional(),
  address: z.string().trim().min(5, 'Enter the hospital address').max(500),
  timeZone: z.string().trim().min(1).max(64),
  website: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || /^https?:\/\/[^\s]+\.[^\s]+$/.test(value),
      'Enter a valid website URL',
    )
    .max(2048)
    .optional(),
});
type Values = z.infer<typeof schema>;

export function HospitalProfilePage() {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const { resolveMembership } = useActiveHospital('hospital');
  const membership = resolveMembership(profile) ?? membershipForRole(profile, 'HOSPITAL_ADMIN');
  const hospitalId = membership?.hospitalId ?? null;
  const [notice, setNotice] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const hospital = useQuery({
    queryKey: ['hospital', hospitalId],
    queryFn: () => fetchHospital(hospitalId as string),
    enabled: Boolean(hospitalId),
    retry: false,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<Values>({ resolver: zodResolver(schema), mode: 'onTouched' });

  useEffect(() => {
    if (hospital.data) {
      reset({
        name: hospital.data.name,
        contactEmail: hospital.data.contactEmail,
        contactPhone: hospital.data.contactPhone ?? '',
        address: hospital.data.address ?? '',
        timeZone: hospital.data.timeZone,
        website: hospital.data.website ?? '',
      });
    }
  }, [hospital.data, reset]);

  const mutation = useMutation({
    mutationFn: (values: Values) =>
      updateHospital(hospitalId as string, {
        name: values.name,
        contactEmail: values.contactEmail,
        contactPhone: values.contactPhone ? values.contactPhone : undefined,
        address: values.address,
        timeZone: values.timeZone,
        website: values.website ? values.website : null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['hospital', hospitalId] });
      await queryClient.invalidateQueries({ queryKey: ['auth-profile'] });
      setNotice('Hospital profile saved. This update was recorded in the audit log.');
      setServerError(null);
    },
    onError: (error) => setServerError(friendlyErrorMessage(error)),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospital Profile"
        description="The public-facing identity and contact details for your hospital."
      />

      {!membership ? (
        <EmptyState
          title="No hospital membership yet"
          message="You do not administer a hospital, so there is no hospital profile to edit."
        />
      ) : hospital.isPending ? (
        <LoadingCards count={1} />
      ) : hospital.isError && isRestrictedError(hospital.error) ? (
        <OrganizationRestrictedPanel error={hospital.error} />
      ) : hospital.isError ? (
        <ErrorState
          message={friendlyErrorMessage(hospital.error)}
          onRetry={() => void hospital.refetch()}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <Card>
            <CardHeader
              title="Hospital details"
              description="Status and web address (slug) are managed by the platform, not editable here."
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
                label="Hospital name"
                required
                error={errors.name?.message}
                {...register('name')}
              />
              <TextField
                label="Contact email"
                type="email"
                required
                error={errors.contactEmail?.message}
                {...register('contactEmail')}
              />
              <TextField
                label="Contact phone"
                type="tel"
                error={errors.contactPhone?.message}
                {...register('contactPhone')}
              />
              <TextField
                label="Address"
                required
                error={errors.address?.message}
                {...register('address')}
              />
              <TextField
                label="Website (optional)"
                type="url"
                error={errors.website?.message}
                {...register('website')}
              />
              <SelectField
                label="Time zone"
                hint="Used for future schedules so appointments display in hospital-local time."
                error={errors.timeZone?.message}
                {...register('timeZone')}
              >
                {(TIME_ZONES.includes(hospital.data.timeZone)
                  ? TIME_ZONES
                  : [...TIME_ZONES, hospital.data.timeZone]
                ).map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </SelectField>
              <Button
                type="submit"
                loading={isSubmitting || mutation.isPending}
                disabled={!isDirty}
              >
                Save hospital profile
              </Button>
            </form>
          </Card>

          <Card className="px-6 py-6">
            <h2 className="font-display text-lg font-bold text-ink">Organisation</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Status</dt>
                <dd>
                  <Badge tone={hospitalStatusTone(hospital.data.status)}>
                    {hospital.data.status}
                  </Badge>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Organization type</dt>
                <dd className="text-right font-medium text-ink">
                  {organizationTypeLabel(hospital.data.organizationType)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Location</dt>
                <dd className="text-right font-medium text-ink">
                  {[hospital.data.city, hospital.data.stateRegion, hospital.data.country]
                    .filter(Boolean)
                    .join(', ') || '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Registration reference</dt>
                <dd className="text-right font-medium text-ink">
                  {hospital.data.registrationReference
                    ? `${hospital.data.registrationReference} (unverified)`
                    : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Onboarded</dt>
                <dd className="font-medium text-ink">
                  {formatDate(hospital.data.approvedAt ?? hospital.data.createdAt)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Slug</dt>
                <dd className="font-medium text-ink">{hospital.data.slug}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Your membership</dt>
                <dd className="font-medium text-ink">
                  {membership.status} · since{' '}
                  {new Date(membership.createdAt).toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </dd>
              </div>
            </dl>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              Only hospital administrators of this hospital can change these details, and only while
              the organization is active. Organization type, registration reference and lifecycle
              status are managed by the platform. Every change is written to the audit log.
            </p>
          </Card>
        </div>
      )}
    </div>
  );
}
