import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
import { ApiClientError } from '@/services/apiClient';
import { StaffInvitationAcceptPage } from './StaffInvitationAcceptPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

const TOKEN = 'a'.repeat(43);

function renderAcceptPage() {
  return renderWithProviders(
    <Routes>
      <Route path="/staff/invitation" element={<StaffInvitationAcceptPage />} />
      <Route path="/doctor/overview" element={<div>Doctor workspace reached</div>} />
      <Route path="/login" element={<div>Login page</div>} />
    </Routes>,
    '/staff/invitation',
  );
}

describe('StaffInvitationAcceptPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockAuthState.currentUser = fakeAuthUser({ email: 'new-doc@city.example' });
    mockApi.syncProfile.mockResolvedValue(
      makeProfile({ email: 'new-doc@city.example', emailVerified: true }),
    );
    mockApi.fetchPreferences.mockResolvedValue({
      preferredLanguage: 'en',
      theme: 'SYSTEM',
      emailNotifications: true,
      inAppNotifications: true,
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
    window.history.replaceState(null, '', '/staff/invitation');
  });

  it('captures the fragment token into memory and strips it from the URL immediately', async () => {
    window.history.replaceState(null, '', `/staff/invitation#token=${TOKEN}`);
    mockApi.previewStaffInvitation.mockResolvedValue({
      hospitalName: 'City General',
      invitedRole: 'DOCTOR',
      departments: [{ id: 'dept-1', name: 'Cardiology' }],
      expiresAt: '2027-01-04T00:00:00.000Z',
    });

    renderAcceptPage();

    expect(await screen.findByText(/invited to join City General/i)).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/staff/invitation');
    expect(mockApi.previewStaffInvitation).toHaveBeenCalledWith(TOKEN);
    // The token is never persisted to web storage.
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('accepts via POST body token only and lands in the doctor workspace', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', `/staff/invitation#token=${TOKEN}`);
    mockApi.previewStaffInvitation.mockResolvedValue({
      hospitalName: 'City General',
      invitedRole: 'DOCTOR',
      departments: [{ id: 'dept-1', name: 'Cardiology' }],
      expiresAt: '2027-01-04T00:00:00.000Z',
    });
    mockApi.acceptStaffInvitation.mockResolvedValue({
      membershipId: 'm-1',
      hospitalId: 'hosp-1',
      role: 'DOCTOR',
      status: 'ACTIVE',
    });

    renderAcceptPage();

    await user.click(await screen.findByRole('button', { name: /accept invitation/i }));

    await waitFor(() => expect(mockApi.acceptStaffInvitation).toHaveBeenCalledWith(TOKEN));
    expect(await screen.findByText(/doctor workspace reached/i)).toBeInTheDocument();
  });

  it('shows a distinct expired state without calling accept', async () => {
    window.history.replaceState(null, '', `/staff/invitation#token=${TOKEN}`);
    mockApi.previewStaffInvitation.mockRejectedValue(
      new ApiClientError({
        status: 409,
        code: 'INVITATION_EXPIRED',
        message: 'This invitation has expired.',
        correlationId: 'corr-1',
      }),
    );

    renderAcceptPage();

    expect(await screen.findByText(/invitation has expired/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /accept invitation/i })).not.toBeInTheDocument();
    expect(mockApi.acceptStaffInvitation).not.toHaveBeenCalled();
  });

  it('without a fragment token explains the link is incomplete', async () => {
    renderAcceptPage();
    expect(await screen.findByText(/link is incomplete/i)).toBeInTheDocument();
    expect(mockApi.previewStaffInvitation).not.toHaveBeenCalled();
  });

  it('surfaces email-mismatch rejection inline and keeps the preview available', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', `/staff/invitation#token=${TOKEN}`);
    mockApi.previewStaffInvitation.mockResolvedValue({
      hospitalName: 'City General',
      invitedRole: 'DOCTOR',
      departments: [{ id: 'dept-1', name: 'Cardiology' }],
      expiresAt: '2027-01-04T00:00:00.000Z',
    });
    mockApi.acceptStaffInvitation.mockRejectedValue(
      new ApiClientError({
        status: 403,
        code: 'INVITATION_EMAIL_MISMATCH',
        message: 'issued for a different email',
        correlationId: 'corr-1',
      }),
    );

    renderAcceptPage();
    await user.click(await screen.findByRole('button', { name: /accept invitation/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/different email/i);
    // Still on the preview (invitation not consumed client-side either).
    expect(screen.getByText(/invited to join City General/i)).toBeInTheDocument();
  });
});
