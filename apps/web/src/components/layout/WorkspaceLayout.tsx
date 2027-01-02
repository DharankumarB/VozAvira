import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  FolderTree,
  Gauge,
  LifeBuoy,
  ListOrdered,
  LogOut,
  MailPlus,
  MailWarning,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Search,
  Settings as SettingsIcon,
  Stethoscope,
  UserPlus,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Logo, LogoMark } from '@/components/brand/Logo';
import { useAuth } from '@/providers/AuthContext';
import { fetchPreferences } from '@/services/api';
import { accessibleWorkspaces, type WorkspaceKey } from '@/utils/workspace';
import { useActiveHospital } from '@/hooks/useActiveHospital';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

const NAV_BY_WORKSPACE: Record<WorkspaceKey, NavItem[]> = {
  patient: [
    { to: '/patient/overview', label: 'Overview', icon: Gauge },
    { to: '/patient/doctors', label: 'Find Doctors', icon: Search },
    { to: '/patient/appointments', label: 'Appointments', icon: CalendarDays },
    { to: '/patient/queue', label: 'Live Queue', icon: Activity },
    { to: '/patient/notifications', label: 'Notifications', icon: Bell },
    { to: '/patient/hospital-applications', label: 'Register Organization', icon: Building2 },
    { to: '/patient/profile', label: 'My Profile', icon: UserRound },
    { to: '/patient/settings', label: 'Settings', icon: SettingsIcon },
    { to: '/patient/help', label: 'Help', icon: LifeBuoy },
  ],
  doctor: [
    { to: '/doctor/overview', label: 'Overview', icon: Gauge },
    { to: '/doctor/schedule', label: 'My Schedule', icon: CalendarClock },
    { to: '/doctor/appointments', label: 'Appointments', icon: CalendarDays },
    { to: '/doctor/queue', label: 'Patient Queue', icon: Users },
    { to: '/doctor/profile', label: 'Professional Profile', icon: Stethoscope },
    { to: '/doctor/notifications', label: 'Notifications', icon: Bell },
    { to: '/doctor/settings', label: 'Settings', icon: SettingsIcon },
  ],
  receptionist: [
    { to: '/receptionist/overview', label: 'Overview', icon: Gauge },
    { to: '/receptionist/appointments', label: 'Appointments', icon: CalendarDays },
    { to: '/receptionist/walk-in', label: 'Walk-in Registration', icon: UserPlus },
    { to: '/receptionist/queue', label: 'Patient Queue', icon: Activity },
    { to: '/receptionist/check-in', label: 'Check-in', icon: ClipboardCheck },
    { to: '/receptionist/notifications', label: 'Notifications', icon: Bell },
    { to: '/receptionist/settings', label: 'Settings', icon: SettingsIcon },
  ],
  hospital: [
    { to: '/hospital/overview', label: 'Overview', icon: Gauge },
    { to: '/hospital/profile', label: 'Hospital Profile', icon: Building2 },
    { to: '/hospital/staff', label: 'Staff Directory', icon: Users },
    { to: '/hospital/doctors', label: 'Doctors', icon: Stethoscope },
    { to: '/hospital/receptionists', label: 'Receptionists', icon: UserRound },
    { to: '/hospital/departments', label: 'Departments', icon: FolderTree },
    { to: '/hospital/invitations', label: 'Staff Invitations', icon: MailPlus },
    { to: '/hospital/appointments', label: 'Appointments', icon: CalendarDays },
    { to: '/hospital/queue', label: 'Queue Management', icon: ListOrdered },
    { to: '/hospital/analytics', label: 'Analytics', icon: BarChart3 },
    { to: '/hospital/settings', label: 'Settings', icon: SettingsIcon },
  ],
  platform: [
    { to: '/platform/overview', label: 'Platform Overview', icon: Gauge },
    { to: '/platform/hospital-applications', label: 'Hospital Applications', icon: ClipboardCheck },
    { to: '/platform/hospitals', label: 'Hospitals', icon: Building2 },
    { to: '/platform/lifecycle', label: 'Lifecycle History', icon: ScrollText },
    { to: '/platform/users', label: 'Users', icon: Users },
    { to: '/platform/system-health', label: 'System Health', icon: Activity },
    { to: '/platform/audit-logs', label: 'Audit Logs', icon: ScrollText },
    { to: '/platform/settings', label: 'Settings', icon: SettingsIcon },
  ],
};

