import type {
  AccountStatus,
  AppRole,
  DepartmentStatus,
  DoctorVerificationStatus,
  HospitalApplicationStatus,
  HospitalStatus,
  MembershipRole,
  MembershipStatus,
  OrganizationType,
  PlatformRole,
  ThemePreference,
} from './roles.js';
import type { ApiErrorBody } from './errors.js';

export type { ApiErrorBody };

/** Success envelope used by every endpoint. */
export interface ApiSuccessBody<T> {
  data: T;
  meta?: PaginationMeta;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ApiFailureBody {
  error: ApiErrorBody;
}

export type ApiBody<T> = ApiSuccessBody<T> | ApiFailureBody;

export function isApiFailure<T>(body: ApiBody<T>): body is ApiFailureBody {
  return 'error' in body;
}

export interface HospitalMembershipSummary {
  id: string;
  hospitalId: string;
  hospitalName: string;
  hospitalSlug: string;
  hospitalStatus: HospitalStatus;
  role: MembershipRole;
  status: MembershipStatus;
  createdAt: string;
}

export interface DoctorProfileSummary {
  id: string;
  hospitalId: string;
  displayName: string;
  specialization: string | null;
  registrationReference: string | null;
  verificationStatus: DoctorVerificationStatus;
  createdAt: string;
  updatedAt: string;
}

/**
 * The authenticated profile returned by the backend. This is the ONLY source
 * of role/tenant truth for the frontend: the browser never supplies roles,
 * and the server resolves them from the database on every sync/me call.
 */
export interface AuthProfile {
  id: string;
  firebaseUid: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  profileImageUrl: string | null;
  accountStatus: AccountStatus;
  phone: string | null;
  preferredLanguage: string;
  platformRoles: PlatformRole[];
  memberships: HospitalMembershipSummary[];
  doctorProfiles: DoctorProfileSummary[];
  effectiveRoles: AppRole[];
  createdAt: string;
  updatedAt: string;
}

export interface UserPreferences {
  preferredLanguage: string;
  theme: ThemePreference;
  emailNotifications: boolean;
  inAppNotifications: boolean;
  updatedAt: string;
}

export interface HospitalSummary {
  id: string;
  name: string;
  slug: string;
  contactEmail: string;
  contactPhone: string | null;
  address: string | null;
  timeZone: string;
  status: HospitalStatus;
  createdAt: string;
  updatedAt: string;
  /** Present only when the caller is a member (counts are tenant-scoped). */
  membershipCounts?: Partial<Record<MembershipRole, number>>;
  departmentCount?: number;
  // Phase 2.1 additions. Legacy (Phase 1 seeded) hospitals have null values
  // for organization/onboarding fields — never fabricated retroactively.
  organizationType: OrganizationType | null;
  otherTypeDescription: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  stateRegion: string | null;
  postalCode: string | null;
  country: string | null;
  website: string | null;
  /** Applicant-supplied at onboarding; unverified unless a review process verified it. */
  registrationReference: string | null;
  description: string | null;
  /** e.g. APPLICATION (Phase 2.1 provisioning) or LEGACY_SEED. */
  onboardingSource: string | null;
  approvedAt: string | null;
  approvedById: string | null;
  statusChangedAt: string | null;
  /** Optimistic-concurrency version for lifecycle transitions. */
  lifecycleVersion: number;
}

/** Immutable snapshot of an application at one submission (admin review history). */
export interface HospitalApplicationRevisionSummary {
  id: string;
  applicationId: string;
  revisionNumber: number;
  organizationName: string;
  organizationType: OrganizationType;
  otherTypeDescription: string | null;
  contactPersonName: string;
  contactEmail: string;
  contactPhone: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  stateRegion: string;
  postalCode: string;
  country: string;
  timeZone: string;
  website: string | null;
  registrationReference: string | null;
  description: string | null;
  submittedAt: string;
  createdAt: string;
}

/**
 * Applicant-facing application view. Deliberately excludes reviewer identity
 * and internal operational notes (see AdminHospitalApplicationDetail).
 */
export interface HospitalApplicationSummary {
  id: string;
  applicantId: string;
  organizationName: string;
  organizationType: OrganizationType;
  otherTypeDescription: string | null;
  contactPersonName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  stateRegion: string | null;
  postalCode: string | null;
  country: string | null;
  timeZone: string | null;
  website: string | null;
  registrationReference: string | null;
  description: string | null;
  status: HospitalApplicationStatus;
  version: number;
  submittedAt: string | null;
  reviewedAt: string | null;
  createdHospitalId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Applicant-visible history entry (internal notes stripped server-side). */
export interface HospitalApplicationEventSummary {
  id: string;
  applicationId: string;
  previousStatus: HospitalApplicationStatus | null;
  newStatus: HospitalApplicationStatus;
  /** Message shown to the applicant (change request / rejection reasons). */
  message: string | null;
  version: number;
  createdAt: string;
}

export interface HospitalApplicationDetail extends HospitalApplicationSummary {
  events: HospitalApplicationEventSummary[];
}

/** Platform-admin application view: full history incl. internal notes. */
export interface AdminHospitalApplicationEventSummary extends HospitalApplicationEventSummary {
  actorUserId: string | null;
  internalNote: string | null;
  correlationId: string;
}

export interface AdminHospitalApplicationDetail extends HospitalApplicationSummary {
  reviewerId: string | null;
  /** Minimal applicant account info — internal UUID only, never Firebase UID. */
  applicant: {
    id: string;
    email: string;
    fullName: string;
    accountStatus: AccountStatus;
  } | null;
  events: AdminHospitalApplicationEventSummary[];
  revisions: HospitalApplicationRevisionSummary[];
}

export interface HospitalApplicationStats {
  total: number;
  draft: number;
  submitted: number;
  underReview: number;
  changesRequested: number;
  approved: number;
  rejected: number;
  withdrawn: number;
}

export interface ApproveApplicationResult {
  application: HospitalApplicationSummary;
  hospital: HospitalSummary;
  /** True when a repeated/concurrent approval returned the existing hospital. */
  alreadyApproved: boolean;
}

export interface HospitalLifecycleEventSummary {
  id: string;
  hospitalId: string;
  hospitalName?: string;
  previousStatus: HospitalStatus;
  newStatus: HospitalStatus;
  actorUserId: string | null;
  reason: string;
  correlationId: string;
  createdAt: string;
}

export interface StaffMemberSummary {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  role: MembershipRole;
  status: MembershipStatus;
  accountStatus: AccountStatus;
  joinedAt: string;
}

export interface DepartmentSummary {
  id: string;
  hospitalId: string;
  name: string;
  description: string | null;
  status: DepartmentStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformOverview {
  totalHospitals: number;
  activeHospitals: number;
  totalUsers: number;
  activeUsers: number;
  totalMemberships: number;
  totalDepartments: number;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  fullName: string;
  accountStatus: AccountStatus;
  platformRoles: PlatformRole[];
  membershipCount: number;
  createdAt: string;
}

export interface AuditLogSummary {
  id: string;
  actorUserId: string | null;
  hospitalId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  correlationId: string;
  outcome: 'SUCCESS' | 'FAILURE' | 'DENIED';
  createdAt: string;
}

export interface SystemHealth {
  status: 'ok' | 'degraded';
  version: string;
  uptimeSeconds: number;
  database: 'connected' | 'unavailable';
  authProvider: 'firebase' | 'firebase-emulator' | 'unconfigured';
  environment: string;
}
