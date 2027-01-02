import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApiModule, mockAuthState, mockFirebaseModule, resetApiMocks } from '@/test/mockAuth';
import { renderWithProviders } from '@/test/renderWithProviders';
import { LandingPage } from './LandingPage';

vi.mock('@/lib/firebase', () => mockFirebaseModule());
vi.mock('@/services/api', () => mockApiModule());

describe('LandingPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApiMocks();
    mockAuthState.currentUser = null;
  });

  it('renders the headline, primary CTA and VozLook branding', () => {
    renderWithProviders(<LandingPage />);
    expect(
      screen.getByRole('heading', { level: 1, name: /healthcare appointments, made effortless/i }),
    ).toBeInTheDocument();
    const getStarted = screen.getAllByRole('link', { name: /get started/i });
    expect(getStarted.length).toBeGreaterThan(0);
    expect(getStarted[0]).toHaveAttribute('href', '/register');
    expect(screen.getAllByText(/VozLook Studios/).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /explore vozavira/i })).toHaveAttribute(
      'href',
      '#features',
    );
  });

  it('provides working navigation anchors for each audience', () => {
    renderWithProviders(<LandingPage />);
    for (const [name, href] of [
      [/features/i, '/#features'],
      [/for patients/i, '/#patients'],
      [/for doctors/i, '/#doctors'],
      [/for hospitals/i, '/#hospitals'],
    ] as const) {
      const link = screen.getAllByRole('link', { name })[0];
      expect(link, String(name)).toBeTruthy();
      expect(link).toHaveAttribute('href', href);
    }
    expect(screen.getAllByRole('link', { name: /sign in/i })[0]).toHaveAttribute('href', '/login');
  });

  it('links hospitals & clinics to the organization registration entry', () => {
    renderWithProviders(<LandingPage />);
    const cta = screen.getByRole('link', { name: /register your healthcare organization/i });
    expect(cta).toHaveAttribute('href', '/register-your-organization');
  });

  it('expands FAQ answers accessibly', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LandingPage />);
    const button = screen.getByRole('button', {
      name: /can i create a doctor or hospital account myself/i,
    });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByText(/public registration creates patient accounts only/i),
    ).toBeInTheDocument();
  });

  it('marks future-phase modules as upcoming instead of inventing features', () => {
    renderWithProviders(<LandingPage />);
    expect(screen.getAllByText(/upcoming/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/testimonial/i)).not.toBeInTheDocument();
  });

  it('opens and closes the mobile navigation menu', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LandingPage />);
    const toggle = screen.getByLabelText('Open navigation menu');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Close navigation menu')).toBeInTheDocument();
  });
});
