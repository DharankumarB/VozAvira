import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Lock, ShieldCheck } from 'lucide-react';
import { Logo, VozLookAttribution } from '@/components/brand/Logo';
import { PublicFooter } from '@/components/layout/PublicFooter';

export function GoogleIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.3h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.1 3.5-8.8Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.9-3a6.6 6.6 0 0 1-9.4-3.6H2.6v3.1A12 12 0 0 0 12 24Z"
      />
      <path fill="#FBBC05" d="M6.6 14.5a7.2 7.2 0 0 1 0-5v-3.1H2.6a12 12 0 0 0 0 11.1l4-3Z" />
      <path
        fill="#EA4335"
        d="M12 4.9c1.8 0 3 .8 3.7 1.4l3.3-3.2A11.9 11.9 0 0 0 12 0a12 12 0 0 0-9.4 4.4l3.9 3A6.6 6.6 0 0 1 12 4.9Z"
      />
    </svg>
  );
}

export function AuthLayout({
  children,
  heading,
  subheading,
}: {
  children: ReactNode;
  heading: string;
  subheading: string;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-page">
      <header className="mx-auto flex w-full max-w-shell items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
        <Link to="/" aria-label="VozAvira home" className="rounded-lg">
          <Logo />
        </Link>
        <Link to="/" className="text-sm font-medium text-muted transition-colors hover:text-ink">
          Back to home
        </Link>
      </header>

      <main className="mx-auto grid w-full max-w-shell flex-1 items-center gap-10 px-4 pb-16 pt-4 sm:px-6 lg:grid-cols-[1fr_1.1fr] lg:px-8">
        <div className="hidden lg:block">
          <h1 className="font-display text-4xl font-extrabold leading-tight tracking-tight text-balance text-ink xl:text-5xl">
            Healthcare appointments, made effortless.
          </h1>
          <p className="mt-5 max-w-lg text-lg leading-relaxed text-muted">
            One secure workspace for patients, doctors and hospitals — designed so care feels
            organised, not improvised.
          </p>
          <ul className="mt-8 space-y-3 text-[0.95rem] font-medium text-ink">
            <li className="flex items-center gap-3">
              <ShieldCheck className="h-5 w-5 text-care" aria-hidden="true" /> Verified email &amp;
              Google sign-in
            </li>
            <li className="flex items-center gap-3">
              <Lock className="h-5 w-5 text-care" aria-hidden="true" /> Hospital-level privacy
              isolation
            </li>
            <li className="flex items-center gap-3">
              <BadgeCheck className="h-5 w-5 text-care" aria-hidden="true" /> Roles are granted by
              your hospital — never self-assigned
            </li>
          </ul>
        </div>

        <div className="mx-auto w-full max-w-md">
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-raised sm:p-8">
            <h2 className="font-display text-2xl font-extrabold tracking-tight text-ink">
              {heading}
            </h2>
            <p className="mt-2 text-sm text-muted">{subheading}</p>
            <div className="mt-6">{children}</div>
          </div>
          <div className="mt-4 text-center">
            <VozLookAttribution />
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}

export function AuthErrorAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:text-red-300"
    >
      {message}
    </div>
  );
}

export function UnconfiguredNotice() {
  return (
    <div className="space-y-4">
      <div
        role="alert"
        className="rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning dark:text-amber-300"
      >
        <p className="font-semibold">Sign-in is not configured on this deployment yet.</p>
        <p className="mt-1">
          The Firebase public configuration (VITE_FIREBASE_*) has not been provided, so
          authentication fails closed instead of pretending to work. See docs/AUTHENTICATION.md for
          setup.
        </p>
      </div>
      <Link
        to="/"
        className="block text-center text-sm font-semibold text-brand-dark hover:underline dark:text-brand-light"
      >
        Return to the VozAvira home page
      </Link>
    </div>
  );
}
