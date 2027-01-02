import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Eye, Search } from 'lucide-react';
import { HOSPITAL_APPLICATION_STATUSES, ORGANIZATION_TYPES } from '@vozavira/shared';
import { fetchAdminHospitalApplicationStats, fetchAdminHospitalApplications } from '@/services/api';
import { Badge, Card, StatCard } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/Field';
import { PaginationControls } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';
import {
  APPLICATION_STATUS_LABELS,
  applicationStatusTone,
  formatDate,
  organizationTypeLabel,
} from '@/utils/organization';

/** Platform application directory: real server-side counts, search, filters, pagination. */
export function PlatformHospitalApplicationsPage() {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [organizationType, setOrganizationType] = useState('');

  const stats = useQuery({
    queryKey: ['admin-application-stats'],
    queryFn: fetchAdminHospitalApplicationStats,
    retry: false,
  });
  const applications = useQuery({
    queryKey: ['admin-hospital-applications', page, search, status, organizationType],
    queryFn: () =>
      fetchAdminHospitalApplications({
        page,
        pageSize: 10,
        ...(search ? { search } : {}),
        ...(status ? { status: status as (typeof HOSPITAL_APPLICATION_STATUSES)[number] } : {}),
        ...(organizationType
          ? { organizationType: organizationType as (typeof ORGANIZATION_TYPES)[number] }
          : {}),
      }),
    retry: false,
  });

  const resetPage = () => setPage(1);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospital Applications"
        description="Onboarding applications submitted by healthcare organizations, newest review work first. Approval creates the hospital and its first administrator atomically."
      />

      {stats.isPending ? (
        <LoadingCards count={3} />
      ) : stats.isError ? (
        <ErrorState
          message={friendlyErrorMessage(stats.error)}
          onRetry={() => void stats.refetch()}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard label="Total applications" value={String(stats.data.total)} />
          <StatCard
            label="Submitted"
            value={String(stats.data.submitted)}
            hint="Awaiting review start"
          />
          <StatCard
            label="Under review"
            value={String(stats.data.underReview)}
            hint="Being assessed now"
          />
          <StatCard
            label="Changes requested"
            value={String(stats.data.changesRequested)}
            hint="With the applicant"
          />
          <StatCard
            label="Approved"
            value={String(stats.data.approved)}
            hint="Hospitals provisioned"
          />
          <StatCard label="Rejected" value={String(stats.data.rejected)} hint="Not approved" />
        </div>
      )}

      <form
        className="flex flex-wrap items-end gap-3"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          resetPage();
          setSearch(searchInput.trim());
        }}
      >
        <div className="min-w-52 flex-1">
          <label htmlFor="application-search" className="sr-only">
            Search applications
          </label>
          <input
            id="application-search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search organization, contact email or city…"
            className="min-h-11 w-full rounded-lg border border-line bg-surface px-3.5 text-sm text-ink shadow-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
          />
        </div>
        <SelectField
          label="Status"
          value={status}
          onChange={(event) => {
            resetPage();
            setStatus(event.target.value);
          }}
        >
          <option value="">All statuses</option>
          {HOSPITAL_APPLICATION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {APPLICATION_STATUS_LABELS[s]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Organization type"
          value={organizationType}
          onChange={(event) => {
            resetPage();
            setOrganizationType(event.target.value);
          }}
        >
          <option value="">All types</option>
          {ORGANIZATION_TYPES.map((t) => (
            <option key={t} value={t}>
              {organizationTypeLabel(t)}
            </option>
          ))}
        </SelectField>
        <Button type="submit" variant="secondary">
          <Search className="h-4 w-4" aria-hidden="true" /> Search
        </Button>
      </form>

      {applications.isPending ? (
        <LoadingCards count={2} />
      ) : applications.isError ? (
        <ErrorState
          message={friendlyErrorMessage(applications.error)}
          onRetry={() => void applications.refetch()}
        />
      ) : applications.data.items.length === 0 ? (
        <EmptyState
          title="No applications match"
          message="Try a different search or clear the status and type filters."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-lavender/60 text-xs uppercase tracking-wide text-muted dark:bg-white/5">
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Organization
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Type
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Applicant contact
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Submitted
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {applications.data.items.map((application) => (
                  <tr key={application.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-3.5">
                      <span className="font-medium text-ink">{application.organizationName}</span>
                      <span className="block break-all text-xs text-muted">{application.id}</span>
                    </td>
                    <td className="px-5 py-3.5 text-muted">
                      {organizationTypeLabel(application.organizationType)}
                    </td>
                    <td className="px-5 py-3.5 text-muted">{application.contactEmail ?? '—'}</td>
                    <td className="px-5 py-3.5 text-muted">
                      {formatDate(application.submittedAt)}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge tone={applicationStatusTone(application.status)}>
                        {APPLICATION_STATUS_LABELS[application.status]}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5">
                      <Link
                        to={`/platform/hospital-applications/${application.id}`}
                        className="contents"
                      >
                        <Button type="button" variant="secondary" size="sm">
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Review
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-5 pb-4">
            <PaginationControls meta={applications.data.meta} onPageChange={setPage} />
          </div>
        </Card>
      )}
    </div>
  );
}
