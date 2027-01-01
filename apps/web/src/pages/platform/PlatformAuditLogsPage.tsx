import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { fetchAdminAuditLogs } from '@/services/api';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PaginationControls } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';

const KNOWN_ACTIONS = [
  '',
  'auth.sync.created',
  'profile.update',
  'preferences.update',
  'hospital.update',
  'hospital.department.create',
  'hospital.department.update',
  'hospital.membership.provision',
  'doctor.profile.update',
  'platform.admin.bootstrap',
];

function shortId(value: string | null): string {
  return value ? value.slice(0, 8) : '—';
}

export function PlatformAuditLogsPage() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [hospitalInput, setHospitalInput] = useState('');
  const [hospitalId, setHospitalId] = useState('');

  const logs = useQuery({
    queryKey: ['admin-audit-logs', page, action, hospitalId],
    queryFn: () =>
      fetchAdminAuditLogs({
        page,
        pageSize: 15,
        ...(action ? { action } : {}),
        ...(hospitalId ? { hospitalId } : {}),
      }),
    retry: false,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Logs"
        description="Security-sensitive administrative events. Entries contain actors, actions and correlation ids — never passwords, tokens or medical data."
      />

      <form
        className="flex flex-wrap gap-2"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setHospitalId(hospitalInput.trim());
        }}
      >
        <label htmlFor="audit-action" className="sr-only">
          Filter by action
        </label>
        <select
          id="audit-action"
          value={action}
          onChange={(event) => {
            setPage(1);
            setAction(event.target.value);
          }}
          className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-ink shadow-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
        >
          {KNOWN_ACTIONS.map((value) => (
            <option key={value || 'all'} value={value}>
              {value ? value : 'All actions'}
            </option>
          ))}
        </select>
        <label htmlFor="audit-hospital" className="sr-only">
          Filter by hospital ID (UUID)
        </label>
        <input
          id="audit-hospital"
          value={hospitalInput}
          onChange={(event) => setHospitalInput(event.target.value)}
          placeholder="Hospital UUID (optional)"
          className="min-h-11 w-full max-w-xs rounded-lg border border-line bg-surface px-3.5 font-mono text-sm text-ink shadow-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
        />
        <Button type="submit" variant="secondary">
          <Search className="h-4 w-4" aria-hidden="true" /> Apply
        </Button>
      </form>

      {logs.isPending ? (
        <LoadingCards count={2} />
      ) : logs.isError ? (
        <ErrorState
          message={friendlyErrorMessage(logs.error)}
          onRetry={() => void logs.refetch()}
        />
      ) : logs.data.items.length === 0 ? (
        <EmptyState
          title="No audit events match"
          message="Try clearing the filters. New administrative actions will appear here as they happen."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-lavender/60 text-xs uppercase tracking-wide text-muted dark:bg-white/5">
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Time (UTC)
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Action
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Resource
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Actor
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Hospital
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Outcome
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Correlation
                  </th>
                </tr>
              </thead>
              <tbody>
                {logs.data.items.map((entry) => (
                  <tr key={entry.id} className="border-b border-line last:border-0">
                    <td className="whitespace-nowrap px-5 py-3.5 text-muted">
                      {new Date(entry.createdAt).toISOString().slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-[0.8rem] font-medium text-ink">
                      {entry.action}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-muted">
                      {entry.resourceType}{' '}
                      <span className="font-mono text-xs">{shortId(entry.resourceId)}</span>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-muted">
                      {shortId(entry.actorUserId)}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-muted">
                      {shortId(entry.hospitalId)}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge
                        tone={
                          entry.outcome === 'SUCCESS'
                            ? 'success'
                            : entry.outcome === 'DENIED'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {entry.outcome}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-muted">
                      {entry.correlationId.slice(0, 13)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-5 pb-4">
            <PaginationControls meta={logs.data.meta} onPageChange={setPage} />
          </div>
        </Card>
      )}
    </div>
  );
}
