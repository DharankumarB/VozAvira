import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import type { AuthProfile } from '@vozavira/shared';
import {
  fakeAuthUser,
  makeProfile,
  mockApi,
  mockApiModule,
  mockAuthState,
  mockFirebaseModule,
  resetApiMocks,
} from '@/test/mockAuth';
import { renderWithProviders } from '@/test/renderWithProviders';
import { DoctorOverviewPage } from './DoctorOverviewPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

type Membership = AuthProfile['memberships'][number];

function membership(overrides: Partial<Membership> = {}): Membership {
  return {
    id: 'm-doc',
    hospitalId: 'hosp-1',
    hospitalName: 'City General',
    hospitalSlug: 'city-general',
    hospitalStatus: 'ACTIVE',
    role: 'DOCTOR',
    status: 'ACTIVE',
    createdAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function mockDoctorProfile(memberships: Membership[]) {
  mockApi.syncProfile.mockResolvedValue(
    makeProfile({
      fullName: 'Dr Example',
      effectiveRoles: ['PATIENT', 'DOCTOR'],
      memberships,
    }),
  );
}

describe('DoctorOverviewPage restricted workspace (Phase 2.2.1 §6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockAuthState.currentUser = fakeAuthUser();
    mockApi.fetchPreferences.mockResolvedValue({
      preferredLanguage: 'en',
      theme: 'SYSTEM',
      emailNotifications: true,
      inAppNotifications: true,
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
  });

  it('suspended doctor sees only the minimal restricted display — no profile data fetched or shown', async () => {
    mockDoctorProfile([membership({ status: 'SUSPENDED' })]);
    mockApi.fetchOwnMembership.mockRejectedValue(
      Object.assign(new Error('Membership is not active'), { code: 'MEMBERSHIP_INACTIVE' }),
    );

    renderWithProviders(<DoctorOverviewPage />);

    expect(await screen.findByText('Your membership is suspended')).toBeTruthy();
    expect(screen.getByText(/is suspended, so this workspace is unavailable/)).toBeTruthy();
    // Minimal display only: hospital name appears, protected workspace
    // content (professional profile card, department assignments) does not.
    expect(screen.queryByText('Professional profile')).toBeNull();
    expect(screen.queryByText('Cardiology')).toBeNull();
    expect(mockApi.fetchDoctorProfile).not.toHaveBeenCalled();
  });

  it('revoked doctor sees the revoked restricted display', async () => {
    mockDoctorProfile([membership({ status: 'REVOKED' })]);

    renderWithProviders(<DoctorOverviewPage />);

    expect(await screen.findByText('Your membership was revoked')).toBeTruthy();
    expect(screen.getByText(/cannot be restored through a new invitation/)).toBeTruthy();
    expect(screen.queryByText('Professional profile')).toBeNull();
    expect(mockApi.fetchDoctorProfile).not.toHaveBeenCalled();
  });

  it('active doctor membership renders the workspace normally (control)', async () => {
    mockDoctorProfile([membership({ status: 'ACTIVE' })]);
    mockApi.fetchDoctorProfile.mockResolvedValue({
      id: 'dp-1',
      userId: 'u-doc',
      hospitalId: 'hosp-1',
      displayName: 'Dr Example',
      specialization: 'Cardiology',
      verificationStatus: 'UNVERIFIED',
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
    mockApi.fetchOwnMembership.mockResolvedValue({
      membershipId: 'm-doc',
      hospitalId: 'hosp-1',
      hospitalName: 'City General',
      role: 'DOCTOR',
      status: 'ACTIVE',
      departments: [{ id: 'dept-1', name: 'Cardiology', status: 'ACTIVE' }],
      verificationStatus: 'UNVERIFIED',
      lifecycleVersion: 1,
    });

    renderWithProviders(<DoctorOverviewPage />);

    expect(await screen.findByText('Professional profile')).toBeTruthy();
    expect(screen.queryByText('Your membership is suspended')).toBeNull();
    expect(screen.queryByText('Your membership was revoked')).toBeNull();
  });
});
