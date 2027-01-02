import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  ChevronDown,
  Clock3,
  HeartPulse,
  Lock,
  MenuSquare,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from 'lucide-react';
import { LogoMark } from '@/components/brand/Logo';
import { Badge } from '@/components/ui/Card';
import { buttonClass } from '@/components/ui/Button';
import { PublicHeader } from '@/components/layout/PublicHeader';
import { PublicFooter } from '@/components/layout/PublicFooter';

function Section({
  id,
  eyebrow,
  title,
  intro,
  children,
  tone = 'light',
}: {
  id?: string;
  eyebrow: string;
  title: string;
  intro?: string;
  children: ReactNode;
  tone?: 'light' | 'lavender' | 'dark';
}) {
  return (
    <section
      id={id}
      className={`scroll-mt-24 ${
        tone === 'lavender'
          ? 'bg-lavender dark:bg-white/[0.04]'
          : tone === 'dark'
            ? 'bg-midnight text-white'
            : ''
      }`}
    >
      <div className="mx-auto max-w-shell px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <div className="max-w-2xl">
          <p
            className={`text-sm font-bold uppercase tracking-[0.14em] ${
              tone === 'dark' ? 'text-brand-light' : 'text-brand-dark dark:text-brand-light'
            }`}
          >
            {eyebrow}
          </p>
          <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-balance">
            {title}
          </h2>
          {intro ? (
            <p
              className={`mt-4 text-base leading-relaxed ${tone === 'dark' ? 'text-white/65' : 'text-muted'}`}
            >
              {intro}
            </p>
          ) : null}
        </div>
        <div className="mt-10">{children}</div>
      </div>
    </section>
  );
}

/** Lightweight, generic interface preview (no people, names or statistics). */
function ProductPreview() {
  return (
    <div
      className="overflow-hidden rounded-2xl border border-line bg-surface shadow-raised"
      role="img"
      aria-label="Preview of the VozAvira workspace interface"
    >
      <div className="flex items-center gap-2 border-b border-line bg-lavender/70 px-4 py-3 dark:bg-white/5">
        <span className="h-3 w-3 rounded-full bg-danger/60" aria-hidden="true" />
        <span className="h-3 w-3 rounded-full bg-warning/60" aria-hidden="true" />
        <span className="h-3 w-3 rounded-full bg-care/60" aria-hidden="true" />
        <span className="ml-3 flex items-center gap-2 text-xs font-semibold text-muted">
          <LogoMark className="h-4 w-4" /> VozAvira workspace
        </span>
        <Badge tone="info">Interface preview</Badge>
      </div>
      <div className="grid grid-cols-[3.5rem_1fr] sm:grid-cols-[11rem_1fr]">
        <div className="space-y-2 border-r border-line p-3">
          {['Overview', 'Appointments', 'Queue', 'Profile'].map((item, i) => (
            <div
              key={item}
              className={`flex items-center gap-2 rounded-lg px-2 py-2 text-xs font-medium ${
                i === 0 ? 'bg-brand-soft text-brand-dark dark:text-brand-light' : 'text-muted'
              }`}
            >
              <span className="h-2 w-2 shrink-0 rounded-full bg-current" aria-hidden="true" />
              <span className="hidden sm:inline">{item}</span>
            </div>
          ))}
        </div>
        <div className="space-y-3 p-4">
          <div className="h-5 w-1/2 rounded bg-lavender dark:bg-white/10" aria-hidden="true" />
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="rounded-xl border border-line p-3">
                <div
                  className="h-3 w-2/3 rounded bg-lavender dark:bg-white/10"
                  aria-hidden="true"
                />
                <div
                  className="mt-2 h-5 w-1/3 rounded bg-lavender dark:bg-white/10"
                  aria-hidden="true"
                />
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-line p-3">
            <div className="flex items-center justify-between">
              <div
                className="h-3.5 w-1/3 rounded bg-lavender dark:bg-white/10"
                aria-hidden="true"
              />
              <Badge tone="teal">Organised</Badge>
            </div>
            <div className="mt-3 space-y-2">
              {[0, 1].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <div
                    className="h-8 w-8 rounded-full bg-brand-soft dark:bg-white/10"
                    aria-hidden="true"
                  />
                  <div
                    className="h-3 flex-1 rounded bg-lavender dark:bg-white/10"
                    aria-hidden="true"
                  />
                  <div
                    className="h-3 w-10 rounded bg-lavender dark:bg-white/10"
                    aria-hidden="true"
                  />
                </div>
              ))}
            </div>
          </div>
          <p className="text-[0.7rem] text-muted">
            Illustrative layout only — no real appointments or patient data.
          </p>
        </div>
      </div>
    </div>
  );
}

