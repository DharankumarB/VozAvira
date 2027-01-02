import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Routes, Route } from 'react-router-dom';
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
import { RequireAuth } from './guards';
import { WorkspaceLayout } from '@/components/layout/WorkspaceLayout';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

function renderGuarded(
  profileOverrides: Parameters<typeof makeProfile>[0],
  opts: {
    requireVerified?: boolean;
    allowInactiveMembershipRoles?: ('DOCTOR' | 'RECEPTIONIST')[];
  } = {},
) {
  mockAuthState.currentUser = fakeAuthUser();
  mockApi.syncProfile.mockResolvedValue(makeProfile(profileOverrides));
  return renderWithProviders(
    <Routes>
      <Route
        path="/doctor/overview"
        element={
          <RequireAuth
            roles={['DOCTOR']}
            requireVerified={opts.requireVerified ?? true}
            allowInactiveMembershipRoles={opts.allowInactiveMembershipRoles}
          >
            <div>DOCTOR HOME</div>
          </RequireAuth>
        }
      />
      <Route path="/login" element={<div>LOGIN PAGE</div>} />
      <Route path="/403" element={<div>FORBIDDEN PAGE</div>} />
      <Route path="/verify-email" element={<div>VERIFY PAGE</div>} />
      <Route path="/account-disabled" element={<div>DISABLED PAGE</div>} />
    </Routes>,
    '/doctor/overview',
  );
}

describe('RequireAuth route guards (session restoration + role checks)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockApi.fetchPreferences.mockResolvedValue({
      preferredLanguage: 'en',
      theme: 'SYSTEM',
      emailNotifications: true,
      inAppNotifications: true,
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
  });

  it('restores the session on load and renders the workspace for an authorised doctor', async () => {
    renderGuarded({
      effectiveRoles: ['PATIENT', 'DOCTOR'],
      memberships: [
        {
          id: 'm1',
          hospitalId: 'h1',
          hospitalName: 'City General',
          hospitalSlug: 'city-general',
          hospitalStatus: 'ACTIVE',
          role: 'DOCTOR',
          status: 'ACTIVE',
          createdAt: '2027-01-01T00:00:00.000Z',
        },
      ],
    });
    expect(await screen.findByText('DOCTOR HOME')).toBeInTheDocument();
  });

  it('redirects unauthenticated visitors to login with a next path', async () => {
    mockAuthState.currentUser = null;
    renderWithProviders(
      <Routes>
        <Route
          path="/doctor/overview"
          element={
            <RequireAuth roles={['DOCTOR']}>
              <div>DOCTOR HOME</div>
            </RequireAuth>
          }
        />
        <Route path="/login" element={<div>LOGIN PAGE</div>} />
      </Routes>,
      '/doctor/overview',
    );
    expect(await screen.findByText('LOGIN PAGE')).toBeInTheDocument();
  });

  it('rejects a patient from the doctor workspace (403)', async () => {
    renderGuarded({ effectiveRoles: ['PATIENT'] });
    expect(await screen.findByText('FORBIDDEN PAGE')).toBeInTheDocument();
  });

  it('still rejects a suspended doctor when inactive memberships are not admitted', async () => {
    renderGuarded({
      effectiveRoles: ['PATIENT'],
      memberships: [
        {
          id: 'm1',
          hospitalId: 'h1',
          hospitalName: 'City General',
          hospitalSlug: 'city-general',
          hospitalStatus: 'ACTIVE',
          role: 'DOCTOR',
          status: 'SUSPENDED',
          createdAt: '2027-01-01T00:00:00.000Z',
        },
      ],
    });
    expect(await screen.findByText('FORBIDDEN PAGE')).toBeInTheDocument();
  });

  it('admits a suspended doctor to the shell when inactive memberships are allowed (Phase 2.2 restricted state)', async () => {
    renderGuarded(
      {
        effectiveRoles: ['PATIENT'],
        memberships: [
          {
            id: 'm1',
            hospitalId: 'h1',
            hospitalName: 'City General',
            hospitalSlug: 'city-general',
            hospitalStatus: 'ACTIVE',
            role: 'DOCTOR',
            status: 'SUSPENDED',
            createdAt: '2027-01-01T00:00:00.000Z',
          },
        ],
      },
      { allowInactiveMembershipRoles: ['DOCTOR'] },
    );
    expect(await screen.findByText('DOCTOR HOME')).toBeInTheDocument();
  });

  it('gates unverified doctors to email verification', async () => {
    renderGuarded({ effectiveRoles: ['PATIENT', 'DOCTOR'], emailVerified: false });
    expect(await screen.findByText('VERIFY PAGE')).toBeInTheDocument();
  });

  it('routes disabled accounts to the branded disabled page', async () => {
    renderGuarded({ effectiveRoles: ['PATIENT', 'DOCTOR'], accountStatus: 'DISABLED' });
    expect(await screen.findByText('DISABLED PAGE')).toBeInTheDocument();
  });
});

describe('WorkspaceLayout navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockApi.fetchPreferences.mockResolvedValue({
      preferredLanguage: 'en',
      theme: 'SYSTEM',
      emailNotifications: true,
      inAppNotifications: true,
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
  });

  it('opens the mobile navigation drawer with workspace links', async () => {
    const user = userEvent.setup();
    mockAuthState.currentUser = fakeAuthUser();
    mockApi.syncProfile.mockResolvedValue(
      makeProfile({
        effectiveRoles: ['PATIENT', 'DOCTOR'],
        memberships: [
          {
            id: 'm1',
            hospitalId: 'h1',
            hospitalName: 'City General',
            hospitalSlug: 'city-general',
            hospitalStatus: 'ACTIVE',
            role: 'DOCTOR',
            status: 'ACTIVE',
            createdAt: '2027-01-01T00:00:00.000Z',
          },
        ],
      }),
    );
    renderWithProviders(
      <WorkspaceLayout workspace="doctor">
        <div>WORKSPACE BODY</div>
      </WorkspaceLayout>,
      '/doctor/overview',
    );
    expect(await screen.findByText('WORKSPACE BODY')).toBeInTheDocument();

    const openButton = screen.getByLabelText('Open navigation menu');
    expect(openButton).toHaveAttribute('aria-expanded', 'false');
    await user.click(openButton);
    expect(openButton).toHaveAttribute('aria-expanded', 'true');
    // Desktop sidebar link + mobile drawer link are both in the DOM.
    expect(screen.getAllByRole('link', { name: /my schedule/i }).length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getAllByRole('link', { name: /professional profile/i }).length,
    ).toBeGreaterThanOrEqual(2);
  });
});
