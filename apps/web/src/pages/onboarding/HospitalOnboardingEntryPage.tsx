import { Link } from 'react-router-dom';
import { ArrowRight, Building2, ClipboardCheck, ShieldCheck } from 'lucide-react';
import { Logo } from '@/components/brand/Logo';
import { buttonClass } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PublicFooter } from '@/components/layout/PublicFooter';
import { useAuth } from '@/providers/AuthContext';

/**
 * Public-facing entry point for organization onboarding (Phase 2.1).
 * The route is wrapped in RequireAuth(requireVerified): unauthenticated
 * visitors are sent to sign-in, unverified users to the verification flow —
 * this page only renders for verified accounts.
 */
export function HospitalOnboardingEntryPage() {
  const { profile } = useAuth();

  return (
    <div className="flex min-h-screen flex-col bg-page">
      <header className="mx-auto w-full max-w-shell px-4 py-4 sm:px-6 lg:px-8">
        <Link to="/" aria-label="VozAvira home" className="inline-block rounded-lg">
          <Logo />
        </Link>
      </header>

      <main className="mx-auto w-full max-w-shell flex-1 px-4 pb-16 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl">
          <p className="text-sm font-bold uppercase tracking-[0.14em] text-brand-dark dark:text-brand-light">
            For healthcare organizations
          </p>
          <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-balance text-ink sm:text-4xl">
            Register your healthcare organization
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted">
            Bring your hospital or clinic onto VozAvira through a short reviewed application. You
            will prepare the organization details as a private draft, submit them for review by the
            VozAvira platform team, and — once approved — receive administrator access to your
            hospital workspace.
          </p>

          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            <Card className="px-5 py-5">
              <ClipboardCheck className="h-6 w-6 text-brand" aria-hidden="true" />
              <h2 className="mt-3 font-display text-base font-bold text-ink">
                1. Complete the form
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                Organization, location and official contact details across four short steps. Your
                draft is saved on the server as you go.
              </p>
            </Card>
            <Card className="px-5 py-5">
              <ShieldCheck className="h-6 w-6 text-care" aria-hidden="true" />
              <h2 className="mt-3 font-display text-base font-bold text-ink">2. Platform review</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                A VozAvira platform administrator reviews every application. They may approve it,
                request changes, or decline it with a reason.
              </p>
            </Card>
            <Card className="px-5 py-5">
              <Building2 className="h-6 w-6 text-brand" aria-hidden="true" />
              <h2 className="mt-3 font-display text-base font-bold text-ink">3. Your workspace</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                On approval, your hospital is created and you become its first hospital
                administrator — no separate account needed.
              </p>
            </Card>
          </div>

          <Card className="mt-6 px-6 py-6">
            <p className="text-sm leading-relaxed text-muted">
              Submitting an application does not guarantee approval, and an approved application is
              not proof of government licensing, accreditation or professional verification. Please
              do not include patient information in the application.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link to="/patient/hospital-applications" className={buttonClass('primary', 'lg')}>
                Start or continue an application
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link to="/patient/overview" className={buttonClass('secondary', 'lg')}>
                Back to my workspace
              </Link>
            </div>
            {profile ? (
              <p className="mt-4 text-sm text-muted">
                Signed in as <span className="font-medium text-ink">{profile.fullName}</span> (
                {profile.email}) — applications you create belong to this account.
              </p>
            ) : null}
          </Card>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
