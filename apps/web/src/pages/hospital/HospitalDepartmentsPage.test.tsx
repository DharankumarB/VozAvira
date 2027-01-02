import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DepartmentSummary } from '@vozavira/shared';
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
import { HospitalDepartmentsPage } from './HospitalDepartmentsPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

function makeDepartment(overrides: Partial<DepartmentSummary> = {}): DepartmentSummary {
  return {
    id: 'dept-1',
    hospitalId: 'hosp-1',
    name: 'Cardiology',
    code: 'CARD-1',
    description: null,
    location: 'Block C',
    status: 'ACTIVE',
    version: 3,
    createdById: 'user-1',
    archivedAt: null,
    archivedById: null,
    staffCount: 2,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('HospitalDepartmentsPage (Phase 2.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockAuthState.currentUser = fakeAuthUser();
    mockApi.syncProfile.mockResolvedValue(
      makeProfile({
        effectiveRoles: ['PATIENT', 'HOSPITAL_ADMIN'],
        memberships: [
          {
            id: 'm-admin',
            hospitalId: 'hosp-1',
            hospitalName: 'City General',
            hospitalSlug: 'city-general',
            hospitalStatus: 'ACTIVE',
            role: 'HOSPITAL_ADMIN',
            status: 'ACTIVE',
            createdAt: '2027-01-01T00:00:00.000Z',
          },
        ],
      }),
    );
    mockApi.fetchPreferences.mockResolvedValue({
      preferredLanguage: 'en',
      theme: 'SYSTEM',
      emailNotifications: true,
      inAppNotifications: true,
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
    mockApi.fetchDepartments.mockResolvedValue({
      items: [makeDepartment()],
      meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });
  });

  it('renders departments with code, staff count and status', async () => {
    renderWithProviders(<HospitalDepartmentsPage />, '/hospital/departments');
    expect(await screen.findByText('Cardiology')).toBeInTheDocument();
    expect(screen.getByText(/CARD-1/)).toBeInTheDocument();
    expect(screen.getByText('ACTIVE')).toBeInTheDocument();
  });

  it('surfaces the server DEPARTMENT_IN_USE explanation when archiving is blocked', async () => {
    const user = userEvent.setup();
    mockApi.archiveDepartment.mockRejectedValue(
      new ApiClientError({
        status: 409,
        code: 'DEPARTMENT_IN_USE',
        message:
          'This department cannot be archived yet: 2 staff assignment(s) and 0 pending invitation(s) still reference it.',
        correlationId: 'corr-1',
      }),
    );
    renderWithProviders(<HospitalDepartmentsPage />, '/hospital/departments');

    await user.click(await screen.findByRole('button', { name: /archive/i }));
    await user.click(await screen.findByLabelText(/i understand/i));
    await user.click(screen.getByRole('button', { name: /archive department/i }));

    await waitFor(() => expect(mockApi.archiveDepartment).toHaveBeenCalledTimes(1));
    expect(mockApi.archiveDepartment).toHaveBeenCalledWith(
      'hosp-1',
      'dept-1',
      expect.objectContaining({ expectedVersion: 3 }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(/cannot be archived yet/i);
  });

  it('creates a department through the dialog', async () => {
    const user = userEvent.setup();
    mockApi.createDepartment.mockResolvedValue(makeDepartment({ id: 'dept-2', name: 'Neurology' }));
    renderWithProviders(<HospitalDepartmentsPage />, '/hospital/departments');

    await user.click(await screen.findByRole('button', { name: /create department/i }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText(/department name/i), 'Neurology');
    await user.click(dialog.getByRole('button', { name: /^create department$/i }));

    await waitFor(() => expect(mockApi.createDepartment).toHaveBeenCalledTimes(1));
    expect(mockApi.createDepartment).toHaveBeenCalledWith(
      'hosp-1',
      expect.objectContaining({ name: 'Neurology' }),
    );
  });
});
