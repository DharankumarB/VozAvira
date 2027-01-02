import { vi, type Mock } from 'vitest';
import type {
  AdminHospitalApplicationDetail,
  AuthProfile,
  HospitalApplicationSummary,
  HospitalLifecycleEventSummary,
  HospitalSummary,
} from '@vozavira/shared';
import type { AuthUserLike } from '@/lib/firebase';

/**
 * Shared mutable mock state for the '@/lib/firebase' module mock.
 * Uses a lazy globalThis registry instead of vi.hoisted exports, which
 * Vitest forbids in helper modules imported by mock factories.
 */
/** Loose callable mock: accepts any arguments and resolves to anything.
 * Vitest 5's untyped `vi.fn()` returns Mock<Procedure | Constructable>,
 * which is not directly callable, so mocks carry an explicit signature. */
type MockFn = Mock<(...args: never[]) => Promise<unknown>>;

export interface ApiMockFns {
  syncProfile: MockFn;
  fetchMe: MockFn;
  fetchProfile: MockFn;
  updateProfile: MockFn;
  fetchPreferences: MockFn;
  updatePreferences: MockFn;
  fetchMyHospitals: MockFn;
  fetchHospital: MockFn;
  updateHospital: MockFn;
  fetchStaff: MockFn;
  fetchStaffMember: MockFn;
  fetchStaffSummary: MockFn;
  fetchOwnMembership: MockFn;
  assignStaffDepartments: MockFn;
  suspendStaffMember: MockFn;
  reactivateStaffMember: MockFn;
  revokeStaffMember: MockFn;
  fetchStaffHistory: MockFn;
  provisionMembership: MockFn;
  fetchDepartments: MockFn;
  fetchDepartment: MockFn;
  createDepartment: MockFn;
  updateDepartment: MockFn;
  archiveDepartment: MockFn;
  restoreDepartment: MockFn;
  fetchDepartmentHistory: MockFn;
  fetchStaffInvitations: MockFn;
  createStaffInvitation: MockFn;
  fetchStaffInvitation: MockFn;
  rotateStaffInvitation: MockFn;
  revokeStaffInvitation: MockFn;
  fetchStaffInvitationHistory: MockFn;
  previewStaffInvitation: MockFn;
  acceptStaffInvitation: MockFn;
  declineStaffInvitation: MockFn;
  fetchDoctorProfile: MockFn;
  updateDoctorProfile: MockFn;
  fetchAdminOverview: MockFn;
  fetchAdminHospitals: MockFn;
  createHospitalApplication: MockFn;
  fetchMyHospitalApplications: MockFn;
  fetchHospitalApplication: MockFn;
  updateHospitalApplication: MockFn;
  submitHospitalApplication: MockFn;
  withdrawHospitalApplication: MockFn;
  fetchAdminHospitalApplications: MockFn;
  fetchAdminHospitalApplicationStats: MockFn;
  fetchAdminHospitalApplication: MockFn;
  beginApplicationReview: MockFn;
  requestApplicationChanges: MockFn;
  approveHospitalApplication: MockFn;
  rejectHospitalApplication: MockFn;
  fetchAdminHospital: MockFn;
  fetchHospitalLifecycle: MockFn;
  transitionHospitalLifecycle: MockFn;
  fetchAllLifecycleEvents: MockFn;
  fetchAdminUsers: MockFn;
  fetchAdminAuditLogs: MockFn;
  fetchSystemHealth: MockFn;
}

interface MockRegistry {
  currentUser: AuthUserLike | null;
  signInWithEmail: Mock<(email: string, password: string) => Promise<AuthUserLike>>;
  registerWithEmail: Mock<(email: string, password: string, name: string) => Promise<AuthUserLike>>;
  signInWithGoogle: Mock<() => Promise<AuthUserLike>>;
  signOutCurrentUser: Mock<() => Promise<void>>;
  sendPasswordReset: Mock<(email: string) => Promise<void>>;
  sendVerificationEmail: Mock<() => Promise<void>>;
  api: ApiMockFns;
}

