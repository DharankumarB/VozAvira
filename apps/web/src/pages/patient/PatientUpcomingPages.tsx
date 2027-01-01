import { UpcomingFeature } from '@/components/ui/States';

export function FindDoctorsPage() {
  return (
    <UpcomingFeature
      title="Find Doctors"
      description="Search doctors by hospital, department and specialization."
      planned="Doctor discovery depends on the appointments phase: patients will browse only verified doctors inside participating hospitals, with availability powered by each hospital's real schedule — never demo listings."
    />
  );
}

export function PatientAppointmentsPage() {
  return (
    <UpcomingFeature
      title="Appointments"
      description="Book, reschedule and track your visits in one place."
      planned="The appointment booking engine (with conflict-safe scheduling) is scheduled for a later phase. Until then this page intentionally shows no visits rather than simulated ones."
    />
  );
}

export function PatientLiveQueuePage() {
  return (
    <UpcomingFeature
      title="Live Queue"
      description="See your position and estimated wait on the day of your visit."
      planned="Live queue tracking arrives with the queue phase, after appointments. Estimates will come from real hospital queue state — Phase 1 does not fabricate queue numbers."
    />
  );
}

export function PatientNotificationsPage() {
  return (
    <UpcomingFeature
      title="Notifications"
      description="Appointment confirmations, reminders and queue alerts."
      planned="Your notification preferences are already saved in Settings. Delivery (email/in-app) arrives with the notifications phase."
    />
  );
}