const STEPS = [
  {
    num: '01',
    title: 'Create your patient account',
    text: 'Register with your email or Google, verify your address, and complete your basic profile. Privileged hospital roles are always provisioned by hospital administrators — never self-assigned.',
  },
  {
    num: '02',
    title: 'Connect with your hospital',
    text: 'Doctors, receptionists and administrators work inside their own hospital’s workspace, with access strictly limited to that organisation.',
  },
  {
    num: '03',
    title: 'Care, without the wait',
    text: 'VozAvira brings appointments, schedules and queues together in one calm interface. Booking and live-queue modules arrive in the phases that follow Phase 1.',
  },
];

const ROLES = [
  {
    id: 'patients',
    icon: UserRound,
    title: 'For Patients',
    text: 'A personal workspace with your profile, verification status and secure sign-in. Doctor discovery, appointments and live queue views are clearly marked as upcoming until their phases ship.',
    points: ['Secure email & Google sign-in', 'Email verification built in', 'Profile you control'],
  },
  {
    id: 'doctors',
    icon: Stethoscope,
    title: 'For Doctors',
    text: 'A dedicated clinical workspace per hospital affiliation, with your professional profile and verification status kept honest — unverified profiles are never shown as verified.',
    points: [
      'Per-hospital doctor workspace',
      'Professional profile management',
      'Clear verification status',
    ],
  },
  {
    id: 'hospitals',
    icon: HeartPulse,
    title: 'For Hospitals',
    text: 'Tenant-isolated administration for hospital admins and receptionists: hospital profile, staff and departments belong to one organisation and can never leak into another.',
    points: [
      'Strict tenant isolation',
      'Staff & department directory',
      'Full audit trail of admin actions',
    ],
  },
];