function registry(): MockRegistry {
  const g = globalThis as unknown as { __vozaviraMocks?: MockRegistry };
  if (!g.__vozaviraMocks) {
    const fn = (): MockFn => vi.fn<(...args: never[]) => Promise<unknown>>();
    g.__vozaviraMocks = {
      currentUser: null,
      signInWithEmail: vi.fn<(email: string, password: string) => Promise<AuthUserLike>>(),
      registerWithEmail:
        vi.fn<(email: string, password: string, name: string) => Promise<AuthUserLike>>(),
      signInWithGoogle: vi.fn<() => Promise<AuthUserLike>>(),
      signOutCurrentUser: vi.fn<() => Promise<void>>(),
      sendPasswordReset: vi.fn<(email: string) => Promise<void>>(),
      sendVerificationEmail: vi.fn<() => Promise<void>>(),
      api: {
        syncProfile: fn(),
        fetchMe: fn(),
        fetchProfile: fn(),
        updateProfile: fn(),
        fetchPreferences: fn(),
        updatePreferences: fn(),
        fetchMyHospitals: fn(),
        fetchHospital: fn(),
        updateHospital: fn(),
        fetchStaff: fn(),
        fetchStaffMember: fn(),
        fetchStaffSummary: fn(),
        fetchOwnMembership: fn(),
        assignStaffDepartments: fn(),
        suspendStaffMember: fn(),
        reactivateStaffMember: fn(),
        revokeStaffMember: fn(),
        fetchStaffHistory: fn(),
        provisionMembership: fn(),
        fetchDepartments: fn(),
        fetchDepartment: fn(),
        createDepartment: fn(),
        updateDepartment: fn(),
        archiveDepartment: fn(),
        restoreDepartment: fn(),
        fetchDepartmentHistory: fn(),
        fetchStaffInvitations: fn(),
        createStaffInvitation: fn(),
        fetchStaffInvitation: fn(),
        rotateStaffInvitation: fn(),
        revokeStaffInvitation: fn(),
        fetchStaffInvitationHistory: fn(),
        previewStaffInvitation: fn(),
        acceptStaffInvitation: fn(),
        declineStaffInvitation: fn(),
        fetchDoctorProfile: fn(),
        updateDoctorProfile: fn(),
        fetchAdminOverview: fn(),
        fetchAdminHospitals: fn(),
        createHospitalApplication: fn(),
        fetchMyHospitalApplications: fn(),
        fetchHospitalApplication: fn(),
        updateHospitalApplication: fn(),
        submitHospitalApplication: fn(),
        withdrawHospitalApplication: fn(),
        fetchAdminHospitalApplications: fn(),
        fetchAdminHospitalApplicationStats: fn(),
        fetchAdminHospitalApplication: fn(),
        beginApplicationReview: fn(),
        requestApplicationChanges: fn(),
        approveHospitalApplication: fn(),
        rejectHospitalApplication: fn(),
        fetchAdminHospital: fn(),
        fetchHospitalLifecycle: fn(),
        transitionHospitalLifecycle: fn(),
        fetchAllLifecycleEvents: fn(),
        fetchAdminUsers: fn(),
        fetchAdminAuditLogs: fn(),
        fetchSystemHealth: fn(),
      },
    };
  }
  return g.__vozaviraMocks;
}

export const mockAuthState = registry();
export const mockApi = registry().api;

export function mockFirebaseModule() {
  return {
    isFirebaseConfigured: true,
    subscribeToAuthChanges: (callback: (user: AuthUserLike | null) => void) => {
      callback(mockAuthState.currentUser);
      return () => undefined;
    },
    signInWithEmail: (email: string, password: string) =>
      mockAuthState.signInWithEmail(email, password),
    registerWithEmail: (email: string, password: string, name: string) =>
      mockAuthState.registerWithEmail(email, password, name),
    signInWithGoogle: () => mockAuthState.signInWithGoogle(),
    signOutCurrentUser: () => mockAuthState.signOutCurrentUser(),
    sendPasswordReset: (email: string) => mockAuthState.sendPasswordReset(email),
    sendVerificationEmail: () => mockAuthState.sendVerificationEmail(),
    reloadCurrentUser: async () => mockAuthState.currentUser,
    getCurrentUserIdToken: async () => 'test-id-token',
    onSignOutReset: () => undefined,
    UnconfiguredAuthError: class UnconfiguredAuthError extends Error {
      readonly code = 'auth/unconfigured';
    },
  };
}

export function mockApiModule() {
  return mockApi;
}

const emptyList = { items: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } };
const emptyStats = {
  total: 0,
  draft: 0,
  submitted: 0,
  underReview: 0,
  changesRequested: 0,
  approved: 0,
  rejected: 0,
  withdrawn: 0,
};

