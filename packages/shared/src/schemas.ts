import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  DEPARTMENT_STATUSES,
  HOSPITAL_APPLICATION_STATUSES,
  HOSPITAL_LIFECYCLE_STATUSES,
  HOSPITAL_STATUSES,
  INVITABLE_ROLES,
  MEMBERSHIP_ROLES,
  MEMBERSHIP_STATUSES,
  ORGANIZATION_TYPES,
  THEME_PREFERENCES,
} from './roles.js';

/**
 * Shared Zod schemas. `.strict()` objects reject unknown keys, which is the
 * mass-assignment guard: clients sending `role`, `status`, `firebaseUid`,
 * `id`, hospital scope, etc. receive a 400 instead of silently having the
 * field ignored-or-applied depending on the ORM.
 */

export const uuidSchema = z.string().uuid('Expected a UUID');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address')
  .max(254);

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(120, 'Name must be at most 120 characters');

const phoneSchema = z
  .string()
  .trim()
  .regex(/^[+0-9][0-9\s().-]{5,24}$/, 'Enter a valid phone number')
  .max(32);

const languageSchema = z
  .string()
  .trim()
  .regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'Use a language tag such as "en" or "en-IN"')
  .max(16);

/** PATCH /profile — only these fields may ever be self-edited. */
export const updateProfileSchema = z
  .object({
    fullName: fullNameSchema.optional(),
    phone: phoneSchema.nullable().optional(),
    preferredLanguage: languageSchema.optional(),
    profileImageUrl: z.string().url().max(2048).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'No updatable fields provided' });
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const updatePreferencesSchema = z
  .object({
    preferredLanguage: languageSchema.optional(),
    theme: z.enum(THEME_PREFERENCES).optional(),
    emailNotifications: z.boolean().optional(),
    inAppNotifications: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'No updatable fields provided' });
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/**
 * PATCH /hospitals/:hospitalId — hospital admins, own ACTIVE hospital only.
 * Phase 2.1: identity-critical fields (organization type, structured address,
 * registration reference, lifecycle status, approval metadata) are absent by
 * design — strict mode rejects them instead of silently ignoring them.
 */
export const updateHospitalSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    contactEmail: emailSchema.optional(),
    contactPhone: phoneSchema.optional(),
    address: z.string().trim().min(5).max(500).optional(),
    timeZone: z.string().trim().min(1).max(64).optional(),
    website: z.string().trim().url('Enter a valid website URL').max(2048).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'No updatable fields provided' });
export type UpdateHospitalInput = z.infer<typeof updateHospitalSchema>;

/**
 * Doctor professional profile (own record, own hospital). `verificationStatus`
 * is deliberately absent: only a controlled administrative process may verify
 * a doctor — a doctor can never verify themselves.
 */
export const updateDoctorProfileSchema = z
  .object({
    displayName: z.string().trim().min(2).max(200).optional(),
    specialization: z.string().trim().min(1).max(200).nullable().optional(),
    registrationReference: z.string().trim().min(1).max(128).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'No updatable fields provided' });
export type UpdateDoctorProfileInput = z.infer<typeof updateDoctorProfileSchema>;

const departmentCodeSchema = z
  .string()
  .trim()
  .max(20)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9-_]*$/,
    'Code may contain letters, numbers, hyphens and underscores',
  )
  .nullable()
  .optional();

export const createDepartmentSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    code: departmentCodeSchema,
    description: z.string().trim().max(1000).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
  })
  .strict();
export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;

/**
 * Department edit (Phase 2.2). Status is NOT editable here — archiving and
 * restoration are dedicated audited operations with dependency checks.
 * `expectedVersion` is required (optimistic concurrency).
 */
export const updateDepartmentSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    code: departmentCodeSchema,
    description: z.string().trim().max(1000).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
    expectedVersion: z.number().int().positive(),
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.code !== undefined ||
      value.description !== undefined ||
      value.location !== undefined,
    { message: 'No updatable fields provided' },
  );
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;

export const departmentQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().min(1).max(120).optional(),
  status: z.enum(DEPARTMENT_STATUSES).optional(),
});
export type DepartmentQuery = z.infer<typeof departmentQuerySchema>;

export const departmentArchiveSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    reason: z.string().trim().min(10).max(500).optional(),
  })
  .strict();
export type DepartmentArchiveInput = z.infer<typeof departmentArchiveSchema>;

export const departmentRestoreSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    reason: z.string().trim().min(10).max(500).optional(),
  })
  .strict();
export type DepartmentRestoreInput = z.infer<typeof departmentRestoreSchema>;

/**
 * Controlled staff provisioning (platform admin or the hospital's own
 * hospital-admin only — enforced server-side). Identity is bound by the
 * already-registered user's email; unknown emails are rejected, never
 * auto-registered with a guessable password.
 */
export const provisionMembershipSchema = z
  .object({
    email: emailSchema,
    role: z.enum(MEMBERSHIP_ROLES),
  })
  .strict();
export type ProvisionMembershipInput = z.infer<typeof provisionMembershipSchema>;

