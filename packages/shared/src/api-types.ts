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
  StaffInvitationStatus,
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

export interface StaffDepartmentRef {
  id: string;
  name: string;
  status: DepartmentStatus;
}

export interface StaffMemberSummary {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  role: MembershipRole;
  status: MembershipStatus;
  accountStatus: AccountStatus;
  /** Phase 2.2 department assignments (belong to THIS membership/hospital). */
  departments: StaffDepartmentRef[];
  /** Doctors only; null for other roles. Membership ≠ verification. */
  verificationStatus: DoctorVerificationStatus | null;
  lifecycleVersion: number;
  suspendedAt: string | null;
  revokedAt: string | null;
  joinedAt: string;
}

/** Phase 2.2 invitation view. Never carries token material or digests. */
export interface StaffInvitationSummary {
  id: string;
  hospitalId: string;
  invitedEmail: string;
  role: MembershipRole;
  status: StaffInvitationStatus;
  departmentIds: string[];
  departments: StaffDepartmentRef[];
  expiresAt: string;
  version: number;
  tokenVersion: number;
  invitedById: string;
  acceptedById: string | null;
  acceptedMembershipId: string | null;
  acceptedAt: string | null;
  declinedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One-time creation/rotation result: the ONLY response carrying a raw token (as a path fragment). */
export interface StaffInvitationLinkResult {
  invitation: StaffInvitationSummary;
  /** Relative path for the browser, e.g. /staff/invitation#token=… — prepend the app origin. */
  invitationPath: string;
}

/** Minimal invitee preview (POST-only; never creates anything). */
export interface StaffInvitationPreview {
  hospitalName: string;
  invitedRole: MembershipRole;
  departments: Array<{ id: string; name: string }>;
  expiresAt: string;
}

export interface AcceptInvitationResult {
  membershipId: string;
  hospitalId: string;
  role: MembershipRole;
  status: MembershipStatus;
}

export interface StaffSummaryCounts {
  activeDepartments: number;
  archivedDepartments: number;
  activeDoctors: number;
  activeReceptionists: number;
  suspendedStaff: number;
  pendingInvitations: number;
}

export interface OwnMembershipSummary {
  membershipId: string;
  hospitalId: string;
  hospitalName: string;
  role: MembershipRole;
  status: MembershipStatus;
  lifecycleVersion: number;
  departments: StaffDepartmentRef[];
  /** Doctors only; UNVERIFIED is the honest default, never auto-verified. */
  verificationStatus: DoctorVerificationStatus | null;
}

export interface DepartmentSummary {
  id: string;
  hospitalId: string;
  name: string;
  code: string | null;
  description: string | null;
  location: string | null;
  status: DepartmentStatus;
  version: number;
  createdById: string | null;
  archivedAt: string | null;
  archivedById: string | null;
  /** Assignments held by ACTIVE/SUSPENDED memberships (archive-guard relevant). */
  staffCount: number;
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
  previousState: string | null;
  newState: string | null;
  reason: string | null;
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
