import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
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
import { useAuth } from '@/providers/AuthContext';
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
    const nameInput = await screen.findByLabelText(/full name/i);
    await waitFor(() => expect(nameInput).toHaveValue('Pat Example'));
    await waitFor(() => expect(screen.getByLabelText(/email address/i)).toHaveValue('pat@test.io'));
  });

  it('persists edits through the API and confirms the save', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ProfilePage />);
    const nameInput = await screen.findByLabelText(/full name/i);
    await waitFor(() => expect(nameInput).not.toBeDisabled());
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
    const phoneInput = await screen.findByLabelText(/phone number/i);
    await waitFor(() => expect(phoneInput).not.toBeDisabled());
    await user.type(phoneInput, 'call-me');
    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText(/enter a valid phone number/i)).toBeInTheDocument();
    expect(mockApi.updateProfile).not.toHaveBeenCalled();
  });

  it('preserves in-progress edits when the profile refreshes in the background', async () => {
    const user = userEvent.setup();
    let refreshProfileFn: (() => Promise<unknown>) | null = null;
    function Probe() {
      refreshProfileFn = useAuth().refreshProfile;
      return null;
    }
    renderWithProviders(
      <>
        <Probe />
        <ProfilePage />
      </>,
    );
    const phone = await screen.findByLabelText(/phone number/i);
    await user.type(phone, '+91 90000 22222');
    // A background refresh returns the pre-edit server profile (same user).
    mockApi.fetchMe.mockResolvedValue(makeProfile({ phone: null }));
    await act(async () => {
      await refreshProfileFn?.();
    });
    expect(phone).toHaveValue('+91 90000 22222');
    expect(screen.getByRole('button', { name: /save changes/i })).toBeEnabled();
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
    await waitFor(() => expect(nameInput).not.toBeDisabled());
    await user.clear(nameInput);
    await user.type(nameInput, 'Changed Name');
    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText('Request validation failed.')).toBeInTheDocument();
  });
});
