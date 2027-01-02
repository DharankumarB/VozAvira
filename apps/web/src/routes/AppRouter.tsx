import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@/providers/AuthContext';
import { PageLoading } from '@/components/ui/States';
import { WorkspaceLayout } from '@/components/layout/WorkspaceLayout';
import { RequireAuth } from './guards';
import { homePathForProfile, type WorkspaceKey } from '@/utils/workspace';
import type { AppRole } from '@vozavira/shared';

// Code-split pages: role workspaces load on demand instead of bloating the
// public landing bundle (route-level splitting with manual vendor chunks).
const LandingPage = lazy(() =>
  import('@/pages/public/LandingPage').then((m) => ({ default: m.LandingPage })),
);
const LoginPage = lazy(() =>
  import('@/pages/auth/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('@/pages/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('@/pages/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
);
const VerifyEmailPage = lazy(() =>
  import('@/pages/auth/VerifyEmailPage').then((m) => ({ default: m.VerifyEmailPage })),
);
const PrivacyPage = lazy(() =>
  import('@/pages/public/LegalPages').then((m) => ({ default: m.PrivacyPage })),
);
const TermsPage = lazy(() =>
  import('@/pages/public/LegalPages').then((m) => ({ default: m.TermsPage })),
);
const NotFoundPage = lazy(() =>
  import('@/pages/system/SystemPages').then((m) => ({ default: m.NotFoundPage })),
);
const ForbiddenPage = lazy(() =>
  import('@/pages/system/SystemPages').then((m) => ({ default: m.ForbiddenPage })),
);
const AccountDisabledPage = lazy(() =>
  import('@/pages/system/SystemPages').then((m) => ({ default: m.AccountDisabledPage })),
);

const PatientOverviewPage = lazy(() =>
  import('@/pages/patient/PatientOverviewPage').then((m) => ({ default: m.PatientOverviewPage })),
);
const PatientUpcoming = lazy(() =>
  import('@/pages/patient/PatientUpcomingPages').then((m) => ({
    default: m.PatientAppointmentsPage,
  })),
);
const FindDoctorsPage = lazy(() =>
  import('@/pages/patient/PatientUpcomingPages').then((m) => ({ default: m.FindDoctorsPage })),
);
const PatientLiveQueuePage = lazy(() =>
  import('@/pages/patient/PatientUpcomingPages').then((m) => ({ default: m.PatientLiveQueuePage })),
);
const PatientNotificationsPage = lazy(() =>
  import('@/pages/patient/PatientUpcomingPages').then((m) => ({
    default: m.PatientNotificationsPage,
  })),
);
const DoctorOverviewPage = lazy(() =>
  import('@/pages/doctor/DoctorOverviewPage').then((m) => ({ default: m.DoctorOverviewPage })),
);
const DoctorProfilePage = lazy(() =>
  import('@/pages/doctor/DoctorProfilePage').then((m) => ({ default: m.DoctorProfilePage })),
);
const DoctorSchedulePage = lazy(() =>
  import('@/pages/doctor/DoctorUpcomingPages').then((m) => ({ default: m.DoctorSchedulePage })),
);
const DoctorAppointmentsPage = lazy(() =>
  import('@/pages/doctor/DoctorUpcomingPages').then((m) => ({ default: m.DoctorAppointmentsPage })),
);
const DoctorPatientQueuePage = lazy(() =>
  import('@/pages/doctor/DoctorUpcomingPages').then((m) => ({ default: m.DoctorPatientQueuePage })),
);
const DoctorNotificationsPage = lazy(() =>
  import('@/pages/doctor/DoctorUpcomingPages').then((m) => ({
    default: m.DoctorNotificationsPage,
  })),
);
const ReceptionistOverviewPage = lazy(() =>
  import('@/pages/receptionist/ReceptionistOverviewPage').then((m) => ({
    default: m.ReceptionistOverviewPage,
  })),
);
const ReceptionistAppointmentsPage = lazy(() =>
  import('@/pages/receptionist/ReceptionistUpcomingPages').then((m) => ({
    default: m.ReceptionistAppointmentsPage,
  })),
);
const WalkInRegistrationPage = lazy(() =>
  import('@/pages/receptionist/ReceptionistUpcomingPages').then((m) => ({
    default: m.WalkInRegistrationPage,
  })),
);
const ReceptionistQueuePage = lazy(() =>
  import('@/pages/receptionist/ReceptionistUpcomingPages').then((m) => ({
    default: m.ReceptionistQueuePage,
  })),
);
const ReceptionistCheckInPage = lazy(() =>
  import('@/pages/receptionist/ReceptionistUpcomingPages').then((m) => ({
    default: m.ReceptionistCheckInPage,
  })),
);
const ReceptionistNotificationsPage = lazy(() =>
  import('@/pages/receptionist/ReceptionistUpcomingPages').then((m) => ({
    default: m.ReceptionistNotificationsPage,
  })),
);
const HospitalOverviewPage = lazy(() =>
  import('@/pages/hospital/HospitalOverviewPage').then((m) => ({
    default: m.HospitalOverviewPage,
  })),
);
const HospitalProfilePage = lazy(() =>
  import('@/pages/hospital/HospitalProfilePage').then((m) => ({ default: m.HospitalProfilePage })),
);
const HospitalDoctorsPage = lazy(() =>
  import('@/pages/hospital/HospitalStaffPage').then((m) => ({ default: m.HospitalDoctorsPage })),
);
const HospitalReceptionistsPage = lazy(() =>
  import('@/pages/hospital/HospitalStaffPage').then((m) => ({
    default: m.HospitalReceptionistsPage,
  })),
);
const HospitalStaffDirectoryPage = lazy(() =>
  import('@/pages/hospital/HospitalStaffPage').then((m) => ({
    default: m.HospitalStaffDirectoryPage,
  })),
);
const HospitalStaffDetailPage = lazy(() =>
  import('@/pages/hospital/HospitalStaffPage').then((m) => ({
    default: m.HospitalStaffDetailPage,
  })),
);
const HospitalInvitationsPage = lazy(() =>
  import('@/pages/hospital/HospitalInvitationsPage').then((m) => ({
    default: m.HospitalInvitationsPage,
  })),
);
const StaffInvitationAcceptPage = lazy(() =>
  import('@/pages/hospital/StaffInvitationAcceptPage').then((m) => ({
    default: m.StaffInvitationAcceptPage,
  })),
);
const HospitalDepartmentsPage = lazy(() =>
  import('@/pages/hospital/HospitalDepartmentsPage').then((m) => ({
    default: m.HospitalDepartmentsPage,
  })),
);
const HospitalAppointmentsPage = lazy(() =>
  import('@/pages/hospital/HospitalUpcomingPages').then((m) => ({
    default: m.HospitalAppointmentsPage,
  })),
);
const HospitalQueuePage = lazy(() =>
  import('@/pages/hospital/HospitalUpcomingPages').then((m) => ({ default: m.HospitalQueuePage })),
);
const HospitalAnalyticsPage = lazy(() =>
  import('@/pages/hospital/HospitalUpcomingPages').then((m) => ({
    default: m.HospitalAnalyticsPage,
  })),
);
const PlatformOverviewPage = lazy(() =>
  import('@/pages/platform/PlatformOverviewPage').then((m) => ({
    default: m.PlatformOverviewPage,
  })),
);
const PlatformHospitalsPage = lazy(() =>
  import('@/pages/platform/PlatformHospitalsPage').then((m) => ({
    default: m.PlatformHospitalsPage,
  })),
);
const PlatformUsersPage = lazy(() =>
  import('@/pages/platform/PlatformUsersPage').then((m) => ({ default: m.PlatformUsersPage })),
);
const PlatformSystemHealthPage = lazy(() =>
  import('@/pages/platform/PlatformSystemHealthPage').then((m) => ({
    default: m.PlatformSystemHealthPage,
  })),
);
const PlatformAuditLogsPage = lazy(() =>
  import('@/pages/platform/PlatformAuditLogsPage').then((m) => ({
    default: m.PlatformAuditLogsPage,
  })),
);
const ProfilePage = lazy(() =>
  import('@/pages/shared/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/shared/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const HelpPage = lazy(() =>
  import('@/pages/shared/HelpPage').then((m) => ({ default: m.HelpPage })),
);
// Phase 2.1 onboarding + lifecycle pages
const HospitalOnboardingEntryPage = lazy(() =>
  import('@/pages/onboarding/HospitalOnboardingEntryPage').then((m) => ({
    default: m.HospitalOnboardingEntryPage,
  })),
);
const ApplicantApplicationsPage = lazy(() =>
  import('@/pages/onboarding/ApplicantApplicationsPage').then((m) => ({
    default: m.ApplicantApplicationsPage,
  })),
);
const HospitalApplicationFormPage = lazy(() =>
  import('@/pages/onboarding/HospitalApplicationFormPage').then((m) => ({
    default: m.HospitalApplicationFormPage,
  })),
);
const PlatformHospitalApplicationsPage = lazy(() =>
  import('@/pages/platform/PlatformHospitalApplicationsPage').then((m) => ({
    default: m.PlatformHospitalApplicationsPage,
  })),
);
const PlatformApplicationReviewPage = lazy(() =>
  import('@/pages/platform/PlatformApplicationReviewPage').then((m) => ({
    default: m.PlatformApplicationReviewPage,
  })),
);
const PlatformHospitalDetailPage = lazy(() =>
  import('@/pages/platform/PlatformHospitalDetailPage').then((m) => ({
    default: m.PlatformHospitalDetailPage,
  })),
);
const PlatformLifecycleHistoryPage = lazy(() =>
  import('@/pages/platform/PlatformLifecycleHistoryPage').then((m) => ({
    default: m.PlatformLifecycleHistoryPage,
  })),
);
const OrganizationRestrictedPage = lazy(() =>
  import('@/pages/system/SystemPages').then((m) => ({ default: m.OrganizationRestrictedPage })),
);

function Workspace({
  workspace,
  roles,
  requireVerified,
  children,
}: {
  workspace: WorkspaceKey;
  roles: AppRole[];
  requireVerified?: boolean | undefined;
  children: ReactNode;
}) {
  // Doctor/receptionist workspaces stay reachable with a suspended or
  // revoked membership so the pages can explain the restricted state;
  // the API enforces MEMBERSHIP_INACTIVE on every data call.
  const inactiveMembershipRoles =
    workspace === 'doctor'
      ? (['DOCTOR'] as const)
      : workspace === 'receptionist'
        ? (['RECEPTIONIST'] as const)
        : undefined;
  return (
    <RequireAuth
      roles={roles}
      requireVerified={requireVerified}
      allowInactiveMembershipRoles={inactiveMembershipRoles}
    >
      <WorkspaceLayout workspace={workspace}>{children}</WorkspaceLayout>
    </RequireAuth>
  );
}

function DashboardRedirect() {
  const { status, profile } = useAuth();
  const location = useLocation();
  if (status === 'loading' || status === 'syncing') return <PageLoading />;
  if (status === 'ready' && profile) {
    if (profile.accountStatus === 'DISABLED') return <Navigate to="/account-disabled" replace />;
    return <Navigate to={homePathForProfile(profile)} replace />;
  }
  const next = encodeURIComponent(`${location.pathname}${location.search}`);
  return <Navigate to={`/login?next=${next}`} replace />;
}

export function AppRouter() {
  return (
    <Suspense fallback={<PageLoading label="Loading VozAvira…" />}>
      <Routes>
        {/* Public */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route
          path="/verify-email"
          element={
            <RequireAuth allowDisabled={false}>
              <VerifyEmailPage />
            </RequireAuth>
          }
        />
        <Route
          path="/account-disabled"
          element={
            <RequireAuth allowDisabled>
              <AccountDisabledPage />
            </RequireAuth>
          }
        />
        <Route path="/403" element={<ForbiddenPage />} />
        {/* Phase 2.2: invitation links land here; the page handles its own
            auth states so the fragment token is captured before any guard
            redirect could destroy it. */}
        <Route path="/staff/invitation" element={<StaffInvitationAcceptPage />} />
        {/* Phase 2.1: public entry — unauthenticated → login, unverified → verify flow */}
        <Route
          path="/register-your-organization"
          element={
            <RequireAuth requireVerified>
              <HospitalOnboardingEntryPage />
            </RequireAuth>
          }
        />
        <Route
          path="/organization-restricted"
          element={
            <RequireAuth>
              <OrganizationRestrictedPage />
            </RequireAuth>
          }
        />

        {/* Smart home redirect */}
        <Route path="/dashboard" element={<DashboardRedirect />} />
        <Route path="/home" element={<DashboardRedirect />} />

        {/* Patient workspace (all signed-in users; unverified allowed with banner) */}
        <Route path="/patient" element={<Navigate to="/patient/overview" replace />} />
        <Route
          path="/patient/overview"
          element={
            <Workspace workspace="patient" roles={['PATIENT']}>
              <PatientOverviewPage />
            </Workspace>
          }
        />
        <Route
          path="/patient/doctors"
          element={
            <Workspace workspace="patient" roles={['PATIENT']}>
              <FindDoctorsPage />
            </Workspace>
          }
        />
        <Route
          path="/patient/appointments"
          element={
            <Workspace workspace="patient" roles={['PATIENT']}>
              <PatientUpcoming />
            </Workspace>
          }
        />
        <Route
          path="/patient/queue"
          element={
            <Workspace workspace="patient" roles={['PATIENT']}>
              <PatientLiveQueuePage />
            </Workspace>
          }
        />
        <Route
          path="/patient/notifications"
          element={
            <Workspace workspace="patient" roles={['PATIENT']}>
              <PatientNotificationsPage />
            </Workspace>
          }
        />
        <Route
          path="/patient/profile"
          element={
            <Workspace workspace="patient" roles={['PATIENT']}>
              <ProfilePage />
            </Workspace>
          }
        />
        <Route
          path="/patient/settings"
          element={
            <Workspace workspace="patient" roles={['PATIENT']}>
              <SettingsPage />
            </Workspace>
          }
        />
        <Route
          path="/patient/help"
          element={
            <Workspace workspace="patient" roles={['PATIENT']}>
              <HelpPage />
            </Workspace>
          }
        />

        {/* Phase 2.1: applicant onboarding (patient workspace layout, verified) */}
        <Route
          path="/patient/hospital-applications"
          element={
            <Workspace workspace="patient" roles={['PATIENT']} requireVerified>
              <ApplicantApplicationsPage />
            </Workspace>
          }
        />
        <Route
          path="/patient/hospital-applications/new"
          element={
            <Workspace workspace="patient" roles={['PATIENT']} requireVerified>
              <HospitalApplicationFormPage />
            </Workspace>
          }
        />
        <Route
          path="/patient/hospital-applications/:applicationId"
          element={
            <Workspace workspace="patient" roles={['PATIENT']} requireVerified>
              <HospitalApplicationFormPage />
            </Workspace>
          }
        />

        {/* Doctor workspace (DOCTOR membership + verified email) */}
        <Route path="/doctor" element={<Navigate to="/doctor/overview" replace />} />
        <Route
          path="/doctor/overview"
          element={
            <Workspace workspace="doctor" roles={['DOCTOR']} requireVerified>
              <DoctorOverviewPage />
            </Workspace>
          }
        />
        <Route
          path="/doctor/schedule"
          element={
            <Workspace workspace="doctor" roles={['DOCTOR']} requireVerified>
              <DoctorSchedulePage />
            </Workspace>
          }
        />
        <Route
          path="/doctor/appointments"
          element={
            <Workspace workspace="doctor" roles={['DOCTOR']} requireVerified>
              <DoctorAppointmentsPage />
            </Workspace>
          }
        />
        <Route
          path="/doctor/queue"
          element={
            <Workspace workspace="doctor" roles={['DOCTOR']} requireVerified>
              <DoctorPatientQueuePage />
            </Workspace>
          }
        />
        <Route
          path="/doctor/profile"
          element={
            <Workspace workspace="doctor" roles={['DOCTOR']} requireVerified>
              <DoctorProfilePage />
            </Workspace>
          }
        />
        <Route
          path="/doctor/notifications"
          element={
            <Workspace workspace="doctor" roles={['DOCTOR']} requireVerified>
              <DoctorNotificationsPage />
            </Workspace>
          }
        />
        <Route
          path="/doctor/settings"
          element={
            <Workspace workspace="doctor" roles={['DOCTOR']} requireVerified>
              <SettingsPage />
            </Workspace>
          }
        />

        {/* Receptionist workspace */}
        <Route path="/receptionist" element={<Navigate to="/receptionist/overview" replace />} />
        <Route
          path="/receptionist/overview"
          element={
            <Workspace workspace="receptionist" roles={['RECEPTIONIST']} requireVerified>
              <ReceptionistOverviewPage />
            </Workspace>
          }
        />
        <Route
          path="/receptionist/appointments"
          element={
            <Workspace workspace="receptionist" roles={['RECEPTIONIST']} requireVerified>
              <ReceptionistAppointmentsPage />
            </Workspace>
          }
        />
        <Route
          path="/receptionist/walk-in"
          element={
            <Workspace workspace="receptionist" roles={['RECEPTIONIST']} requireVerified>
              <WalkInRegistrationPage />
            </Workspace>
          }
        />
        <Route
          path="/receptionist/queue"
          element={
            <Workspace workspace="receptionist" roles={['RECEPTIONIST']} requireVerified>
              <ReceptionistQueuePage />
            </Workspace>
          }
        />
        <Route
          path="/receptionist/check-in"
          element={
            <Workspace workspace="receptionist" roles={['RECEPTIONIST']} requireVerified>
              <ReceptionistCheckInPage />
            </Workspace>
          }
        />
        <Route
          path="/receptionist/notifications"
          element={
            <Workspace workspace="receptionist" roles={['RECEPTIONIST']} requireVerified>
              <ReceptionistNotificationsPage />
            </Workspace>
          }
        />
        <Route
          path="/receptionist/settings"
          element={
            <Workspace workspace="receptionist" roles={['RECEPTIONIST']} requireVerified>
              <SettingsPage />
            </Workspace>
          }
        />

        {/* Hospital administrator workspace */}
        <Route path="/hospital" element={<Navigate to="/hospital/overview" replace />} />
        <Route
          path="/hospital/overview"
          element={
            <Workspace workspace="hospital" roles={['HOSPITAL_ADMIN']} requireVerified>
              <HospitalOverviewPage />
            </Workspace>
          }
        />
        <Route
          path="/hospital/profile"
          element={
            <Workspace workspace="hospital" roles={['HOSPITAL_ADMIN']} requireVerified>
              <HospitalProfilePage />
            </Workspace>
          }
        />
        <Route
          path="/hospital/doctors"
          element={
            <Workspace workspace="hospital" roles={['HOSPITAL_ADMIN']} requireVerified>
              <HospitalDoctorsPage />
            </Workspace>
          }
        />
        <Route
          path="/hospital/departments"
          element={
            <Workspace workspace="hospital" roles={['HOSPITAL_ADMIN']} requireVerified>
              <HospitalDepartmentsPage />
            </Workspace>
          }
        />
        <Route
          path="/hospital/receptionists"
          element={
            <Workspace workspace="hospital" roles={['HOSPITAL_ADMIN']} requireVerified>
              <HospitalReceptionistsPage />
            </Workspace>
          }
        />
        <Route
          path="/hospital/staff"
          element={
            <Workspace workspace="hospital" roles={['HOSPITAL_ADMIN']} requireVerified>
              <HospitalStaffDirectoryPage />
            </Workspace>
          }
        />
        <Route
          path="/hospital/staff/:membershipId"
          element={
            <Workspace workspace="hospital" roles={['HOSPITAL_ADMIN']} requireVerified>
              <HospitalStaffDetailPage />
            </Workspace>
          }
        />
        <Route
          path="/hospital/invitations"
          element={
            <Workspace workspace="hospital" roles={['HOSPITAL_ADMIN']} requireVerified>
              <HospitalInvitationsPage />
            </Workspace>
          }
        />
        <Route
          path="/hospital/appointments"
          element={
            <Workspace workspace="hospital" roles={['HOSPITAL_ADMIN']} requireVerified>
              <HospitalAppointmentsPage />
            </Workspace>
          }
        />
        <Route
          path="/hospital/queue"
          element={
            <Workspace workspace="hospital" roles={['HOSPITAL_ADMIN']} requireVerified>
              <HospitalQueuePage />
            </Workspace>
          }
        />
        <Route
          path="/hospital/analytics"
          element={
            <Workspace workspace="hospital" roles={['HOSPITAL_ADMIN']} requireVerified>
              <HospitalAnalyticsPage />
            </Workspace>
          }
        />
        <Route
          path="/hospital/settings"
          element={
            <Workspace workspace="hospital" roles={['HOSPITAL_ADMIN']} requireVerified>
              <SettingsPage />
            </Workspace>
          }
        />

        {/* Platform administrator workspace */}
        <Route path="/platform" element={<Navigate to="/platform/overview" replace />} />
        <Route
          path="/platform/overview"
          element={
            <Workspace workspace="platform" roles={['PLATFORM_ADMIN']} requireVerified>
              <PlatformOverviewPage />
            </Workspace>
          }
        />
        <Route
          path="/platform/hospitals"
          element={
            <Workspace workspace="platform" roles={['PLATFORM_ADMIN']} requireVerified>
              <PlatformHospitalsPage />
            </Workspace>
          }
        />
        <Route
          path="/platform/users"
          element={
            <Workspace workspace="platform" roles={['PLATFORM_ADMIN']} requireVerified>
              <PlatformUsersPage />
            </Workspace>
          }
        />
        <Route
          path="/platform/system-health"
          element={
            <Workspace workspace="platform" roles={['PLATFORM_ADMIN']} requireVerified>
              <PlatformSystemHealthPage />
            </Workspace>
          }
        />
        <Route
          path="/platform/audit-logs"
          element={
            <Workspace workspace="platform" roles={['PLATFORM_ADMIN']} requireVerified>
              <PlatformAuditLogsPage />
            </Workspace>
          }
        />
        <Route
          path="/platform/settings"
          element={
            <Workspace workspace="platform" roles={['PLATFORM_ADMIN']} requireVerified>
              <SettingsPage />
            </Workspace>
          }
        />
        {/* Phase 2.1: application review workspace + organization lifecycle */}
        <Route
          path="/platform/hospital-applications"
          element={
            <Workspace workspace="platform" roles={['PLATFORM_ADMIN']} requireVerified>
              <PlatformHospitalApplicationsPage />
            </Workspace>
          }
        />
        <Route
          path="/platform/hospital-applications/:applicationId"
          element={
            <Workspace workspace="platform" roles={['PLATFORM_ADMIN']} requireVerified>
              <PlatformApplicationReviewPage />
            </Workspace>
          }
        />
        <Route
          path="/platform/hospitals/:hospitalId"
          element={
            <Workspace workspace="platform" roles={['PLATFORM_ADMIN']} requireVerified>
              <PlatformHospitalDetailPage />
            </Workspace>
          }
        />
        <Route
          path="/platform/lifecycle"
          element={
            <Workspace workspace="platform" roles={['PLATFORM_ADMIN']} requireVerified>
              <PlatformLifecycleHistoryPage />
            </Workspace>
          }
        />

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
