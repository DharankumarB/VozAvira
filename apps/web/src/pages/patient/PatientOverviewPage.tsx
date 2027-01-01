import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Bell,
  CalendarDays,
  LifeBuoy,
  MailCheck,
  Search,
  Settings as SettingsIcon,
  UserRound,
} from 'lucide-react';
import { useAuth } from '@/providers/AuthContext';
import { Badge, Card, CardHeader } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/States';
import { profileCompletion } from '@/utils/workspace';

const SHORTCUTS = [
  {
    to: '/patient/doctors',
    label: 'Find Doctors',
    text: 'Discovery opens with the appointments phase.',
    icon: Search,
    upcoming: true,
  },
  {
    to: '/patient/appointments',
    label: 'Appointments',
    text: 'Booking engine arrives in a later phase.',
    icon: CalendarDays,
    upcoming: true,
  },
  {
    to: '/patient/queue',
    label: 'Live Queue',
    text: 'Real-time queues arrive in a later phase.',
    icon: Activity,
    upcoming: true,
  },
  {
    to: '/patient/notifications',
    label: 'Notifications',
    text: 'Alerts arrive with the notifications phase.',
    icon: Bell,
    upcoming: true,
  },
  {
    to: '/patient/profile',
    label: 'My Profile',
    text: 'Update your details and language.',
    icon: UserRound,
    upcoming: false,
  },
  {
    to: '/patient/settings',
    label: 'Settings',
    text: 'Theme, language and security.',
    icon: SettingsIcon,
    upcoming: false,
  },
  {
    to: '/patient/help',
    label: 'Help',
    text: 'Guides for verification and accounts.',
    icon: LifeBuoy,
    upcoming: false,
  },
];

export function PatientOverviewPage() {
  const { profile } = useAuth();
  if (!profile) return null;
  const completion = profileCompletion(profile);
  const firstName = profile.fullName.split(/\s+/)[0] ?? profile.fullName;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome${firstName ? `, ${firstName}` : ''}`}
        description="Your VozAvira patient workspace. Booking and queue features will appear here as their phases ship."
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="px-6 py-6">
          <div className="flex items-start justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-ink">Email verification</h2>
            {profile.emailVerified ? (
              <Badge tone="success">
                <MailCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified
              </Badge>
            ) : (
              <Badge tone="warning">Not verified</Badge>
            )}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            {profile.emailVerified
              ? 'Your email is verified — you are ready for hospital features when they arrive.'
              : 'Verify your email to unlock hospital and doctor features. Your patient profile stays available meanwhile.'}
          </p>
          {!profile.emailVerified ? (
            <Link
              to="/verify-email"
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-dark hover:underline dark:text-brand-light"
            >
              Verify now <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : null}
        </Card>

        <Card className="px-6 py-6">
          <h2 className="font-display text-lg font-bold text-ink">Profile completion</h2>
          <div className="mt-3 flex items-center gap-3">
            <div
              role="progressbar"
              aria-valuenow={completion.percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Profile ${completion.percent}% complete`}
              className="h-2.5 flex-1 overflow-hidden rounded-full bg-lavender dark:bg-white/10"
            >
              <div
                className="h-full rounded-full bg-care"
                style={{ width: `${completion.percent}%` }}
              />
            </div>
            <span className="text-sm font-bold text-ink">{completion.percent}%</span>
          </div>
          {completion.missing.length > 0 ? (
            <p className="mt-3 text-sm text-muted">
              Still to add: {completion.missing.join(', ').toLowerCase()}.
            </p>
          ) : (
            <p className="mt-3 text-sm text-muted">Your basic profile is complete.</p>
          )}
          <Link
            to="/patient/profile"
            className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-dark hover:underline dark:text-brand-light"
          >
            Update profile <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Card>

        <Card className="px-6 py-6">
          <h2 className="font-display text-lg font-bold text-ink">Signed in as</h2>
          <p className="mt-2 truncate font-medium text-ink">{profile.fullName}</p>
          <p className="truncate text-sm text-muted">{profile.email}</p>
          <p className="mt-3 text-sm text-muted">
            Patient workspace · {profile.preferredLanguage.toUpperCase()}
          </p>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Healthcare shortcuts"
          description="Real features work now; future modules are honestly labelled."
        />
        <ul className="grid gap-3 px-5 pb-6 pt-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-3 xl:grid-cols-4">
          {SHORTCUTS.map((item) => (
            <li key={item.to}>
              <Link
                to={item.to}
                className="flex h-full flex-col rounded-xl border border-line bg-surface p-4 transition-colors hover:border-brand/50"
              >
                <span className="flex items-center justify-between">
                  <item.icon className="h-6 w-6 text-brand" aria-hidden="true" />
                  {item.upcoming ? (
                    <Badge tone="info">Upcoming</Badge>
                  ) : (
                    <Badge tone="success">Available</Badge>
                  )}
                </span>
                <span className="mt-3 font-display text-base font-bold text-ink">{item.label}</span>
                <span className="mt-1 text-sm text-muted">{item.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Appointments"
            description="Your upcoming visits will appear here once booking ships."
          />
          <div className="px-5 pb-6 pt-4 sm:px-6">
            <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
              No appointments yet — the booking engine is a future phase, so we never show
              placeholder visits that look real.
            </p>
          </div>
        </Card>
        <Card>
          <CardHeader
            title="Notifications"
            description="Appointment and queue alerts will land here in a later phase."
          />
          <div className="px-5 pb-6 pt-4 sm:px-6">
            <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
              No notifications yet. Email-verification and security messages are handled by your
              sign-in provider today.
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}