const SIDEBAR_KEY = 'vozavira.sidebarCollapsed';

function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'V'
  );
}

/** Applies the saved theme preference (LIGHT/DARK/SYSTEM) to <html data-theme>. */
function useApplyTheme(enabled: boolean) {
  const { data } = useQuery({
    queryKey: ['preferences'],
    queryFn: fetchPreferences,
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
  });
  useEffect(() => {
    const pref = data?.theme ?? 'SYSTEM';
    const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    const dark = pref === 'DARK' || (pref === 'SYSTEM' && systemDark);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [data?.theme]);
}

export function WorkspaceLayout({
  workspace,
  children,
}: {
  workspace: WorkspaceKey;
  children: ReactNode;
}) {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === 'true';
    } catch {
      return false;
    }
  });
  useApplyTheme(Boolean(profile));

  const { membershipsForWorkspace, resolveMembership, setActiveHospitalId } =
    useActiveHospital(workspace);
  const myMemberships = useMemo(
    () => membershipsForWorkspace(profile),
    [membershipsForWorkspace, profile],
  );
  const activeMembership = useMemo(() => resolveMembership(profile), [resolveMembership, profile]);
  const workspaces = useMemo(() => (profile ? accessibleWorkspaces(profile) : []), [profile]);
  const navItems = NAV_BY_WORKSPACE[workspace];

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, String(collapsed));
    } catch {
      // ignore unavailable storage
    }
  }, [collapsed]);

  const onSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 py-4">
        <Link to="/" aria-label="VozAvira home" className="rounded-lg">
          {collapsed && !isMobile ? <LogoMark className="h-9 w-9" /> : <Logo />}
        </Link>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-lavender hover:text-ink dark:hover:bg-white/10"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <nav
        aria-label={`${workspace} workspace`}
        className="flex-1 space-y-1 overflow-y-auto px-3 pb-4"
      >
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            title={collapsed && !isMobile ? item.label : undefined}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-brand-soft text-brand-dark dark:text-brand-light'
                  : 'text-muted hover:bg-lavender hover:text-ink dark:hover:bg-white/10'
              } ${collapsed && !isMobile ? 'justify-center px-2' : ''}`
            }
          >
            <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
            {collapsed && !isMobile ? (
              <span className="sr-only">{item.label}</span>
            ) : (
              <span>{item.label}</span>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-line px-4 py-3">
        {collapsed && !isMobile ? (
          <LogoMark className="mx-auto h-7 w-7 opacity-70" />
        ) : (
          <p className="text-xs leading-relaxed text-muted">
            VozAvira by <span className="font-semibold text-ink">VozLook Studios</span>
            <br />
            Care, without the wait.
          </p>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-page">
      <a
        href="#workspace-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to workspace content
      </a>

      {/* Desktop sidebar */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 border-r border-line bg-surface transition-[width] lg:block ${
          collapsed ? 'w-[4.75rem]' : 'w-64'
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Workspace navigation"
        >
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-midnight/60"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-line bg-surface shadow-raised">
            {sidebarContent(true)}
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
          <div className="flex min-h-16 items-center gap-2 px-4 py-2 sm:gap-3 sm:px-6">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink hover:bg-lavender dark:hover:bg-white/10 lg:hidden"
            >
              <Menu className="h-6 w-6" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed((value) => !value)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-pressed={collapsed}
              className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-lavender hover:text-ink dark:hover:bg-white/10 lg:flex"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-5 w-5" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-5 w-5" aria-hidden="true" />
              )}
            </button>

            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:gap-3">
              {workspaces.length > 1 ? (
                <label className="flex items-center gap-2 text-sm text-muted">
                  <span className="hidden font-medium sm:inline">Workspace</span>
                  <select
                    aria-label="Switch workspace"
                    value={workspaces.find((option) => option.key === workspace)?.path ?? ''}
                    onChange={(event) => navigate(event.target.value)}
                    className="min-h-10 max-w-[11rem] truncate rounded-lg border border-line bg-surface px-2.5 text-sm font-semibold text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 sm:max-w-none"
                  >
                    {workspaces.map((option) => (
                      <option key={option.key} value={option.path}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              {myMemberships.length > 1 && activeMembership ? (
                <label className="flex items-center gap-2 text-sm text-muted">
                  <span className="hidden font-medium md:inline">Hospital</span>
                  <select
                    aria-label="Active hospital"
                    value={activeMembership.hospitalId}
                    onChange={(event) => setActiveHospitalId(event.target.value)}
                    className="min-h-10 max-w-[12rem] truncate rounded-lg border border-line bg-surface px-2.5 text-sm font-semibold text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
                  >
                    {myMemberships.map((m) => (
                      <option key={m.id} value={m.hospitalId}>
                        {m.hospitalName}
                      </option>
                    ))}
                  </select>
                </label>
              ) : activeMembership ? (
                <span className="hidden min-w-0 truncate text-sm font-semibold text-ink md:block">
                  {activeMembership.hospitalName}
                </span>
              ) : null}
            </div>

            {profile ? (
              <details className="group relative shrink-0">
                <summary
                  className="flex cursor-pointer list-none items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-lavender dark:hover:bg-white/10 [&::-webkit-details-marker]:hidden"
                  aria-label="Account menu"
                >
                  {profile.profileImageUrl ? (
                    <img
                      src={profile.profileImageUrl}
                      alt=""
                      className="h-9 w-9 rounded-full object-cover"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-xs font-bold text-white"
                    >
                      {initialsOf(profile.fullName)}
                    </span>
                  )}
                  <span className="hidden text-left leading-tight sm:block">
                    <span className="block max-w-[9rem] truncate text-sm font-semibold text-ink">
                      {profile.fullName}
                    </span>
                    <span className="block max-w-[9rem] truncate text-xs text-muted">
                      {profile.email}
                    </span>
                  </span>
                </summary>
                <div className="absolute right-0 top-full z-40 mt-2 w-56 rounded-xl border border-line bg-surface p-2 shadow-raised">
                  <div className="border-b border-line px-3 py-2">
                    <p className="truncate text-sm font-semibold text-ink">{profile.fullName}</p>
                    <p className="truncate text-xs text-muted">{profile.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium text-danger transition-colors hover:bg-danger-soft"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
                  </button>
                </div>
              </details>
            ) : null}
          </div>
        </header>

        {profile && !profile.emailVerified ? (
          <div
            className="border-b border-warning/30 bg-warning-soft px-4 py-2.5 sm:px-6"
            role="status"
          >
            <p className="mx-auto flex max-w-shell flex-wrap items-center gap-x-3 gap-y-1 text-sm text-warning dark:text-amber-200">
              <MailWarning className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                <span className="font-semibold">Verify your email</span> — hospital and doctor
                features unlock once your address is verified.
              </span>
              <Link to="/verify-email" className="font-semibold underline underline-offset-2">
                Verify now
              </Link>
            </p>
          </div>
        ) : null}

        <main
          id="workspace-main"
          className="mx-auto w-full min-w-0 max-w-shell flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>

        <footer className="border-t border-line px-4 py-4 sm:px-6 lg:px-8">
          <p className="text-xs text-muted">
            VozAvira by <span className="font-semibold">VozLook Studios</span> · Care, without the
            wait.
          </p>
        </footer>
      </div>
    </div>
  );
}
