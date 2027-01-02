import type {
  AccountStatus,
  AppRole,
  DepartmentStatus,
  DoctorVerificationStatus,
  HospitalStatus,
  MembershipRole,
  MembershipStatus,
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
