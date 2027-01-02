import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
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
import { HospitalOnboardingEntryPage } from './HospitalOnboardingEntryPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

describe('HospitalOnboardingEntryPage (public onboarding entry)', () => {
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

  it('explains the application-based flow and links into the applicant workspace', () => {
    renderWithProviders(<HospitalOnboardingEntryPage />);

    expect(
      screen.getByRole('heading', { level: 1, name: /register your healthcare organization/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/1\. Complete the form/i)).toBeInTheDocument();
    expect(screen.getByText(/2\. Platform review/i)).toBeInTheDocument();
    expect(screen.getByText(/3\. Your workspace/i)).toBeInTheDocument();
    expect(screen.getByText(/does not guarantee approval/i)).toBeInTheDocument();

    const start = screen.getByRole('link', { name: /start or continue an application/i });
    expect(start).toHaveAttribute('href', '/patient/hospital-applications');
  });
});
