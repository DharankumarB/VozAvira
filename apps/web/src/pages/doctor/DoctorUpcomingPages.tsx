import { UpcomingFeature } from '@/components/ui/States';

export function DoctorSchedulePage() {
  return (
    <UpcomingFeature
      title="My Schedule"
      description="Weekly availability, slots and time-off."
      planned="Scheduling is a dedicated later phase with conflict-safe slot generation per hospital. Until it ships, this page saves nothing — by design."
    />
  );
}

export function DoctorAppointmentsPage() {
  return (
    <UpcomingFeature
      title="Appointments"
      description="Your booked consultations for each day."
      planned="Appointments arrive with the booking phase. Your list will only ever contain real bookings from your affiliated hospitals."
    />
  );
}

export function DoctorPatientQueuePage() {
  return (
    <UpcomingFeature
      title="Patient Queue"
      description="Checked-in patients waiting for you today."
      planned="The live queue phase will stream real check-ins from reception. Phase 1 shows no simulated patients."
    />
  );
}

export function DoctorNotificationsPage() {
  return (
    <UpcomingFeature
      title="Notifications"
      description="Schedule changes and appointment alerts."
      planned="Notification preferences are already stored in Settings; delivery arrives with the notifications phase."
    />
  );
}