export const hospitalStaffQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().min(1).max(120).optional(),
  role: z.enum(MEMBERSHIP_ROLES).optional(),
  status: z.enum(MEMBERSHIP_STATUSES).optional(),
  departmentId: uuidSchema.optional(),
});
export type HospitalStaffQuery = z.infer<typeof hospitalStaffQuerySchema>;

export const adminUsersQuerySchema = paginationQuerySchema.extend({
  status: z.enum(ACCOUNT_STATUSES).optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export const adminHospitalsQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().min(1).max(120).optional(),
  status: z.enum(HOSPITAL_STATUSES).optional(),
  organizationType: z.enum(ORGANIZATION_TYPES).optional(),
});

export const auditLogsQuerySchema = paginationQuerySchema.extend({
  hospitalId: uuidSchema.optional(),
  action: z.string().trim().min(1).max(120).optional(),
});

// ---------------------------------------------------------------------------
// Phase 2.1 — hospital onboarding application schemas.
// Drafts may be partial (multi-step form saves progress); submission enforces
// completeness server-side. Review metadata (status, reviewer, hospital link)
// is never accepted from clients — strict mode rejects it (mass-assignment).
// ---------------------------------------------------------------------------

export const organizationTypeSchema = z.enum(ORGANIZATION_TYPES);

/** IANA time-zone validation via Intl (available in browsers and Node >= 18). */
export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const timeZoneSchema = z
  .string()
  .trim()
  .min(1, 'Select a time zone')
  .max(64)
  .refine(isValidTimeZone, 'Select a valid IANA time zone (for example Asia/Kolkata)');

const organizationNameSchema = z.string().trim().min(2).max(200);
const otherTypeDescriptionSchema = z.string().trim().min(3).max(200);
const contactPersonNameSchema = z.string().trim().min(2).max(120);
const addressLine1Schema = z.string().trim().min(5).max(300);
const addressLine2Schema = z.string().trim().min(1).max(300).nullable();
const citySchema = z.string().trim().min(1).max(120);
const stateRegionSchema = z.string().trim().min(1).max(120);
const postalCodeSchema = z.string().trim().min(3).max(20);
const countrySchema = z.string().trim().min(2).max(120);
const websiteSchema = z.string().trim().url('Enter a valid website URL').max(2048).nullable();
const registrationReferenceSchema = z.string().trim().min(1).max(128).nullable();
const applicationDescriptionSchema = z.string().trim().max(2000).nullable();

/** Fields required on every complete submission (checked again at submit). */
export const hospitalApplicationRequiredFields = [
  'organizationName',
  'organizationType',
  'contactPersonName',
  'contactEmail',
  'contactPhone',
  'addressLine1',
  'city',
  'stateRegion',
  'postalCode',
  'country',
  'timeZone',
] as const;

/** POST /hospital-applications — creates a DRAFT; only step-1 fields required. */
export const createHospitalApplicationSchema = z
  .object({
    organizationName: organizationNameSchema,
    organizationType: organizationTypeSchema,
    otherTypeDescription: otherTypeDescriptionSchema.optional(),
    contactPersonName: contactPersonNameSchema.optional(),
    contactEmail: emailSchema.optional(),
    contactPhone: phoneSchema.optional(),
    addressLine1: addressLine1Schema.optional(),
    addressLine2: addressLine2Schema.optional(),
    city: citySchema.optional(),
    stateRegion: stateRegionSchema.optional(),
    postalCode: postalCodeSchema.optional(),
    country: countrySchema.optional(),
    timeZone: timeZoneSchema.optional(),
    website: websiteSchema.optional(),
    registrationReference: registrationReferenceSchema.optional(),
    description: applicationDescriptionSchema.optional(),
  })
  .strict()
  .refine(
    (value) => value.organizationType !== 'OTHER' || value.otherTypeDescription !== undefined,
    {
      message: 'Describe the organization type when "Other" is selected',
      path: ['otherTypeDescription'],
    },
  );
export type CreateHospitalApplicationInput = z.infer<typeof createHospitalApplicationSchema>;

/** PATCH /hospital-applications/:id — optimistic concurrency via expectedVersion. */
export const updateHospitalApplicationSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    organizationName: organizationNameSchema.optional(),
    organizationType: organizationTypeSchema.optional(),
    otherTypeDescription: otherTypeDescriptionSchema.nullable().optional(),
    contactPersonName: contactPersonNameSchema.optional(),
    contactEmail: emailSchema.optional(),
    contactPhone: phoneSchema.optional(),
    addressLine1: addressLine1Schema.optional(),
    addressLine2: addressLine2Schema.optional(),
    city: citySchema.optional(),
    stateRegion: stateRegionSchema.optional(),
    postalCode: postalCodeSchema.optional(),
    country: countrySchema.optional(),
    timeZone: timeZoneSchema.optional(),
    website: websiteSchema.optional(),
    registrationReference: registrationReferenceSchema.optional(),
    description: applicationDescriptionSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 1, {
    message: 'No updatable fields provided',
  });
export type UpdateHospitalApplicationInput = z.infer<typeof updateHospitalApplicationSchema>;

