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
import { RegisterPage } from './RegisterPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

function renderRegister() {
  return renderWithProviders(
    <Routes>
      <Route path="/" element={<RegisterPage />} />
      <Route path="/patient/overview" element={<div>PATIENT HOME</div>} />
    </Routes>,
  );
}

async function fillValidForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/full name/i), 'New Patient');
  await user.type(screen.getByLabelText(/email address/i), 'new@test.io');
  await user.type(screen.getByPlaceholderText(/at least 8 characters/i), 'Password1');
  await user.type(screen.getByLabelText(/confirm password/i), 'Password1');
}

describe('RegisterPage (patient-only public registration)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockAuthState.currentUser = null;
    mockApi.syncProfile.mockResolvedValue(
      makeProfile({ email: 'new@test.io', fullName: 'New Patient' }),
    );
    mockAuthState.registerWithEmail.mockResolvedValue(fakeAuthUser({ email: 'new@test.io' }));
  });

  it('rejects mismatched passwords', async () => {
    const user = userEvent.setup();
    renderRegister();
    await fillValidForm(user);
    await user.clear(screen.getByLabelText(/confirm password/i));
    await user.type(screen.getByLabelText(/confirm password/i), 'Different1');
    await user.click(screen.getByLabelText(/i agree to the/i));
    await user.click(screen.getByRole('button', { name: /create patient account/i }));
    expect(await screen.findByText('Passwords do not match')).toBeInTheDocument();
    expect(mockAuthState.registerWithEmail).not.toHaveBeenCalled();
  });

  it('requires terms acceptance', async () => {
    const user = userEvent.setup();
    renderRegister();
    await fillValidForm(user);
    await user.click(screen.getByRole('button', { name: /create patient account/i }));
    expect(await screen.findByText(/please accept the terms/i)).toBeInTheDocument();
    expect(mockAuthState.registerWithEmail).not.toHaveBeenCalled();
  });

  it('enforces the password policy (length + letter/number mix)', async () => {
    const user = userEvent.setup();
    renderRegister();
    await user.type(screen.getByLabelText(/full name/i), 'New Patient');
    await user.type(screen.getByLabelText(/email address/i), 'new@test.io');
    await user.type(screen.getByPlaceholderText(/at least 8 characters/i), 'onlyletters');
    await user.type(screen.getByLabelText(/confirm password/i), 'onlyletters');
    await user.click(screen.getByLabelText(/i agree to the/i));
    await user.click(screen.getByRole('button', { name: /create patient account/i }));
    expect(
      await screen.findByText(/include at least one letter and one number/i),
    ).toBeInTheDocument();
    expect(mockAuthState.registerWithEmail).not.toHaveBeenCalled();
  });

  it('registers, syncs a patient-only profile, and shows the verification next step', async () => {
    const user = userEvent.setup();
    renderRegister();
    await fillValidForm(user);
    await user.click(screen.getByLabelText(/i agree to the/i));
    await user.click(screen.getByRole('button', { name: /create patient account/i }));
    expect(await screen.findByText(/check your inbox/i)).toBeInTheDocument();
    expect(mockAuthState.registerWithEmail).toHaveBeenCalledWith(
      'new@test.io',
      'Password1',
      'New Patient',
    );
    expect(mockApi.syncProfile).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /continue to my workspace/i }));
    expect(await screen.findByText('PATIENT HOME')).toBeInTheDocument();
  });

  it('surfaces duplicate-email errors helpfully', async () => {
    const user = userEvent.setup();
    mockAuthState.registerWithEmail.mockRejectedValue(
      Object.assign(new Error('exists'), { code: 'auth/email-already-in-use' }),
    );
    renderRegister();
    await fillValidForm(user);
    await user.click(screen.getByLabelText(/i agree to the/i));
    await user.click(screen.getByRole('button', { name: /create patient account/i }));
    expect(await screen.findByText(/already exists/i)).toBeInTheDocument();
  });

  it('offers no role picker: registration cannot self-grant privileged roles', () => {
    renderRegister();
    expect(screen.queryByLabelText(/role/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/doctor account/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create patient account/i })).toBeInTheDocument();
  });
});
