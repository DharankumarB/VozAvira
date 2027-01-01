import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  fakeAuthUser,
  makeProfile,
  mockApi,
  mockAuthState,
  mockApiModule,
  mockFirebaseModule,
  resetApiMocks,
} from '@/test/mockAuth';
import { renderWithProviders } from '@/test/renderWithProviders';
import { ProfilePage } from './ProfilePage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

describe('ProfilePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockAuthState.currentUser = fakeAuthUser();
    mockApi.syncProfile.mockResolvedValue(makeProfile());
    mockApi.fetchMe.mockResolvedValue(
      makeProfile({ fullName: 'Pat Renamed', phone: '+91 90000 11111' }),
    );
    mockApi.updateProfile.mockResolvedValue(
      makeProfile({ fullName: 'Pat Renamed', phone: '+91 90000 11111' }),
    );
    mockApi.fetchPreferences.mockResolvedValue({
      preferredLanguage: 'en',
      theme: 'SYSTEM',
      emailNotifications: true,
      inAppNotifications: true,
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
  });

  it('loads the authenticated profile into the form', async () => {
    renderWithProviders(<ProfilePage />);
    expect(await screen.findByLabelText(/full name/i)).toHaveValue('Pat Example');
    expect(screen.getByLabelText(/email address/i)).toHaveValue('pat@test.io');
  });

  it('persists edits through the API and confirms the save', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ProfilePage />);
    const nameInput = await screen.findByLabelText(/full name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Pat Renamed');
    await user.type(screen.getByLabelText(/phone number/i), '+91 90000 11111');
    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText('Profile saved.')).toBeInTheDocument();
    expect(mockApi.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ fullName: 'Pat Renamed', phone: '+91 90000 11111' }),
    );
  });

  it('rejects invalid phone numbers client-side without calling the API', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ProfilePage />);
    await user.type(await screen.findByLabelText(/phone number/i), 'call-me');
    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText(/enter a valid phone number/i)).toBeInTheDocument();
    expect(mockApi.updateProfile).not.toHaveBeenCalled();
  });

  it('shows server validation errors returned by the API', async () => {
    const user = userEvent.setup();
    mockApi.updateProfile.mockRejectedValue(
      Object.assign(new Error('Request validation failed.'), {
        code: 'VALIDATION_FAILED',
        status: 400,
      }),
    );
    renderWithProviders(<ProfilePage />);
    const nameInput = await screen.findByLabelText(/full name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Changed Name');
    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText('Request validation failed.')).toBeInTheDocument();
  });
});
