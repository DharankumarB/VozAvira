import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  DEPARTMENT_STATUSES,
  MEMBERSHIP_ROLES,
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

/** PATCH /hospitals/:hospitalId — hospital admins, own hospital only. */
export const updateHospitalSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    contactEmail: emailSchema.optional(),
    contactPhone: phoneSchema.optional(),
    address: z.string().trim().min(5).max(500).optional(),
    timeZone: z.string().trim().min(1).max(64).optional(),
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

export const createDepartmentSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    description: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();
export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;

export const updateDepartmentSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    status: z.enum(DEPARTMENT_STATUSES).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'No updatable fields provided' });
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;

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
  role: z.enum(MEMBERSHIP_ROLES).optional(),
});

export const adminUsersQuerySchema = paginationQuerySchema.extend({
  status: z.enum(ACCOUNT_STATUSES).optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export const adminHospitalsQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().min(1).max(120).optional(),
});

export const auditLogsQuerySchema = paginationQuerySchema.extend({
  hospitalId: uuidSchema.optional(),
  action: z.string().trim().min(1).max(120).optional(),
});
