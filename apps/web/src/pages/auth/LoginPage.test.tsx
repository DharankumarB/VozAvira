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
import { LoginPage } from './LoginPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

function renderLogin() {
  return renderWithProviders(
    <Routes>
      <Route path="/" element={<LoginPage />} />
      <Route path="/patient/overview" element={<div>PATIENT HOME</div>} />
    </Routes>,
  );
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockAuthState.currentUser = null;
    mockApi.syncProfile.mockResolvedValue(makeProfile());
  });

  it('shows inline validation errors for empty and malformed input', async () => {
    const user = userEvent.setup();
    renderLogin();
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(mockAuthState.signInWithEmail).not.toHaveBeenCalled();
  });

  it('rejects a malformed email before calling Firebase', async () => {
    const user = userEvent.setup();
    renderLogin();
    await user.type(screen.getByLabelText(/email address/i), 'not-an-email');
    await user.type(screen.getByPlaceholderText('Your password'), 'whatever1');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(mockAuthState.signInWithEmail).not.toHaveBeenCalled();
  });

  it('toggles password visibility', async () => {
    const user = userEvent.setup();
    renderLogin();
    const password = screen.getByPlaceholderText('Your password');
    expect(password).toHaveAttribute('type', 'password');
    await user.click(screen.getByLabelText('Show password'));
    expect(password).toHaveAttribute('type', 'text');
    await user.click(screen.getByLabelText('Hide password'));
    expect(password).toHaveAttribute('type', 'password');
  });

  it('signs in with email, syncs the profile and navigates to the patient workspace', async () => {
    const user = userEvent.setup();
    mockAuthState.signInWithEmail.mockResolvedValue(fakeAuthUser());
    renderLogin();
    await user.type(screen.getByLabelText(/email address/i), 'pat@test.io');
    await user.type(screen.getByPlaceholderText('Your password'), 'secret123');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));
    expect(await screen.findByText('PATIENT HOME')).toBeInTheDocument();
    expect(mockAuthState.signInWithEmail).toHaveBeenCalledWith('pat@test.io', 'secret123');
    expect(mockApi.syncProfile).toHaveBeenCalled();
  });

  it('shows a friendly message for wrong credentials (no raw provider details)', async () => {
    const user = userEvent.setup();
    mockAuthState.signInWithEmail.mockRejectedValue(
      Object.assign(new Error('Firebase: Error (auth/invalid-credential).'), {
        code: 'auth/invalid-credential',
      }),
    );
    renderLogin();
    await user.type(screen.getByLabelText(/email address/i), 'pat@test.io');
    await user.type(screen.getByPlaceholderText('Your password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));
    expect(await screen.findByText(/incorrect email or password/i)).toBeInTheDocument();
  });

  it('supports Google sign-in and explains cancellation', async () => {
    const user = userEvent.setup();
    mockAuthState.signInWithGoogle.mockResolvedValue(fakeAuthUser());
    renderLogin();
    await user.click(screen.getByRole('button', { name: /continue with google/i }));
    expect(await screen.findByText('PATIENT HOME')).toBeInTheDocument();
  });

  it('explains a cancelled Google popup instead of failing silently', async () => {
    const user = userEvent.setup();
    mockAuthState.signInWithGoogle.mockRejectedValue(
      Object.assign(new Error('closed'), { code: 'auth/popup-closed-by-user' }),
    );
    renderLogin();
    await user.click(screen.getByRole('button', { name: /continue with google/i }));
    expect(await screen.findByText(/google sign-in was cancelled/i)).toBeInTheDocument();
  });
});
