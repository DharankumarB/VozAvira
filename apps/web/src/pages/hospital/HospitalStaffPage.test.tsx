import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { StaffMemberSummary } from '@vozavira/shared';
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
import { HospitalStaffDetailPage, HospitalStaffDirectoryPage } from './HospitalStaffPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

function makeStaff(overrides: Partial<StaffMemberSummary> = {}): StaffMemberSummary {
  return {
    membershipId: 'm-doc',
    userId: 'u-doc',
    email: 'doc@city.example',
    fullName: 'Dr Example',
    role: 'DOCTOR',
    status: 'ACTIVE',
    accountStatus: 'ACTIVE',
    departments: [{ id: 'dept-1', name: 'Cardiology', status: 'ACTIVE' }],
    verificationStatus: 'UNVERIFIED',
    lifecycleVersion: 2,
    suspendedAt: null,
    revokedAt: null,
    joinedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function mockAdminProfile() {
  mockApi.syncProfile.mockResolvedValue(
    makeProfile({
      effectiveRoles: ['PATIENT', 'HOSPITAL_ADMIN'],
      memberships: [
        {
          id: 'm-admin',
          hospitalId: 'hosp-1',
          hospitalName: 'City General',
          hospitalSlug: 'city-general',
          hospitalStatus: 'ACTIVE',
          role: 'HOSPITAL_ADMIN',
          status: 'ACTIVE',
          createdAt: '2027-01-01T00:00:00.000Z',
        },
      ],
    }),
  );
}

describe('HospitalStaffPage (Phase 2.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockAuthState.currentUser = fakeAuthUser();
    mockAdminProfile();
    mockApi.fetchPreferences.mockResolvedValue({
      preferredLanguage: 'en',
      theme: 'SYSTEM',
      emailNotifications: true,
      inAppNotifications: true,
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
  });

  it('directory renders staff with departments, verification and no identity internals', async () => {
    mockApi.fetchStaff.mockResolvedValue({
      items: [makeStaff()],
      meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });
    mockApi.fetchDepartments.mockResolvedValue({
      items: [],
      meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 },
    });

    renderWithProviders(<HospitalStaffDirectoryPage />, '/hospital/staff');

    expect(await screen.findByText('Dr Example')).toBeInTheDocument();
    expect(screen.getByText(/doc@city\.example/)).toBeInTheDocument();
    expect(screen.getByText('Cardiology')).toBeInTheDocument();
    expect(screen.getByText(/UNVERIFIED/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('uid-doc-legacy');
    expect(document.body.textContent).not.toContain('firebaseUid');
  });

  it('detail: suspend requires a 10+ char reason and confirmation, then sends expectedVersion', async () => {
    const user = userEvent.setup();
    mockApi.fetchStaffMember.mockResolvedValue(makeStaff());
    mockApi.fetchStaffHistory.mockResolvedValue({
      items: [],
      meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });
    mockApi.fetchStaffInvitations.mockResolvedValue({
      items: [],
      meta: { page: 1, pageSize: 10, total: 0, totalPages: 0 },
    });
    mockApi.suspendStaffMember.mockResolvedValue(makeStaff({ status: 'SUSPENDED' }));

    renderWithProviders(
      <Routes>
        <Route path="/hospital/staff/:membershipId" element={<HospitalStaffDetailPage />} />
      </Routes>,
      '/hospital/staff/m-doc',
    );

    await user.click(await screen.findByRole('button', { name: /suspend membership/i }));

    const reason = await screen.findByLabelText(/reason \(recorded in audit history\)/i);
    await user.type(reason, 'short');
    // Confirm button stays disabled until reason + checkbox are satisfied.
    expect(screen.getByRole('button', { name: /confirm suspension/i })).toBeDisabled();

    await user.clear(reason);
    await user.type(reason, 'Under review for credential documentation gaps.');
    await user.click(screen.getByLabelText(/i understand/i));
    await user.click(screen.getByRole('button', { name: /confirm suspension/i }));

    await waitFor(() => expect(mockApi.suspendStaffMember).toHaveBeenCalledTimes(1));
    expect(mockApi.suspendStaffMember).toHaveBeenCalledWith('hosp-1', 'm-doc', {
      expectedVersion: 2,
      reason: 'Under review for credential documentation gaps.',
    });
  });

  it('detail: administrator memberships expose no lifecycle actions', async () => {
    mockApi.fetchStaffMember.mockResolvedValue(
      makeStaff({ role: 'HOSPITAL_ADMIN', membershipId: 'm-admin-2', verificationStatus: null }),
    );
    mockApi.fetchStaffHistory.mockResolvedValue({
      items: [],
      meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });
    mockApi.fetchStaffInvitations.mockResolvedValue({
      items: [],
      meta: { page: 1, pageSize: 10, total: 0, totalPages: 0 },
    });

    renderWithProviders(
      <Routes>
        <Route path="/hospital/staff/:membershipId" element={<HospitalStaffDetailPage />} />
      </Routes>,
      '/hospital/staff/m-admin-2',
    );

    expect(
      await screen.findByText(/administrator memberships cannot be suspended/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /suspend membership/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /revoke membership/i })).not.toBeInTheDocument();
  });
});
