import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import {
  isValidTimeZone,
  ORGANIZATION_TYPES,
  type HospitalApplicationDetail,
} from '@vozavira/shared';
import { useAuth } from '@/providers/AuthContext';
import {
  createHospitalApplication,
  fetchHospitalApplication,
  submitHospitalApplication,
  updateHospitalApplication,
  withdrawHospitalApplication,
} from '@/services/api';
import { ApiClientError } from '@/services/apiClient';
import { Badge, Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { CheckboxField, SelectField, TextField } from '@/components/ui/Field';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { errorCode, friendlyErrorMessage } from '@/utils/authErrors';
import {
  APPLICATION_STATUS_LABELS,
  applicationStatusTone,
  formatDateTime,
  organizationTypeLabel,
} from '@/utils/organization';
import { timeZoneOptions } from '@/utils/timeZones';
import { useActiveHospital } from '@/hooks/useActiveHospital';

const STEPS = [
  { id: 1, label: 'Organization' },
  { id: 2, label: 'Location' },
  { id: 3, label: 'Contact' },
  { id: 4, label: 'Review & submit' },
] as const;

const phoneRule = z
  .string()
  .trim()
  .refine(
    (value) => value === '' || /^[+0-9][0-9\s().-]{5,24}$/.test(value),
    'Enter a valid phone number',
  );

const formSchema = z
  .object({
    organizationName: z
      .string()
      .trim()
      .min(2, 'Hospital or clinic name must be at least 2 characters')
      .max(200),
    organizationType: z.enum(ORGANIZATION_TYPES, { message: 'Select an organization type' }),
    otherTypeDescription: z.string().trim().max(200),
    website: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || /^https?:\/\/[^\s]+\.[^\s]+$/.test(value),
        'Enter a valid website URL',
      )
      .max(2048),
    registrationReference: z.string().trim().max(128),
    addressLine1: z.string().trim().max(300),
    addressLine2: z.string().trim().max(300),
    city: z.string().trim().max(120),
    stateRegion: z.string().trim().max(120),
    postalCode: z.string().trim().max(20),
    country: z.string().trim().max(120),
    timeZone: z
      .string()
      .trim()
      .refine((value) => value === '' || isValidTimeZone(value), 'Select a valid IANA time zone'),
    contactPersonName: z.string().trim().max(120),
    contactEmail: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
        'Enter a valid email address',
      )
      .max(254),
    contactPhone: phoneRule,
    description: z.string().trim().max(2000),
    confirmAuthority: z.boolean(),
    acknowledgePrivacy: z.boolean(),
  })
  .refine(
    (value) => value.organizationType !== 'OTHER' || value.otherTypeDescription.trim().length >= 3,
    {
      message: 'Describe the organization type when "Other" is selected',
      path: ['otherTypeDescription'],
    },
  );

type FormValues = z.infer<typeof formSchema>;

const EMPTY_VALUES: FormValues = {
  organizationName: '',
  organizationType: 'GENERAL_HOSPITAL',
  otherTypeDescription: '',
  website: '',
  registrationReference: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  stateRegion: '',
  postalCode: '',
  country: '',
  timeZone: 'Asia/Kolkata',
  contactPersonName: '',
  contactEmail: '',
  contactPhone: '',
  description: '',
  confirmAuthority: false,
  acknowledgePrivacy: false,
};

function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function buildPayload(values: FormValues) {
  return {
    organizationName: optional(values.organizationName),
    organizationType: values.organizationType,
    otherTypeDescription:
      values.organizationType === 'OTHER' ? optional(values.otherTypeDescription) : null,
    contactPersonName: optional(values.contactPersonName),
    contactEmail: optional(values.contactEmail)?.toLowerCase(),
    contactPhone: optional(values.contactPhone),
    addressLine1: optional(values.addressLine1),
    addressLine2: optional(values.addressLine2) ?? null,
    city: optional(values.city),
    stateRegion: optional(values.stateRegion),
    postalCode: optional(values.postalCode),
    country: optional(values.country),
    timeZone: optional(values.timeZone),
    website: optional(values.website) ?? null,
    registrationReference: optional(values.registrationReference) ?? null,
    description: optional(values.description) ?? null,
  };
}

