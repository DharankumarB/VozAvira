import { UpcomingFeature } from '@/components/ui/States';

export function HospitalAppointmentsPage() {
  return (
    <UpcomingFeature
      title="Appointments"
      description="Your hospital’s booking diary across doctors and departments."
      planned="The booking phase will give hospital admins a tenant-scoped diary fed by real reservations. Phase 1 shows no scheduled visits."
    />
  );
}

export function HospitalQueuePage() {
  return (
    <UpcomingFeature
      title="Queue Management"
      description="Live queues per department and doctor."
      planned="Queue management arrives with the live-queue phase, streaming your hospital’s real check-ins only."
    />
  );
}

export function HospitalAnalyticsPage() {
  return (
    <UpcomingFeature
      title="Analytics"
      description="Operational trends for your hospital."
      planned="Analytics will be computed from real appointment and queue events once those phases exist. We will not chart invented utilisation numbers in Phase 1 — the live membership counts on your Overview are real."
    />
  );
}
