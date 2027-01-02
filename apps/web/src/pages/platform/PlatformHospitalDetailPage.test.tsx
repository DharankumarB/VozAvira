import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Routes, Route } from 'react-router-dom';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  fakeAuthUser,
  makeHospitalSummary,
  makeLifecycleEvent,
  makeProfile,
  mockApi,
  mockApiModule,
  mockAuthState,
  mockFirebaseModule,
  resetApiMocks,
} from '@/test/mockAuth';
import { renderWithProviders } from '@/test/renderWithProviders';
import { PlatformHospitalDetailPage } from './PlatformHospitalDetailPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

function renderDetail(id = 'hosp-1') {
  return renderWithProviders(
    <Routes>
      <Route path="/platform/hospitals/:hospitalId" element={<PlatformHospitalDetailPage />} />
    </Routes>,
    `/platform/hospitals/${id}`,
  );
}

describe('PlatformHospitalDetailPage (lifecycle management)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockAuthState.currentUser = fakeAuthUser();
    mockApi.syncProfile.mockResolvedValue(
      makeProfile({
        platformRoles: ['PLATFORM_ADMIN'],
        effectiveRoles: ['PATIENT', 'PLATFORM_ADMIN'],
      }),
    );
    mockApi.fetchPreferences.mockResolvedValue({
      preferredLanguage: 'en',
      theme: 'SYSTEM',
      emailNotifications: true,
      inAppNotifications: true,
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
    mockApi.fetchHospitalLifecycle.mockResolvedValue({
      items: [makeLifecycleEvent({ reason: 'Initial provisioning from approved application.' })],
      meta: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
    });
  });

  it('suspends an ACTIVE hospital through the confirmation dialog with version + reason', async () => {
    const user = userEvent.setup();
    mockApi.fetchAdminHospital.mockResolvedValue(
      makeHospitalSummary({ id: 'hosp-1', status: 'ACTIVE', lifecycleVersion: 4 }),
    );
    mockApi.transitionHospitalLifecycle.mockResolvedValue(
      makeHospitalSummary({ id: 'hosp-1', status: 'SUSPENDED', lifecycleVersion: 5 }),
    );

    renderDetail();

    await user.click(await screen.findByRole('button', { name: /suspend hospital/i }));

    const reason = await screen.findByLabelText(/reason \(recorded in audit history\)/i);
    await user.type(reason, 'Suspended pending document checks.');
    await user.click(screen.getByRole('button', { name: /confirm suspended/i }));

    await waitFor(() => expect(mockApi.transitionHospitalLifecycle).toHaveBeenCalledTimes(1));
    expect(mockApi.transitionHospitalLifecycle).toHaveBeenCalledWith(
      'hosp-1',
      expect.objectContaining({
        targetStatus: 'SUSPENDED',
        reason: 'Suspended pending document checks.',
        expectedVersion: 4,
      }),
    );
  });

  it('requires a meaningful reason before enabling confirmation (short reason is rejected client-side)', async () => {
    const user = userEvent.setup();
    mockApi.fetchAdminHospital.mockResolvedValue(
      makeHospitalSummary({ id: 'hosp-1', status: 'ACTIVE', lifecycleVersion: 4 }),
    );

    renderDetail();

    await user.click(await screen.findByRole('button', { name: /disable hospital/i }));

    const reason = await screen.findByLabelText(/reason \(recorded in audit history\)/i);
    await user.type(reason, 'no');
    await user.click(screen.getByRole('button', { name: /confirm disabled/i }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(mockApi.transitionHospitalLifecycle).not.toHaveBeenCalled();
  });

  it('offers reactivation for a SUSPENDED hospital and shows lifecycle history', async () => {
    mockApi.fetchAdminHospital.mockResolvedValue(
      makeHospitalSummary({ id: 'hosp-1', status: 'SUSPENDED', lifecycleVersion: 5 }),
    );

    renderDetail();

    expect(await screen.findByRole('button', { name: /reactivate hospital/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /suspend hospital/i })).not.toBeInTheDocument();
    expect(
      await screen.findByText(/initial provisioning from approved application/i),
    ).toBeInTheDocument();
  });
});