function valuesFromApplication(app: HospitalApplicationDetail): FormValues {
  return {
    organizationName: app.organizationName ?? '',
    organizationType: app.organizationType,
    otherTypeDescription: app.otherTypeDescription ?? '',
    website: app.website ?? '',
    registrationReference: app.registrationReference ?? '',
    addressLine1: app.addressLine1 ?? '',
    addressLine2: app.addressLine2 ?? '',
    city: app.city ?? '',
    stateRegion: app.stateRegion ?? '',
    postalCode: app.postalCode ?? '',
    country: app.country ?? '',
    timeZone: app.timeZone ?? 'Asia/Kolkata',
    contactPersonName: app.contactPersonName ?? '',
    contactEmail: app.contactEmail ?? '',
    contactPhone: app.contactPhone ?? '',
    description: app.description ?? '',
    confirmAuthority: false,
    acknowledgePrivacy: false,
  };
}

export function HospitalApplicationFormPage() {
  const { applicationId: routeApplicationId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { refreshProfile } = useAuth();
  const { setActiveHospitalId } = useActiveHospital('hospital');
  const [step, setStep] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [localId, setLocalId] = useState<string | null>(routeApplicationId ?? null);
  const [localVersion, setLocalVersion] = useState<number | null>(null);
  const seededRef = useRef(false);

  const application = useQuery({
    queryKey: ['hospital-application', routeApplicationId],
    queryFn: () => fetchHospitalApplication(routeApplicationId as string),
    enabled: Boolean(routeApplicationId),
    retry: false,
  });

  const {
    register,
    handleSubmit,
    reset,
    trigger,
    watch,
    formState: { errors, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    mode: 'onTouched',
    defaultValues: EMPTY_VALUES,
  });

  const loaded = application.data;
  const status = loaded?.status ?? null;
  const editable = !routeApplicationId || status === 'DRAFT' || status === 'CHANGES_REQUESTED';
  const version = localVersion ?? loaded?.version ?? null;

  // Seed the form exactly once per loaded application; fields stay disabled
  // until seeded so a background refresh can never wipe in-progress edits.
  useEffect(() => {
    if (!loaded || seededRef.current) return;
    seededRef.current = true;
    reset(valuesFromApplication(loaded));
    setLocalId(loaded.id);
    setLocalVersion(loaded.version);
  }, [loaded, reset]);

  useEffect(() => {
    if (!isDirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

  const organizationType = watch('organizationType');

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['my-hospital-applications'] });
    if (routeApplicationId || localId) {
      await queryClient.invalidateQueries({ queryKey: ['hospital-application', localId] });
    }
  };

  const saveDraft = useMutation({
    mutationFn: async (values: FormValues) => {
      const payload = buildPayload(values);
      if (!localId) {
        return createHospitalApplication({
          organizationName: payload.organizationName ?? values.organizationName,
          organizationType: values.organizationType,
          otherTypeDescription: payload.otherTypeDescription ?? undefined,
          contactPersonName: payload.contactPersonName,
          contactEmail: payload.contactEmail,
          contactPhone: payload.contactPhone,
          addressLine1: payload.addressLine1,
          addressLine2: payload.addressLine2,
          city: payload.city,
          stateRegion: payload.stateRegion,
          postalCode: payload.postalCode,
          country: payload.country,
          timeZone: payload.timeZone,
          website: payload.website,
          registrationReference: payload.registrationReference,
          description: payload.description,
        });
      }
      return updateHospitalApplication(localId, {
        expectedVersion: version ?? 1,
        organizationName: payload.organizationName,
        organizationType: values.organizationType,
        otherTypeDescription: payload.otherTypeDescription,
        contactPersonName: payload.contactPersonName,
        contactEmail: payload.contactEmail,
        contactPhone: payload.contactPhone,
        addressLine1: payload.addressLine1,
        addressLine2: payload.addressLine2,
        city: payload.city,
        stateRegion: payload.stateRegion,
        postalCode: payload.postalCode,
        country: payload.country,
        timeZone: payload.timeZone,
        website: payload.website,
        registrationReference: payload.registrationReference,
        description: payload.description,
      });
    },
    onSuccess: async (saved) => {
      setLocalId(saved.id);
      setLocalVersion(saved.version);
      setNotice('Draft saved. You can return and continue at any time.');
      setServerError(null);
      if (!routeApplicationId) {
        navigate(`/patient/hospital-applications/${saved.id}`, { replace: true });
      }
      await invalidate();
    },
    onError: async (error) => {
      setNotice(null);
      setServerError(friendlyErrorMessage(error));
      if (errorCode(error) === 'APPLICATION_VERSION_CONFLICT') await invalidate();
    },
  });

  const confirmAuthority = watch('confirmAuthority');
  const acknowledgePrivacy = watch('acknowledgePrivacy');

  const submit = useMutation({
    mutationFn: () => {
      if (!localId || version === null) {
        throw new Error('Save the draft before submitting.');
      }
      return submitHospitalApplication(localId, {
        expectedVersion: version,
        confirmAuthority: true,
        acknowledgePrivacy: true,
      });
    },
    onSuccess: async (saved) => {
      // Track the new server version: `version` prefers localVersion over the
      // refetched record, so without this the next action in the same session
      // (e.g. withdraw after submit) would send a stale expectedVersion.
      setLocalVersion(saved.version);
      setNotice('Application submitted for review. The VozAvira platform team will review it.');
      setServerError(null);
      await invalidate();
    },
    onError: async (error) => {
      setNotice(null);
      setServerError(friendlyErrorMessage(error));
      if (errorCode(error) === 'APPLICATION_VERSION_CONFLICT') await invalidate();
    },
  });

  const withdraw = useMutation({
    mutationFn: () => {
      if (!localId || version === null) throw new Error('Missing application version.');
      return withdrawHospitalApplication(localId, {
        expectedVersion: version,
        reason: withdrawReason.trim() ? withdrawReason.trim() : undefined,
      });
    },
    onSuccess: async (saved) => {
      setLocalVersion(saved.version);
      setWithdrawOpen(false);
      setNotice('Application withdrawn.');
      setServerError(null);
      await invalidate();
    },
    onError: (error) => {
      setServerError(friendlyErrorMessage(error));
    },
  });

  const openWorkspace = async (hospitalId: string) => {
    setActiveHospitalId(hospitalId);
    await refreshProfile();
    await queryClient.invalidateQueries({ queryKey: ['hospital', hospitalId] });
    navigate('/hospital/overview');
  };

  const onSaveDraft = (values: FormValues) => {
    setNotice(null);
    saveDraft.mutate(values);
  };

  const goNext = async () => {
    const fieldsByStep: Record<number, Array<keyof FormValues>> = {
      1: [
        'organizationName',
        'organizationType',
        'otherTypeDescription',
        'website',
        'registrationReference',
      ],
      2: [
        'addressLine1',
        'addressLine2',
        'city',
        'stateRegion',
        'postalCode',
        'country',
        'timeZone',
      ],
      3: ['contactPersonName', 'contactEmail', 'contactPhone'],
    };
    const stepFields = fieldsByStep[step];
    if (stepFields) {
      const valid = await trigger(stepFields);
      if (!valid) return;
    }
    setStep((current) => Math.min(4, current + 1));
  };

  const latestReviewMessage = loaded
    ? [...loaded.events]
        .reverse()
        .find(
          (event) =>
            event.message &&
            (event.newStatus === 'CHANGES_REQUESTED' || event.newStatus === 'REJECTED'),
        )
    : undefined;

  const formDisabled = !editable || (Boolean(routeApplicationId) && !seededRef.current);
  const busy = saveDraft.isPending || submit.isPending || withdraw.isPending;

  if (routeApplicationId && application.isPending) {
    return <LoadingCards count={1} />;
  }

  if (routeApplicationId && application.isError) {
    const notFound =
      errorCode(application.error) === 'APPLICATION_NOT_FOUND' ||
      (application.error instanceof ApiClientError && application.error.status === 404);
    return (
      <div className="space-y-6">
        <PageHeader title="Hospital application" />
        {notFound ? (
          <EmptyState
            title="Application not found"
            message="This application does not exist or belongs to a different account."
            action={
              <Button
                type="button"
                variant="secondary"
                onClick={() => navigate('/patient/hospital-applications')}
              >
                Back to my applications
              </Button>
            }
          />
        ) : (
          <ErrorState
            message={friendlyErrorMessage(application.error)}
            onRetry={() => void application.refetch()}
          />
        )}
      </div>
    );
  }

  const reviewRows: Array<[string, string]> = (() => {
    const values = watch();
    return [
      [
        'Organization',
        `${values.organizationName || '—'} (${organizationTypeLabel(values.organizationType)})`,
      ],
      [
        'Address',
        [
          values.addressLine1,
          values.addressLine2,
          values.city,
          values.stateRegion,
          values.postalCode,
          values.country,
        ]
          .filter(Boolean)
          .join(', ') || '—',
      ],
      ['Time zone', values.timeZone || '—'],
      ['Contact person', values.contactPersonName || '—'],
      ['Official email', values.contactEmail || '—'],
      ['Official phone', values.contactPhone || '—'],
      ['Website', values.website || '—'],
      [
        'Registration reference',
        values.registrationReference ? `${values.registrationReference} (unverified)` : '—',
      ],
    ];
  })();

  return (
    <div className="space-y-6">
      <PageHeader
        title={loaded ? loaded.organizationName : 'Register your organization'}
        description="Complete each step and save your draft as you go. Submitting an application does not guarantee approval or legal verification."
        action={
          status ? (
            <Badge tone={applicationStatusTone(status)}>{APPLICATION_STATUS_LABELS[status]}</Badge>
          ) : undefined
        }
      />

      {latestReviewMessage?.message ? (
        <p
          role="alert"
          className="rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-sm font-medium text-warning dark:text-amber-200"
        >
          <span className="font-bold">Reviewer message: </span>
          {latestReviewMessage.message}
        </p>
      ) : null}

      {!editable && loaded ? (
        <p
          className="rounded-lg border border-line bg-lavender/60 px-4 py-3 text-sm text-muted dark:bg-white/5"
          role="status"
        >
          This application is {APPLICATION_STATUS_LABELS[loaded.status].toLowerCase()} and can no
          longer be edited
          {loaded.status === 'UNDER_REVIEW' ? ' while it is under review' : ''}.
          {loaded.status === 'APPROVED' && loaded.createdHospitalId
            ? ' Your hospital workspace is ready.'
            : ''}
        </p>
      ) : null}

      <ol className="flex flex-wrap gap-2" aria-label="Application steps">
        {STEPS.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              aria-current={step === s.id ? 'step' : undefined}
              onClick={() => setStep(s.id)}
              className={`min-h-11 rounded-full px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                step === s.id
                  ? 'bg-brand text-white'
                  : 'bg-lavender text-muted hover:text-ink dark:bg-white/10'
              }`}
            >
              {s.id}. {s.label}
            </button>
          </li>
        ))}
      </ol>

      <Card>
        <CardHeader
          title={STEPS.find((s) => s.id === step)?.label ?? 'Application'}
          description="All fields marked optional can be completed later — but every required field is needed before you submit."
        />
        <form
          className="space-y-4 px-5 pb-6 pt-4 sm:px-6"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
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

          {step === 1 ? (
            <div className="space-y-4">
              <TextField
                label="Hospital or clinic name"
                required
                disabled={formDisabled}
                error={errors.organizationName?.message}
                {...register('organizationName')}
              />
              <SelectField
                label="Organization type"
                required
                disabled={formDisabled}
                error={errors.organizationType?.message}
                {...register('organizationType')}
              >
                {ORGANIZATION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {organizationTypeLabel(type)}
                  </option>
                ))}
              </SelectField>
              {organizationType === 'OTHER' ? (
                <TextField
                  label="Other organization type"
                  required
                  disabled={formDisabled}
                  error={errors.otherTypeDescription?.message}
                  hint="Briefly describe what this organization is."
                  {...register('otherTypeDescription')}
                />
              ) : null}
              <TextField
                label="Website (optional)"
                type="url"
                disabled={formDisabled}
                error={errors.website?.message}
                {...register('website')}
              />
              <TextField
                label="Registration reference (optional)"
                disabled={formDisabled}
                error={errors.registrationReference?.message}
                hint="Recorded exactly as entered and shown as unverified — VozAvira does not verify registration references in this step."
                {...register('registrationReference')}
              />
            </div>
          ) : null}

          {step === 2 ? (
            <div className="space-y-4">
              <TextField
                label="Address line 1"
                disabled={formDisabled}
                error={errors.addressLine1?.message}
                {...register('addressLine1')}
              />
              <TextField
                label="Address line 2 (optional)"
                disabled={formDisabled}
                error={errors.addressLine2?.message}
                {...register('addressLine2')}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label="City"
                  disabled={formDisabled}
                  error={errors.city?.message}
                  {...register('city')}
                />
                <TextField
                  label="State or region"
                  disabled={formDisabled}
                  error={errors.stateRegion?.message}
                  {...register('stateRegion')}
                />
                <TextField
                  label="Postal code"
                  disabled={formDisabled}
                  error={errors.postalCode?.message}
                  {...register('postalCode')}
                />
                <TextField
                  label="Country"
                  disabled={formDisabled}
                  error={errors.country?.message}
                  {...register('country')}
                />
              </div>
              <SelectField
                label="Time zone"
                disabled={formDisabled}
                error={errors.timeZone?.message}
                {...register('timeZone')}
              >
                {timeZoneOptions(watch('timeZone')).map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </SelectField>
            </div>
          ) : null}

          {step === 3 ? (
            <div className="space-y-4">
              <TextField
                label="Contact person name"
                disabled={formDisabled}
                error={errors.contactPersonName?.message}
                {...register('contactPersonName')}
              />
              <TextField
                label="Official contact email"
                type="email"
                disabled={formDisabled}
                error={errors.contactEmail?.message}
                {...register('contactEmail')}
              />
              <TextField
                label="Official phone number"
                type="tel"
                disabled={formDisabled}
                error={errors.contactPhone?.message}
                {...register('contactPhone')}
              />
              <TextField
                label="Organization description (optional)"
                disabled={formDisabled}
                error={errors.description?.message}
                {...register('description')}
              />
            </div>
          ) : null}

          {step === 4 ? (
            <div className="space-y-4">
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                {reviewRows.map(([label, value]) => (
                  <div key={label}>
                    <dt className="font-medium text-muted">{label}</dt>
                    <dd className="mt-0.5 break-words font-medium text-ink">{value}</dd>
                  </div>
                ))}
              </dl>
              {editable ? (
                <div className="space-y-3 border-t border-line pt-4">
                  <CheckboxField
                    label="I confirm I am authorized to submit this application for this organization."
                    disabled={formDisabled}
                    {...register('confirmAuthority')}
                  />
                  <CheckboxField
                    label="I acknowledge the privacy notice: application details are used only to review this onboarding request."
                    disabled={formDisabled}
                    {...register('acknowledgePrivacy')}
                  />
                  <p className="text-sm text-muted">
                    Submitting does not guarantee approval. Registration references remain
                    unverified unless a separate verification process confirms them.
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
            {step > 1 ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => setStep((s) => s - 1)}
                disabled={busy}
              >
                Back
              </Button>
            ) : null}
            {step < 4 ? (
              <Button type="button" onClick={() => void goNext()} disabled={busy}>
                Continue
              </Button>
            ) : null}
            {editable ? (
              <Button
                type="button"
                variant="secondary"
                loading={saveDraft.isPending}
                disabled={busy}
                onClick={() => void handleSubmit(onSaveDraft)()}
              >
                Save draft
              </Button>
            ) : null}
            {step === 4 && editable ? (
              <Button
                type="button"
                variant="teal"
                loading={submit.isPending}
                disabled={busy || !confirmAuthority || !acknowledgePrivacy || !localId}
                onClick={() => submit.mutate()}
              >
                Submit application
              </Button>
            ) : null}
            {loaded &&
            (loaded.status === 'DRAFT' ||
              loaded.status === 'SUBMITTED' ||
              loaded.status === 'CHANGES_REQUESTED') ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => setWithdrawOpen(true)}
                disabled={busy}
              >
                Withdraw application
              </Button>
            ) : null}
            {loaded?.status === 'APPROVED' && loaded.createdHospitalId ? (
              <Button
                type="button"
                variant="teal"
                onClick={() => void openWorkspace(loaded.createdHospitalId!)}
              >
                Open hospital workspace
              </Button>
            ) : null}
          </div>
          {step === 4 && editable && !localId ? (
            <p className="text-sm text-muted" role="status">
              Save the draft before submitting so your details are stored on the server.
            </p>
          ) : null}
        </form>
      </Card>

      {loaded ? (
        <Card className="px-5 py-5 sm:px-6">
          <h2 className="font-display text-lg font-bold text-ink">Application history</h2>
          {loaded.events.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No history recorded yet.</p>
          ) : (
            <ol className="mt-4 space-y-3">
              {loaded.events.map((event) => (
                <li key={event.id} className="text-sm">
                  <span className="font-medium text-ink">
                    {event.previousStatus
                      ? `${APPLICATION_STATUS_LABELS[event.previousStatus]} → ${APPLICATION_STATUS_LABELS[event.newStatus]}`
                      : APPLICATION_STATUS_LABELS[event.newStatus]}
                  </span>{' '}
                  <span className="text-muted">· {formatDateTime(event.createdAt)}</span>
                  {event.message ? <span className="block text-muted">{event.message}</span> : null}
                </li>
              ))}
            </ol>
          )}
          <p className="mt-4 text-xs text-muted">
            Reference {loaded.id} · Version {loaded.version} · Created{' '}
            {formatDateTime(loaded.createdAt)}
            {loaded.submittedAt ? ` · Submitted ${formatDateTime(loaded.submittedAt)}` : ''}
          </p>
        </Card>
      ) : null}

      <Dialog
        open={withdrawOpen}
        title="Withdraw this application?"
        description="The application moves to Withdrawn (terminal). To apply again later, create a new application. This cannot be undone."
        onClose={() => setWithdrawOpen(false)}
      >
        <div className="space-y-4">
          <TextField
            label="Reason (optional)"
            value={withdrawReason}
            onChange={(event) => setWithdrawReason(event.target.value)}
            maxLength={500}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setWithdrawOpen(false)}>
              Keep application
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={withdraw.isPending}
              onClick={() => withdraw.mutate()}
            >
              Withdraw application
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
