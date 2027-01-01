import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, ShieldAlert } from 'lucide-react';
import { z } from 'zod';
import { useAuth } from '@/providers/AuthContext';
import { fetchDoctorProfile, updateDoctorProfile } from '@/services/api';
import { Badge, Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';
import { useActiveHospital } from '@/hooks/useActiveHospital';
import { membershipForRole } from '@/utils/workspace';

const schema = z.object({
  displayName: z.string().trim().min(2, 'Display name must be at least 2 characters').max(200),
  specialization: z.string().trim().max(200).optional(),
  registrationReference: z.string().trim().max(128).optional(),
});
type Values = z.infer<typeof schema>;

export function DoctorProfilePage() {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const { resolveMembership } = useActiveHospital('doctor');
  const membership = resolveMembership(profile) ?? membershipForRole(profile, 'DOCTOR');
  const hospitalId = membership?.hospitalId ?? null;
  const [notice, setNotice] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const doctorProfile = useQuery({
    queryKey: ['doctor-profile', hospitalId],
    queryFn: () => fetchDoctorProfile(hospitalId as string),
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
    if (doctorProfile.data) {
      reset({
        displayName: doctorProfile.data.displayName,
        specialization: doctorProfile.data.specialization ?? '',
        registrationReference: doctorProfile.data.registrationReference ?? '',
      });
    }
  }, [doctorProfile.data, reset]);

  const mutation = useMutation({
    mutationFn: (values: Values) =>
      updateDoctorProfile(hospitalId as string, {
        displayName: values.displayName,
        specialization: values.specialization ? values.specialization : null,
        registrationReference: values.registrationReference ? values.registrationReference : null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['doctor-profile'] });
      setNotice('Professional profile saved.');
      setServerError(null);
    },
    onError: (error) => setServerError(friendlyErrorMessage(error)),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Professional Profile"
        description={
          membership ? `Your doctor profile at ${membership.hospitalName}.` : 'Your doctor profile.'
        }
      />

      {!membership ? (
        <EmptyState
          title="No hospital affiliation yet"
          message="Ask a hospital administrator to provision your doctor membership before editing a professional profile."
        />
      ) : doctorProfile.isPending ? (
        <LoadingCards count={1} />
      ) : doctorProfile.isError ? (
        <ErrorState
          message={friendlyErrorMessage(doctorProfile.error)}
          onRetry={() => void doctorProfile.refetch()}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <Card>
            <CardHeader
              title="Professional details"
              description="Shown to patients only for verified doctors in future discovery phases."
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
                label="Professional display name"
                required
                error={errors.displayName?.message}
                {...register('displayName')}
              />
              <TextField
                label="Specialization (optional)"
                placeholder="e.g. General Medicine"
                error={errors.specialization?.message}
                {...register('specialization')}
              />
              <TextField
                label="Professional registration reference (optional)"
                hint="For hospital verification checks. Never displayed publicly as proof of registration."
                error={errors.registrationReference?.message}
                {...register('registrationReference')}
              />
              <Button
                type="submit"
                loading={isSubmitting || mutation.isPending}
                disabled={!isDirty}
              >
                Save professional profile
              </Button>
            </form>
          </Card>

          <Card className="px-6 py-6">
            <h2 className="font-display text-lg font-bold text-ink">Verification status</h2>
            <div className="mt-3">
              {doctorProfile.data.verificationStatus === 'VERIFIED' ? (
                <Badge tone="success">
                  <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified
                </Badge>
              ) : (
                <Badge tone="warning">{doctorProfile.data.verificationStatus}</Badge>
              )}
            </div>
            <p className="mt-3 flex items-start gap-2 text-sm leading-relaxed text-muted">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              Verification is granted by the hospital through a controlled process. You cannot
              verify yourself here, and unverified doctors are never presented as verified.
            </p>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Hospital</dt>
                <dd className="font-medium text-ink">{membership.hospitalName}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Membership</dt>
                <dd className="font-medium text-ink">{membership.status}</dd>
              </div>
            </dl>
          </Card>
        </div>
      )}
    </div>
  );
}
