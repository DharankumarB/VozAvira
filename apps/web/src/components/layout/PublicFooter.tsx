import { Link } from 'react-router-dom';
import { Logo, VozLookAttribution } from '@/components/brand/Logo';

const COLUMNS: Array<{ heading: string; links: Array<{ label: string; to: string }> }> = [
  {
    heading: 'Product',
    links: [
      { label: 'Features', to: '/#features' },
      { label: 'For Patients', to: '/#patients' },
      { label: 'For Doctors', to: '/#doctors' },
      { label: 'For Hospitals', to: '/#hospitals' },
    ],
  },
  {
    heading: 'Account',
    links: [
      { label: 'Sign In', to: '/login' },
      { label: 'Create patient account', to: '/register' },
      { label: 'Forgot password', to: '/forgot-password' },
    ],
  },
  {
    heading: 'Legal',
    links: [
      { label: 'Privacy Policy', to: '/privacy' },
      { label: 'Terms of Service', to: '/terms' },
    ],
  },
];

export function PublicFooter() {
  return (
    <footer className="bg-midnight text-white">
      <div className="mx-auto max-w-shell px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div>
            <Logo variant="dark" />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/60">
              Intelligent healthcare appointment and hospital management — connecting patients,
              doctors and hospitals in one organised platform.
            </p>
            <div className="mt-4">
              <VozLookAttribution dark />
            </div>
          </div>
          {COLUMNS.map((column) => (
            <nav key={column.heading} aria-label={column.heading}>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-white/80">
                {column.heading}
              </h3>
              <ul className="mt-4 space-y-2.5">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <Link
                      to={link.to}
                      className="text-sm text-white/60 transition-colors hover:text-white"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="mt-10 flex flex-col gap-2 border-t border-white/10 pt-6 text-xs text-white/50 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} VozLook Studios. All rights reserved.</p>
          <p>VozAvira — Care, without the wait.</p>
        </div>
      </div>
    </footer>
  );
}
