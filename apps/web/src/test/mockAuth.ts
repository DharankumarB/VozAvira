import { vi } from 'vitest';
import type { AuthProfile } from '@vozavira/shared';
import type { AuthUserLike } from '@/lib/firebase';

/**
 * Shared mutable mock state for the '@/lib/firebase' module mock.
 * Uses a lazy globalThis registry instead of vi.hoisted exports, which
 * Vitest forbids in helper modules imported by mock factories.
 */
type MockFn = ReturnType<typeof vi.fn>;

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
  signInWithEmail: ReturnType<typeof vi.fn>;
  registerWithEmail: ReturnType<typeof vi.fn>;
  signInWithGoogle: ReturnType<typeof vi.fn>;
  signOutCurrentUser: ReturnType<typeof vi.fn>;
  sendPasswordReset: ReturnType<typeof vi.fn>;
  sendVerificationEmail: ReturnType<typeof vi.fn>;
  api: ApiMockFns;
}

function registry(): MockRegistry {
  const g = globalThis as unknown as { __vozaviraMocks?: MockRegistry };
  if (!g.__vozaviraMocks) {
    const fn = () => vi.fn();
    g.__vozaviraMocks = {
      currentUser: null,
      signInWithEmail: fn(),
      registerWithEmail: fn(),
      signInWithGoogle: fn(),
      signOutCurrentUser: fn(),
      sendPasswordReset: fn(),
      sendVerificationEmail: fn(),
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
    signInWithEmail: (email: string, password: string) => mockAuthState.signInWithEmail(email, password),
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
