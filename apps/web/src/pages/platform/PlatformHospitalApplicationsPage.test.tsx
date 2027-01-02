import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import {
  fakeAuthUser,
  makeApplicationSummary,
  makeProfile,
  mockApi,
  mockApiModule,
  mockAuthState,
  mockFirebaseModule,
  resetApiMocks,
} from '@/test/mockAuth';
import { renderWithProviders } from '@/test/renderWithProviders';
import { PlatformHospitalApplicationsPage } from './PlatformHospitalApplicationsPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

describe('PlatformHospitalApplicationsPage', () => {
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

  it('renders live status counts and links rows to the review workspace', async () => {
    mockApi.fetchAdminHospitalApplicationStats.mockResolvedValue({
      total: 3,
      draft: 1,
      submitted: 1,
      underReview: 1,
      changesRequested: 0,
      approved: 0,
      rejected: 0,
      withdrawn: 0,
    });
    mockApi.fetchAdminHospitalApplications.mockResolvedValue({
      items: [
        makeApplicationSummary({
          id: 'app-9',
          organizationName: 'Review Me Hospital',
          status: 'SUBMITTED',
        }),
      ],
      meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });

    renderWithProviders(<PlatformHospitalApplicationsPage />);

    expect(await screen.findByText('Review Me Hospital')).toBeInTheDocument();
    const reviewLink = screen.getByRole('link', { name: /review/i });
    expect(reviewLink).toHaveAttribute('href', '/platform/hospital-applications/app-9');
    expect(mockApi.fetchAdminHospitalApplicationStats).toHaveBeenCalled();
  });

  it('shows the empty state when no applications match the filters', async () => {
    renderWithProviders(<PlatformHospitalApplicationsPage />);
    expect(await screen.findByText(/no applications match/i)).toBeInTheDocument();
  });
});
