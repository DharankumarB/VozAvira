import type { ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { PublicHeader } from '@/components/layout/PublicHeader';
import { PublicFooter } from '@/components/layout/PublicFooter';

function LegalShell({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-page">
      <PublicHeader />
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          {title}
        </h1>
        <p className="mt-2 text-sm text-muted">Last updated: {updated}</p>
        <div
          role="note"
          className="mt-6 flex items-start gap-3 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning dark:text-amber-200"
        >
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p>
            <span className="font-semibold">Provisional document:</span> this page is a Phase 1
            draft provided for transparency and requires formal legal review before commercial
            launch. It is not legal advice.
          </p>
        </div>
        <div className="mt-8 space-y-8 text-[0.95rem] leading-relaxed text-ink [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-bold [&_p]:text-muted [&_li]:text-muted">
          {children}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

export function PrivacyPage() {
  return (
    <LegalShell title="Privacy Policy" updated="1 January 2027 (Phase 1 provisional draft)">
      <Section title="1. Who we are">
        <p>
          VozAvira is a product of VozLook Studios (“we”). This policy explains what personal
          information VozAvira processes in Phase 1, why, and the choices you have. We are preparing
          our programme for applicable Indian data-protection requirements (including the DPDP Act)
          and will publish updated notices after legal review.
        </p>
      </Section>
      <Section title="2. Information we collect">
        <p>Phase 1 collects the minimum needed to operate accounts and workspaces:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            Account identity: name and email address, managed through Firebase Authentication.
          </li>
          <li>
            Optional profile fields you choose to add: phone number, preferred language, profile
            photo URL.
          </li>
          <li>
            Workspace data: hospital memberships, roles, departments and audit events (who did what,
            when).
          </li>
          <li>
            Technical data: sign-in events and request correlation identifiers used for security and
            debugging.
          </li>
        </ul>
        <p>
          Phase 1 does <strong>not</strong> collect medical records, diagnoses, prescriptions,
          reports or payment information.
        </p>
      </Section>
      <Section title="3. How we use information">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>To authenticate you and enforce role- and hospital-based access.</li>
          <li>
            To operate patient, doctor, receptionist, hospital-admin and platform-admin workspaces.
          </li>
          <li>
            To send account emails you trigger (verification, password reset) via our identity
            provider.
          </li>
          <li>To audit security-sensitive actions and prevent cross-hospital access.</li>
        </ul>
      </Section>
      <Section title="4. Sharing">
        <p>
          We do not sell personal information. Data is shared only with processors needed to run the
          service (for example Firebase Authentication and our hosting/database providers), with
          your hospital where your account is a member, or where required by law. Hospital data is
          isolated per tenant: one hospital cannot access another hospital’s information through
          VozAvira.
        </p>
      </Section>
      <Section title="5. Retention & security">
        <p>
          Account and audit records are retained while your account is active and for the periods
          required for security and legal obligations; retention schedules will be finalised in the
          reviewed policy. Passwords are never stored by VozAvira. Access is protected by verified
          tokens, least-privilege roles, tenant checks, encrypted transport in production, and audit
          logging.
        </p>
      </Section>
      <Section title="6. Your rights & contact">
        <p>
          You may request access, correction or deletion of your personal information, and may
          withdraw optional profile fields at any time in your profile. Requests are handled via
          your hospital administrator or the contact route shown in the product. This provisional
          draft will be replaced by the legally reviewed policy before commercial launch.
        </p>
      </Section>
    </LegalShell>
  );
}

export function TermsPage() {
  return (
    <LegalShell title="Terms of Service" updated="1 January 2027 (Phase 1 provisional draft)">
      <Section title="1. The service">
        <p>
          VozAvira by VozLook Studios is an intelligent healthcare appointment and hospital
          management platform. Phase 1 provides accounts, profiles and role-based workspaces;
          appointment booking, live queues, payments and clinical features are introduced in later
          phases and announced before use.
        </p>
      </Section>
      <Section title="2. Accounts & roles">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            You are responsible for keeping your sign-in credentials secret and for activity under
            your account.
          </li>
          <li>
            Public registration creates patient accounts only. Staff and administrator roles are
            granted by authorised administrators.
          </li>
          <li>You must provide accurate information and verify your email where required.</li>
        </ul>
      </Section>
      <Section title="3. Acceptable use">
        <p>
          Do not misuse the service: no unauthorised access to other hospitals’ or patients’ data,
          no attempts to bypass role/tenant checks, no disruption of the service, and no use for
          unlawful purposes. Accounts that misuse the platform may be suspended or disabled.
        </p>
      </Section>
      <Section title="4. Healthcare disclaimer">
        <p>
          VozAvira organises care logistics; it is not a medical device and does not provide
          diagnosis or emergency services. Always seek urgent medical attention through appropriate
          emergency channels. Doctors remain responsible for clinical decisions within their own
          systems.
        </p>
      </Section>
      <Section title="5. Availability & changes">
        <p>
          We aim for reliable service but may change, suspend or discontinue features (including
          beta or upcoming modules). Material changes to these terms will be communicated before
          they take effect where practicable.
        </p>
      </Section>
      <Section title="6. Liability & governing terms">
        <p>
          To the maximum extent permitted by law, VozLook Studios is not liable for indirect or
          consequential losses arising from use of the service. Final liability, indemnity and
          jurisdiction clauses will be settled in the legally reviewed terms before commercial
          launch.
        </p>
      </Section>
    </LegalShell>
  );
}