export const submitHospitalApplicationSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    confirmAuthority: z.literal(true, {
      message: 'Confirm you are authorized to submit this application',
    }),
    acknowledgePrivacy: z.literal(true, {
      message: 'Acknowledge the privacy notice to submit',
    }),
  })
  .strict();
export type SubmitHospitalApplicationInput = z.infer<typeof submitHospitalApplicationSchema>;

export const withdrawHospitalApplicationSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();
export type WithdrawHospitalApplicationInput = z.infer<typeof withdrawHospitalApplicationSchema>;

export const expectedVersionSchema = z
  .object({ expectedVersion: z.number().int().min(1) })
  .strict();

const reviewMessageSchema = z
  .string()
  .trim()
  .min(10, 'Write at least 10 characters so the applicant understands what is needed')
  .max(2000);
const internalNoteSchema = z.string().trim().max(2000).optional();

export const beginReviewApplicationSchema = expectedVersionSchema;

export const requestChangesSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    message: reviewMessageSchema,
    internalNote: internalNoteSchema,
  })
  .strict();
export type RequestChangesInput = z.infer<typeof requestChangesSchema>;

export const approveApplicationSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    internalNote: internalNoteSchema,
  })
  .strict();
export type ApproveApplicationInput = z.infer<typeof approveApplicationSchema>;

export const rejectApplicationSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    reason: reviewMessageSchema,
    internalNote: internalNoteSchema,
  })
  .strict();
export type RejectApplicationInput = z.infer<typeof rejectApplicationSchema>;

/** POST /admin/hospitals/:hospitalId/lifecycle/transition */
export const hospitalLifecycleTransitionSchema = z
  .object({
    targetStatus: z.enum(HOSPITAL_LIFECYCLE_STATUSES),
    reason: reviewMessageSchema,
    expectedVersion: z.number().int().min(1),
  })
  .strict();
export type HospitalLifecycleTransitionInput = z.infer<typeof hospitalLifecycleTransitionSchema>;

export const adminHospitalApplicationsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(HOSPITAL_APPLICATION_STATUSES).optional(),
  organizationType: organizationTypeSchema.optional(),
  search: z.string().trim().min(1).max(120).optional(),
  submittedFrom: z.string().datetime({ offset: true }).optional(),
  submittedTo: z.string().datetime({ offset: true }).optional(),
});
export type AdminHospitalApplicationsQuery = z.infer<typeof adminHospitalApplicationsQuerySchema>;

export const lifecycleEventsQuerySchema = paginationQuerySchema;
export type LifecycleEventsQuery = z.infer<typeof lifecycleEventsQuerySchema>;

// ---------------------------------------------------------------------------
// Phase 2.2 — department assignments, staff invitations & membership lifecycle.
// Invitation tokens travel ONLY in the URL fragment to the dedicated
// frontend page and then in this POST body; the server stores SHA-256
// digests only. Identity fields (email/uid/role/status) are never accepted
// from invitee requests — acceptance binds to the server-verified identity.
// ---------------------------------------------------------------------------

const invitationTokenSchema = z
  .string()
  .min(40)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, 'Malformed invitation token');

export const createStaffInvitationSchema = z
  .object({
    email: emailSchema,
    role: z.enum(INVITABLE_ROLES),
    departmentIds: z.array(uuidSchema).max(20).default([]),
  })
  .strict();
export type CreateStaffInvitationInput = z.infer<typeof createStaffInvitationSchema>;

export const staffInvitationPreviewSchema = z
  .object({
    token: invitationTokenSchema,
  })
  .strict();
export type StaffInvitationPreviewInput = z.infer<typeof staffInvitationPreviewSchema>;

export const acceptStaffInvitationSchema = z
  .object({
    token: invitationTokenSchema,
  })
  .strict();
export type AcceptStaffInvitationInput = z.infer<typeof acceptStaffInvitationSchema>;

export const declineStaffInvitationSchema = z
  .object({
    token: invitationTokenSchema,
  })
  .strict();
export type DeclineStaffInvitationInput = z.infer<typeof declineStaffInvitationSchema>;

export const rotateStaffInvitationSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
  })
  .strict();
export type RotateStaffInvitationInput = z.infer<typeof rotateStaffInvitationSchema>;

export const revokeStaffInvitationSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    reason: z.string().trim().min(10).max(500),
  })
  .strict();
export type RevokeStaffInvitationInput = z.infer<typeof revokeStaffInvitationSchema>;

export const staffInvitationsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED']).optional(),
  search: z.string().trim().min(1).max(120).optional(),
});
export type StaffInvitationsQuery = z.infer<typeof staffInvitationsQuerySchema>;

export const membershipTransitionSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    reason: z.string().trim().min(10).max(500),
  })
  .strict();
export type MembershipTransitionInput = z.infer<typeof membershipTransitionSchema>;

export const assignDepartmentsSchema = z
  .object({
    departmentIds: z.array(uuidSchema).max(20),
    expectedVersion: z.number().int().positive(),
  })
  .strict();
export type AssignDepartmentsInput = z.infer<typeof assignDepartmentsSchema>;
