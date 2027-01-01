import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { Logo } from '@/components/brand/Logo';
import { buttonClass } from '@/components/ui/Button';
import { useAuth } from '@/providers/AuthContext';
import { homePathForProfile } from '@/utils/workspace';

const NAV_ITEMS = [
  { label: 'Home', to: '/', section: null as string | null },
  { label: 'Features', to: '/#features', section: 'features' },
  { label: 'For Patients', to: '/#patients', section: 'patients' },
  { label: 'For Doctors', to: '/#doctors', section: 'doctors' },
  { label: 'For Hospitals', to: '/#hospitals', section: 'hospitals' },
];

export function PublicHeader() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { status, profile } = useAuth();

  // Close the mobile menu on navigation.
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.hash]);

  const workspacePath = profile ? homePathForProfile(profile) : null;

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface/95 backdrop-blur">
      <div className="mx-auto flex h-[4.5rem] max-w-shell items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link to="/" aria-label="VozAvira home" className="shrink-0 rounded-lg">
          <Logo />
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.label}
              to={item.to}
              className={({ isActive }) =>
                `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive && !item.section
                    ? 'text-brand-dark dark:text-brand-light'
                    : 'text-muted hover:text-ink'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          {status === 'ready' && workspacePath ? (
            <>
              <span className="hidden text-sm text-muted xl:block">
                Signed in as {profile?.fullName}
              </span>
              <Link to={workspacePath} className={buttonClass('primary', 'md')}>
                Open workspace
              </Link>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="rounded-lg px-3 py-2 text-sm font-semibold text-brand-dark transition-colors hover:bg-brand-soft dark:text-brand-light dark:hover:bg-white/10"
              >
                Sign In
              </Link>
              <Link to="/register" className={buttonClass('primary', 'md')}>
                Get Started
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          className="flex h-11 w-11 items-center justify-center rounded-lg text-ink hover:bg-lavender dark:hover:bg-white/10 lg:hidden"
          aria-expanded={mobileOpen}
          aria-controls="mobile-nav"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMobileOpen((open) => !open)}
        >
          {mobileOpen ? (
            <X className="h-6 w-6" aria-hidden="true" />
          ) : (
            <Menu className="h-6 w-6" aria-hidden="true" />
          )}
        </button>
      </div>

      {mobileOpen ? (
        <nav
          id="mobile-nav"
          aria-label="Mobile"
          className="border-t border-line bg-surface px-4 py-3 lg:hidden"
        >
          <ul className="flex flex-col">
            {NAV_ITEMS.map((item) => (
              <li key={item.label}>
                <Link
                  to={item.to}
                  className="flex min-h-11 items-center rounded-lg px-3 text-[0.95rem] font-medium text-ink hover:bg-lavender dark:hover:bg-white/10"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-col gap-2 border-t border-line pt-4">
            {status === 'ready' && workspacePath ? (
              <Link to={workspacePath} className={`${buttonClass('primary', 'md')} w-full`}>
                Open workspace
              </Link>
            ) : (
              <>
                <Link to="/register" className={`${buttonClass('primary', 'md')} w-full`}>
                  Get Started
                </Link>
                <Link to="/login" className={`${buttonClass('secondary', 'md')} w-full`}>
                  Sign In
                </Link>
              </>
            )}
          </div>
        </nav>
      ) : null}
    </header>
  );
}
