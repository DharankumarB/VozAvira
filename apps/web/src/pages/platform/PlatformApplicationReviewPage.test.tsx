import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Routes, Route } from 'react-router-dom';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  fakeAuthUser,
  makeAdminApplicationDetail,
  makeApplicationSummary,
  makeHospitalSummary,
  makeProfile,
  mockApi,
  mockApiModule,
  mockAuthState,
  mockFirebaseModule,
  resetApiMocks,
} from '@/test/mockAuth';
import { renderWithProviders } from '@/test/renderWithProviders';
import { PlatformApplicationReviewPage } from './PlatformApplicationReviewPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

function renderReview(id = 'app-1') {
  return renderWithProviders(
    <Routes>
      <Route
        path="/platform/hospital-applications/:applicationId"
        element={<PlatformApplicationReviewPage />}
      />
      <Route path="/platform/hospitals/:hospitalId" element={<div>HOSPITAL DETAIL</div>} />
    </Routes>,
    `/platform/hospital-applications/${id}`,
  );
}

describe('PlatformApplicationReviewPage', () => {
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
  });

  it('begins review from SUBMITTED with the current version', async () => {
    const user = userEvent.setup();
    mockApi.fetchAdminHospitalApplication
      .mockResolvedValueOnce(
        makeAdminApplicationDetail({ id: 'app-1', status: 'SUBMITTED', version: 2 }),
      )
      .mockResolvedValue(
        makeAdminApplicationDetail({ id: 'app-1', status: 'UNDER_REVIEW', version: 3 }),
      );
    mockApi.beginApplicationReview.mockResolvedValue(
      makeApplicationSummary({ id: 'app-1', status: 'UNDER_REVIEW', version: 3 }),
    );

    renderReview();

    const begin = await screen.findByRole('button', { name: /begin review/i });
    expect(screen.queryByRole('button', { name: /approve application/i })).not.toBeInTheDocument();

    await user.click(begin);

    await waitFor(() => expect(mockApi.beginApplicationReview).toHaveBeenCalledTimes(1));
    expect(mockApi.beginApplicationReview).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({ expectedVersion: 2 }),
    );
    expect(await screen.findByRole('button', { name: /approve application/i })).toBeInTheDocument();
  });

  it('approves through the confirmation dialog with optimistic-concurrency version', async () => {
    const user = userEvent.setup();
    mockApi.fetchAdminHospitalApplication.mockResolvedValue(
      makeAdminApplicationDetail({ id: 'app-1', status: 'UNDER_REVIEW', version: 3 }),
    );
    mockApi.approveHospitalApplication.mockResolvedValue({
      application: makeApplicationSummary({ id: 'app-1', status: 'APPROVED', version: 4 }),
      hospital: makeHospitalSummary({ id: 'hosp-1' }),
      alreadyApproved: false,
    });

    renderReview();

    await user.click(await screen.findByRole('button', { name: /approve application/i }));
    await user.click(await screen.findByRole('button', { name: /approve and create hospital/i }));

    await waitFor(() => expect(mockApi.approveHospitalApplication).toHaveBeenCalledTimes(1));
    expect(mockApi.approveHospitalApplication).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({ expectedVersion: 3 }),
    );
  });

  it('blocks a too-short rejection reason client-side without calling the API', async () => {
    const user = userEvent.setup();
    mockApi.fetchAdminHospitalApplication.mockResolvedValue(
      makeAdminApplicationDetail({ id: 'app-1', status: 'UNDER_REVIEW', version: 3 }),
    );

    renderReview();

    await user.click(await screen.findByRole('button', { name: /^reject application$/i }));
    await user.type(await screen.findByLabelText(/rejection reason \(shown to applicant\)/i), 'no');
    const confirmButtons = screen.getAllByRole('button', { name: /^reject application$/i });
    await user.click(confirmButtons[confirmButtons.length - 1] as HTMLElement);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(mockApi.rejectHospitalApplication).not.toHaveBeenCalled();
  });
});