export function resetApiMocks(): void {
  for (const fn of Object.values(mockApi)) fn.mockReset();
  mockApi.fetchMyHospitals.mockResolvedValue([]);
  mockApi.fetchDepartments.mockResolvedValue(emptyList);
  mockApi.fetchMyHospitalApplications.mockResolvedValue(emptyList);
  mockApi.fetchAdminHospitalApplications.mockResolvedValue(emptyList);
  mockApi.fetchAdminHospitalApplicationStats.mockResolvedValue(emptyStats);
  mockApi.fetchHospitalLifecycle.mockResolvedValue(emptyList);
  mockApi.fetchAllLifecycleEvents.mockResolvedValue(emptyList);
  mockApi.fetchAdminHospitals.mockResolvedValue(emptyList);
}

export function makeProfile(overrides: Partial<AuthProfile> = {}): AuthProfile {
  return {
    id: 'user-1',
    firebaseUid: 'uid-1',
    email: 'pat@test.io',
    emailVerified: true,
    fullName: 'Pat Example',
    profileImageUrl: null,
    accountStatus: 'ACTIVE',
    phone: null,
    preferredLanguage: 'en',
    platformRoles: [],
    memberships: [],
    doctorProfiles: [],
    effectiveRoles: ['PATIENT'],
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export function fakeAuthUser(overrides: Partial<AuthUserLike> = {}): AuthUserLike {
  return {
    uid: 'uid-1',
    email: 'pat@test.io',
    displayName: 'Pat Example',
    photoURL: null,
    emailVerified: true,
    ...overrides,
  };
}

export function makeApplicationSummary(
  overrides: Partial<HospitalApplicationSummary> = {},
): HospitalApplicationSummary {
  return {
    id: 'app-1',
    applicantId: 'user-1',
    organizationName: 'Test Hospital Alpha',
    organizationType: 'GENERAL_HOSPITAL',
    otherTypeDescription: null,
    contactPersonName: 'Pat Example',
    contactEmail: 'contact@alpha.example',
    contactPhone: '+91 90000 11111',
    addressLine1: '1 Alpha Street',
    addressLine2: null,
    city: 'Chennai',
    stateRegion: 'Tamil Nadu',
    postalCode: '600001',
    country: 'India',
    timeZone: 'Asia/Kolkata',
    website: null,
    registrationReference: 'TN-REG-ALPHA-1',
    description: null,
    status: 'DRAFT',
    version: 1,
    submittedAt: null,
    reviewedAt: null,
    createdHospitalId: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export function makeAdminApplicationDetail(
  overrides: Partial<AdminHospitalApplicationDetail> = {},
): AdminHospitalApplicationDetail {
  const { events, revisions, applicant, reviewerId, ...summaryOverrides } = overrides;
  return {
    ...makeApplicationSummary(summaryOverrides),
    reviewerId: reviewerId ?? null,
    applicant: applicant ?? {
      id: 'user-1',
      email: 'pat@test.io',
      fullName: 'Pat Example',
      accountStatus: 'ACTIVE',
    },
    events: events ?? [],
    revisions: revisions ?? [],
  };
}

export function makeHospitalSummary(overrides: Partial<HospitalSummary> = {}): HospitalSummary {
  return {
    id: 'hosp-1',
    name: 'Test Hospital Alpha',
    slug: 'test-hospital-alpha',
    contactEmail: 'contact@alpha.example',
    contactPhone: '+91 90000 11111',
    address: '1 Alpha Street, Chennai',
    timeZone: 'Asia/Kolkata',
    status: 'ACTIVE',
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    organizationType: 'GENERAL_HOSPITAL',
    otherTypeDescription: null,
    addressLine1: '1 Alpha Street',
    addressLine2: null,
    city: 'Chennai',
    stateRegion: 'Tamil Nadu',
    postalCode: '600001',
    country: 'India',
    website: null,
    registrationReference: 'TN-REG-ALPHA-1',
    description: null,
    onboardingSource: 'APPLICATION',
    approvedAt: '2027-01-01T00:00:00.000Z',
    approvedById: 'user-admin-1',
    statusChangedAt: null,
    lifecycleVersion: 1,
    ...overrides,
  };
}

export function makeLifecycleEvent(
  overrides: Partial<HospitalLifecycleEventSummary> = {},
): HospitalLifecycleEventSummary {
  return {
    id: 'lc-1',
    hospitalId: 'hosp-1',
    previousStatus: 'ACTIVE',
    newStatus: 'SUSPENDED',
    actorUserId: 'user-admin-1',
    reason: 'Suspended pending document checks.',
    correlationId: 'corr-1',
    createdAt: '2027-01-02T00:00:00.000Z',
    ...overrides,
  };
}
