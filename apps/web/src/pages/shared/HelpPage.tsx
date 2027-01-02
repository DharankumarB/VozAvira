import { Link } from 'react-router-dom';
import { Building2, KeyRound, MailCheck, ShieldCheck } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/States';

const TOPICS = [
  {
    icon: MailCheck,
    title: 'Email verification',
    text: 'If your verification email did not arrive, check spam/junk, then use the verify page to resend it. Hospital and doctor workspaces unlock after verification; your patient profile remains reachable meanwhile.',
    link: { to: '/verify-email', label: 'Open email verification' },
  },
  {
    icon: KeyRound,
    title: 'Password help',
    text: 'Use “Forgot password” on the sign-in page for a secure reset link. VozAvira never asks for your password by email, phone or chat.',
    link: { to: '/forgot-password', label: 'Reset your password' },
  },
  {
    icon: Building2,
    title: 'Hospital accounts',
    text: 'Doctor, receptionist and hospital administrator access is provisioned by your hospital — public registration creates patient accounts only. Ask your hospital administration if your staff access is missing.',
    link: { to: '/#hospitals', label: 'How hospital workspaces work' },
  },
  {
    icon: ShieldCheck,
    title: 'Privacy questions',
    text: 'We collect only the minimum information needed for accounts and appointments, and we never sell personal data. Read the provisional privacy policy (marked for legal review before commercial launch).',
    link: { to: '/privacy', label: 'Read the privacy policy' },
  },
];

export function HelpPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Help"
        description="Guidance for your account and workspace. For care-related questions, always contact your hospital directly."
      />
      <div className="grid gap-4 md:grid-cols-2">
        {TOPICS.map((topic) => (
          <Card key={topic.title} className="px-6 py-6">
            <topic.icon className="h-7 w-7 text-brand" aria-hidden="true" />
            <h2 className="mt-3 font-display text-lg font-bold text-ink">{topic.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">{topic.text}</p>
            <Link
              to={topic.link.to}
              className="mt-4 inline-block text-sm font-semibold text-brand-dark hover:underline dark:text-brand-light"
            >
              {topic.link.label}
            </Link>
          </Card>
        ))}
      </div>
      <Card className="px-6 py-6">
        <h2 className="font-display text-lg font-bold text-ink">Common questions</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Our FAQ explains what Phase 1 includes, how roles are granted, and how hospital data stays
          separate.
        </p>
        <Link
          to="/#faq"
          className="mt-4 inline-block text-sm font-semibold text-brand-dark hover:underline dark:text-brand-light"
        >
          Read the FAQ on the home page
        </Link>
      </Card>
    </div>
  );
}
