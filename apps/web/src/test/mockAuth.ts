import { vi, type Mock } from 'vitest';
import type { AuthProfile } from '@vozavira/shared';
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
  provisionMembership: MockFn;
  fetchDepartments: MockFn;
  createDepartment: MockFn;
  updateDepartment: MockFn;
  fetchDoctorProfile: MockFn;
  updateDoctorProfile: MockFn;
  fetchAdminOverview: MockFn;
  fetchAdminHospitals: MockFn;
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
        provisionMembership: fn(),
        fetchDepartments: fn(),
        createDepartment: fn(),
        updateDepartment: fn(),
        fetchDoctorProfile: fn(),
        updateDoctorProfile: fn(),
        fetchAdminOverview: fn(),
        fetchAdminHospitals: fn(),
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

export function resetApiMocks(): void {
  for (const fn of Object.values(mockApi)) fn.mockReset();
  mockApi.fetchMyHospitals.mockResolvedValue([]);
  mockApi.fetchDepartments.mockResolvedValue([]);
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