const FAQS = [
  {
    q: 'What can I do with VozAvira today?',
    a: 'Phase 1 delivers the secure foundation: public information, patient registration with email verification, and role-based workspaces for patients, doctors, receptionists, hospital administrators and platform administrators. Appointment booking, live queues and scheduling engines are built in later phases and are labelled “Coming in a future phase” wherever they appear.',
  },
  {
    q: 'Can I create a doctor or hospital account myself?',
    a: 'No. Public registration creates patient accounts only — this is a deliberate security rule. Doctor, receptionist and hospital administrator accounts are provisioned by an authorised administrator for a specific hospital, and platform administrators are bootstrapped through a controlled server-side process.',
  },
  {
    q: 'Is my hospital’s data separate from other hospitals?',
    a: 'Yes. Every hospital is an isolated tenant. The server checks your active membership in that specific hospital on every request, so one hospital can never read or modify another hospital’s staff, departments or settings.',
  },
  {
    q: 'What personal information does VozAvira collect?',
    a: 'Only the minimum needed for Phase 1: name, email and optional phone/language preferences. No medical records, reports or clinical data are collected in this phase. See our Privacy Policy for details (provisional, pending legal review before commercial launch).',
  },
  {
    q: 'How is sign-in secured?',
    a: 'Authentication is handled by Firebase Authentication (email/password and Google), email verification is enforced for privileged workspaces, and the backend verifies every token with the Firebase Admin SDK before resolving your roles from the database.',
  },
];

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-line">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-4 py-5 text-left"
      >
        <span className="font-display text-base font-bold text-ink sm:text-lg">{q}</span>
        <ChevronDown
          className={`h-5 w-5 shrink-0 text-brand transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <p className="pb-5 pr-8 text-sm leading-relaxed text-muted sm:text-[0.95rem]">{a}</p>
      ) : null}
    </div>
  );
}

export function LandingPage() {
  return (
    <div className="min-h-screen bg-page">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>
      <PublicHeader />
      <main id="main-content">
        {/* Hero */}
        <section className="relative overflow-hidden bg-midnight text-white">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-brand/25 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-care/15 blur-3xl"
          />
          <div className="relative mx-auto grid max-w-shell items-center gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-2 lg:px-8 lg:py-24">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-brand-light">
                <HeartPulse className="h-3.5 w-3.5" aria-hidden="true" /> VozLook Studios presents
              </p>
              <h1 className="mt-6 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-balance sm:text-5xl xl:text-6xl">
                Healthcare appointments, made effortless.
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-white/70">
                Connect with healthcare professionals, manage appointments and experience a more
                organised healthcare journey with VozAvira.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to="/register" className={`${buttonClass('primary', 'lg')} min-h-12`}>
                  Get Started <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </Link>
                <a
                  href="#features"
                  className="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/30 px-6 text-base font-semibold text-white transition-colors hover:bg-white/10"
                >
                  Explore VozAvira
                </a>
              </div>
              <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/60">
                <li className="flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-care" aria-hidden="true" /> Verified sign-in
                </li>
                <li className="flex items-center gap-1.5">
                  <Lock className="h-4 w-4 text-care" aria-hidden="true" /> Hospital-level privacy
                </li>
                <li className="flex items-center gap-1.5">
                  <BadgeCheck className="h-4 w-4 text-care" aria-hidden="true" /> Role-based
                  workspaces
                </li>
              </ul>
            </div>
            <ProductPreview />
          </div>
        </section>

        {/* How it works */}
        <Section
          id="features"
          eyebrow="How VozAvira works"
          title="One connected platform, from first sign-in to follow-up care"
          intro="Phase 1 builds the trusted foundation — identity, roles and tenant isolation — that every future scheduling and queue feature will stand on."
        >
          <ol className="grid gap-6 md:grid-cols-3">
            {STEPS.map((step) => (
              <li
                key={step.num}
                className="rounded-2xl border border-line bg-surface p-6 shadow-card"
              >
                <p className="font-display text-sm font-extrabold tracking-widest text-brand">
                  {step.num}
                </p>
                <h3 className="mt-3 font-display text-lg font-bold text-ink">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </Section>

        {/* Role benefits */}
        <Section
          tone="lavender"
          eyebrow="Built for everyone in care"
          title="Purpose-built workspaces for every role"
        >
          <div className="grid gap-6 lg:grid-cols-3">
            {ROLES.map((role) => (
              <article
                key={role.id}
                id={role.id}
                className="scroll-mt-28 rounded-2xl border border-line bg-surface p-6 shadow-card"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-soft text-brand-dark dark:text-brand-light">
                  <role.icon className="h-6 w-6" aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-display text-xl font-bold text-ink">{role.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{role.text}</p>
                <ul className="mt-4 space-y-2">
                  {role.points.map((point) => (
                    <li
                      key={point}
                      className="flex items-center gap-2 text-sm font-medium text-ink"
                    >
                      <BadgeCheck className="h-4 w-4 shrink-0 text-care" aria-hidden="true" />{' '}
                      {point}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-brand/40 bg-surface px-6 py-5">
            <CalendarDays className="h-6 w-6 shrink-0 text-brand" aria-hidden="true" />
            <p className="min-w-0 flex-1 text-sm text-muted">
              <span className="font-semibold text-ink">
                Appointments, live queues &amp; scheduling
              </span>{' '}
              are in active development for upcoming phases. In Phase 1 they appear as clearly
              labelled upcoming features — never as mock controls that pretend to work.
            </p>
            <Badge tone="brand">Upcoming phases</Badge>
          </div>
        </Section>

        {/* Ecosystem + security */}
        <Section
          eyebrow="Privacy & security approach"
          title="Designed like healthcare software from day one"
          intro="VozAvira collects the minimum personal information needed to run appointments, verifies identity before granting access, and audits sensitive administrative actions."
        >
          <div className="grid gap-6 md:grid-cols-3">
            {[
              {
                icon: Lock,
                title: 'Verified identity, server-checked',
                text: 'Firebase Authentication handles sign-in; our backend verifies every token and resolves roles from the database — the browser can never grant itself privileges.',
              },
              {
                icon: ShieldCheck,
                title: 'Hospital tenant isolation',
                text: 'Each hospital is a sealed tenant. Staff, departments and settings are checked against active membership on every request, with cross-tenant access rejected and audited.',
              },
              {
                icon: MenuSquare,
                title: 'Least-privilege by role',
                text: 'Patients manage only their own profile. Doctors manage only their professional profile. Platform administrators operate the platform — they receive no clinical-record access.',
              },
            ].map((item) => (
              <article
                key={item.title}
                className="rounded-2xl border border-line bg-surface p-6 shadow-card"
              >
                <item.icon
                  className="h-7 w-7 text-care-dark dark:text-teal-300"
                  aria-hidden="true"
                />
                <h3 className="mt-4 font-display text-lg font-bold text-ink">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{item.text}</p>
              </article>
            ))}
          </div>
          <p className="mt-6 flex items-center gap-2 text-sm text-muted">
            <Clock3 className="h-4 w-4 shrink-0" aria-hidden="true" />
            Our privacy programme is being prepared for formal legal review before commercial launch
            — we do not claim certifications we have not earned.
          </p>
        </Section>

        {/* FAQ */}
        <Section id="faq" tone="lavender" eyebrow="Questions" title="Frequently asked questions">
          <div className="max-w-3xl rounded-2xl border border-line bg-surface px-6 shadow-card">
            {FAQS.map((faq) => (
              <FaqItem key={faq.q} q={faq.q} a={faq.a} />
            ))}
          </div>
        </Section>

        {/* Final CTA */}
        <section className="bg-midnight text-white">
          <div className="mx-auto max-w-shell px-4 py-16 text-center sm:px-6 sm:py-20 lg:px-8">
            <LogoMark className="mx-auto h-14 w-14" />
            <h2 className="mx-auto mt-6 max-w-2xl font-display text-3xl font-extrabold tracking-tight text-balance sm:text-4xl">
              Care, without the wait.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-white/65">
              Create your patient account and experience VozAvira’s secure, organised foundation
              today.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link to="/register" className={`${buttonClass('primary', 'lg')} min-h-12`}>
                Get Started <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Link>
              <Link
                to="/login"
                className="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/30 px-6 text-base font-semibold text-white transition-colors hover:bg-white/10"
              >
                Sign In
              </Link>
            </div>
          </div>
        </section>
        <Section
          tone="dark"
          eyebrow="For hospitals & clinics"
          title="Register your healthcare organization"
          intro="Hospital onboarding is application-based: prepare your organization details, submit them for platform review, and receive administrator access to your VozAvira hospital workspace once approved."
        >
          <div className="flex flex-wrap gap-3">
            <Link
              to="/register-your-organization"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand px-6 text-base font-semibold text-white shadow-sm transition-colors hover:bg-brand-dark"
            >
              Register your healthcare organization
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </Link>
            <Link
              to="/login"
              className="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/30 px-6 text-base font-semibold text-white transition-colors hover:bg-white/10"
            >
              Sign in
            </Link>
          </div>
          <p className="mt-4 text-sm text-white/60">
            Submitting an application does not guarantee approval. You will need a verified VozAvira
            account to start.
          </p>
        </Section>
      </main>
      <PublicFooter />
    </div>
  );
}
