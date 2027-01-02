import { UpcomingFeature } from '@/components/ui/States';

export function ReceptionistAppointmentsPage() {
  return (
    <UpcomingFeature
      title="Appointments"
      description="Today’s schedule, confirmations and reschedules."
      planned="The front-desk appointment board arrives with the booking phase and will only ever show your hospital’s real bookings."
    />
  );
}

export function WalkInRegistrationPage() {
  return (
    <UpcomingFeature
      title="Walk-in Registration"
      description="Register patients who arrive without an appointment."
      planned="Walk-in registration ships with the appointments + queue phases, including duplicate-patient safeguards. Phase 1 deliberately creates no patient records from this page."
    />
  );
}

export function ReceptionistQueuePage() {
  return (
    <UpcomingFeature
      title="Patient Queue"
      description="Live waiting list, routing and call-forward."
      planned="Live queue management is a later phase built on real check-in events — no simulated queue is shown here."
    />
  );
}

export function ReceptionistCheckInPage() {
  return (
    <UpcomingFeature
      title="Check-in"
      description="Confirm patient arrival and start their visit flow."
      planned="Check-in (including future QR options) arrives with the queue phase. Nothing is checked in from Phase 1."
    />
  );
}

export function ReceptionistNotificationsPage() {
  return (
    <UpcomingFeature
      title="Notifications"
      description="Queue and schedule alerts for the front desk."
      planned="Preferences are already stored in Settings; delivery arrives with the notifications phase."
    />
  );
}
