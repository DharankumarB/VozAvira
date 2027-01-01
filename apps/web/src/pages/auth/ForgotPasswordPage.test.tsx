import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApiModule, mockAuthState, mockFirebaseModule, resetApiMocks } from '@/test/mockAuth';
import { renderWithProviders } from '@/test/renderWithProviders';
import { ForgotPasswordPage } from './ForgotPasswordPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

function renderForgotPassword() {
  return renderWithProviders(
    <Routes>
      <Route path="/" element={<ForgotPasswordPage />} />
    </Routes>,
  );
}

describe('ForgotPasswordPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockAuthState.currentUser = null;
    mockAuthState.sendPasswordReset.mockReset();
  });

  it('shows the same confirmation when Firebase reports an unknown email', async () => {
    const user = userEvent.setup();
    mockAuthState.sendPasswordReset.mockRejectedValue(
      Object.assign(new Error('Firebase: Error (auth/user-not-found).'), {
        code: 'auth/user-not-found',
      }),
    );
    renderForgotPassword();

    await user.type(screen.getByLabelText(/email address/i), 'nobody@test.io');
    await user.click(screen.getByRole('button', { name: /send reset link/i }));

    expect(await screen.findByText(/if an account exists for that email/i)).toBeInTheDocument();
    expect(mockAuthState.sendPasswordReset).toHaveBeenCalledWith('nobody@test.io');
  });
});
