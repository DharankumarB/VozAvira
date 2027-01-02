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
import { OrganizationRestrictedPanel, isRestrictedError } from './OrganizationRestricted';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

describe('OrganizationRestrictedPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockAuthState.currentUser = fakeAuthUser();
    mockApi.fetchPreferences.mockResolvedValue({
      preferredLanguage: 'en',
      theme: 'SYSTEM',
      emailNotifications: true,
      inAppNotifications: true,
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
  });

  it('detects suspended/disabled restriction errors', () => {
    expect(isRestrictedError({ code: 'HOSPITAL_SUSPENDED' })).toBe(true);
    expect(isRestrictedError({ code: 'HOSPITAL_DISABLED' })).toBe(true);
    expect(isRestrictedError({ code: 'FORBIDDEN' })).toBe(false);
    expect(isRestrictedError(new Error('boom'))).toBe(false);
  });

  it('suspended variant offers switching to another active hospital', async () => {
    mockApi.syncProfile.mockResolvedValue(
      makeProfile({
        memberships: [
          {
            id: 'm-suspended-org',
            hospitalId: 'h-suspended',
            hospitalName: 'Suspended Hospital',
            hospitalSlug: 'suspended-hospital',
            hospitalStatus: 'SUSPENDED',
            role: 'HOSPITAL_ADMIN',
            status: 'ACTIVE',
            createdAt: '2027-01-01T00:00:00.000Z',
          },
          {
            id: 'm-active-org',
            hospitalId: 'h-active',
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

    renderWithProviders(<OrganizationRestrictedPanel error={{ code: 'HOSPITAL_SUSPENDED' }} />);

    expect(
      await screen.findByRole('heading', { name: /organization temporarily suspended/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /switch to city general/i })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /switch to suspended hospital/i }),
    ).not.toBeInTheDocument();
  });

  it('disabled variant without alternatives links to the patient workspace', async () => {
    mockApi.syncProfile.mockResolvedValue(makeProfile({ memberships: [] }));

    renderWithProviders(<OrganizationRestrictedPanel error={{ code: 'HOSPITAL_DISABLED' }} />);

    expect(
      await screen.findByRole('heading', { name: /organization disabled/i }),
    ).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /go to patient workspace/i });
    expect(link).toHaveAttribute('href', '/patient/overview');
  });
});
