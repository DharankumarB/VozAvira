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
import { ApplicantApplicationsPage } from './ApplicantApplicationsPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

function listResult(items: ReturnType<typeof makeApplicationSummary>[]) {
  return { items, meta: { page: 1, pageSize: 20, total: items.length, totalPages: 1 } };
}

describe('ApplicantApplicationsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockAuthState.currentUser = fakeAuthUser();
    mockApi.syncProfile.mockResolvedValue(makeProfile());
    mockApi.fetchPreferences.mockResolvedValue({
      preferredLanguage: 'en',
      theme: 'SYSTEM',
      emailNotifications: true,
      inAppNotifications: true,
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
  });

  it('shows a helpful empty state when the applicant has no applications', async () => {
    renderWithProviders(<ApplicantApplicationsPage />);
    expect(await screen.findByText(/no applications yet/i)).toBeInTheDocument();
  });

  it('lists own applications with continue/view actions and the approved workspace shortcut', async () => {
    mockApi.fetchMyHospitalApplications.mockResolvedValue(
      listResult([
        makeApplicationSummary({
          id: 'app-draft',
          organizationName: 'Draft Care',
          status: 'DRAFT',
        }),
        makeApplicationSummary({
          id: 'app-approved',
          organizationName: 'Approved Care',
          status: 'APPROVED',
          createdHospitalId: 'hosp-9',
        }),
      ]),
    );

    renderWithProviders(<ApplicantApplicationsPage />);

    expect(await screen.findByText('Draft Care')).toBeInTheDocument();
    expect(screen.getByText('Approved Care')).toBeInTheDocument();

    const continueDraft = screen.getByRole('link', { name: /continue draft/i });
    expect(continueDraft).toHaveAttribute('href', '/patient/hospital-applications/app-draft');

    const openWorkspace = screen.getByRole('button', { name: /open hospital workspace/i });
    expect(openWorkspace).toBeInTheDocument();
  });
});
