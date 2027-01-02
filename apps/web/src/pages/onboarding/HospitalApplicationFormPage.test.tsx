import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Routes, Route } from 'react-router-dom';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
import { HospitalApplicationFormPage } from './HospitalApplicationFormPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

function renderNew() {
  return renderWithProviders(
    <Routes>
      <Route path="/patient/hospital-applications/new" element={<HospitalApplicationFormPage />} />
    </Routes>,
    '/patient/hospital-applications/new',
  );
}

function renderExisting(id: string) {
  return renderWithProviders(
    <Routes>
      <Route
        path="/patient/hospital-applications/:applicationId"
        element={<HospitalApplicationFormPage />}
      />
    </Routes>,
    `/patient/hospital-applications/${id}`,
  );
}

describe('HospitalApplicationFormPage', () => {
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

  it('walks the multi-step form and persists a server-side draft', async () => {
    const user = userEvent.setup();
    mockApi.createHospitalApplication.mockResolvedValue(makeApplicationSummary({ id: 'app-new' }));
    renderNew();

    // Step 1 — Organization
    const nameInput = await screen.findByLabelText(/hospital or clinic name/i);
    await user.type(nameInput, 'Test Hospital Alpha');
    await user.selectOptions(screen.getByLabelText(/organization type/i), 'GENERAL_HOSPITAL');
    await user.click(screen.getByRole('button', { name: /^continue$/i }));

    // Step 2 — Location
    await user.type(await screen.findByLabelText(/address line 1/i), '1 Alpha Street');
    await user.type(screen.getByLabelText(/city/i), 'Chennai');
    await user.type(screen.getByLabelText(/state or region/i), 'Tamil Nadu');
    await user.type(screen.getByLabelText(/postal code/i), '600001');
    await user.type(screen.getByLabelText(/country/i), 'India');
    await user.selectOptions(screen.getByLabelText(/time zone/i), 'Asia/Kolkata');
    await user.click(screen.getByRole('button', { name: /^continue$/i }));

    // Step 3 — Contact
    await user.type(await screen.findByLabelText(/contact person name/i), 'Pat Example');
    await user.type(screen.getByLabelText(/official contact email/i), 'contact@alpha.example');
    await user.type(screen.getByLabelText(/official phone number/i), '+91 90000 11111');
    await user.click(screen.getByRole('button', { name: /^continue$/i }));

    // Step 4 — Review & submit: save draft persists to the server.
    expect(await screen.findByRole('heading', { name: /review & submit/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /save draft/i }));

    expect(mockApi.createHospitalApplication).toHaveBeenCalledTimes(1);
    const input = mockApi.createHospitalApplication.mock.calls[0]?.[0] as unknown as Record<
      string,
      unknown
    >;
    expect(input).toMatchObject({
      organizationName: 'Test Hospital Alpha',
      organizationType: 'GENERAL_HOSPITAL',
      city: 'Chennai',
      contactEmail: 'contact@alpha.example',
    });
  });

  it('withdraw after submit in the same session sends the post-submit version (stale-version regression)', async () => {
    const user = userEvent.setup();
    const draft = {
      ...makeApplicationSummary({ id: 'app-1', status: 'DRAFT' as const, version: 1 }),
      events: [],
    };
    const submitted = {
      ...makeApplicationSummary({ id: 'app-1', status: 'SUBMITTED' as const, version: 2 }),
      events: [],
    };
    mockApi.fetchHospitalApplication.mockResolvedValueOnce(draft).mockResolvedValue(submitted);
    mockApi.submitHospitalApplication.mockResolvedValue(
      makeApplicationSummary({ id: 'app-1', status: 'SUBMITTED', version: 2 }),
    );
    mockApi.withdrawHospitalApplication.mockResolvedValue(
      makeApplicationSummary({ id: 'app-1', status: 'WITHDRAWN', version: 3 }),
    );

    renderExisting('app-1');

    await screen.findByLabelText(/hospital or clinic name/i);
    await user.click(screen.getByRole('button', { name: /^continue$/i }));
    await user.click(screen.getByRole('button', { name: /^continue$/i }));
    await user.click(screen.getByRole('button', { name: /^continue$/i }));
    await user.click(screen.getByLabelText(/i confirm i am authorized/i));
    await user.click(screen.getByLabelText(/i acknowledge the privacy notice/i));
    await user.click(screen.getByRole('button', { name: /submit application/i }));
    expect(await screen.findByText(/application submitted for review/i)).toBeInTheDocument();
    expect(mockApi.submitHospitalApplication).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({ expectedVersion: 1 }),
    );

    await user.click(screen.getByRole('button', { name: /^withdraw application$/i }));
    const confirmButtons = screen.getAllByRole('button', { name: /^withdraw application$/i });
    await user.click(confirmButtons[confirmButtons.length - 1] as HTMLElement);

    expect(mockApi.withdrawHospitalApplication).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({ expectedVersion: 2 }),
    );
    expect(await screen.findByText(/^application withdrawn\.$/i)).toBeInTheDocument();
  });

  it('shows the reviewer message and server values when reopening a changes-requested application', async () => {
    mockApi.fetchHospitalApplication.mockResolvedValue({
      ...makeApplicationSummary({ id: 'app-1', status: 'CHANGES_REQUESTED', version: 4 }),
      events: [
        {
          id: 'ev-1',
          applicationId: 'app-1',
          previousStatus: null,
          newStatus: 'DRAFT',
          message: null,
          version: 1,
          createdAt: '2027-01-01T00:00:00.000Z',
        },
        {
          id: 'ev-2',
          applicationId: 'app-1',
          previousStatus: 'UNDER_REVIEW',
          newStatus: 'CHANGES_REQUESTED',
          message: 'Please correct the postal code.',
          version: 4,
          createdAt: '2027-01-02T00:00:00.000Z',
        },
      ],
    });

    renderExisting('app-1');

    // Shown both in the reviewer-message banner and in the status history.
    expect((await screen.findAllByText(/please correct the postal code/i)).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText(/reviewer message:/i)).toBeInTheDocument();
    const nameInput = screen.getByLabelText(/hospital or clinic name/i) as HTMLInputElement;
    expect(nameInput.value).toBe('Test Hospital Alpha');
  });
});
