import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { fetchAllLifecycleEvents } from '@/services/api';
import { Badge, Card } from '@/components/ui/Card';
import { PaginationControls } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';
import { formatDateTime, hospitalStatusTone } from '@/utils/organization';

/** Global organization lifecycle history (Phase 2.1). */
export function PlatformLifecycleHistoryPage() {
  const [page, setPage] = useState(1);
  const events = useQuery({
    queryKey: ['admin-lifecycle-events', page],
    queryFn: () => fetchAllLifecycleEvents({ page, pageSize: 15 }),
    retry: false,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organization Lifecycle History"
        description="Every suspension, disabling and reactivation across the platform, with the responsible administrator's recorded reason."
      />

      {events.isPending ? (
        <LoadingCards count={2} />
      ) : events.isError ? (
        <ErrorState
          message={friendlyErrorMessage(events.error)}
          onRetry={() => void events.refetch()}
        />
      ) : events.data.items.length === 0 ? (
        <EmptyState
          title="No lifecycle changes yet"
          message="Suspensions, disabling and reactivations will appear here with their reasons."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-lavender/60 text-xs uppercase tracking-wide text-muted dark:bg-white/5">
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Hospital
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Change
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Reason
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    When
                  </th>
                </tr>
              </thead>
              <tbody>
                {events.data.items.map((event) => (
                  <tr key={event.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-3.5">
                      <Link
                        to={`/platform/hospitals/${event.hospitalId}`}
                        className="font-medium text-brand-dark underline-offset-2 hover:underline dark:text-brand-light"
                      >
                        {event.hospitalName ?? 'Hospital'}
                      </Link>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <Badge tone={hospitalStatusTone(event.previousStatus)}>
                          {event.previousStatus}
                        </Badge>
                        <span aria-hidden="true" className="text-muted">
                          →
                        </span>
                        <Badge tone={hospitalStatusTone(event.newStatus)}>{event.newStatus}</Badge>
                      </span>
                    </td>
                    <td className="max-w-md px-5 py-3.5 text-muted">{event.reason}</td>
                    <td className="px-5 py-3.5 text-muted">{formatDateTime(event.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-5 pb-4">
            <PaginationControls meta={events.data.meta} onPageChange={setPage} />
          </div>
        </Card>
      )}
    </div>
  );
}
