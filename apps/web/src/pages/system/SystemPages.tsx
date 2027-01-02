import { Link } from 'react-router-dom';
import { Ban, FileQuestion, ShieldAlert, TriangleAlert } from 'lucide-react';
import { Logo } from '@/components/brand/Logo';
import { buttonClass } from '@/components/ui/Button';
import { PublicFooter } from '@/components/layout/PublicFooter';
import { useAuth } from '@/providers/AuthContext';
import { homePathForProfile } from '@/utils/workspace';

function SystemShell({
  icon,
  title,
  message,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  message: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-page">
      <header className="mx-auto w-full max-w-shell px-4 py-4 sm:px-6 lg:px-8">
        <Link to="/" aria-label="VozAvira home" className="inline-block rounded-lg">
          <Logo />
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-shell flex-1 items-center justify-center px-4 py-16 sm:px-6 lg:px-8">
        <div className="w-full max-w-lg rounded-2xl border border-line bg-surface px-6 py-10 text-center shadow-card sm:px-10">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-soft text-brand-dark dark:text-brand-light">
            {icon}
          </span>
          <h1 className="mt-5 font-display text-2xl font-extrabold tracking-tight text-ink">
            {title}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">{message}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">{children}</div>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

export function NotFoundPage() {
  return (
    <SystemShell
      icon={<FileQuestion className="h-7 w-7" aria-hidden="true" />}
      title="Page not found"
      message="The page you are looking for does not exist or may have moved. Check the address, or head back to familiar ground."
    >
      <Link to="/" className={buttonClass('primary', 'md')}>
        Back to home
      </Link>
    </SystemShell>
  );
}

export function ForbiddenPage() {
  const { profile } = useAuth();
  return (
    <SystemShell
      icon={<ShieldAlert className="h-7 w-7" aria-hidden="true" />}
      title="Access denied"
      message="Your account does not have permission for this area. Roles are granted by your hospital or platform administrators — and every API request is checked again on the server."
    >
      {profile ? (
        <Link to={homePathForProfile(profile)} className={buttonClass('primary', 'md')}>
          Go to my workspace
        </Link>
      ) : (
        <Link to="/login" className={buttonClass('primary', 'md')}>
          Sign in
        </Link>
      )}
      <Link to="/" className={buttonClass('secondary', 'md')}>
        Home
      </Link>
    </SystemShell>
  );
}

export function AccountDisabledPage() {
  const { signOut } = useAuth();
  return (
    <SystemShell
      icon={<Ban className="h-7 w-7" aria-hidden="true" />}
      title="Account disabled"
      message="This VozAvira account has been disabled by an administrator, so workspace access is blocked. If you believe this is a mistake, contact your hospital administration or support with your account email."
    >
      <button
        type="button"
        className={buttonClass('primary', 'md')}
        onClick={() => void signOut().then(() => window.location.assign('/login'))}
      >
        Sign out
      </button>
      <Link to="/" className={buttonClass('secondary', 'md')}>
        Home
      </Link>
    </SystemShell>
  );
}

export function UnexpectedErrorPage() {
  return (
    <SystemShell
      icon={<TriangleAlert className="h-7 w-7" aria-hidden="true" />}
      title="Something went wrong"
      message="An unexpected error interrupted this page. Reloading usually clears it — and no change you made was partially saved."
    >
      <button
        type="button"
        className={buttonClass('primary', 'md')}
        onClick={() => window.location.reload()}
      >
        Reload page
      </button>
      <Link to="/" className={buttonClass('secondary', 'md')}>
        Home
      </Link>
    </SystemShell>
  );
}

export function OrganizationRestrictedPage() {
  const { profile, refreshProfile } = useAuth();
  const alternatives = (profile?.memberships ?? []).filter(
    (m) => m.status === 'ACTIVE' && m.hospitalStatus === 'ACTIVE',
  );
  const restricted = (profile?.memberships ?? []).filter(
    (m) => m.hospitalStatus === 'SUSPENDED' || m.hospitalStatus === 'DISABLED',
  );
  return (
    <SystemShell
      icon={<ShieldAlert className="h-7 w-7" aria-hidden="true" />}
      title="Organization access restricted"
      message={
        restricted.length > 0
          ? `${restricted.map((m) => m.hospitalName).join(', ')} ${restricted.length === 1 ? 'is' : 'are'} currently ${restricted[0]?.hospitalStatus === 'SUSPENDED' ? 'suspended' : 'disabled'} by the platform, so hospital workspaces there are unavailable. Your account and memberships are preserved.`
          : 'The organization for this workspace is currently suspended or disabled by the platform, so its hospital resources are unavailable. Your other workspaces are not affected.'
      }
    >
      {alternatives.length > 0 ? (
        alternatives.map((m) => (
          <Link key={m.id} to="/hospital/overview" className={buttonClass('primary', 'md')}>
            Open {m.hospitalName}
          </Link>
        ))
      ) : (
        <Link to="/patient/overview" className={buttonClass('primary', 'md')}>
          Go to patient workspace
        </Link>
      )}
      <button
        type="button"
        className={buttonClass('secondary', 'md')}
        onClick={() => void refreshProfile()}
      >
        Refresh status
      </button>
      <Link to="/" className={buttonClass('secondary', 'md')}>
        Home
      </Link>
    </SystemShell>
  );
}
